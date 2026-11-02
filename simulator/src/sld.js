/* =====================================================================
   ОДНОЛИНЕЙНАЯ СХЕМА ПОДСТАНЦИИ: шины, выключатели, разъединители, ЗН
   Цвета аппаратов по принятой в СНГ кодировке: красный — включён, зелёный — отключён
   ===================================================================== */
'use strict';
const SLD = { col: 64, top: 150, row: 200, out: 112 };
function swKey(br) { return br.sw.map(w => +w.sb + '' + +w.b + +w.sl + +w.gn).join('.'); }
function sldShort(br, s) {
  const other = s.bis.includes(br.f) ? br.t : br.f, ow = ui.owner[other], o = nodeObj(ow) || {};
  const c = (br.name.match(/ Ц(\d)$/) || [])[1];
  const n = shortName(o.name || br.name); // подпись не шире столбца (64 px ≈ 10 знаков); номер цепи — в строке мощности
  return n.length > 10 ? n.slice(0, 9) + '…' : n;
}
function sldCirc(br) { const c = (br.name.match(/ Ц(\d)$/) || [])[1]; return c ? 'Ц' + c + ' ' : ''; }
function sldSVG(s) {
  const C = SLD.col, levels = s.bis.map(b => sim.buses[b]).sort((a, b) => b.kv - a.kv), li = new Map(levels.map((b, i) => [b.i, i]));
  const Y = i => SLD.top + i * SLD.row;
  const cols = [];
  const outsOf = bi => {
    const r = [];
    sim.branches.forEach((br, j) => { if (s.trs.includes(j)) return; if (br.f === bi) r.push({ t: 'br', j, e: 0 }); else if (br.t === bi) r.push({ t: 'br', j, e: 1 }); });
    sim.loads.forEach((l, k) => { if (l.bi === bi) r.push({ t: 'ld', k }); });
    sim.shunts.forEach((sh, k) => { if (sh.bi === bi) r.push({ t: 'sh', k }); });
    sim.stations.forEach((st, k) => { if (st.bi === bi) r.push({ t: 'st', k }); });
    const sb = sim.subs.find(x => x.id === s.id); if (sb && sb.tsnBi === bi) r.push({ t: 'tsn', k: sim.subs.indexOf(sb) });
    return r;
  };
  levels.forEach((b, i) => { if (i === 0) outsOf(b.i).forEach(o => cols.push({ ...o, lv: i, dir: o.t === 'st' && levels.length === 1 ? 1 : -1 })); });
  s.trs.forEach(j => { const br = sim.branches[j]; const a = li.get(br.f), b = li.get(br.t); cols.push({ t: 'tr', j, a: Math.min(a, b), b: Math.max(a, b), up: a <= b ? 0 : 1 }); });
  levels.forEach((b, i) => { if (i > 0) outsOf(b.i).forEach(o => cols.push({ ...o, lv: i, dir: 1 })); });
  const W = Math.max(300, cols.length * C + 50), H = Y(levels.length - 1) + (levels.length > 1 || cols.some(c => c.dir === 1) ? SLD.out + 26 : 30);
  let o = `<svg class="sld" viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;max-width:${Math.round(W * 1.25)}px;min-width:${Math.round(Math.min(W, 240 + W * 0.3))}px" role="img" aria-label="Однолинейная схема подстанции">`;
  const kvc = kv => KVC[kv] || '#999', dead = DEAD;
  const seg = (x, y1, y2, live, kv) => `<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="${live ? kvc(kv) : dead}" stroke-width="2.2"/>`;
  const brk = (x, y, on, live, kv, data, tip) => `<g class="sw" ${data} tabindex="0"><title>${tip} — ${on ? 'включён' : 'отключён'}</title><rect x="${x - 13}" y="${y - 13}" width="26" height="26" fill="transparent"/>${on ? '' : ''}<rect x="${x - 8}" y="${y - 8}" width="16" height="16" rx="2" fill="${on ? 'var(--brkOn)' : 'var(--bg)'}" stroke="${on ? '#ffb0b0' : 'var(--brkOff)'}" stroke-width="2"/></g>`;
  const disc = (x, y, on, live, kv, data, tip) => {
    const col = live ? kvc(kv) : dead, bx = on ? x : x + 9;
    return `<g class="sw" ${data} tabindex="0"><title>${tip} — ${on ? 'включён' : 'отключён'}</title><rect x="${x - 13}" y="${y - 13}" width="26" height="26" fill="transparent"/><circle cx="${x}" cy="${y + 8}" r="2.2" fill="${col}"/><line x1="${x - 5}" y1="${y - 8}" x2="${x + 5}" y2="${y - 8}" stroke="${col}" stroke-width="2"/><line x1="${x}" y1="${y + 8}" x2="${bx}" y2="${y - 7}" stroke="${on ? 'var(--brkOn)' : 'var(--brkOff)'}" stroke-width="2.6" stroke-linecap="round"/></g>`;
  };
  const gnd = (x, y, on, data) => `<g class="sw" ${data} tabindex="0"><title>Заземляющие ножи — ${on ? 'включены' : 'отключены'}</title><rect x="${x}" y="${y - 12}" width="30" height="24" fill="transparent"/><line x1="${x}" y1="${y}" x2="${x + 8}" y2="${y}" stroke="#7f949e" stroke-width="1.5"/><line x1="${x + 8}" y1="${y}" x2="${on ? x + 20 : x + 18}" y2="${on ? y : y - 8}" stroke="${on ? 'var(--warn)' : 'var(--brkOff)'}" stroke-width="2.4" stroke-linecap="round"/><line x1="${x + 20}" y1="${y - 6}" x2="${x + 20}" y2="${y + 6}" stroke="#7f949e" stroke-width="1.5"/><line x1="${x + 23}" y1="${y - 4}" x2="${x + 23}" y2="${y + 4}" stroke="#7f949e" stroke-width="1.5"/><line x1="${x + 26}" y1="${y - 2}" x2="${x + 26}" y2="${y + 2}" stroke="#7f949e" stroke-width="1.5"/></g>`;
  const txt = (x, y, t, cls, anchor, tip) => `<text x="${x}" y="${y}" class="${cls || 'sldt'}" text-anchor="${anchor || 'middle'}">${tip ? '<title>' + esc(tip) + '</title>' : ''}${esc(t)}</text>`;
  // шины
  const spans = levels.map(() => [1e9, -1e9]);
  cols.forEach((c, k) => { const x = 40 + k * C; const ls = c.t === 'tr' ? [c.a, c.b] : [c.lv]; for (const l of ls) { spans[l][0] = Math.min(spans[l][0], x); spans[l][1] = Math.max(spans[l][1], x); } });
  levels.forEach((b, i) => {
    let [x0, x1] = spans[i]; if (x0 > x1) { x0 = 40; x1 = 40; }
    o += `<rect x="${x0 - 22}" y="${Y(i) - 3.5}" width="${x1 - x0 + 44}" height="7" rx="1.5" fill="${b.live ? kvc(b.kv) : dead}"${b.faulted ? ' stroke="var(--crit)" stroke-width="2" stroke-dasharray="3 2"' : ''}/>`;
    o += txt(x0 - 22, Y(i) + 19, b.kv + ' кВ · ' + (b.live ? (b.V * b.kv).toFixed(1) + ' кВ' : 'нет U'), 'sldbus', 'start');
  });
  cols.forEach((c, k) => {
    const x = 40 + k * C;
    if (c.t === 'br') {
      const br = sim.branches[c.j], e = c.e, w = br.sw[e], bus = levels[c.lv], y0 = Y(c.lv), d = c.dir;
      const remote = sim.endLive(br, 1 - e);
      const p = [y0, y0 + d * 22, y0 + d * 50, y0 + d * 78, y0 + d * SLD.out];
      const l0 = bus.live, l1 = l0 && w.sb, l2 = l1 && w.b, lineLive = (l2 && w.sl) || remote;
      const l2b = l2 || (lineLive && w.sl);
      const dat = el => `data-sw="${c.j}:${e}:${el}"`;
      o += seg(x, p[0], p[1] - d * 8, l0, br.kv) + seg(x, p[1] + d * 8, p[2] - d * 8, l1 || (l2b && w.b), br.kv) + seg(x, p[2] + d * 8, p[3] - d * 8, l2b, br.kv) + seg(x, p[3] + d * 8, p[4], lineLive, br.kv);
      o += disc(x, p[1], w.sb, l0, br.kv, dat('sb'), 'Шинный разъединитель');
      o += brk(x, p[2], w.b, l1, br.kv, dat('b'), 'Выключатель');
      o += disc(x, p[3], w.sl, lineLive, br.kv, dat('sl'), br.kind === 'trafo' ? 'Трансформаторный разъединитель' : 'Линейный разъединитель');
      if (br.kind === 'line') o += gnd(x, y0 + d * 96, w.gn, dat('gn'));
      const ny = d < 0 ? p[4] - 22 : p[4] + 14, vy = d < 0 ? p[4] - 9 : p[4] + 26;
      o += `<g class="sldlink" data-sel="br:${c.j}">` + txt(x, ny, sldShort(br, s), 'sldt', 'middle', br.name) + txt(x, vy, sldCirc(br) + (br.closed ? Math.abs(br.P[e]).toFixed(0) + ' МВт' : 'откл.'), 'sldv') + '</g>';
      if (br.fault) o += `<text x="${x + 10}" y="${p[4] - d * 4}" class="sldflt">⚡</text>`;
    } else if (c.t === 'tr') {
      const br = sim.branches[c.j], ya = Y(c.a), yb = Y(c.b), mid = (ya + yb) / 2;
      const top = levels[c.a].i === br.f ? 0 : 1, bot = 1 - top;
      const wt = br.sw[top], wb = br.sw[bot], bt = levels[c.a], bb = levels[c.b];
      const dat = (e, el) => `data-sw="${c.j}:${e}:${el}"`;
      const lt1 = bt.live && wt.sb, lt2 = lt1 && wt.b, lt3 = lt2 && wt.sl;
      const lb1 = bb.live && wb.sb, lb2 = lb1 && wb.b, lb3 = lb2 && wb.sl;
      const core = lt3 || lb3;
      const kvT = br.kv, kvB = br.kvLv;
      const T = [ya + 22, ya + 48, ya + 72], B = [yb - 22, yb - 48, yb - 72];
      o += seg(x, ya, T[0] - 8, bt.live, kvT) + seg(x, T[0] + 8, T[1] - 8, lt1, kvT) + seg(x, T[1] + 8, T[2] - 8, lt2 || (core && wt.sl && wt.b), kvT) + seg(x, T[2] + 8, mid - 14, core, kvT);
      o += seg(x, mid + 14, B[2] - 8, core, kvB) + seg(x, B[2] + 8, B[1] - 8, lb2 || (core && wb.sl && wb.b), kvB) + seg(x, B[1] + 8, B[0] - 8, lb1, kvB) + seg(x, B[0] + 8, yb, bb.live, kvB);
      o += disc(x, T[0], wt.sb, bt.live, kvT, dat(top, 'sb'), 'Шинный разъединитель ВН') + brk(x, T[1], wt.b, lt1, kvT, dat(top, 'b'), 'Выключатель ВН') + disc(x, T[2], wt.sl, core, kvT, dat(top, 'sl'), 'Разъединитель трансформатора ВН');
      o += disc(x, B[2], wb.sl, core, kvB, dat(bot, 'sl'), 'Разъединитель трансформатора НН') + brk(x, B[1], wb.b, lb1, kvB, dat(bot, 'b'), 'Выключатель НН') + disc(x, B[0], wb.sb, bb.live, kvB, dat(bot, 'sb'), 'Шинный разъединитель НН');
      o += `<g class="sldlink" data-sel="br:${c.j}"><title>${esc(br.name)}</title><circle cx="${x}" cy="${mid - 6}" r="10" fill="var(--panel)" stroke="${core ? kvc(kvT) : dead}" stroke-width="2"/><circle cx="${x}" cy="${mid + 6}" r="10" fill="none" stroke="${core ? kvc(kvB) : dead}" stroke-width="2"/></g>`;
      o += txt(x + 14, mid + 3, (br.closed ? (br.load * 100).toFixed(0) + '%' : '') + (br.rpn ? ' ' + (br.rpn.pos > 0 ? '+' : '') + br.rpn.pos : ''), 'sldv', 'start');
    } else if (c.t === 'ld') {
      const l = sim.loads[c.k], bus = levels[c.lv], y0 = Y(c.lv), live = bus.live;
      o += seg(x, y0, y0 + 42, live, bus.kv) + brk(x, y0 + 50, l.brk !== false, live, bus.kv, `data-fd="${c.k}"`, 'Выключатель фидера') + seg(x, y0 + 58, y0 + 88, live && l.brk !== false, bus.kv);
      o += `<path d="M${x - 6} ${y0 + 84}L${x} ${y0 + 94}L${x + 6} ${y0 + 84}" fill="none" stroke="${live && l.brk !== false ? kvc(bus.kv) : dead}" stroke-width="2"/>`;
      o += `<g class="sldlink" data-sel="ld:${c.k}">` + txt(x, y0 + 110, l.name.slice(0, 11), 'sldt', 'middle', l.name) + txt(x, y0 + 122, (live ? l.P : 0).toFixed(0) + ' МВт', 'sldv') + '</g>';
    } else if (c.t === 'sh') {
      const sh = sim.shunts[c.k], bus = levels[c.lv], y0 = Y(c.lv), d = c.dir, live = bus.live;
      o += seg(x, y0, y0 + d * 42, live, bus.kv) + brk(x, y0 + d * 50, sh.on, live, bus.kv, `data-shs="${c.k}"`, sh.name) + seg(x, y0 + d * 58, y0 + d * 80, live && sh.on, bus.kv);
      const yy = y0 + d * 84, col = live && sh.on ? kvc(bus.kv) : dead;
      o += sh.q > 0 ? `<path d="M${x - 9} ${yy}H${x + 9}M${x - 9} ${yy + d * 6}H${x + 9}" stroke="${col}" stroke-width="2.4"/>` : `<circle cx="${x}" cy="${yy + d * 6}" r="7" fill="none" stroke="${col}" stroke-width="2"/>`;
      o += txt(x, y0 + d * (d < 0 ? 104 : 112), (sh.q > 0 ? 'БСК ' : 'ШР ') + Math.abs(sh.q), 'sldt', 'middle', sh.name);
    } else if (c.t === 'tsn') {
      const sb = sim.subs[c.k], bus = levels[c.lv], y0 = Y(c.lv), d = c.dir, live = bus.live;
      o += seg(x, y0, y0 + d * 42, live, bus.kv) + brk(x, y0 + d * 50, sb.tsnOn, live, bus.kv, `data-act="tsn:${c.k}"`, 'Выключатель ТСН') + seg(x, y0 + d * 58, y0 + d * 70, live && sb.tsnOn, bus.kv);
      const col = live && sb.tsnOn ? kvc(bus.kv) : dead, yy = y0 + d * 80;
      o += `<circle cx="${x}" cy="${yy - 4}" r="6" fill="none" stroke="${col}" stroke-width="1.8"/><circle cx="${x}" cy="${yy + 4}" r="6" fill="none" stroke="${live && sb.tsnOn ? '#c9c9c9' : dead}" stroke-width="1.8"/>`;
      o += txt(x, y0 + d * (d < 0 ? 102 : 104), 'ТСН', 'sldt', 'middle', 'Трансформатор собственных нужд подстанции') + txt(x, y0 + d * (d < 0 ? 114 : 116), 'АКБ ' + Math.round(sb.batt * 100) + '%', sb.opTok ? 'sldv' : 'sldflt');
    } else if (c.t === 'st') {
      const st = sim.stations[c.k], bus = levels[c.lv], y0 = Y(c.lv), d = c.dir, live = bus.live;
      const on = st.ty.sync ? st.units.some(u => u.state === 'on') : st.state === 'on';
      o += seg(x, y0, y0 + d * 66, live && on, bus.kv);
      o += `<g class="sldlink" data-sel="st:${c.k}"><title>${esc(st.name)}</title><circle cx="${x}" cy="${y0 + d * 80}" r="13" fill="var(--panel)" stroke="${on ? kvc(bus.kv) : dead}" stroke-width="2"/><text x="${x}" y="${y0 + d * 80 + 4}" class="sldt" text-anchor="middle">G</text>` + txt(x, y0 + d * (d < 0 ? 102 : 110), st.ty.label, 'sldt') + '</g>';
    }
  });
  return o + '</svg>';
}
function endWidget(br, e) {
  const w = br.sw[e], bus = sim.buses[e ? br.t : br.f];
  const chip = (el, label, on) => `<button class="swc ${on ? (el === 'gn' ? 'gnon' : 'on') : 'off'}" data-sw="${sim.branches.indexOf(br)}:${e}:${el}" title="${label}">${label.split(' ')[0]}</button>`;
  return `<div class="endw"><span>${esc(bus.name)}</span><div>${chip('sb', 'ШР шинный разъединитель', w.sb)}${chip('b', 'В выключатель', w.b)}${chip('sl', (br.kind === 'trafo' ? 'ТР' : 'ЛР') + ' разъединитель', w.sl)}${br.kind === 'line' ? chip('gn', 'ЗН заземляющие ножи', w.gn) : ''}</div></div>`;
}
function initSLD() {
  document.addEventListener('click', ev => {
    const sw = ev.target.closest('[data-sw]');
    if (sw) {
      const [j, e, el] = sw.dataset.sw.split(':'); const br = sim.branches[+j];
      sim.switchOp(br, +e, el, !br.sw[+e][el]);
      if (sim.dirty) sim.runLF();
      renderSide(true); updateMap(); return;
    }
    const fd = ev.target.closest('[data-fd]'); if (fd) { sim.toggleFeeder(sim.loads[+fd.dataset.fd]); if (sim.dirty) sim.runLF(); renderSide(true); updateMap(); return; }
    const shs = ev.target.closest('[data-shs]'); if (shs) { sim.toggleShunt(sim.shunts[+shs.dataset.shs]); if (sim.dirty) sim.runLF(); renderSide(true); updateMap(); return; }
  }, true);
}
