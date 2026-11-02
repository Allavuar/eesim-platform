/* =====================================================================
   ИИ-ПОМОЩНИК ДИСПЕТЧЕРА
   1) Встроенный анализ режима: правила + расчёт чувствительностей (работает всегда)
   2) Чат с Claude (capability «sample»): видит снимок режима и рекомендации
   ===================================================================== */
'use strict';
const AS = { open: false, recs: [], turns: [], sample: null, busy: false, ctl: null, t: 0 };

function unitList(filter) {
  const r = [];
  for (const s of sim.stations) if (s.ty.sync) s.units.forEach((u, k) => { if (!filter || filter(s, u)) r.push({ s, u, k }); });
  return r;
}
function isUnfedBus(bi) { return sim.loads.some(l => l.unfed && l.bi === bi); }
function branchFlowFn(br) {
  return r => {
    const i = r.loc.get(br.f), j = r.loc.get(br.t); if (i == null || j == null) return 0;
    const d = r.th[i] - r.th[j], a = br.a, c = Math.cos(d), s = Math.sin(d), Vi = r.V[i], Vj = r.V[j];
    return (Vi * Vi * br.g / (a * a) - Vi * Vj / a * (br.g * c + br.b * s)) * CFG.Sb;
  };
}

/* ---------- анализ режима ---------- */
function analyze() {
  const R = [], add = (sev, title, text, actions) => R.push({ sev, title, text, actions: actions || [] });
  const m = sim.mainIsland(), S = sim.summary();
  const f0 = CFG.f0;
  // 1. Погашенные районы и пуск с нуля
  const dead = sim.buses.filter(b => !b.live && !isUnfedBus(b.i));
  if (dead.length) {
    const deadSet = new Set(dead.map(b => b.i)), acts = [], steps = [];
    const closedDead = sim.branches.filter(br => br.closed && deadSet.has(br.f) && deadSet.has(br.t) && !(br.kind === 'trafo' && sim.stations.some(st => st.bi === br.t && st.ty.blackStart)));
    if (closedDead.length > 1) { steps.push('Разберите схему погашенного района: отключите выключатели линий и трансформаторов (' + closedDead.length + '), отключите БСК. Так при подаче напряжения не включится сразу вся нагрузка и ёмкость линий.'); acts.push({ label: 'Разобрать схему (' + closedDead.length + ' выкл.)', run: () => sim.disassemble(deadSet) }); }
    if (!m) {
      // кандидаты: станции с ДГ пуска с нуля или с собственным пусковым источником
      const cand = sim.stations.filter(st => st.ty.sync && (st.bsu || st.ty.blackStart) && st.units.some(u => u.state !== 'on'));
      const startingU = unitList((s2, u) => u.state === 'starting');
      if (!cand.length) steps.push('Ни у одной станции нет ДГ пуска с нуля. Добавьте ДГ в настройках станции (конструктор), иначе пуск с нуля невозможен.');
      else if (startingU.length) steps.push('Идёт пуск ' + startingU[0].s.name + ' ' + startingU[0].u.name + ': осталось ' + (startingU[0].u.tLeft >= 120 ? Math.ceil(startingU[0].u.tLeft / 60) + ' мин' : Math.ceil(startingU[0].u.tLeft) + ' с') + '. Агрегат подаст напряжение на шины станции.');
      else {
        const st = cand.sort((a, b) => (b.bsu ? 1 : 0) - (a.bsu ? 1 : 0) || a.ty.tStart - b.ty.tStart)[0];
        const u = st.units.find(x => (x.state === 'off' || x.state === 'trip') && sim.t >= x.blockedUntil);
        if (st.bsu && st.bsu.state === 'off') { steps.push('Пустите ДГ пуска с нуля станции ' + st.name + ' (' + st.bsu.n + ' × ' + st.bsu.unitP + ' МВт). ДГ подаст напряжение на собственные нужды станции.'); acts.push({ label: 'Пуск ДГ: ' + st.name, run: () => sim.bsuStart(st) }); }
        else if (st.bsu && st.bsu.state === 'starting') steps.push('ДГ ' + st.name + ' пускается: ' + Math.ceil(st.bsu.tLeft) + ' с.');
        else if (u) { const need = (st.ty.snBase || 0) + (st.ty.aux || 0) * u.pnom; steps.push('Собственные нужды ' + st.name + ' под напряжением. Пустите один агрегат: на пуск нужно ' + need.toFixed(1) + ' МВт' + (st.bsu ? ', ДГ ' + sim.bsuCap(st).toFixed(1) + ' МВт' : '') + '.'); acts.push({ label: 'Пуск ' + st.name + ' ' + u.name, run: () => sim.startUnit(st, u) }); }
      }
    } else {
      // путь подачи напряжения от работающего острова к погашенной станции или потребителю
      const targets = new Set();
      for (const s2 of sim.stations) if (s2.ty.sync && deadSet.has(s2.bi) && s2.units.some(u => u.state === 'off' || u.state === 'trip')) targets.add(s2.bi);
      if (!targets.size) for (const l of sim.loads) if (!l.unfed && deadSet.has(l.bi)) targets.add(l.bi);
      const prev = new Map(), q = [];
      for (const b of sim.buses) if (b.live && b.isl === sim.buses.find(x => x.live && sim.islands[x.isl] === m).isl) { prev.set(b.i, null); q.push(b.i); }
      let hit = -1;
      while (q.length && hit < 0) {
        const v = q.shift();
        for (const br of sim.branches) {
          if (br.fault || br.sw.some(w => w.gn) || sim.buses[br.f].faulted || sim.buses[br.t].faulted) continue;
          const w = br.f === v ? br.t : br.t === v ? br.f : -1; if (w < 0 || prev.has(w)) continue;
          prev.set(w, br); q.push(w); if (targets.has(w)) { hit = w; break; }
        }
      }
      if (hit >= 0) {
        const path = []; let v = hit; while (prev.get(v)) { const br = prev.get(v); path.unshift(br); v = br.f === v ? br.t : br.f; }
        const first = path.find(br => !br.closed);
        if (first) {
          const needDs = first.sw.some(w => !w.sb || !w.sl);
          steps.push('Подайте напряжение по пути: ' + path.map(br => br.name).join(' → ') + '. Включайте по одному элементу.' + (needDs ? ' На ' + first.name + ' сначала включите разъединители (схема подстанции).' : ''));
          if (!needDs) acts.push({ label: 'Включить ' + first.name, run: () => sim.closeBranch(first, 'Диспетчер') });
        }
      }
      for (const st of sim.stations) if (st.bsu && st.bsu.state === 'on' && sim.buses[st.bi].live) { steps.push('Шины ' + st.name + ' под напряжением — ДГ пуска с нуля можно остановить.'); acts.push({ label: 'Стоп ДГ: ' + st.name, run: () => sim.bsuStop(st) }); break; }
      for (const sb of sim.subs) if (!sb.opTok && !sb.mobile && !sb.mobileEta) { steps.push(sb.name + ': АКБ разряжена, выключатели не управляются. Вызовите передвижную ДЭС или подайте напряжение на ТСН.'); acts.push({ label: 'Передвижная ДЭС: ' + sb.name, run: () => sim.mobileDG(sb) }); break; }
      const mres = unitList((s, u) => u.state === 'on' && sim.buses[s.bi].isl === sim.buses.find(x => x.live && sim.islands[x.isl] === m).isl).reduce((a, x) => a + (x.u.pnom - x.u.pm), 0);
      const rest = unitList((s, u) => (u.state === 'off' || u.state === 'trip') && sim.buses[s.bi].live && sim.t >= u.blockedUntil && !s.ty.blackStart);
      if (rest.length) {
        const x = rest[0], aux = (x.s.ty.aux || 0) * x.u.pnom;
        steps.push('Пустите ' + x.s.name + ' ' + x.u.name + '. На пуск нужны собственные нужды ' + aux.toFixed(1) + ' МВт, резерв в работе ' + mres.toFixed(1) + ' МВт' + (aux > mres * 0.8 ? ' — мало, сначала наберите мощность.' : '.'));
        if (aux <= mres * 0.8) acts.push({ label: 'Пуск ' + x.s.name + ' ' + x.u.name, run: () => sim.startUnit(x.s, x.u) });
      }
      const lds = sim.loads.filter(l => !l.unfed && sim.buses[l.bi].live && l.served < 0.999);
      if (lds.length) {
        const l = lds[0], step = (l.blocks.filter(b => !b.on).slice(-1)[0] || { frac: 0.1 }).frac * l.P0;
        steps.push('Включайте нагрузку ступенями не больше 5–10 % мощности агрегатов в работе. Следующая ступень ' + l.name + ' — ' + step.toFixed(0) + ' МВт, резерв ' + mres.toFixed(0) + ' МВт. Ждите, пока частота вернётся к 50 Гц.');
        if (step < mres * 0.6 && m.f > 49.8) acts.push({ label: 'Включить ступень ' + l.name + ' (' + step.toFixed(0) + ' МВт)', run: () => sim.gaoRestore(l, false) });
      }
    }
    const names = sim.loads.filter(l => !l.unfed && !sim.buses[l.bi].live).map(l => l.name);
    add('crit', m ? 'Восстановление: погашена часть сети' : 'Пуск с нуля: энергосистема погашена', (names.length ? 'Без питания: ' + names.join(', ') + '. ' : '') + steps.map((t, i) => (i + 1) + ') ' + t).join(' '), acts.slice(0, 3));
  }
  if (!m) return R;
  // 2. Частота
  const df = m.f - f0;
  let beta = 0;
  for (const x of unitList((s, u) => u.state === 'on' && s.ty.droop > 0)) beta += x.u.pnom / (x.s.ty.droop * f0);
  for (const l of sim.loads) beta += l.P0 * l.served * l.lt.kf / f0;
  const need = -df * beta; // МВт, которые нужно добавить (+) или снять (−)
  if (Math.abs(df) > 0.05) {
    const up = need > 0;
    const cands = unitList((s, u) => u.state === 'on' && (s.ty.droop > 0 || s.type === 'TPP'))
      .map(x => ({ ...x, room: up ? x.u.pnom - x.u.pset : x.u.pset - x.u.pnom * x.s.ty.pminPct, speed: x.s.ty.rampPctMin }))
      .filter(x => x.room > 0.5).sort((a, b) => b.speed - a.speed);
    let left = Math.abs(need); const acts = [];
    const plan = [];
    for (const c of cands) { if (left <= 0.5) break; const d = Math.min(c.room, left); plan.push([c, d]); left -= d; }
    if (plan.length) acts.push({ label: (up ? 'Поднять' : 'Снизить') + ' генерацию на ' + Math.round(Math.abs(need) - left) + ' МВт (' + plan.length + ' агр.)', run: () => { for (const [c, d] of plan) sim.setPset(c.s, c.u, c.u.pset + (up ? d : -d)); } });
    if (!sim.flags.arcm) acts.push({ label: 'Ввести АРЧМ', run: () => sim.setFlag('arcm', true) });
    let text = 'Частота ' + m.f.toFixed(2) + ' Гц. Оценка небаланса: ' + (up ? 'не хватает ' : 'избыток ') + Math.abs(need).toFixed(0) + ' МВт. ';
    text += up ? 'Поднимите мощность манёвренных агрегатов (ГПЭС, ГТЭС — быстрее всего).' : 'Снизьте мощность агрегатов или ограничьте ВЭС/СЭС.';
    if (up && left > 1) {
      const res = unitList((s, u) => (u.state === 'off' || u.state === 'trip') && sim.t >= u.blockedUntil).sort((a, b) => a.s.ty.tStart - b.s.ty.tStart);
      text += ' Резерва в работе не хватает на ' + left.toFixed(0) + ' МВт: пустите резервные агрегаты; если частота ниже 49,8 Гц, временно отключите нагрузку по ГАО.';
      if (res.length) acts.push({ label: 'Пустить ' + res[0].s.name + ' ' + res[0].u.name + ' (' + fmtDur(res[0].s.ty.tStart) + ')', run: () => sim.startUnit(res[0].s, res[0].u) });
      const big = sim.loads.filter(l => sim.buses[l.bi].live && l.served > 0.3 && !l.unfed).sort((a, b) => b.P - a.P)[0];
      if (big && df < -0.2) acts.push({ label: 'ГАО: −10 % ' + big.name, run: () => sim.gaoShed(big) });
    }
    if (!up && left > 1) {
      const v = sim.stations.find(s => !s.ty.sync && s.state === 'on' && s.P > 5);
      if (v) acts.push({ label: 'Ограничить ' + v.name + ' до ' + Math.round(Math.max(0, v.P - left)) + ' МВт', run: () => sim.vreCurtail(v, Math.max(0, v.P - left)) });
      const stop = unitList((s, u) => u.state === 'on' && s.type !== 'NPP').sort((a, b) => a.u.pnom - b.u.pnom)[0];
      if (stop) acts.push({ label: 'Остановить ' + stop.s.name + ' ' + stop.u.name, run: () => sim.stopUnit(stop.s, stop.u) });
    }
    add(Math.abs(df) > 0.2 ? 'crit' : 'warn', 'Частота ' + (up ? 'ниже' : 'выше') + ' нормы', text, acts);
  }
  // 3. Резерв
  let maxUnit = 0; for (const x of unitList((s, u) => u.state === 'on')) maxUnit = Math.max(maxUnit, x.u.pm);
  if (S.res < Math.max(maxUnit, 0.05 * S.Pl) && Math.abs(df) <= 0.2) {
    const res = unitList((s, u) => (u.state === 'off' || u.state === 'trip') && sim.t >= u.blockedUntil && s.type !== 'NPP').sort((a, b) => a.s.ty.tStart - b.s.ty.tStart);
    add('warn', 'Мал вращающийся резерв', 'Резерв ' + S.res.toFixed(0) + ' МВт меньше мощности самого крупного агрегата в работе (' + maxUnit.toFixed(0) + ' МВт). При его отключении сработает АЧР. Пустите резервный агрегат заранее.', res.slice(0, 2).map(x => ({ label: 'Пустить ' + x.s.name + ' ' + x.u.name, run: () => sim.startUnit(x.s, x.u) })));
  }
  // 4. Перегрузки
  const ovl = sim.branches.filter(b => b.closed && sim.buses[b.f].live && b.load > 1.0).sort((a, b) => b.load - a.load);
  for (const br of ovl.slice(0, 2)) {
    const isl = sim.islands[sim.buses[br.f].isl], base = sim.solveIsland(isl);
    const acts = [];
    let text = br.name + ' загружена на ' + (br.load * 100).toFixed(0) + ' %. ';
    if (base.ok) {
      const F = branchFlowFn(br), F0 = F(base), set = new Set(isl.buses);
      const sens = [];
      for (const s of sim.stations) {
        if (!set.has(s.bi) || !s.ty.sync) continue;
        const r = sim.solveIsland(isl, { gen: new Map([[s.i, 10]]) }); if (!r.ok) continue;
        sens.push({ s, k: (F(r) - F0) / 10 * Math.sign(F0 || 1) });
      }
      sens.sort((a, b) => a.k - b.k);
      const inc = sens[0], dec = sens[sens.length - 1];
      if (inc && dec && dec.k - inc.k > 0.1) {
        const excess = (br.load - 0.95) * Math.abs(F0) / br.load, dP = Math.ceil(excess / (dec.k - inc.k));
        text += 'Перераспределите генерацию: снизьте ' + dec.s.name + ' и поднимите ' + inc.s.name + ' примерно на ' + dP + ' МВт.';
        acts.push({ label: '−' + dP + ' МВт ' + dec.s.name + ' / +' + dP + ' МВт ' + inc.s.name, run: () => {
          const shift = (st, d) => { const on = st.units.filter(u => u.state === 'on'); let left = Math.abs(d); for (const u of on) { const room = d > 0 ? u.pnom - u.pset : u.pset - u.pnom * st.ty.pminPct; const x = Math.min(room, left); if (x > 0) { sim.setPset(st, u, u.pset + Math.sign(d) * x); left -= x; } } };
          shift(dec.s, -dP); shift(inc.s, dP);
        } });
      } else text += 'Генерацией режим не исправить: отключите часть нагрузки за перегруженным элементом или включите параллельную связь.';
    }
    for (const b2 of sim.branches) if (!b2.closed && !b2.fault && sim.buses[b2.f].live && sim.buses[b2.t].live && b2.kind === 'line') { acts.push({ label: 'Включить ' + b2.name, run: () => sim.closeBranch(b2, 'Диспетчер') }); break; }
    add('crit', 'Перегрузка: ' + br.name, text + ' Через ' + CFG.pa.aopo.tAct + ' с сработает АОПО, при длительной перегрузке провод перегреется.', acts);
  }
  const near = sim.branches.filter(b => b.closed && b.load > 0.9 && b.load <= 1.0);
  if (near.length && !ovl.length) add('info', 'Загрузка близка к допустимой', near.map(b => b.name + ' — ' + (b.load * 100).toFixed(0) + ' %').join('; ') + '. Не допускайте дальнейшего роста перетока.');
  // 5. Напряжение
  const low = sim.buses.filter(b => b.live && b.kv >= 35 && b.V < 0.95).sort((a, b) => a.V - b.V);
  const high = sim.buses.filter(b => b.live && b.kv >= 35 && b.V * b.kv > CFG.Unr[b.kv] * 0.995).sort((a, b) => b.V - a.V);
  if (low.length) {
    const b = low[0], acts = [];
    const sh = sim.shunts.find(x => !x.on && x.q > 0 && (x.bi === b.i || sim.branches.some(br => br.closed && ((br.f === b.i && br.t === x.bi) || (br.t === b.i && br.f === x.bi)))));
    if (sh) acts.push({ label: 'Включить ' + sh.name, run: () => sim.toggleShunt(sh) });
    const tr = sim.branches.find(br => br.kind === 'trafo' && br.closed && br.t === b.i && br.rpn);
    if (tr && tr.rpn.pos > tr.rpn.min) acts.push({ label: 'РПН ' + tr.name + ': ступень −1 (поднять U)', run: () => sim.setTap(tr, tr.rpn.pos - 1, 'Диспетчер') });
    const st = sim.stations.find(s => sim.buses[s.bi].live && s.vset < 1.08 && sim.buses[s.bi].isl === b.isl);
    if (st) acts.push({ label: 'Поднять уставку U ' + st.name, run: () => sim.setVset(st, st.vset + 0.01) });
    add(b.V < CFG.Umin ? 'crit' : 'warn', 'Низкое напряжение: ' + b.name, 'U = ' + (b.V * b.kv).toFixed(1) + ' кВ (' + (b.V * 100).toFixed(0) + ' %). Добавьте реактивную мощность рядом: включите БСК, поднимите уставку U генераторов, переключите РПН. При U ниже 85 % сработает АОСН.', acts);
  }
  if (high.length) {
    const b = high[0], acts = [];
    const sr = sim.shunts.find(x => !x.on && x.q < 0);
    if (sr) acts.push({ label: 'Включить ' + sr.name, run: () => sim.toggleShunt(sr) });
    const bsk = sim.shunts.find(x => x.on && x.q > 0 && x.bi === b.i);
    if (bsk) acts.push({ label: 'Отключить ' + bsk.name, run: () => sim.toggleShunt(bsk) });
    const st = sim.stations.find(s => sim.buses[s.bi].live && s.vset > 0.98 && sim.buses[s.bi].isl === b.isl);
    if (st) acts.push({ label: 'Снизить уставку U ' + st.name, run: () => sim.setVset(st, st.vset - 0.01) });
    add('warn', 'Высокое напряжение: ' + b.name, 'U = ' + (b.V * b.kv).toFixed(1) + ' кВ при допустимом ' + CFG.Unr[b.kv] + ' кВ. Включите шунтирующий реактор, отключите БСК или снизьте уставку U генераторов.', acts);
  }
  // 6. Аварийно отключённые агрегаты
  const tr = unitList((s, u) => u.state === 'trip');
  if (tr.length) {
    const ok = tr.filter(x => sim.t >= x.u.blockedUntil && sim.buses[x.s.bi].live);
    add('info', 'Аварийно отключены агрегаты: ' + tr.length, tr.map(x => x.s.name + ' ' + x.u.name).slice(0, 5).join(', ') + '. Выясните причину в журнале. Если причина устранена, пустите агрегат снова.' + (tr.some(x => sim.t < x.u.blockedUntil) ? ' Часть агрегатов можно пустить только после выдержки: ' + tr.filter(x => sim.t < x.u.blockedUntil).map(x => x.u.name + ' — через ' + fmtDur(x.u.blockedUntil - sim.t)).join(', ') + '.' : ''), ok.slice(0, 2).map(x => ({ label: 'Пуск ' + x.s.name + ' ' + x.u.name, run: () => sim.startUnit(x.s, x.u) })));
  }
  for (const v of sim.stations) if (!v.ty.sync && v.state === 'trip' && sim.buses[v.bi].live && Math.abs(df) < 0.2) add('info', v.name + ' отключена', 'Сеть в норме — станцию можно включить. Мощность будет набираться плавно.', [{ label: 'Включить ' + v.name, run: () => sim.vreConnect(v) }]);
  // 7. Отключённая нагрузка
  const shed = sim.loads.filter(l => !l.unfed && sim.buses[l.bi].live && l.served < 0.999);
  if (shed.length && df > -0.1) {
    const totalOff = shed.reduce((a, l) => a + l.P0 * (1 - l.served), 0);
    const fits = S.res > Math.min(totalOff, shed[0].P0 * 0.1) + 20;
    add(fits ? 'warn' : 'info', 'Отключено ' + totalOff.toFixed(0) + ' МВт нагрузки', shed.map(l => l.name + ' ' + ((1 - l.served) * 100).toFixed(0) + ' %').join(', ') + '. ' + (fits ? 'Резерв позволяет включать нагрузку. Включайте по одной ступени и следите за частотой.' : 'Сначала наберите резерв мощности, затем включайте нагрузку.'), fits ? shed.slice(0, 3).map(l => ({ label: 'Включить ступень: ' + l.name, run: () => sim.gaoRestore(l, false) })) : []);
  }
  // 8. Несколько островов
  const isl = sim.islands.filter(i => i.live);
  if (isl.length > 1) {
    const acts = [];
    for (const br of sim.branches) {
      if (br.closed || br.fault) continue;
      const a = sim.buses[br.f], b = sim.buses[br.t];
      if (a.live && b.live && a.isl !== b.isl) { const d = Math.abs(a.f - b.f); acts.push({ label: 'Синхронизировать по ' + br.name + ' (Δf ' + d.toFixed(2) + ' Гц)', run: () => sim.closeBranch(br, 'Диспетчер') }); if (acts.length >= 2) break; }
    }
    add('warn', 'Сеть разделена на ' + isl.length + ' острова', 'Частоты островов: ' + isl.map(i => i.f.toFixed(2)).join(' / ') + ' Гц. Выровняйте частоты (разница не больше 0,2 Гц) регулированием мощности, затем включите связь — синхронизатор проверит условия.', acts);
  }
  // 9. Нагрев проводов
  const hot = sim.branches.filter(b => b.kind === 'line' && b.closed && !b.cable && b.temp > 70);
  if (hot.length) add('warn', 'Перегрев проводов', hot.map(b => b.name + ' ' + b.temp.toFixed(0) + ' °С').join('; ') + '. При ' + CFG.thermal.Tsag + ' °С провод провисает и может перекрыться на деревья. Разгрузите линию.');
  if (!sim.flags.arcm && !R.some(r => r.actions.some(a => a.label === 'Ввести АРЧМ'))) add('info', 'АРЧМ выведена', 'Без вторичного регулирования частота не вернётся к 50 Гц сама. Включите АРЧМ или регулируйте мощность вручную.', [{ label: 'Ввести АРЧМ', run: () => sim.setFlag('arcm', true) }]);
  // разбор последней аварии: что сработало, почему, корневая причина
  { const ev = sim.log.slice(-60).reverse().find(e => e.why && sim.clock - e.t < 300);
    if (ev) add('info', 'Разбор аварии ' + fmtTime(ev.t).slice(0, 8), ev.text.replace(/\.$/, '') + '. Причина: ' + ev.why + '.' + (ev.root ? ' Корневая причина: ' + ev.root + '.' : '')); }
  if (!R.length) add('ok', 'Режим нормальный', 'Частота ' + m.f.toFixed(2) + ' Гц, перегрузок нет, напряжения в норме, резерв ' + S.res.toFixed(0) + ' МВт. Проверьте суточный график: к вечернему максимуму нагрузка вырастет — заранее держите резерв.');
  return R;
}

/* ---------- снимок режима для Claude ---------- */
function snapshot() {
  const S = sim.summary(), r1 = x => Math.round(x * 10) / 10;
  return {
    time: fmtTime(sim.clock).slice(0, 8), f_Hz: r1(S.f * 10) / 10, rocof: r1(S.rocof * 100) / 100, generation_MW: Math.round(S.Pg), load_MW: Math.round(S.Pl), demand_MW: Math.round(S.Pd), spinning_reserve_MW: Math.round(S.res), islands: S.islands,
    arcm: sim.flags.arcm,
    stations: sim.stations.map(s => s.ty.sync ? { name: s.name, type: s.ty.label, units: s.units.map(u => ({ n: u.name, state: u.state, P: Math.round(u.pm), Pset: Math.round(u.pset), Pmin: Math.round(u.pnom * s.ty.pminPct), Pmax: u.pnom })), ramp_pct_min: s.ty.rampPctMin, start_s: s.ty.tStart } : { name: s.name, type: s.ty.label, state: s.state, P: Math.round(s.P), avail_pct: Math.round(s.avail * 100) }),
    loads: sim.loads.map(l => ({ name: l.name, P: Math.round(sim.buses[l.bi].live ? l.P : 0), demand: Math.round(l.P0), served_pct: Math.round((sim.buses[l.bi].live ? l.served : 0) * 100), connected: !l.unfed })),
    branches: sim.branches.filter(b => !b.closed || b.load > 0.6).map(b => ({ name: b.name, closed: b.closed, load_pct: Math.round(b.load * 100), P: Math.round(b.P[0]), fault: !!b.fault })),
    voltage_issues: sim.buses.filter(b => b.live && b.kv >= 35 && (b.V < 0.95 || b.V * b.kv > CFG.Unr[b.kv] * 0.99)).map(b => ({ bus: b.name, kV: r1(b.V * b.kv) })),
    dead_buses: sim.buses.filter(b => !b.live && !isUnfedBus(b.i)).map(b => b.name),
    recent_events: sim.log.slice(-14).map(e => fmtTime(e.t).slice(0, 8) + ' ' + e.type + ': ' + e.text),
    rule_based_advice: AS.recs.map(r => r.title + ' — ' + r.text)
  };
}
const AS_RULES = `Ты — опытный диспетчер энергосистемы и наставник. Тебя спрашивает пользователь тренажёра диспетчера (модель ЕЭС, нормативы РК: ЭСП, ПТЭ, ГОСТ 32144). Отвечай по-русски и очень коротко: 2–4 простых предложения (не больше 60 слов), без вступлений и без повторения вопроса. Списки — только если без них нельзя, не больше 3 пунктов. Указывай конкретные объекты и числа из снимка режима. Сначала самое срочное. Если действие опасно (включение на КЗ, синхронизация при большой Δf), предупреди. Не выдумывай объекты, которых нет в снимке. Нормы: частота 50±0,2 Гц нормально, ±0,4 Гц предельно; перегрузка линий выше 100 % недопустима длительно; напряжение не ниже 90 % и не выше Uнр.`;

/* ---------- интерфейс ---------- */
function asEl(id) { return document.getElementById(id); }
function renderRecs() {
  const box = asEl('asRecs'); if (!box) return;
  AS.recs = analyze();
  const icon = { crit: '!', warn: '▲', info: 'i', ok: '✓' };
  box.innerHTML = AS.recs.map((r, i) => `<div class="rec ${r.sev}"><div class="rh"><span class="ri">${icon[r.sev]}</span><b>${esc(r.title)}</b></div><p>${esc(r.text)}</p>${r.actions.length ? '<div class="ra">' + r.actions.map((a, j) => `<button data-asact="${i}:${j}">${esc(a.label)}</button>`).join('') + '</div>' : ''}</div>`).join('');
  const crit = AS.recs.filter(r => r.sev === 'crit').length, warn = AS.recs.filter(r => r.sev === 'warn').length;
  const badge = asEl('asBadge'); badge.textContent = crit || warn || ''; badge.className = 'asbadge ' + (crit ? 'crit' : warn ? 'warn' : '');
}
function asAppend(role, text) {
  const log = asEl('asChat'), d = document.createElement('div');
  d.className = 'msg ' + role; d.textContent = text; log.appendChild(d); log.scrollTop = log.scrollHeight; return d;
}
async function asAsk(q) {
  if (!AS.sample) return;
  if (AS.busy) return;
  q = (q || '').trim(); if (!q) return;
  asEl('asInput').value = '';
  asAppend('user', q);
  const bubble = asAppend('assistant', 'Думаю…'); bubble.classList.add('pending');
  AS.recs = analyze();
  const stateTxt = 'Снимок режима (JSON):\n' + JSON.stringify(snapshot());
  AS.turns.push({ role: 'user', content: stateTxt + '\n\nВопрос диспетчера: ' + q });
  while (AS.turns.length > 8) AS.turns.shift();
  if (AS.turns[0].role !== 'user') AS.turns.shift();
  AS.busy = true; AS.ctl = new AbortController(); asEl('asStop').hidden = false; asEl('asSend').disabled = true;
  try {
    const { text } = await AS.sample([{ role: 'user', content: AS_RULES }, ...AS.turns], { cache: false, signal: AS.ctl.signal, onText: ({ text }) => { bubble.classList.remove('pending'); bubble.textContent = text; asEl('asChat').scrollTop = 1e9; } });
    bubble.textContent = text;
    AS.turns.push({ role: 'assistant', content: text });
  } catch (e) {
    bubble.classList.remove('pending');
    const msg = { not_granted: 'Доступ к Claude не разрешён. Встроенный анализ режима работает без него.', sampling_disabled: 'Claude недоступен для этой учётной записи.', rate_limited: 'Слишком много запросов. Повторите позже.', cancelled: '', session_expired: 'Войдите в Claude снова.' }[e.code];
    bubble.textContent = (e.text || '') + (msg != null ? (msg ? '\n' + msg : '') : '\nНе удалось получить ответ. Повторите вопрос.');
    if (e.code === 'not_granted' || e.code === 'sampling_disabled' || e.code === 'not_declared') { AS.sample = null; asEl('asAskBox').hidden = true; asEl('asNoAI').hidden = false; }
    AS.turns.pop();
  } finally {
    AS.busy = false; asEl('asStop').hidden = true; asEl('asSend').disabled = false;
  }
}
function toggleAssistant(open) {
  AS.open = open == null ? !AS.open : open;
  asEl('asPanel').hidden = !AS.open;
  asEl('asBtn').classList.toggle('on', AS.open);
  if (AS.open) { toggleQA(false); renderRecs(); }
}
/* отдельное окно вопросов: занимает то же место, поэтому открыто только одно из двух окон */
function toggleQA(open) {
  AS.qaOpen = open == null ? !AS.qaOpen : open;
  asEl('qaPanel').hidden = !AS.qaOpen;
  asEl('qaBtn').classList.toggle('on', AS.qaOpen);
  if (AS.qaOpen) { toggleAssistant(false); setTimeout(() => { const i = asEl('asInput'); if (i && !asEl('asAskBox').hidden && matchMedia('(pointer: fine)').matches) i.focus(); }, 30); }
}
function initAssistant() {
  document.addEventListener('click', ev => {
    if (ev.target.closest('#asBtn')) { toggleAssistant(); return; }
    if (ev.target.closest('#asClose')) { toggleAssistant(false); return; }
    if (ev.target.closest('#qaBtn')) { toggleQA(); return; }
    if (ev.target.closest('#qaClose')) { toggleQA(false); return; }
    if (ev.target.closest('#qaClear')) { AS.turns = []; asEl('asChat').innerHTML = ''; return; }
    const b = ev.target.closest('[data-asact]');
    if (b) { const [i, j] = b.dataset.asact.split(':').map(Number); const a = AS.recs[i] && AS.recs[i].actions[j]; if (a) { a.run(); renderSide(true); updateMap(); setTimeout(renderRecs, 300); } return; }
    const qk = ev.target.closest('[data-asq]'); if (qk) { asAsk(qk.dataset.asq); return; }
    if (ev.target.closest('#asSend')) { asAsk(asEl('asInput').value); return; }
    if (ev.target.closest('#asStop')) { if (AS.ctl) AS.ctl.abort(); return; }
    if (ev.target.closest('#asRefresh')) { renderRecs(); return; }
  });
  asEl('asInput').addEventListener('keydown', ev => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); asAsk(asEl('asInput').value); } });
  // бейдж и обновление рекомендаций
  setInterval(() => { try { if (AS.open) renderRecs(); else { AS.recs = analyze(); const c = AS.recs.filter(r => r.sev === 'crit').length, w = AS.recs.filter(r => r.sev === 'warn').length; const bd = asEl('asBadge'); bd.textContent = c || w || ''; bd.className = 'asbadge ' + (c ? 'crit' : w ? 'warn' : ''); } } catch (e) { console.error(e); } }, 2500);
  // чат с Claude, если доступен
  try {
    if (window.claude && window.claude.use) window.claude.use('sample').then(s => { AS.sample = s; asEl('asAskBox').hidden = !s; asEl('asNoAI').hidden = !!s; }).catch(() => { });
  } catch (e) { }
}
