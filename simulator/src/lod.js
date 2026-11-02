/* =====================================================================
   УРОВНИ ДЕТАЛИЗАЦИИ СХЕМЫ ПРИ МАСШТАБИРОВАНИИ
   0 — близко: все объекты и подробные карточки
   1 — средне: значки вместо карточек, скрыты мелкие объекты (ПС 35 кВ, деревни)
   2 — далеко: только главные объекты, параллельные цепи сведены в одну линию,
       скрытые объекты собраны в сноски «+N» с суммарной мощностью
   ===================================================================== */
'use strict';
function lodOf(k) { return k >= 0.55 ? 0 : k >= 0.3 ? 1 : 2; }
function computeImportance() {
  const imp = new Map();
  const set = (key, v) => imp.set(key, Math.min(imp.has(key) ? imp.get(key) : 9, v));
  sim.stations.forEach((s, i) => { const P = s.ty.sync ? s.units.reduce((a, u) => a + u.pnom, 0) : s.pnom; set('st' + i, P >= 100 ? 0 : P >= 20 ? 1 : 2); });
  sim.loads.forEach((l, i) => set('ld' + i, l.ppeak >= 150 ? 0 : l.ppeak >= 20 ? 1 : 2));
  ui.ss.forEach((s, i) => { const kv = Math.max(...s.bis.map(b => sim.buses[b].kv)); set('ss' + i, kv >= 220 ? 0 : kv >= 110 ? 1 : 2); });
  ui.ss.forEach((s, i) => { if (s.mld != null) set('ld' + s.mld, imp.get('ss' + i)); if (s.mst != null) set('st' + s.mst, imp.get('ss' + i)); });
  sim.buses.forEach((b, i) => { if (ui.owner[i].k === 'bus') set('bus' + i, b.kv >= 220 ? 0 : b.kv >= 110 ? 1 : 2); });
  // узел, к которому подключён важный потребитель или станция, не менее важен, чем они
  sim.loads.forEach((l, i) => { const ow = ui.owner[l.bi]; if (ow.k !== 'ld') set(okey(ow), imp.get('ld' + i)); });
  sim.stations.forEach((s, i) => { const ow = ui.owner[s.bi]; if (ow.k !== 'st') set(okey(ow), imp.get('st' + i)); });
  ui.imp = imp;
}
function nodeVis(key) { if ((ui.lod || 0) === 0 || !ui.visSet) return true; return ui.visSet.has(key); }
function nodeWeight(key) {
  const k = key.replace(/\d+$/, ''), i = +key.slice(k.length);
  if (k === 'st') { const s = sim.stations[i]; return (s.ty.sync ? s.units.reduce((a, u) => a + u.pnom, 0) : s.pnom) * 1.2; }
  if (k === 'ld') return sim.loads[i].ppeak;
  if (k === 'ss') { const s = ui.ss[i]; let w = Math.max(...s.bis.map(b => sim.buses[b].kv)) * 2; for (const l of sim.loads) if (s.bis.includes(l.bi)) w += l.ppeak * 0.5; return w; }
  return sim.buses[i].kv;
}
function computeVisible() { // разрежение: крупные объекты первыми, соседи ближе minPx на экране скрываются
  const lv = ui.lod || 0; if (lv === 0) { ui.visSet = null; return; }
  const k = ui.k || 1, minPx = lv === 1 ? 62 : 74, cand = [];
  ui.ss.forEach((s, i) => { if (s.mld == null && s.mst == null) cand.push(['ss' + i, s.x, s.y]); });
  sim.stations.forEach((s, i) => cand.push(['st' + i, s.x, s.y]));
  sim.loads.forEach((l, i) => cand.push(['ld' + i, l.x, l.y]));
  sim.buses.forEach((b, i) => { if (ui.owner[i].k === 'bus') cand.push(['bus' + i, b.x, b.y]); });
  const sel = ui.sel ? ui.sel.k + ui.sel.i : null;
  cand.forEach(c => c.push(c[0] === sel ? 1e9 : nodeWeight(c[0]) - (lv === 1 && ui.imp.get(c[0]) === 2 ? 1e6 : 0)));
  cand.sort((a, b) => b[3] - a[3]);
  const placed = [], vis = new Set();
  for (const c of cand) {
    if (c[3] < -1e5) continue;
    if (placed.some(p => Math.hypot((p[1] - c[1]) * k, (p[2] - c[2]) * k) < minPx)) continue;
    placed.push(c); vis.add(c[0]);
  }
  ui.visSet = vis;
}
function compact(k) { return (ui.lod || 0) >= 1 && (k === 'ss' || k === 'st' || k === 'ld'); }
function buildMarkers(layer) {
  ui.mk = {};
  const mk = (k, i, draw) => {
    const g = el('g', { class: 'mk', 'data-k': k, 'data-i': i }, layer);
    const ring = el('circle', { r: 17, class: 'mkring' }, g);
    const ic = el('g', { transform: 'scale(0.78)' }, g); draw(ic);
    const nm = el('text', { class: 'mkname', y: 31, 'text-anchor': 'middle' }, g);
    const vl = el('text', { class: 'mkval', y: 44, 'text-anchor': 'middle' }, g);
    ui.mk[k + i] = { g, ring, nm, vl, cache: {} };
  };
  ui.ss.forEach((s, i) => mk('ss', i, g => drawSSIcon(g)));
  sim.stations.forEach((s, i) => mk('st', i, g => drawGenIcon(g, s.type)));
  sim.loads.forEach((l, i) => mk('ld', i, g => drawLoadIcon(g, l.type)));
  ui.corrLayer = el('g', { class: 'corridors', 'pointer-events': 'none' }, layer.parentNode.insertBefore(el('g', {}), layer));
  ui.callLayer = el('g', { class: 'callouts' }, $('#map'));
}
const show = (e, v) => { if (e) e.style.display = v ? '' : 'none'; };
function applyLOD() {
  if (!ui.imp || !ui.mk) return;
  computeVisible();
  const E = ui.el, S = ui.Sm || ui.S || 1, lv = ui.lod || 0;
  const setNode = (k, arr, objs) => objs.forEach((o, i) => {
    const key = k + i, vis = nodeVis(key) && !(k === 'ss' && (o.mld != null || o.mst != null)), m = ui.mk[key], c = arr[i];
    show(c.g, vis && !compact(k)); show(m.g, vis && compact(k));
    if (vis && compact(k)) m.g.setAttribute('transform', `translate(${o.x},${o.y}) scale(${S})`);
    if (c.link) { const ow = k === 'ld' ? ui.owner[o.bi] : k === 'st' ? ui.owner[o.bi] : null; const lvis = vis && (!ow || nodeVis(okey(ow))); show(c.link, lvis); show(c.linkHit, lvis); }
  });
  setNode('ss', E.ss, ui.ss); setNode('st', E.st, sim.stations); setNode('ld', E.ld, sim.loads);
  sim.buses.forEach((b, i) => { const o = E.bus[i]; if (!o) return; const v = nodeVis('bus' + i); show(o.g, v); show(o.name, v && lv === 0); show(o.u, v); });
  sim.shunts.forEach((sh, i) => show(E.sh[i] && E.sh[i].g, lv === 0));
  sim.branches.forEach((br, i) => {
    const o = E.br[i]; if (!o) return;
    const g = ui.groups.get(i);
    const vis = nodeVis(okey(ui.owner[br.f])) && nodeVis(okey(ui.owner[br.t])) && (lv === 0 || g.idx === 0);
    for (const e of [o.glow, o.hit, o.base, o.base2, o.flow, o.lbl, o.badge]) show(e, vis);
    for (const e of o.bk) show(e, vis && lv === 0);
  });
  drawCorridors();
  updateCallouts();
}
/* коридоры: связи между видимыми объектами через скрытые узлы (упрощённая сеть при отдалении) */
function drawCorridors() {
  const L = ui.corrLayer; if (!L) return; L.innerHTML = '';
  if ((ui.lod || 0) === 0 || !ui.visSet) return;
  // стягивание графа: каждый скрытый узел присоединяется к ближайшему по сети видимому узлу
  const edges = [], adj = new Map(), addE = (a, b, br) => { edges.push([a, b, br]); if (!adj.has(a)) adj.set(a, []); if (!adj.has(b)) adj.set(b, []); adj.get(a).push(b); adj.get(b).push(a); };
  sim.branches.forEach(br => { const a = okey(ui.owner[br.f]), b = okey(ui.owner[br.t]); if (a !== b) addE(a, b, br); });
  sim.loads.forEach((l, i) => { const ow = okey(ui.owner[l.bi]); if (ow !== 'ld' + i) addE('ld' + i, ow, null); });
  sim.stations.forEach((s2, i) => { const ow = okey(ui.owner[s2.bi]); if (ow !== 'st' + i) addE('st' + i, ow, null); });
  const rep = new Map(), q = [];
  for (const v of ui.visSet) { rep.set(v, v); q.push(v); }
  while (q.length) { const v = q.shift(); for (const w of adj.get(v) || []) if (!rep.has(w)) { rep.set(w, rep.get(v)); q.push(w); } }
  const pos = key => { const kk = key.replace(/\d+$/, ''); const o = nodeObj({ k: kk, i: +key.slice(kk.length) }); return [o.x, o.y]; };
  const best = new Map();
  for (const [a, b, br] of edges) {
    const ra = rep.get(a), rb = rep.get(b);
    if (!ra || !rb || ra === rb) continue;
    if (nodeVis(a) && nodeVis(b)) continue; // прямая видимая связь — обычная линия
    const key = [ra, rb].sort().join('|'), kv = br ? br.kv : 10, cl = !br || br.closed;
    const cur = best.get(key);
    if (!cur || kv > cur.kv) best.set(key, { ra, rb, kv, cl: cur ? cur.cl || cl : cl });
  }
  for (const c of best.values()) {
    const [x1, y1] = pos(c.ra), [x2, y2] = pos(c.rb);
    el('line', { x1, y1, x2, y2, stroke: KVC[c.kv] || '#888', 'stroke-width': 2.2, 'stroke-dasharray': c.cl ? '9 6' : '3 6', opacity: 0.5, 'vector-effect': 'non-scaling-stroke', 'stroke-linecap': 'round' }, L);
  }
}
function updateMarkers() {
  if (!ui.mk || (ui.lod || 0) === 0) return;
  const set = (m, key, v, f) => { if (m.cache[key] !== v) { m.cache[key] = v; f(v); } };
  ui.ss.forEach((s, i) => {
    const m = ui.mk['ss' + i]; if (m.g.style.display === 'none') return;
    const bs = s.bis.map(b => sim.buses[b]), live = bs.some(b => b.live);
    let L = 0; for (const j of s.trs) L = Math.max(L, sim.branches[j].closed ? sim.branches[j].load : 0);
    set(m, 'n', s.name, v => m.nm.textContent = v);
    set(m, 'v', live ? Math.max(...bs.map(b => b.kv)) + ' кВ' : 'нет U', v => m.vl.textContent = v);
    set(m, 'c', 'mkring ' + (!live ? 'dead' : L > 1 ? 'crit' : L > 0.9 ? 'warn' : 'ok') + (isSel('ss', i) ? ' sel' : ''), v => m.ring.setAttribute('class', v));
  });
  sim.stations.forEach((s, i) => {
    const m = ui.mk['st' + i]; if (m.g.style.display === 'none') return;
    const P = s.ty.sync ? s.units.reduce((a, u) => a + (u.state === 'on' || u.state === 'stopping' ? u.pm : 0), 0) : (s.state === 'on' ? s.P : 0);
    const trip = s.ty.sync ? s.units.some(u => u.state === 'trip') : s.state === 'trip';
    set(m, 'n', stTitle(s), v => m.nm.textContent = v);
    set(m, 'v', f0(P) + ' МВт', v => m.vl.textContent = v);
    set(m, 'c', 'mkring ' + (trip ? 'crit' : P > 0.5 ? 'ok' : 'dead') + (isSel('st', i) ? ' sel' : ''), v => m.ring.setAttribute('class', v));
  });
  sim.loads.forEach((l, i) => {
    const m = ui.mk['ld' + i]; if (m.g.style.display === 'none') return;
    const live = sim.buses[l.bi].live, sv = live ? l.served : 0;
    set(m, 'n', l.name, v => m.nm.textContent = v);
    set(m, 'v', live ? f0(l.P) + ' МВт' : (l.unfed ? 'не подкл.' : 'нет U'), v => m.vl.textContent = v);
    set(m, 'c', 'mkring ' + (!live ? (l.unfed ? 'dead' : 'crit') : sv < 0.99 ? 'warn' : 'ok') + (isSel('ld', i) ? ' sel' : ''), v => m.ring.setAttribute('class', v));
  });
}
/* сноски: скрытые объекты группируются по ячейкам экрана */
function updateCallouts() {
  const L = ui.callLayer; if (!L) return;
  L.innerHTML = '';
  if ((ui.lod || 0) === 0) return;
  const k = ui.k || 1, cell = 240 / k, S = ui.Sm || ui.S || 1, cl = new Map();
  const add = (key, x, y, kind, mw, bad, name) => {
    if (nodeVis(key)) return;
    const c = Math.floor(x / cell) + ':' + Math.floor(y / cell);
    if (!cl.has(c)) cl.set(c, { n: 0, x: 0, y: 0, ss: 0, ld: 0, st: 0, mw: 0, bad: false, names: [], x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 });
    const g = cl.get(c); g.n++; g.x += x; g.y += y; g[kind]++; g.mw += mw; g.bad = g.bad || bad; g.names.push(name);
    g.x0 = Math.min(g.x0, x); g.y0 = Math.min(g.y0, y); g.x1 = Math.max(g.x1, x); g.y1 = Math.max(g.y1, y);
  };
  ui.ss.forEach((s, i) => s.mld == null && s.mst == null && add('ss' + i, s.x, s.y, 'ss', 0, !s.bis.some(b => sim.buses[b].live), s.name));
  sim.loads.forEach((l, i) => add('ld' + i, l.x, l.y, 'ld', sim.buses[l.bi].live ? l.P : 0, !l.unfed && (!sim.buses[l.bi].live || l.served < 0.99), l.name));
  sim.stations.forEach((s, i) => add('st' + i, s.x, s.y, 'st', 0, s.ty.sync ? s.units.some(u => u.state === 'trip') : s.state === 'trip', stTitle(s)));
  const occ = [];
  for (const key of ui.visSet || []) { const kk = key.replace(/\d+$/, ''), o = nodeObj({ k: kk, i: +key.slice(kk.length) }); occ.push([o.x, o.y, 58]); }
  const free = (x, y) => occ.every(([ox, oy, r]) => Math.hypot((ox - x) * k, (oy - y) * k) >= r);
  for (const g of cl.values()) {
    let cx = g.x / g.n, cy = g.y / g.n;
    const offs = [[0, 0], [0, 48], [0, -48], [90, 0], [-90, 0], [0, 90], [0, -90], [110, 50], [-110, 50], [110, -50], [-110, -50]];
    for (const [dx, dy] of offs) { if (free(cx + dx / k, cy + dy / k)) { cx += dx / k; cy += dy / k; break; } }
    occ.push([cx, cy, 70]);
    const parts = []; if (g.ss) parts.push(g.ss + ' ПС'); if (g.ld) parts.push(g.ld + ' потр.'); if (g.st) parts.push(g.st + ' ст.');
    const t2 = parts.join(' · ') + (g.mw > 0.5 ? ' · ' + f0(g.mw) + ' МВт' : '');
    const w = Math.max(64, 18 + t2.length * 6.2);
    const gg = el('g', { class: 'callout' + (g.bad ? ' bad' : ''), transform: `translate(${cx},${cy}) scale(${S})`, 'data-zx': (g.x0 + g.x1) / 2, 'data-zy': (g.y0 + g.y1) / 2, 'data-zw': Math.max(g.x1 - g.x0, g.y1 - g.y0) }, L);
    el('title', {}, gg).textContent = g.names.join(', ');
    el('rect', { x: -w / 2, y: -15, width: w, height: 30, rx: 15 }, gg);
    const a = el('text', { class: 'c1', y: -1, 'text-anchor': 'middle' }, gg); a.textContent = '+' + g.n;
    const b = el('text', { class: 'c2', y: 10, 'text-anchor': 'middle' }, gg); b.textContent = t2;
  }
}
function zoomToCallout(c) {
  const x = +c.dataset.zx, y = +c.dataset.zy, wspan = +c.dataset.zw, r = mapRect();
  const w = Math.min(r.width / 0.62, Math.max(wspan * 2.2, 400));
  ui.view = { x: x - w / 2, y: y - w * r.height / r.width / 2, w, h: w * r.height / r.width };
  applyView();
}
