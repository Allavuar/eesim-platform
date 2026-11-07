/* =====================================================================
   ИНТЕРФЕЙС ТРЕНАЖЁРА: мнемосхема, панели, тренды, журнал, конструктор
   ===================================================================== */
'use strict';
const STORE_KEY = 'eesim.model.v4';
const KVC = { 500: '#ff6b5e', 220: '#e8c547', 110: '#4cc3e6', 35: '#d8945a', 10: '#b39dfa' };
const DEAD = '#3f4c55';
const NS = 'http://www.w3.org/2000/svg';
const $ = s => document.querySelector(s);
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const f0 = (v, d) => (v == null || !isFinite(v)) ? '—' : v.toFixed(d == null ? 0 : d);

function loadModel() {
  try { const t = localStorage.getItem(STORE_KEY); if (t) { const m = JSON.parse(t); if (m && m.version === 4 && m.buses) return m; } } catch (e) { }
  return defaultModel();
}
function saveModel() { try { localStorage.setItem(STORE_KEY, JSON.stringify(ui.model)); if (ui.booted) localStorage.setItem(STORE_KEY + '.t', String(Date.now())); } catch (e) { } if (typeof cloudPushCur === 'function' && CLOUD.curApplied) cloudPushCur(); }

const ui = {
  lineOpt: { kv: 'auto', wire: 'auto', n: 1 },
  model: loadModel(), speed: 1, paused: false, mode: 'run', sel: null, tool: null, pick: null,
  trendWin: 60, tab: 'trend', logTypes: new Set(['РЗ', 'ПА', 'Диспетчер', 'Режим', 'Нарушение', 'Инструктор']),
  el: {}, lastLog: 0, panelKey: '', drag: null, labels: 'P'
};
let sim;

/* Автоматические названия линий, трансформаторов, шин и БСК — всегда из текущих названий объектов.
   Элемент, переименованный пользователем вручную, получает флаг customName и не меняется */
function refreshAutoNames() {
  const m = ui.model, ss = m.substations || [];
  const busById = new Map(m.buses.map(b => [b.id, b]));
  const ssOf = id => ss.find(x => x.buses.includes(id));
  const nodeOf = id => { const s1 = ssOf(id); if (s1 && s1.pair) { const st = m.stations.find(x => x.id === s1.pair); if (st) return { key: 'ss:' + s1.id, name: st.name, ss: s1 }; } if (s1) return { key: 'ss:' + s1.id, name: s1.name, ss: s1 }; const st = m.stations.find(x => x.bus === id); if (st) return { key: 'st:' + st.id, name: st.name, st }; const ld = m.loads.find(x => x.bus === id); if (ld) return { key: 'ld:' + ld.id, name: ld.name, ld }; const b = busById.get(id); return { key: 'bus:' + id, name: b ? b.name : '?' }; };
  const sh = n => shortName(n || '');
  let changed = 0;
  const setName = (o, n) => { if (o.customName || !n || o.name === n) return; o.name = n; changed++; };
  // шины
  for (const b of m.buses) {
    if (b.customName) continue;
    const s1 = ssOf(b.id); if (s1) { setName(b, s1.name + ' ' + b.kv + ' кВ'); continue; }
    const st = m.stations.find(x => x.bus === b.id); if (st) { setName(b, st.name + ' ' + b.kv + ' кВ'); continue; }
    const ld = m.loads.find(x => x.bus === b.id); if (ld) setName(b, ld.name + ' ' + b.kv + ' кВ');
  }
  // парная ПС потребителя носит его имя
  for (const x of ss) if (x.pair && !x.customName) { const ld = m.loads.find(q => q.id === x.pair), st = m.stations.find(q => q.id === x.pair); if (ld) setName(x, 'ПС ' + sh(ld.name)); else if (st) setName(x, 'ОРУ ' + sh(st.name)); }
  // линии: группы параллельных цепей между одними узлами
  const groups = new Map();
  for (const l of m.lines) { const a = nodeOf(l.from), b = nodeOf(l.to); const k = [a.key, b.key].sort().join('|'); if (!groups.has(k)) groups.set(k, []); groups.get(k).push({ l, a, b }); }
  for (const arr of groups.values()) arr.forEach(({ l, a, b }, i) => {
    const kv = (busById.get(l.from) || {}).kv, cab = l.wire && CFG.wires[l.wire] && CFG.wires[l.wire].cable;
    setName(l, (cab ? 'КЛ-' : 'ВЛ-') + kv + ' ' + sh(a.name) + '–' + sh(b.name) + (arr.length > 1 ? ' Ц' + (i + 1) : ''));
  });
  // трансформаторы
  const tg = new Map();
  for (const t of m.trafos) { const a = nodeOf(t.hv), b = nodeOf(t.lv); const k = a.key + '|' + b.key; if (!tg.has(k)) tg.set(k, []); tg.get(k).push({ t, a, b }); }
  for (const arr of tg.values()) arr.forEach(({ t, a, b }, i) => {
    const hv = (busById.get(t.hv) || {}).kv, lv = (busById.get(t.lv) || {}).kv, pfx = hv >= 220 && lv >= 110 ? 'АТ ' : 'Т ';
    const where = a.key === b.key ? sh(a.name) : sh(a.name) + '–' + sh(b.name);
    setName(t, pfx + where + ' ' + hv + '/' + lv + (arr.length > 1 ? '-' + (i + 1) : ''));
  });
  // БСК и реакторы
  for (const x of m.shunts || []) { const b = busById.get(x.bus); if (b) setName(x, (x.q > 0 ? 'БСК-' : 'ШР-') + b.kv + ' ' + sh(nodeOf(x.bus).name)); }
  return changed;
}
function applyNamesToSim() { // перенос названий в работающую модель без перезапуска
  const byId = arr => new Map((arr || []).map(x => [x.id, x]));
  const L = byId(ui.model.lines), T = byId(ui.model.trafos), B = byId(ui.model.buses), SH = byId(ui.model.shunts), SS = byId(ui.model.substations);
  for (const br of sim.branches) { const o = (br.kind === 'line' ? L : T).get(br.id); if (o) br.name = o.name; }
  for (const b of sim.buses) { const o = B.get(b.id); if (o) b.name = o.name; }
  for (const x of sim.shunts) { const o = SH.get(x.id); if (o) x.name = o.name; }
  for (const sb of sim.subs) { const o = SS.get(sb.id); if (o) sb.name = o.name; }
}
function pairExisting() { // ПС с единственным потребителем и без станций — пара «потребитель — ПС»
  const m = ui.model; let n = 0;
  for (const s of m.substations || []) {
    if (s.pair) continue;
    const lds = m.loads.filter(l => s.buses.includes(l.bus)), sts = m.stations.filter(x => s.buses.includes(x.bus));
    if (lds.length === 1 && !sts.length && !lds[0].pair) { s.pair = lds[0].id; lds[0].pair = s.id; s.customName = true; delete lds[0].feedPts; n++; }
    else if (sts.length === 1 && !lds.length && !sts[0].pair) { s.pair = sts[0].id; sts[0].pair = s.id; s.customName = true; n++; }
  }
  return n;
}
function newSim(opts) {
  const np = pairExisting(), fit = autoFitAll();
  if (refreshAutoNames() || np || fit) saveModel();
  const prev = opts && opts.fresh ? null : (typeof sim !== 'undefined' ? sim : null);
  sim = new Sim(ui.model);
  if (prev && prev.t > 0) { try { sim.adoptState(prev); } catch (e) { console.error(e); } }
  sim.onFx = (k, d) => { if (typeof sfx === 'function') sfx(k, d); waveFromFx(k, d); if (k === 'brClose' || k === 'unitSync' || k === 'vreOn') setTimeout(clearNewFlags, 0); };
  // тренд напряжения: шины ВН подстанций, питающих потребителей
  const tb = [];
  for (const l of sim.loads) { if (l.unfed) continue; const tr = sim.branches.find(b => b.kind === 'trafo' && b.t === l.bi); const bi = tr ? tr.f : l.bi; if (!tb.includes(bi)) tb.push(bi); }
  sim.trendBuses = tb.slice(0, 3);
  if (!sim.trendBuses.length) sim.trendBuses = sim.buses.filter(b => b.kv >= 110).slice(0, 3).map(b => b.i);
  ui.lastLog = 0; $('#logList').innerHTML = '';
  buildMap(); renderSide(true);
}

/* ---------------------------- МНЕМОСХЕМА ---------------------------- */
function el(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
const CARD = { ss: [180, 62], st: [190, 56], ld: [170, 56] };
// Узлы схемы: подстанция (группа шин), станция, потребитель или отдельная шина
function buildNodes() {
  const m = ui.model;
  ui.ss = (m.substations || []).map((s, i) => ({ ...s, i, bis: s.buses.map(id => sim.bIdx.get(id)).filter(x => x != null), trs: [] }));
  const own = new Array(sim.buses.length).fill(null);
  // пара «потребитель — его ПС» — один объект на схеме: карточка потребителя, шины ПС принадлежат ему
  ui.ss.forEach(s => { s.mld = null; if (!s.pair) return; const l = sim.loads.find(q => q.id === s.pair && s.bis.includes(q.bi)); if (l) { s.mld = l.i; l.x = s.x; l.y = s.y; const ml = m.loads.find(q => q.id === l.id); if (ml) { ml.x = s.x; ml.y = s.y; } } });
  ui.ss.forEach(s => { s.mst = null; if (!s.pair || s.mld != null) return; const st = sim.stations.find(q => q.id === s.pair && s.bis.includes(q.bi)); if (st) { s.mst = st.i; st.x = s.x; st.y = s.y; const ms = m.stations.find(q => q.id === st.id); if (ms) { ms.x = s.x; ms.y = s.y; } } });
  ui.ss.forEach(s => s.bis.forEach(b => own[b] = s.mld != null ? { k: 'ld', i: s.mld } : s.mst != null ? { k: 'st', i: s.mst } : { k: 'ss', i: s.i }));
  sim.stations.forEach(s => { if (!own[s.bi]) own[s.bi] = { k: 'st', i: s.i }; });
  sim.loads.forEach(l => { if (!own[l.bi]) own[l.bi] = { k: 'ld', i: l.i }; });
  sim.buses.forEach((b, i) => { if (!own[i]) own[i] = { k: 'bus', i }; });
  ui.owner = own;
  const ssOf = new Map(); ui.ss.forEach(s => s.bis.forEach(b => ssOf.set(b, s)));
  sim.branches.forEach((br, j) => { const a = ssOf.get(br.f); if (a && a === ssOf.get(br.t)) a.trs.push(j); });
}
const okey = o => o.k + o.i;
/* установленная мощность станции и её подпись: название + номинальная мощность в конце */
function stInst(s) { return s.ty.sync ? s.units.reduce((a, u) => a + u.pnom, 0) : (s.pnom || s.n * s.unitP || 0); }
function stPow(s) { const p = stInst(s); return p >= 1000 ? (p / 1000).toFixed(p % 1000 ? 1 : 0).replace('.', ',') + ' ГВт' : (p >= 100 ? p.toFixed(0) : String(+p.toFixed(1)).replace('.', ',')) + ' МВт'; }
function stTitle(s) { return s.name + ' ' + stPow(s); }
function setStName(t, s) { const key = s.name + '|' + stPow(s); if (t.dataset.k === key) return; t.dataset.k = key; t.textContent = s.name + ' '; const sp = document.createElementNS('http://www.w3.org/2000/svg', 'tspan'); sp.setAttribute('class', 'cardpow'); sp.textContent = stPow(s); t.appendChild(sp); t.removeAttribute('textLength'); try { const av = CARD.st[0] - 46, L = t.getComputedTextLength(); if (L > av) { t.setAttribute('textLength', av); t.setAttribute('lengthAdjust', 'spacingAndGlyphs'); } else if (!L) t.dataset.k = ''; } catch (e) { } }
function nodeObj(o) { return o.k === 'ss' ? ui.ss[o.i] : o.k === 'st' ? sim.stations[o.i] : o.k === 'ld' ? sim.loads[o.i] : sim.buses[o.i]; }
// Масштаб отображения: S — размер карточек и подписей (растёт медленнее, чем отдаление), U — мировых единиц на «экранный пиксель» для толщины линий
function zoomK() { const r = mapRect(); return ui.view && r.width ? r.width / ui.view.w : 1; }
function calcScale() { const k = zoomK(); ui.k = k; ui.lod = lodOf(k); ui.S = clamp(Math.pow(1 / k, 0.5), 0.6, 2.2); ui.U = clamp(Math.pow(k, 0.22), 0.8, 1.35) / k; ui.Sm = ui.lod >= 1 ? Math.max(ui.S, 0.9 / k) : ui.S; }
function nodeHalf(o) { const S = ui.S || 1; if (compact(o.k)) return [19 * (ui.Sm || S), 19 * (ui.Sm || S)]; if (o.k === 'bus') { const b = sim.buses[o.i]; return [(b.w || 70) * S / 2, 6 * S]; } const c = CARD[o.k]; return [c[0] * S / 2, c[1] * S / 2]; }
function clipTo(o, cx, cy, dx, dy) {
  const [hw, hh] = nodeHalf(o);
  if (o.k === 'bus') { return [cx + clamp(dx * 0.5, -hw + 8, hw - 8), cy]; }
  if (compact(o.k)) { const L = Math.hypot(dx, dy) || 1; return [cx + dx / L * (hw + 2), cy + dy / L * (hw + 2)]; }
  const ax = Math.abs(dx) || 1e-9, ay = Math.abs(dy) || 1e-9;
  const t = Math.min((hw + 2) / ax, (hh + 2) / ay);
  return [cx + dx * t, cy + dy * t];
}
function segGeom(oa, ob, idx, n, sp) {
  const A = nodeObj(oa), B = nodeObj(ob);
  const dx = B.x - A.x, dy = B.y - A.y, L0 = Math.hypot(dx, dy) || 1;
  const nx = -dy / L0, ny = dx / L0, off = (idx - (n - 1) / 2) * (sp || 9);
  const ax = A.x + nx * off, ay = A.y + ny * off, bx = B.x + nx * off, by = B.y + ny * off;
  const [x1, y1] = clipTo(oa, ax, ay, dx, dy), [x2, y2] = clipTo(ob, bx, by, -dx, -dy);
  const L = Math.hypot(x2 - x1, y2 - y1) || 1;
  return { x1, y1, x2, y2, ux: (x2 - x1) / L, uy: (y2 - y1) / L, L, nx, ny };
}


/* ---- фоновая карта местности (процедурная, приглушённая) ---- */
function vnoise(seed) {
  const hash = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 144665); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const sm = t => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), u = sm(x - xi), v = sm(y - yi);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}
const NZ = [vnoise(11), vnoise(23), vnoise(37), vnoise(51)];
function fbm(x, y, n) { let s = 0, a = 0.5, f = 1; for (let k = 0; k < (n || 4); k++) { s += a * NZ[k](x * f, y * f); f *= 2.03; a *= 0.5; } return s / 0.9375; }
const LON = x => (x - 140) / 403 + 51.15, LAT = y => 43.65 - (y - 300) / 555;
const WSEA = '#0b1620', WLAND = '#191d1c';
const GX = lon => (lon - 51.15) * 403 + 140, GY = lat => (43.65 - lat) * 555 + 300;
function reliefAt(lon, lat, X, Y) { // стилизованный рельеф по реальным формам Мангистау
  let v = fbm(X / 700, Y / 700) * 0.45;
  const kd = ((lon - 51.3) * 0.33 + (lat - 44.6) * 1.0); // хр. Каратау: ось (51.3, 44.6)–(52.8, 44.1)
  const t = clamp(((lon - 51.3) * 1.5 - (lat - 44.6) * 0.5) / 2.5, 0, 1), cx = 51.3 + 1.5 * t, cy = 44.6 - 0.5 * t;
  const dr = Math.hypot((lon - cx) * 0.72, lat - cy); v += 0.28 * Math.exp(-(dr * dr) / 0.012) * (0.5 + fbm(X / 160, Y / 160, 3));
  const pl = 54.6 + 0.35 * Math.sin(lat * 2.1) + 0.25 * (fbm(lat * 3, 1.7, 2) - 0.5); v += 0.42 / (1 + Math.exp(-(lon - pl) / 0.05)); // уступ (чинк) Устюрта
  const dk = Math.hypot((lon - 51.62) * 0.72, lat - 43.43); v -= 0.18 * Math.exp(-(dk * dk) / 0.006); // впадина Карагие
  return v;
}
function terrainImage() {
  const ex = GEO.ext, W = 1400, H = Math.round(W * ex.h / ex.w), sx = ex.w / W, sy = ex.h / H;
  const mk = (blur) => {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.setTransform(1 / sx, 0, 0, 1 / sy, -ex.x / sx, -ex.y / sy);
    if (blur) g.filter = 'blur(' + blur + 'px)';
    g.fillStyle = '#fff'; g.fill(new Path2D(GEO.land), 'evenodd');
    return g.getImageData(0, 0, W, H).data;
  };
  const M = mk(0); let NB; try { NB = mk(14); } catch (e) { NB = M; }
  const h = new Float32Array(W * H);
  for (let j = 0; j < H; j++) { const Y = ex.y + j * sy, lat = LAT(Y); for (let i = 0; i < W; i++) { const k = j * W + i; if (M[k * 4 + 3] > 127) { const X = ex.x + i * sx; h[k] = reliefAt(LON(X), lat, X, Y); } } }
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), img = g.createImageData(W, H), D = img.data;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i, o = k * 4, land = M[o + 3] > 127;
    const kr = i < W - 1 ? k + 1 : k, kd = j < H - 1 ? k + W : k, kl = i > 0 ? k - 1 : k, ku = j > 0 ? k - W : k;
    let r, gg, b;
    if (!land) {
      const near = NB[o + 3] / 255, X = ex.x + i * sx, Y = ex.y + j * sy;
      const rp = NZ[1](X / 50, Y / 16) * 0.6 + NZ[2](X / 300, Y / 300) * 0.4;
      r = 9 + 7 * near + rp * 4; gg = 20 + 13 * near + rp * 6; b = 30 + 15 * near + rp * 8;
    } else {
      const v = h[k], sh = clamp((h[kl] - h[kr] + h[ku] - h[kd]) * 90, -6, 6);
      r = 16 + v * 20 + sh; gg = 20 + v * 18 + sh; b = 21 + v * 11 + sh;
      const band = Math.floor(v * 18);
      if ((band !== Math.floor(h[kr] * 18) && M[kr * 4 + 3] > 127) || (band !== Math.floor(h[kd] * 18) && M[kd * 4 + 3] > 127)) { r += 9; gg += 9; b += 6; }
    }
    { const e = clamp(Math.min(i, W - 1 - i, j, H - 1 - j) / (W * 0.07), 0, 1), f = e * e * (3 - 2 * e), tc = land ? [25, 29, 28] : [11, 22, 32]; r = tc[0] + (r - tc[0]) * f; gg = tc[1] + (gg - tc[1]) * f; b = tc[2] + (b - tc[2]) * f; } // плавный переход к карте мира у краёв
    D[o] = r; D[o + 1] = gg; D[o + 2] = b; D[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return cv.toDataURL('image/jpeg', 0.85);
}
function buildTerrain(layer) {
  const ex = GEO.ext;
  layer.innerHTML = '';
  // весь мир: море, суша и границы (1:50m); регион поверх — детальный рельеф 1:10m
  el('rect', { x: -120000, y: -40000, width: 240000, height: 110000, fill: WSEA }, layer);
  el('path', { d: GEOW.land, fill: WLAND, class: 'wland' }, layer);
  el('path', { d: GEOW.borders, class: 'border wb' }, layer);
  const img = el('image', { x: ex.x, y: ex.y, width: ex.w, height: ex.h, preserveAspectRatio: 'none', opacity: 0.92 }, layer);
  if (ui.terrainUrl) img.setAttribute('href', ui.terrainUrl);
  else if (!ui.terrainBusy) { ui.terrainBusy = true; setTimeout(() => { try { ui.terrainUrl = terrainImage(); document.querySelectorAll('image.terrain').forEach(e => e.setAttribute('href', ui.terrainUrl)); } catch (e) { console.error(e); } }, 30); }
  img.setAttribute('class', 'terrain');
  el('path', { d: GEO.land.replace(/^M[^M]*Z/, ''), class: 'coast', 'fill-rule': 'evenodd' }, layer); // без рамки региона
  el('path', { d: GEO.borders, class: 'border' }, layer);
  const T = (txt, lon, lat, cls, rot) => { const x = GX(lon), y = GY(lat); const t = el('text', { x, y, class: cls, 'text-anchor': 'middle', transform: rot ? `rotate(${rot} ${x} ${y})` : '' }, layer); t.textContent = txt; };
  T('КАСПИЙСКОЕ МОРЕ', 49.9, 43.0, 'terrain-lbl', -12);
  T('зал. Кара-Богаз-Гол', 53.6, 41.35, 'terrain-lbl sm');
  T('хр. Каратау', 52.1, 44.52, 'terrain-lbl land', -16);
  T('впадина Карагие', 51.62, 43.3, 'terrain-lbl land sm');
  T('плато Устюрт', 56.1, 43.6, 'terrain-lbl land');
  T('п-ов Бузачи', 51.9, 45.15, 'terrain-lbl land sm');
  T('п-ов Мангышлак', 52.6, 43.95, 'terrain-lbl land sm');
  T('КАЗАХСТАН', 54.2, 46.6, 'terrain-lbl ctry');
  T('ТУРКМЕНИСТАН', 56.0, 39.6, 'terrain-lbl ctry');
  T('УЗБЕКИСТАН', 57.8, 43.0, 'terrain-lbl ctry');
  T('РОССИЯ', 46.4, 47.3, 'terrain-lbl ctry');
  // подписи мира — видны при сильном отдалении
  const WL = [['РОССИЯ', 95, 62], ['КАЗАХСТАН', 67, 48.5], ['КИТАЙ', 103, 35], ['МОНГОЛИЯ', 103, 46.5], ['ИНДИЯ', 79, 22], ['ИРАН', 54, 32.5], ['ТУРЦИЯ', 35, 39], ['ЕВРОПА', 15, 50], ['АФРИКА', 20, 5], ['АРАВИЯ', 45, 23],
    ['США', -98, 39], ['КАНАДА', -100, 58], ['БРАЗИЛИЯ', -52, -10], ['ЮЖНАЯ АМЕРИКА', -62, -25], ['АВСТРАЛИЯ', 134, -25], ['ЯПОНИЯ', 138, 37], ['ИНДОНЕЗИЯ', 117, -2], ['ГРЕНЛАНДИЯ', -41, 73],
    ['ТИХИЙ ОКЕАН', -150, 10, 1], ['ТИХИЙ ОКЕАН', 165, 25, 1], ['АТЛАНТИЧЕСКИЙ ОКЕАН', -38, 25, 1], ['ИНДИЙСКИЙ ОКЕАН', 78, -20, 1], ['СЕВ. ЛЕДОВИТЫЙ ОКЕАН', 60, 80, 1]];
  for (const [n, lon, lat, sea] of WL) { const t = el('text', { x: GX(lon), y: GY(lat), class: 'wlbl' + (sea ? ' sea' : ''), 'text-anchor': 'middle' }, layer); t.textContent = n; }
}

const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const unit = (a, b) => { const L = dist(a, b) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
const polyD = P => 'M' + P.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L');
function offsetPoly(P, off) {
  if (!off) return P.map(p => p.slice());
  const n = P.length, R = [];
  for (let k = 0; k < n; k++) {
    const a = k > 0 ? unit(P[k - 1], P[k]) : null, b = k < n - 1 ? unit(P[k], P[k + 1]) : null;
    let nx, ny, sc = 1;
    if (a && b) { nx = -(a[1] + b[1]); ny = a[0] + b[0]; const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L; const c = nx * -a[1] + ny * a[0]; sc = 1 / Math.max(0.35, c); }
    else { const u = a || b; nx = -u[1]; ny = u[0]; }
    R.push([P[k][0] + nx * off * sc, P[k][1] + ny * off * sc]);
  }
  return R;
}
function brPoints(i) {
  const br = sim.branches[i], g = ui.groups.get(i), oa = ui.owner[br.f], ob = ui.owner[br.t];
  const A = nodeObj(oa), B = nodeObj(ob);
  let P = [[A.x, A.y], ...(br.pts || []), [B.x, B.y]];
  // одинаковое направление сдвига для всех цепей группы
  const rev = okey(oa) > okey(ob);
  if (rev) P.reverse();
  P = offsetPoly(P, (ui.lod || 0) >= 1 ? 0 : (g.idx - (g.n - 1) / 2) * 8 * (ui.S || 1));
  if (rev) P.reverse();
  const n = P.length - 1;
  P[0] = clipTo(oa, P[0][0], P[0][1], P[1][0] - P[0][0], P[1][1] - P[0][1]);
  P[n] = clipTo(ob, P[n][0], P[n][1], P[n - 1][0] - P[n][0], P[n - 1][1] - P[n][1]);
  return P;
}
function splitHalf(P) {
  let L = 0; for (let k = 1; k < P.length; k++) L += dist(P[k - 1], P[k]);
  let acc = 0;
  for (let k = 1; k < P.length; k++) {
    const d = dist(P[k - 1], P[k]);
    if (acc + d >= L / 2 || k === P.length - 1) {
      const t = d ? (L / 2 - acc) / d : 0, m = [P[k - 1][0] + (P[k][0] - P[k - 1][0]) * t, P[k - 1][1] + (P[k][1] - P[k - 1][1]) * t];
      return { mid: m, dir: unit(P[k - 1], P[k]), second: [m, ...P.slice(k)] };
    }
    acc += d;
  }
  return { mid: P[0], dir: [1, 0], second: P };
}
/* --- редактирование трассы выбранной линии (конструктор) --- */
function groupLines(i) { // все цепи между теми же узлами (меняются вместе)
  const g = ui.groups.get(i); if (!g) return [i];
  const br = sim.branches[i], ka = [okey(ui.owner[br.f]), okey(ui.owner[br.t])].sort().join('|');
  return sim.branches.map((b, j) => j).filter(j => sim.branches[j].kind === 'line' && ui.groups.has(j) && [okey(ui.owner[sim.branches[j].f]), okey(ui.owner[sim.branches[j].t])].sort().join('|') === ka);
}
function setRoute(i, pts) {
  const base = sim.branches[i];
  for (const j of groupLines(i)) {
    const br = sim.branches[j], same = br.f === base.f;
    const p = pts && pts.length ? (same ? pts : pts.slice().reverse()).map(q => q.slice()) : null;
    br.pts = p;
    const ml = ui.model.lines.find(l => l.id === br.id); if (ml) { if (p) ml.pts = p.map(q => q.slice()); else delete ml.pts; }
  }
}
function drawEditHandles() {
  const L = ui.el.layers && ui.el.layers.gEdit; if (!L) return;
  L.innerHTML = '';
  if (ui.mode !== 'build' || !ui.sel || ui.sel.k !== 'br') return;
  const br = sim.branches[ui.sel.i]; if (!br || br.kind !== 'line' || !ui.groups.has(ui.sel.i)) return;
  const A = nodeObj(ui.owner[br.f]), B = nodeObj(ui.owner[br.t]);
  const P = [[A.x, A.y], ...(br.pts || []), [B.x, B.y]];
  for (let k = 0; k < P.length - 1; k++) {
    const m = [(P[k][0] + P[k + 1][0]) / 2, (P[k][1] + P[k + 1][1]) / 2];
    const g = el('g', { class: 'vmid', 'data-mid': k, transform: `translate(${m[0]},${m[1]}) scale(${ui.S || 1})` }, L);
    el('circle', { r: 11, fill: 'transparent' }, g); el('circle', { r: 6.5 }, g); el('path', { d: 'M-3.5 0H3.5M0 -3.5V3.5' }, g);
  }
  (br.pts || []).forEach((p, k) => { const g = el('g', { class: 'vtx', 'data-vtx': k, transform: `translate(${p[0]},${p[1]}) scale(${ui.S || 1})` }, L); el('circle', { r: 14, fill: 'transparent' }, g); el('circle', { r: 7 }, g); });
}
function drawPreview() {
  const L = ui.el.layers && ui.el.layers.gPrev; if (!L) return;
  L.innerHTML = '';
  if (!ui.pick || !ui.pick.pts || ui.mode !== 'build') return;
  const o = ui.pick.ld != null ? sim.loads[ui.pick.ld] : (nodeObj(ui.owner[sim.bIdx.get(ui.pick.bl[0])]) || {});
  const P = [[o.x, o.y], ...ui.pick.pts]; if (ui.hover) P.push(ui.hover);
  el('path', { d: polyD(P), class: 'preview' }, L);
  ui.pick.pts.forEach(p => el('circle', { cx: p[0], cy: p[1], r: 5, class: 'prevpt' }, L));
}
function buildMap() {
  buildNodes();
  const svg = $('#map');
  svg.innerHTML = '';
  const E = ui.el = { br: [], bus: [], st: [], ld: [], sh: [], ss: [], links: [] };
  const defs = el('defs', {}, svg);
  const pat = el('pattern', { id: 'grid', width: 40, height: 40, patternUnits: 'userSpaceOnUse' }, defs);
  el('path', { d: 'M40 0H0V40', fill: 'none', stroke: 'var(--grid)', 'stroke-width': 1 }, pat);
  const wg = el('radialGradient', { id: 'waveG' }, defs); // кольцо волны: прозрачный центр, красный фронт, мягкий край
  for (const [o, c, a] of [[0, '#ff3b30', 0.10], [0.5, '#ff3b30', 0.05], [0.78, '#ff4a3d', 0.55], [0.9, '#ff6a55', 0.28], [1, '#ff6a55', 0]]) el('stop', { offset: o, 'stop-color': c, 'stop-opacity': a }, wg);
  // подложка — в отдельном SVG под схемой
  const bg = $('#mapBg'); bg.innerHTML = '';
  const bdefs = el('defs', {}, bg), bpat = el('pattern', { id: 'gridBg', width: 40, height: 40, patternUnits: 'userSpaceOnUse' }, bdefs);
  el('path', { d: 'M40 0H0V40', fill: 'none', stroke: 'var(--grid)', 'stroke-width': 1 }, bpat);
  const gTer = el('g', { 'pointer-events': 'none' }, bg);
  el('rect', { x: -5000, y: -5000, width: 12000, height: 12000, fill: 'url(#gridBg)' }, bg);
  el('rect', { x: -5000, y: -5000, width: 12000, height: 12000, fill: 'transparent', 'data-bg': 1 }, svg); // пустое место для перемещения карты
  const gLink = el('g', {}, svg), gGlow = el('g', {}, svg), gBr = el('g', {}, svg), gFlow = el('g', { 'pointer-events': 'none' }, svg),
    gBrk = el('g', {}, svg), gBus = el('g', {}, svg), gObj = el('g', {}, svg), gLbl = el('g', { 'pointer-events': 'none' }, svg),
    gPrev = el('g', { 'pointer-events': 'none' }, svg), gEdit = el('g', {}, svg);
  ui.el.layers = { gPrev, gEdit };
  ui.el.gWave = el('g', { 'pointer-events': 'none', class: 'waves' }, svg); svg.insertBefore(ui.el.gWave, gLink); WAVE.list = [];
  // группы параллельных цепей по паре узлов
  const groups = new Map();
  ui.groups = new Map();
  sim.branches.forEach((br, i) => {
    const a = ui.owner[br.f], b = ui.owner[br.t];
    if (okey(a) === okey(b)) return;
    const k = [okey(a), okey(b)].sort().join('|');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(i);
  });
  for (const [, arr] of groups) arr.forEach((i, idx) => ui.groups.set(i, { idx, n: arr.length }));
  sim.branches.forEach((br, i) => {
    if (!ui.groups.has(i)) { E.br.push(null); return; }
    const o = { i };
    const w = br.kv >= 500 ? 3.6 : br.kv >= 220 ? 3 : br.kv >= 110 ? 2.4 : 2;
    o.glow = el('path', { 'stroke-width': 11, fill: 'none', 'stroke-linecap': 'round', opacity: 0 }, gGlow);
    o.hit = el('path', { 'stroke-width': 18, fill: 'none', stroke: 'transparent', class: 'hit', 'data-k': 'br', 'data-i': i }, gBr);
    o.base = el('path', { 'stroke-width': w, fill: 'none', 'pointer-events': 'none' }, gBr);
    if (br.kind === 'trafo') o.base2 = el('path', { 'stroke-width': w, fill: 'none', 'pointer-events': 'none' }, gBr);
    o.flow = el('path', { 'stroke-width': br.kv >= 220 ? 1.5 : 1.2, fill: 'none', stroke: 'var(--flow)', pathLength: 100, 'stroke-dasharray': '9 400', 'stroke-dashoffset': 400, 'stroke-linecap': 'round' }, gFlow);
    o.bk = [0, 1].map(() => el('rect', { width: 10, height: 10, rx: 1.5, class: 'brk', 'data-k': 'br', 'data-i': i }, gBrk));
    o.lbl = el('text', { class: 'flowlbl', 'text-anchor': 'middle' }, gLbl);
    o.badge = el('g', { opacity: 0 }, gLbl);
    o.badgeR = el('rect', { rx: 3, height: 15, width: 38 }, o.badge);
    o.badgeT = el('text', { class: 'badge', 'text-anchor': 'middle', y: 11, x: 19 }, o.badge);
    o.rep = el('g', { opacity: 0, class: 'repg' }, gLbl); el('circle', { r: 9, class: 'repbg' }, o.rep); el('circle', { r: 6, class: 'cspin rep' }, o.rep); el('path', { d: 'M-2.5 -2.5L2.5 2.5M2.5 -2.5L-2.5 2.5', class: 'repx' }, o.rep);
    o.off = 0; o.cache = {};
    E.br.push(o);
  });
  sim.buses.forEach((b, i) => {
    if (ui.owner[i].k !== 'bus') { E.bus.push(null); return; }
    const o = { cache: {} };
    o.g = el('g', { class: 'bus', 'data-k': 'bus', 'data-i': i }, gBus);
    o.bar = el('rect', { height: 7, rx: 1.5 }, o.g);
    o.hit = el('rect', { height: 26, fill: 'transparent' }, o.g);
    o.name = el('text', { class: 'busname', 'text-anchor': 'middle' }, gLbl);
    o.u = el('text', { class: 'busu', 'text-anchor': 'middle' }, gLbl);
    E.bus.push(o);
  });
  ui.ss.forEach((s, i) => {
    const o = { cache: {} }, [w, h] = CARD.ss;
    o.g = el('g', { class: 'card ss', 'data-k': 'ss', 'data-i': i }, gObj);
    o.box = el('rect', { width: w, height: h, rx: 6, x: -w / 2, y: -h / 2 }, o.g);
    o.icon = el('g', { transform: `translate(${-w / 2 + 20},${-4})` }, o.g);
    drawSSIcon(o.icon);
    o.t1 = el('text', { class: 'cardname', x: -w / 2 + 38, y: -h / 2 + 17 }, o.g);
    o.t3 = el('text', { class: 'cardsub', x: w / 2 - 8, y: h / 2 - 7, 'text-anchor': 'end' }, o.g);
    o.cu = mkCell(o.g, -w / 2 + 38, -h / 2 + 23, w - 46, 16, 'U');
    o.cl = mkCell(o.g, -w / 2 + 38, h / 2 - 19, 56, 15, 'Т');
    o.t1.textContent = s.name;
    const kvs = [...new Set(s.bis.map(b => sim.buses[b].kv))].sort((a, b) => b - a);
    o.t3.textContent = kvs.join('/') + ' кВ';
    E.ss.push(o);
  });
  sim.shunts.forEach((sh, i) => {
    if (ui.owner[sh.bi].k !== 'bus') { E.sh.push(null); return; }
    const o = {};
    o.g = el('g', { class: 'shunt', 'data-k': 'sh', 'data-i': i }, gObj);
    o.ln = el('line', { 'stroke-width': 1.5 }, o.g);
    o.sym = el('path', { fill: 'none', 'stroke-width': 1.8 }, o.g);
    o.hit = el('rect', { width: 22, height: 30, fill: 'transparent' }, o.g);
    E.sh.push(o);
  });
  sim.stations.forEach((s, i) => {
    const o = { cache: {} }, [w, h] = CARD.st;
    if (okey(ui.owner[s.bi]) !== 'st' + i) o.link = el('path', { fill: 'none', class: 'lnk' }, gLink);
    o.g = el('g', { class: 'card', 'data-k': 'st', 'data-i': i }, gObj);
    o.box = el('rect', { width: w, height: h, rx: 6, x: -w / 2, y: -h / 2 }, o.g);
    o.icon = el('g', { transform: `translate(${-w / 2 + 20},${-4})` }, o.g);
    drawGenIcon(o.icon, s.type);
    o.t1 = el('text', { class: 'cardname', x: -w / 2 + 38, y: -h / 2 + 17 }, o.g);
    o.t2 = el('text', { class: 'cardval gen', x: -w / 2 + 38, y: -h / 2 + 33 }, o.g);
    o.t3 = el('text', { class: 'cardsub', x: w / 2 - 8, y: -h / 2 + 33, 'text-anchor': 'end' }, o.g);
    o.cl = mkCell(o.g, -w / 2 + 38, h / 2 - 19, 76, 15, 'Г', true);
    o.bars = o.cl.segs;
    o.cu = mkCell(o.g, -w / 2 + 38 + 80, h / 2 - 19, w - 38 - 80 - 6, 15, 'U');
    o.spin = el('circle', { class: 'cspin', r: 6, cx: w / 2 - 12, cy: -h / 2 + 12 }, o.g);
    E.st.push(o);
  });
  sim.loads.forEach((l, i) => {
    const o = { cache: {} }, [w, h] = CARD.ld;
    if (okey(ui.owner[l.bi]) !== 'ld' + i) { o.link = el('path', { fill: 'none', class: 'lnk' }, gLink); o.linkHit = el('path', { fill: 'none', stroke: 'transparent', class: 'hit', 'data-k': 'ldl', 'data-i': i }, gLink); }
    o.g = el('g', { class: 'card', 'data-k': 'ld', 'data-i': i }, gObj);
    o.box = el('rect', { width: w, height: h, rx: 6, x: -w / 2, y: -h / 2 }, o.g);
    o.icon = el('g', { transform: `translate(${-w / 2 + 20},${-3})` }, o.g);
    drawLoadIcon(o.icon, l.type);
    o.t1 = el('text', { class: 'cardname', x: -w / 2 + 38, y: -h / 2 + 17 }, o.g);
    o.t2 = el('text', { class: 'cardval cons', x: -w / 2 + 38, y: -h / 2 + 33 }, o.g);
    const ms = ui.ss.find(q => q.mld === i);
    if (ms) { // встроенная ПС: классы напряжения под значком потребителя
      const kvs = [...new Set(ms.bis.map(b => sim.buses[b].kv))].sort((a, b) => b - a);
      el('text', { class: 'icontag', y: 25, 'text-anchor': 'middle' }, o.icon).textContent = kvs.join('/');
    }
    o.cl = mkCell(o.g, -w / 2 + 38, h / 2 - 19, 52, 15, 'П');
    o.cu = mkCell(o.g, -w / 2 + 38 + 55, h / 2 - 19, w - 38 - 55 - 6, 15, 'U');
    E.ld.push(o);
  });
  ui.el.gFx = el('g', { 'pointer-events': 'none', class: 'fxl' }, svg); // анимации постройки и сноса
  computeImportance();
  buildMarkers(gObj);
  calcScale();
  layoutMap();
  try { buildTerrain(gTer); } catch (e) { console.error(e); }
  if (!ui.view) { fitView(); calcScale(); layoutMap(); }
  applyView();
  updateMap(true);
}
function drawSSIcon(g) {
  el('rect', { x: -12, y: -12, width: 24, height: 24, rx: 3, fill: 'none', stroke: 'var(--fg)', 'stroke-width': 1.6 }, g);
  // условное обозначение двухобмоточного трансформатора (ГОСТ 2.723): две пересекающиеся окружности
  el('circle', { cx: 0, cy: -3.6, r: 5.6, fill: 'none', stroke: 'var(--warn)', 'stroke-width': 1.7 }, g);
  el('circle', { cx: 0, cy: 3.6, r: 5.6, fill: 'none', stroke: 'var(--warn)', 'stroke-width': 1.7 }, g);
  el('text', { class: 'icontag', y: 25, 'text-anchor': 'middle' }, g).textContent = 'ПС';
}
function drawGenIcon(g, type) {
  el('circle', { r: 13, fill: 'none', stroke: 'var(--fg)', 'stroke-width': 1.6 }, g);
  if (type === 'WIND') {
    for (let k = 0; k < 3; k++) el('path', { d: 'M0 0 L0 -10', stroke: 'var(--fg)', 'stroke-width': 2, 'stroke-linecap': 'round', transform: `rotate(${k * 120})` }, g);
    el('circle', { r: 2, fill: 'var(--fg)' }, g);
  } else if (type === 'PV') {
    el('rect', { x: -8, y: -6, width: 16, height: 11, fill: 'none', stroke: 'var(--fg)', 'stroke-width': 1.4 }, g);
    el('path', { d: 'M-8 -0.5H8M0 -6V5', stroke: 'var(--fg)', 'stroke-width': 1 }, g);
  } else if (type === 'TPP') {
    el('path', { d: 'M-7 7V-1H-2V7M2 7V-6H6V7M-9 7H9', fill: 'none', stroke: 'var(--fg)', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }, g);
    el('path', { d: 'M4 -8c2 -2 -1 -3 1 -5', fill: 'none', stroke: 'var(--muted)', 'stroke-width': 1.2, 'stroke-linecap': 'round' }, g);
  } else if (type === 'HPP') { // плотина и вода
    el('path', { d: 'M-8 -6L-3 -6L1 7L-8 7Z', fill: 'none', stroke: 'var(--fg)', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }, g);
    el('path', { d: 'M2 1c2 -1.5 3 1.5 5 0M2 5c2 -1.5 3 1.5 5 0', fill: 'none', stroke: 'var(--accent)', 'stroke-width': 1.3, 'stroke-linecap': 'round' }, g);
  } else el('path', { d: 'M-7 0 C-4.5 -6 -2 -6 0 0 S4.5 6 7 0', fill: 'none', stroke: 'var(--fg)', 'stroke-width': 1.8 }, g);
  const tag = { NPP: 'АЭС', TPP: 'ТЭС', HPP: 'ГЭС', GTU: 'ГТЭС', GPP: 'ГПЭС', DG: 'ДГУ', WIND: 'ВЭС', PV: 'СЭС' }[type];
  el('text', { class: 'icontag', y: 25, 'text-anchor': 'middle' }, g).textContent = tag;
}
function drawLoadIcon(g, type) {
  const st = { fill: 'none', stroke: 'var(--fg)', 'stroke-width': 1.5, 'stroke-linejoin': 'round' };
  if (type === 'city') el('path', { d: 'M-12 10V-2H-6V-9H1V10M1 10V-4H7V-12H12V10Z', ...st }, g);
  else if (type === 'plant') el('path', { d: 'M-12 10V-2L-6 -6V-2L0 -6V-2L6 -6V-12H10V10Z', ...st }, g);
  else el('path', { d: 'M-10 10V0L0 -9L10 0V10H-10Z M-3 10V4H3V10', ...st }, g);
}
function linkPts(fromRef, toRef, mid) {
  const A = nodeObj(fromRef), B = nodeObj(toRef);
  const P = [[A.x, A.y], ...(mid || []), [B.x, B.y]], n = P.length - 1;
  P[0] = clipTo(fromRef, P[0][0], P[0][1], P[1][0] - P[0][0], P[1][1] - P[0][1]);
  P[n] = clipTo(toRef, P[n][0], P[n][1], P[n - 1][0] - P[n][0], P[n - 1][1] - P[n][1]);
  return P;
}
function layoutMap() {
  const E = ui.el;
  sim.branches.forEach((br, i) => {
    const o = E.br[i]; if (!o) return;
    const g = ui.groups.get(i), P = brPoints(i);
    o.P = P;
    const d = polyD(P);
    for (const p of [o.glow, o.hit, o.base, o.flow]) p.setAttribute('d', d);
    const half = splitHalf(P);
    if (o.base2) o.base2.setAttribute('d', polyD(half.second));
    const n0 = P.length - 1, S = ui.S || 1, U = ui.U || 1, bs = 10 * S;
    const u0 = unit(P[0], P[1]), u1 = unit(P[n0], P[n0 - 1]);
    const t0 = Math.min(14 * S, dist(P[0], P[1]) * 0.3), t1 = Math.min(14 * S, dist(P[n0], P[n0 - 1]) * 0.3);
    for (const r of o.bk) { r.setAttribute('width', bs); r.setAttribute('height', bs); }
    o.bk[0].setAttribute('x', P[0][0] + u0[0] * t0 - bs / 2); o.bk[0].setAttribute('y', P[0][1] + u0[1] * t0 - bs / 2);
    o.bk[1].setAttribute('x', P[n0][0] + u1[0] * t1 - bs / 2); o.bk[1].setAttribute('y', P[n0][1] + u1[1] * t1 - bs / 2);
    const lw = (br.kv >= 500 ? 4 : br.kv >= 220 ? 3.3 : br.kv >= 110 ? 2.7 : 2.2) * U;
    o.base.setAttribute('stroke-width', lw); if (o.base2) o.base2.setAttribute('stroke-width', lw);
    o.glow.setAttribute('stroke-width', lw + 9 * U);
    o.flow.setAttribute('stroke-width', lw * 0.9);
    o.U = U;
    const [mx, my] = half.mid, [ux, uy] = half.dir, nx = -uy, ny = ux;
    const n = g.n, side = Math.abs(uy) > 0.7 ? 1 : -1, sh = (12 + (n - 1) * 4.5) * S;
    o.lbl.setAttribute('x', mx + nx * sh * side * (n > 1 ? -1 : 1) + (Math.abs(uy) > 0.7 ? 8 * S * Math.sign(nx * side || 1) : 0));
    o.lbl.setAttribute('y', my + ny * sh * side * (n > 1 ? -1 : 1) + 4 * S);
    o.badge.setAttribute('transform', `translate(${(mx - 19 * S - nx * sh * side).toFixed(1)},${(my - 7 * S - ny * sh * side).toFixed(1)}) scale(${S})`);
    o.rep.setAttribute('transform', `translate(${mx.toFixed(1)},${my.toFixed(1)}) scale(${S})`);
  });
  drawEditHandles();
  applyLOD();
  sim.buses.forEach((b, i) => {
    const o = E.bus[i]; if (!o) return;
    const w = b.w || 70, S = ui.S || 1;
    o.g.setAttribute('transform', `translate(${b.x},${b.y}) scale(${S}) translate(${-b.x},${-b.y})`);
    o.bar.setAttribute('x', b.x - w / 2); o.bar.setAttribute('y', b.y - 3.5); o.bar.setAttribute('width', w);
    o.hit.setAttribute('x', b.x - w / 2 - 4); o.hit.setAttribute('y', b.y - 13); o.hit.setAttribute('width', w + 8);
    o.name.setAttribute('x', b.x); o.name.setAttribute('y', b.y - 10 * S);
    o.u.setAttribute('x', b.x); o.u.setAttribute('y', b.y + 19 * S);
    o.name.textContent = b.name;
  });
  const cnt = {};
  sim.shunts.forEach((sh, i) => {
    const o = E.sh[i]; if (!o) return;
    const b = sim.buses[sh.bi], k = cnt[sh.bi] = (cnt[sh.bi] || 0) + 1, S = ui.S || 1;
    const x = b.x + ((b.w || 70) / 2 - 6 - (k - 1) * 14) * S, y = b.y;
    o.g.setAttribute('transform', `translate(${x},${y}) scale(${S}) translate(${-x},${-y})`);
    o.ln.setAttribute('x1', x); o.ln.setAttribute('y1', y + 3); o.ln.setAttribute('x2', x); o.ln.setAttribute('y2', y + 26);
    o.sym.setAttribute('d', sh.q > 0 ? `M${x - 6} ${y + 26}H${x + 6}M${x - 6} ${y + 30}H${x + 6}` : `M${x - 4} ${y + 22}a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M${x} ${y + 26}V${y + 30}`);
    o.hit.setAttribute('x', x - 11); o.hit.setAttribute('y', y + 4);
  });
  const S = ui.S || 1, U = ui.U || 1;
  ui.ss.forEach((s, i) => { E.ss[i].g.setAttribute('transform', `translate(${s.x},${s.y}) scale(${S})`); E.ss[i].t1.textContent = s.name; });
  sim.stations.forEach((s, i) => {
    const o = E.st[i];
    o.g.setAttribute('transform', `translate(${s.x},${s.y}) scale(${S})`);
    setStName(o.t1, s);
    if (o.link) { o.link.setAttribute('d', polyD(linkPts({ k: 'st', i }, ui.owner[s.bi]))); o.link.setAttribute('stroke-width', 2.6 * U); }
  });
  sim.loads.forEach((l, i) => {
    const o = E.ld[i];
    o.g.setAttribute('transform', `translate(${l.x},${l.y}) scale(${S})`);
    o.t1.textContent = l.name;
    if (o.link) { const d = polyD(linkPts({ k: 'ld', i }, ui.owner[l.bi], l.feedPts)); o.link.setAttribute('d', d); o.linkHit.setAttribute('d', d); o.link.setAttribute('stroke-width', 2.6 * U); }
  });
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  const acc = (x, y, w, h) => { x0 = Math.min(x0, x - w); y0 = Math.min(y0, y - h); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h); };
  sim.buses.forEach((b, i) => { if (E.bus[i]) acc(b.x, b.y, (b.w || 70) / 2 + 30, 30); });
  ui.ss.forEach(s => acc(s.x, s.y, 92, 34));
  sim.stations.forEach(s => acc(s.x, s.y, 84, 32));
  sim.loads.forEach(l => acc(l.x, l.y, 80, 32));
  ui.fitBox = x0 < 1e9 ? { x: x0 - 30, y: y0 - 50, w: x1 - x0 + 60, h: y1 - y0 + 80 } : { x: 0, y: 0, w: 1200, h: 700 };
}

/* ---- масштаб и перемещение (пальцы, колесо, кнопки) ---- */
function mapRect() { return $('#map').getBoundingClientRect(); }
function fitView() {
  const r = mapRect(), f = ui.fitBox, ar = (r.height || 1) / (r.width || 1);
  let w = f.w, h = f.h;
  if (h / w > ar) w = h / ar; else h = w * ar;
  ui.view = { x: f.x + (f.w - w) / 2, y: f.y + (f.h - h) / 2, w, h };
}
function applyView() {
  const r = mapRect(), v = ui.view;
  if (r.width > 0) v.h = v.w * r.height / r.width;
  const vb = `${v.x.toFixed(1)} ${v.y.toFixed(1)} ${v.w.toFixed(1)} ${v.h.toFixed(1)}`;
  const oS = ui.S, oU = ui.U, oL = ui.lod; calcScale();
  for (const svg of [$('#map'), $('#mapBg')]) {
    if (!svg) continue;
    svg.setAttribute('viewBox', vb);
    svg.style.setProperty('--s', ui.S.toFixed(3));
    svg.classList.toggle('far', ui.lod >= 1);
    svg.classList.toggle('vfar', ui.lod >= 2);
    svg.classList.toggle('world', ui.k < 0.06); svg.style.setProperty('--sw', (1 / ui.k).toFixed(2));
  }
  if (!oS || oL !== ui.lod || Math.abs(ui.S / oS - 1) > 0.015 || Math.abs(ui.U / oU - 1) > 0.015) {
    if (ui.relayoutPending) return;
    ui.relayoutPending = true;
    requestAnimationFrame(() => { ui.relayoutPending = false; if (ui.el && ui.el.br) { layoutMap(); drawPreview(); } });
  }
}
function toSvg(cx, cy) { const r = mapRect(), v = ui.view; return [v.x + (cx - r.left) * v.w / r.width, v.y + (cy - r.top) * v.h / r.height]; }
function zoomAt(cx, cy, k) {
  const v = ui.view, [px, py] = toSvg(cx, cy);
  const w = clamp(v.w * k, 250, 200000), kk = w / v.w;
  v.x = px - (px - v.x) * kk; v.y = py - (py - v.y) * kk; v.w = w; v.h *= kk;
  applyView();
}
function setA(o, key, el, attr, v) { if (o.cache[key] !== v) { o.cache[key] = v; el.setAttribute(attr, v); } }
function setT(o, key, el, v) { if (o.cache[key] !== v) { o.cache[key] = v; el.textContent = v; } }
const isSel = (k, i) => ui.sel && ui.sel.k === k && ui.sel.i === i;

function updateMap() {
  const E = ui.el, blink = Math.floor(performance.now() / 400) % 2 === 0;
  sim.branches.forEach((br, i) => {
    const o = E.br[i]; if (!o) return;
    const live = br.closed && sim.buses[br.f].live;
    const fLive = sim.buses[br.f].live, tLive = sim.buses[br.t].live;
    const col = live || ((fLive || tLive) && !br.closed) ? KVC[br.kv] || '#999' : DEAD;
    setA(o, 'col', o.base, 'stroke', col);
    if (o.base2) setA(o, 'col2', o.base2, 'stroke', live || ((fLive || tLive) && !br.closed) ? KVC[br.kvLv] : DEAD);
    for (const p of [o.base, o.base2]) if (p) { p.setAttribute('stroke-opacity', br.closed ? 1 : 0.35); p.setAttribute('stroke-dasharray', br.closed ? 'none' : '6 6'); }
    for (let e = 0; e < 2; e++) { const w = br.sw[e]; setA(o, 'bk' + e, o.bk[e], 'class', 'brk ' + (w.b ? 'on' : 'off') + ((!w.b && br.fault) ? ' flt' : '') + ((!w.sb || !w.sl) ? ' ds' : '') + (w.gn ? ' gn' : '')); }
    const L = live ? br.load : 0;
    if (L > 1) { setA(o, 'col', o.base, 'stroke', blink ? 'var(--crit)' : col); if (o.base2) setA(o, 'col2', o.base2, 'stroke', blink ? 'var(--crit)' : KVC[br.kvLv]); }
    setA(o, 'gl', o.glow, 'opacity', L > 1.0 ? (blink ? 0.75 : 0.25) : L > 0.7 ? 0.35 : 0);
    setA(o, 'glc', o.glow, 'stroke', L > 1 ? 'var(--crit)' : 'var(--warn)');
    const P = live ? br.P[0] : 0;
    o.flowSpeed = live && Math.abs(P) >= 0.5 ? (8 + 55 * Math.min(1.6, Math.abs(P) / (br.Sdop || 100))) * Math.sign(P) : 0;
    setA(o, 'fo', o.flow, 'opacity', o.flowSpeed ? 0.85 : 0);
    const grp = ui.groups.get(i);
    let txt = '';
    if (live && grp.idx === 0) {
      const pre = grp.n > 1 ? grp.n + '×' : '';
      // P: переток / пропускная способность цепи (МВт ≈ МВА при cos φ ≈ 1)
      txt = ui.labels === 'PQ' ? pre + f0(Math.abs(P)) + '/' + f0(br.Q[0]) : ui.labels === 'I' ? pre + f0(Math.max(br.I[0], br.I[1])) + (br.kind === 'line' ? '/' + f0(br.Idop) + ' А' : '') : pre + f0(Math.abs(P)) + '/' + f0(br.Sdop) + ' · ' + f0(L * 100) + '%';
    }
    setT(o, 'lbl', o.lbl, txt);
    const sel = isSel('br', i);
    const showB = live && ui.labels !== 'P' && (sel || (grp.idx === 0 && (L > 0.7 || ui.labels === '%')) || L > 1.0); // в режиме P загрузка — в подписи
    setA(o, 'bo', o.badge, 'opacity', showB ? 1 : 0);
    if (showB) { setT(o, 'bt', o.badgeT, (L * 100).toFixed(0) + '%'); setA(o, 'br', o.badgeR, 'class', L > 1 ? 'b-crit' : L > 0.9 ? 'b-warn' : L > 0.7 ? 'b-mid' : 'b-ok'); }
    setA(o, 'lc', o.lbl, 'class', 'flowlbl' + (L > 1 ? ' ovl' : L > 0.9 ? ' hi' : ''));
    setA(o, 'selc', o.base, 'class', sel ? 'selected' : '');
    setA(o, 'rp', o.rep, 'opacity', br.repair ? 1 : 0);
  });
  sim.buses.forEach((b, i) => {
    const o = E.bus[i]; if (!o) return;
    setA(o, 'col', o.bar, 'fill', b.live ? KVC[b.kv] : DEAD);
    const kv = b.V * b.kv;
    setT(o, 'u', o.u, b.live ? kv.toFixed(b.kv >= 110 ? 0 : 1) + ' кВ' : 'нет U');
    const bad = b.live && b.kv >= 35 && (kv > CFG.Unr[b.kv] || b.V < CFG.Umin);
    setA(o, 'uc', o.u, 'class', 'busu' + (bad ? ' bad' : '') + (b.live ? '' : ' dead'));
    setA(o, 'sel', o.g, 'class', 'bus' + (isSel('bus', i) ? ' selected' : '') + (b.faulted ? ' faulted' : ''));
  });
  sim.shunts.forEach((sh, i) => {
    const o = E.sh[i]; if (!o) return;
    const c = sim.buses[sh.bi].live && sh.on ? KVC[sim.buses[sh.bi].kv] : DEAD;
    o.ln.setAttribute('stroke', c); o.sym.setAttribute('stroke', c); o.g.setAttribute('opacity', sh.on ? 1 : 0.45);
  });
  ui.ss.forEach((s, i) => {
    const o = E.ss[i];
    const bs = s.bis.map(b => sim.buses[b]).sort((a, b) => b.kv - a.kv);
    const live = bs.some(b => b.live);
    let Lm = 0, anyOff = false;
    for (const j of s.trs) { const br = sim.branches[j]; if (br.closed) Lm = Math.max(Lm, br.load); else anyOff = true; }
    setCell(o, 'cu', o.cu, live ? bs.map(b => b.live ? uTxt(b) : '—').join(' · ') + ' кВ' : 'нет напряжения', 0, cellU(bs));
    setCell(o, 'cl', o.cl, live && s.trs.length ? f0(Lm * 100) + ' %' : '—', Lm, !live || !s.trs.length ? 'dead' : Lm > 1 ? 'crit' : Lm > 0.9 ? 'warn' : 'acc');
    const badU = bs.some(b => b.live && b.kv >= 35 && (b.V * b.kv > CFG.Unr[b.kv] || b.V < CFG.Umin));
    const flt = bs.some(b => b.faulted);
    setA(o, 'cls', o.g, 'class', 'card ss' + (!live || flt || Lm > 1 ? ' alarm' : (anyOff || badU || Lm > 0.9) ? ' warnc' : '') + (live ? '' : ' off') + (isSel('ss', i) ? ' selected' : ''));
  });
  sim.stations.forEach((s, i) => {
    const o = E.st[i], b = sim.buses[s.bi];
    let P = 0, on = 0, n = 0;
    if (s.ty.sync) { for (const u of s.units) { n++; if (u.state === 'on' || u.state === 'stopping') { on++; P += u.pm; } } }
    else { P = s.state === 'on' ? s.P : 0; on = s.state === 'on' ? s.nOn : 0; n = s.n; }
    setT(o, 't2', o.t2, '▲ ' + f0(P) + ' МВт');
    setT(o, 't3', o.t3, (s.bsu && s.bsu.state !== 'off' ? 'ДГ · ' : '') + on + '/' + n);
    setA(o, 'sp', o.spin, 'opacity', (s.ty.sync && s.units.some(u => u.state === 'starting')) || (s.bsu && s.bsu.state === 'starting') || s.rmp ? 1 : 0);
    setA(o, 'spc', o.spin, 'class', 'cspin' + (s.rmp && !s.units.some(u => u.state === 'starting') ? (s.rmp.dir > 0 ? ' up' : ' dn') : ''));
    if (o.link) setA(o, 'lk', o.link, 'stroke', b.live && on ? KVC[b.kv] : DEAD);
    setCell(o, 'cu', o.cu, b.live ? uTxt(b) + ' кВ' : 'нет U', 0, cellU([b]));
    { const inst = s.ty.sync ? s.units.reduce((a, u) => a + u.pnom, 0) : s.pnom, L = inst > 0 ? P / inst : 0; setCell(o, 'cl', o.cl, f0(L * 100) + ' %', null, on ? (L > 0.97 ? 'warn' : 'acc') : 'dead'); }
    const bad = s.ty.sync ? s.units.some(u => u.state === 'trip') : s.state === 'trip';
    setA(o, 'cls', o.g, 'class', 'card' + (bad ? ' alarm' : '') + (on ? '' : ' off') + (isSel('st', i) ? ' selected' : ''));
    const key = s.ty.sync ? s.units.map(u => u.state[0] + Math.round(u.pm / u.pnom * 8)).join('') : s.state + Math.round(s.avail * 20) + Math.round(s.P);
    if (o.cache.bars !== key) {
      o.cache.bars = key; o.bars.innerHTML = '';
      const W = o.cl.w, H = o.cl.h; // сегменты агрегатов — внутри ячейки загрузки
      if (s.ty.sync) {
        const m = s.units.length, gap = m > 12 ? 0.6 : 1.5, bw = Math.max(1, (W - gap * (m - 1)) / m);
        s.units.forEach((u, k) => {
          const x = k * (bw + gap);
          const fr = (u.state === 'on' || u.state === 'stopping') ? clamp(u.pm / u.pnom, 0.05, 1) : u.state === 'starting' || u.state === 'trip' ? 1 : 0;
          el('rect', { x, y: H * (1 - fr), width: bw, height: H * fr, class: 'cseg ' + (u.state === 'trip' ? 'trip' : u.state === 'starting' ? 'start' : 'on') }, o.bars);
        });
      } else {
        el('rect', { x: 0, y: 0, width: W * clamp(s.avail, 0, 1), height: H, class: 'cseg avail' }, o.bars);
        el('rect', { x: 0, y: 0, width: W * clamp(P / s.pnom, 0, 1), height: H, class: 'cseg ' + (s.state === 'trip' ? 'trip' : 'on') }, o.bars);
      }
    }
  });
  sim.loads.forEach((l, i) => {
    const o = E.ld[i], b = sim.buses[l.bi];
    const P = b.live ? l.P : 0, served = b.live ? l.served : 0;
    { const ms = mergedSS(i), hv = ms ? ms.bis.map(x => sim.buses[x]).sort((a, c) => c.kv - a.kv)[0] : null; const bs = hv && hv !== b ? [hv, b] : [b]; setCell(o, 'cu', o.cu, b.live ? bs.map(x => uTxt(x)).join('/') + (bs.length > 1 ? '' : ' кВ') : 'нет U', 0, cellU(bs)); }
    { const L = l.ppeak > 0 ? P / l.ppeak : 0; setCell(o, 'cl', o.cl, b.live ? f0(L * 100) + ' %' : '—', L, !b.live ? 'dead' : served < 0.5 ? 'crit' : served < 0.99 ? 'warn' : 'acc'); }
    if (o.link) setA(o, 'lk', o.link, 'stroke', b.live ? KVC[b.kv] : DEAD);
    setA(o, 'cls', o.g, 'class', 'card' + (!b.live ? ' dark' + (l.unfed ? '' : ' alarm') : served < 0.1 ? ' alarm' : served < 0.99 ? ' warnc' : '') + (isSel('ld', i) ? ' selected' : ''));
    setT(o, 't2', o.t2, !b.live ? (l.unfed ? 'не подключён' : 'нет напряжения') : '▼ ' + f0(P) + ' / ' + f0(l.P0) + ' МВт');
  });
}
/* Дата и погода модели. Дата — от дня запуска тренажёра; температура — средняя по месяцу для Актау плюс суточный ход */
const WX0 = new Date(); WX0.setHours(0, 0, 0, 0);
const T_AKTAU = [-1, 0, 5, 12, 19, 25, 28, 27, 21, 13, 6, 1];
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'], WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
function modelDate() { const d = new Date(WX0); d.setDate(d.getDate() + Math.floor(sim.clock / 86400)); return d; }
function weatherNow() {
  const d = modelDate(), h = sim.hour(), wx = sim.wx;
  const cloudPct = clamp(Math.round((1 - wx.cloud) / 0.75 * 100), 0, 100);
  const T = T_AKTAU[d.getMonth()] + 6 * Math.sin((h - 9) / 24 * 2 * Math.PI) - cloudPct * 0.03;
  const windMs = 2 + wx.wind * 13;
  const night = h < 6.5 || h > 19.5;
  return { d, T, windMs, cloudPct, night, sky: cloudPct > 70 ? 'пасмурно' : cloudPct > 35 ? 'облачно' : cloudPct > 12 ? 'малооблачно' : 'ясно' };
}
function wxIconSVG(w) {
  const sun = w.night ? '<path d="M14 4a7 7 0 1 0 5 12A8 8 0 0 1 14 4z" fill="#cfd8e6"/>' : '<circle cx="11" cy="10" r="4.5" fill="#ffd166"/><g stroke="#ffd166" stroke-width="1.6" stroke-linecap="round">' + [0, 45, 90, 135, 180, 225, 270, 315].map(a => { const r = a * Math.PI / 180; return `<line x1="${11 + Math.cos(r) * 6.6}" y1="${10 + Math.sin(r) * 6.6}" x2="${11 + Math.cos(r) * 8.6}" y2="${10 + Math.sin(r) * 8.6}"/>`; }).join('') + '</g>';
  const cloud = w.cloudPct > 12 ? `<path d="M7 20h11a3.6 3.6 0 0 0 0-7.2 5 5 0 0 0-9.6 1.2A3 3 0 0 0 7 20z" fill="${w.cloudPct > 70 ? '#8a98a6' : '#c8d2dc'}" opacity="${w.cloudPct > 35 ? 1 : 0.85}"/>` : '';
  return `<svg viewBox="0 0 24 24">${w.cloudPct > 70 ? '' : sun}${cloud}</svg>`;
}
function updateWeather() {
  const w = weatherNow(), now = performance.now();
  if (ui.wxT && now - ui.wxT < 1000) return; ui.wxT = now;
  const dt = $('#mdate'); if (!dt) return;
  const ds = w.d.getDate() + ' ' + MONTHS[w.d.getMonth()] + ' ' + w.d.getFullYear() + ', ' + WD[w.d.getDay()];
  if (dt.textContent !== ds) dt.textContent = ds;
  const ts = (w.T >= 0.5 ? '+' : w.T <= -0.5 ? '−' : '') + Math.abs(Math.round(w.T)) + ' °C'; if ($('#wxT').textContent !== ts) $('#wxT').textContent = ts;
  const tx = 'ветер ' + w.windMs.toFixed(0) + ' м/с · ' + w.sky; if ($('#wxTxt').textContent !== tx) $('#wxTxt').textContent = tx;
  const key = (w.night ? 'n' : 'd') + (w.cloudPct > 70 ? 3 : w.cloudPct > 35 ? 2 : w.cloudPct > 12 ? 1 : 0);
  const ic = $('#wxIcon'); if (ic.dataset.k !== key) { ic.dataset.k = key; ic.innerHTML = wxIconSVG(w); }
}
/* напряжение узла: текст и класс оценки (норма / близко к пределу / вне допустимого) */
/* ячейки карточки: напряжение и загрузка от максимальной мощности, цвет — по состоянию */
function mkCell(g, x, y, w, h, tag, seg) {
  const c = { x, y, w, h };
  c.g = el('g', { class: 'cell dead', transform: `translate(${x},${y})` }, g);
  c.bg = el('rect', { class: 'cbg', width: w, height: h, rx: 3.5 }, c.g);
  if (seg) c.segs = el('g', { class: 'csegs' }, c.g);
  else c.fill = el('rect', { class: 'cfill', width: 0, height: h, rx: 3.5 }, c.g);
  c.tag = el('text', { class: 'ctag', x: 4, y: h - 4 }, c.g); c.tag.textContent = tag;
  c.tx = el('text', { class: 'celltx', x: w / 2 + 4, y: h - 4, 'text-anchor': 'middle' }, c.g);
  return c;
}
function setCell(o, key, c, text, frac, st) {
  setT(o, key + 't', c.tx, text);
  setA(o, key + 'c', c.g, 'class', 'cell ' + st);
  if (c.fill && frac != null) setA(o, key + 'f', c.fill, 'width', (c.w * clamp(frac, 0, 1)).toFixed(1));
}
function cellU(bs) { const k = bs.map(uCls).sort().reverse()[0]; return k === 'n3crit' ? 'crit' : k === 'n2warn' ? 'warn' : k === 'n0' ? 'dead' : 'ok'; }
function uTxt(b) { const kv = b.V * b.kv; return kv.toFixed(kv >= 100 ? 0 : 1); }
function uCls(b) { if (!b.live) return 'n0'; const kv = b.V * b.kv; if (b.V < CFG.Umin || kv > (CFG.Unr[b.kv] || b.kv * 1.2)) return 'n3crit'; if (b.V < 0.95 || kv > (CFG.Unr[b.kv] || b.kv * 1.2) * 0.985) return 'n2warn'; return 'n1'; }
function uRow(b) { const kv = b.V * b.kv; return b.live ? kv.toFixed(1) + ' кВ (' + (b.V * 100).toFixed(1) + ' %)' : 'нет напряжения'; }
/* ---- волны тревоги на карте: красное градиентное кольцо, расходящееся от места аварии ---- */
const WAVE = { list: [], last: new Map() };
function addWave(x, y, power, key, minGap) {
  const g = ui.el && ui.el.gWave; if (!g || ui.mode !== 'run') return;
  const now = performance.now();
  if (key) { const l = WAVE.last.get(key); if (l && now - l < (minGap || 600)) return; WAVE.last.set(key, now); }
  if (WAVE.list.length > 40) { const o = WAVE.list.shift(); o.el.remove(); }
  const c = el('circle', { cx: x, cy: y, r: 1, fill: 'url(#waveG)' }, g);
  WAVE.list.push({ el: c, t0: now, dur: 1700 + 500 * power, R: 150 * power, a: Math.min(1, 0.55 + 0.3 * power) });
}
function objPos(d) { // координаты объекта на схеме
  if (!d) return null;
  if (d.kind === 'line' || d.kind === 'trafo') { const j = sim.branches.indexOf(d), o = ui.el.br[j]; if (o && o.P) { const m = splitHalf(o.P).mid; return { x: m[0], y: m[1] }; } return nodeObj(ui.owner[d.f]); }
  if (d.units || d.ty) return d; // станция
  if (d.blocks) return d; // потребитель
  if (d.kv != null && d.i != null && sim.buses[d.i] === d) return nodeObj(ui.owner[d.i]);
  if (d.bis) return nodeObj(ui.owner[d.bis[0]]);
  if (d.bi != null) return nodeObj(ui.owner[d.bi]);
  return null;
}
function waveFromFx(k, d) {
  const P = { trip: 1.0, unitTrip: 1.25, fault: 1.4, shed: 0.8 }[k]; if (!P) return;
  const p = objPos(d); if (!p) return;
  addWave(p.x, p.y, P, k + ':' + p.x + ':' + p.y, 350);
  if (k === 'fault' || k === 'unitTrip') setTimeout(() => addWave(p.x, p.y, P * 0.8), 380); // второй фронт
}
function scanHazards() { // длительные опасные состояния — повторяющиеся волны
  if (ui.mode !== 'run' || ui.paused) return;
  for (const b of sim.buses) if (b.live && b.kv >= 10 && uCls(b) === 'n3crit') { const p = nodeObj(ui.owner[b.i]); if (p) addWave(p.x, p.y, 0.7, 'u' + b.i, 2200); }
  sim.branches.forEach((br, j) => { if (br.closed && br.load > 1) { const p = objPos(br); if (p) addWave(p.x, p.y, br.load > 1.15 ? 0.9 : 0.6, 'o' + j, br.load > 1.15 ? 1400 : 2200); } if (br.fault) { const p = objPos(br); if (p) addWave(p.x, p.y, 1.1, 'f' + j, 1600); } });
  for (const l of sim.loads) if (!l.unfed && !sim.buses[l.bi].live) addWave(l.x, l.y, 0.6, 'd' + l.i, 2800);
  const m = sim.mainIsland(); if (m && Math.abs(m.f - CFG.f0) > 0.4) for (const s of sim.stations) if (sim.buses[s.bi].live && m.buses.includes(s.bi)) addWave(s.x, s.y, 0.65, 'fr' + s.i, 2400);
}
function updateWaves(now) {
  if (!WAVE.list.length) return;
  const S = ui.S || 1;
  WAVE.list = WAVE.list.filter(w => {
    const p = Math.max(0, (now - w.t0) / w.dur); if (p >= 1) { w.el.remove(); return false; }
    const e = 1 - Math.pow(1 - p, 3);
    w.el.setAttribute('r', (w.R * S * (0.06 + 0.94 * e)).toFixed(1));
    w.el.setAttribute('opacity', (w.a * Math.pow(1 - p, 1.4)).toFixed(3));
    return true;
  });
}
function updateTimers() {
  const box = $('#timers'); if (!box) return;
  const T = sim.timers().slice(0, 6);
  const key = T.map(t => t.label).join('|');
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    box.innerHTML = T.map((t, i) => `<div class="tm ${t.kind}"><span class="pring" data-tr="${i}"></span><span class="tl">${esc(t.label)}</span><b data-tt="${i}"></b></div>`).join('');
  }
  T.forEach((t, i) => { const r = box.querySelector('[data-tr="' + i + '"]'), b = box.querySelector('[data-tt="' + i + '"]'); if (r) r.style.setProperty('--p', (clamp(1 - t.left / t.total, 0, 1) * 100).toFixed(1) + '%'); if (b) b.textContent = fmtDur(t.left); });
  box.hidden = !T.length;
}
function updateLODStatus() {
  updateMarkers();
  const now = performance.now();
  if ((ui.lod || 0) >= 1 && (!ui.coT || now - ui.coT > 700)) { ui.coT = now; updateCallouts(); }
}
function animateFlows(dt) {
  // один ровный импульс в секунду по каждой линии; все линии в одной фазе;
  // направление импульса — по направлению активной мощности (от источника к потребителю)
  if (ui.paused || ui.mode !== 'run') return;
  ui.flowAcc = (ui.flowAcc || 0) + dt; ui.pulseT = ((ui.pulseT || 0) + dt) % 1;
  if (ui.flowAcc < 1 / 30) return;
  ui.flowAcc = 0;
  const ph = ui.pulseT / 0.75, A = 9;
  for (const o of ui.el.br) {
    if (!o || !o.flowSpeed) continue;
    let d;
    if (ph >= 1) d = 400;                                   // пауза между импульсами
    else d = o.flowSpeed > 0 ? A - ph * (100 + A) : ph * (100 + A) - 100;
    o.flow.setAttribute('stroke-dashoffset', d.toFixed(1));
  }
}


/* ---------------------------- ВЕРХНЯЯ ПАНЕЛЬ ---------------------------- */
function updateTop() {
  const s = sim.summary();
  $('#clock').textContent = fmtTime(sim.clock).slice(0, 8);
  updateWeather();
  const fEl = $('#kpiF');
  fEl.textContent = s.f ? s.f.toFixed(3) : '—';
  const df = Math.abs(s.f - 50);
  $('#kpiFbox').className = 'kpi big ' + (!s.f ? 'crit' : df > 0.4 ? 'crit' : df > 0.2 ? 'warn' : 'ok');
  $('#kpiRocof').textContent = (s.rocof >= 0 ? '+' : '') + s.rocof.toFixed(2);
  $('#kpiPg').textContent = f0(s.Pg);
  $('#kpiPl').textContent = f0(s.Pl);
  $('#kpiQg').textContent = 'Q ' + f0(s.Qg) + ' Мвар'; $('#kpiQl').textContent = 'Q ' + f0(s.Ql) + ' Мвар';
  $('#kpiRes').textContent = f0(s.res);
  $('#kpiResBox').className = 'kpi ' + (s.res < 200 ? 'warn' : '');
  $('#kpiEns').textContent = f0(sim.score.ensNow || 0);
  $('#kpiEnsBox').className = 'kpi ' + ((sim.score.ensNow || 0) > 1 ? 'crit' : '');
  $('#kpiScore').textContent = f0(sim.score.value);
  $('#kpiIsl').textContent = s.islands + (s.dead ? ' · без U: ' + s.dead : '');
  $('#btnArcm').classList.toggle('on', sim.flags.arcm);
  $('#btnMode').classList.toggle('on', ui.mode === 'build');
}

/* ---------------------------- БОКОВАЯ ПАНЕЛЬ ---------------------------- */
const STATE_RU = { on: 'в работе', off: 'останов', trip: 'авар. откл.', starting: 'пуск', stopping: 'разгрузка' };
function chip(state) { return `<span class="chip s-${state}">${STATE_RU[state] || state}</span>`; }
function row(k, v, key) { return `<div class="row"><span>${k}</span><b ${key ? 'data-v="' + key + '"' : ''}>${v}</b></div>`; }

function panelKey() {
  if (ui.mode === 'build') return 'build:' + (ui.sel ? ui.sel.k + ui.sel.i : '') + ':' + (ui.tool || '') + ':' + (ui.pick || '');
  if (!ui.sel) return 'none';
  const { k, i } = ui.sel;
  let st = '';
  if (k === 'st') { const s = sim.stations[i]; st = (s.ty.sync ? s.units.map(u => u.state).join() + s.arcm : s.state) + (s.bsu ? s.bsu.state : ''); }
  if (k === 'br') { const b = sim.branches[i]; st = b.closed + '' + !!b.fault + (b.rpn ? b.rpn.auto : '') + swKey(b) + (b.repair ? 'R' : '') + b.wire; }
  if (k === 'bus') st = !!sim.buses[i].faulted + sim.shunts.filter(x => x.bi === i).map(x => x.on).join();
  if (k === 'ld') { const l = sim.loads[i]; st = l.blocks.map(b => b.on ? 1 : 0).join('') + (l.manual ? 'm' : 'a') + (l.manual ? '' : Math.floor(sim.hour() * 2)); }
  if (k === 'sh') st = sim.shunts[i].on;
  if (k === 'ss') {
    const s = ui.ss[i];
    st = sim.branches.filter(b => s.bis.includes(b.f) || s.bis.includes(b.t)).map(b => swKey(b) + (b.rpn ? (b.rpn.auto ? 'a' : 'm') + b.rpn.pos : '') + (b.fault ? 'f' : '') + (sim.endLive(b, 0) ? 1 : 0) + (sim.endLive(b, 1) ? 1 : 0) + (b.closed ? Math.round(b.load * 20) : '')).join()
      + sim.shunts.filter(x => s.bis.includes(x.bi)).map(x => +x.on).join('') + s.bis.map(b => +!!sim.buses[b].faulted + '' + +sim.buses[b].live + Math.round(sim.buses[b].V * sim.buses[b].kv)).join('')
      + sim.loads.filter(l => s.bis.includes(l.bi)).map(l => +(l.brk !== false) + '' + Math.round(l.P / 5)).join('')
      + (() => { const sb = subOf(s); return sb ? +sb.tsnOn + '' + +!!sb.mobile + +!!sb.mobileEta + +sb.opTok : ''; })();
  }
  return k + i + ':' + st;
}
function titleIn(name) { return `<input class="rename" data-f="name" value="${esc(name)}" aria-label="Название" title="Нажмите, чтобы переименовать" spellcheck="false">`; }
function editing() { if (ui.sliding) return true; const a = document.activeElement; return a && a.closest && a.closest('#sideBody') && a.matches('input[type=text],input:not([type]),input[type=number]'); }
function renderSide(force) {
  if (force && ui.renameFrom && !editing()) { const r = ui.renameFrom; ui.renameFrom = null; const o = r.obj; if (o && o.name !== r.name) { if (r.k === 'br' || r.k === 'bus' || r.k === 'sh') { o.customName = true; saveModel(); } else propagateRename(r.k, r.name, o.name); } }
  const key = panelKey();
  if (editing() && (!force || ui.keepFocus)) { updateSideValues(); return; }
  if (!force && key === ui.panelKey) { updateSideValues(); return; }
  ui.panelKey = key;
  const side = $('#sideBody');
  side.innerHTML = (ui.sel ? illusHTML() : '') + (ui.mode === 'build' ? buildPanel() : runPanel());
  updateSideValues();
}
function mergedRedirect() { const s = ui.sel && ui.sel.k === 'ss' && ui.ss[ui.sel.i]; if (s && s.mld != null) ui.sel = { k: 'ld', i: s.mld }; else if (s && s.mst != null) ui.sel = { k: 'st', i: s.mst }; }
function mergedST(si) { return ui.ss.find(q => q.mst === si); }
/* ОРУ станции: своя ПС (если совмещена) или собственная шина станции */
function stationORU(st) {
  const ms = mergedST(st.i); if (ms) return ssPanel(ms, true);
  const pseudo = { id: null, name: st.name, bis: [st.bi], trs: [] };
  return `<h2 class="embh">ОРУ ${sim.buses[st.bi].kv} кВ станции</h2><div class="sub">Распределительное устройство станции: ячейки линий и генераторов. Блочные трансформаторы входят в агрегаты.</div><h3>Однолинейная схема</h3><div class="sldwrap">${sldSVG(pseudo)}</div><p class="hint">Нажмите на аппарат, чтобы переключить. Разъединитель работает только при отключённом выключателе.</p>`;
}
function mergedSS(li) { return ui.ss.find(q => q.mld === li); }
function runPanel() {
  mergedRedirect();
  if (!ui.sel) return overviewPanel();
  const { k, i } = ui.sel;
  if (k === 'bus') return busPanel(sim.buses[i]);
  if (k === 'br') return brPanel(sim.branches[i]);
  if (k === 'st') return stPanel(sim.stations[i]);
  if (k === 'ld') return ldPanel(sim.loads[i]);
  if (k === 'sh') return shPanel(sim.shunts[i]);
  if (k === 'ss') return ssPanel(ui.ss[i]);
  return overviewPanel();
}
function overviewPanel() {
  const isl = sim.islands.filter(x => x.live);
  let h = `<h2>Энергосистема</h2><p class="hint">Выберите объект на схеме: шину, линию, трансформатор, станцию или потребителя.</p>`;
  h += `<div class="grp">${row('Генерация P', '', 'ov.pg')}${row('Генерация Q', '', 'ov.qg')}${row('Потребление P', '', 'ov.pl')}${row('Потребление Q', '', 'ov.ql')}${row('Компенсация Q (БСК − ШР)', '', 'ov.qc')}${row('Потери P в сети', '', 'ov.ploss')}${row('cos φ нагрузки', '', 'ov.cos')}${row('Спрос', '', 'ov.pd')}${row('Вращающийся резерв', '', 'ov.res')}${row('Острова', '', 'ov.isl')}${row('Модельное время', '', 'ov.t')}</div>`;
  h += `<h3>Генерация по типам</h3><div class="grp">`;
  for (const t of ['NPP', 'TPP', 'HPP', 'GTU', 'GPP', 'DG', 'WIND', 'PV']) if (sim.stations.some(s => s.type === t)) h += row(CFG.gen[t].label, '', 'ov.g' + t);
  h += `</div><h3>Быстрые действия</h3><div class="btns">
    <button data-act="flag:arcm">АРЧМ: <span data-v="ov.arcm"></span></button>
    <button data-act="startRes">Пустить резервные агрегаты</button>
    <button data-act="disasm" title="Отключить выключатели всех линий и трансформаторов без напряжения — подготовка к подаче напряжения по частям">Разборка схемы погашенных районов</button></div>
    <h3>Напряжения узлов</h3><div class="grp ulist" id="ovU"></div><p class="hint">Допустимо: не ниже ${Math.round(CFG.Umin * 100)} % Uном и не выше Uнр (ГОСТ 721, ЭСП РК). Жёлтый — близко к пределу, красный — вне допустимого. Сверху — самые отклонённые узлы.</p>
    <p class="hint">Цвет линий — класс напряжения. Выключатель: красный — включён, зелёный — отключён. Импульс раз в секунду — направление перетока. Плашка — загрузка в % от длительно допустимой. Карточка подстанции: напряжения шин и полоса загрузки трансформаторов.</p>
    <p class="hint">Масштаб: два пальца или колесо мыши. Перемещение: один палец или мышь по пустому месту.</p>`;
  return h;
}
function busPanel(b) {
  const conn = sim.branches.map((br, j) => [br, j]).filter(([br]) => br.f === b.i || br.t === b.i);
  let h = `${titleIn(b.name)}<div class="sub">Шина ${b.kv} кВ · Uнр ${CFG.Unr[b.kv]} кВ</div>
  <div class="grp">${row('Напряжение', '', 'bus.u')}${row('Отклонение', '', 'bus.du')}${row('Частота', '', 'bus.f')}${row('Угол', '', 'bus.th')}${row('Остров', '', 'bus.isl')}</div>`;
  const sh = sim.shunts.map((x, j) => [x, j]).filter(([x]) => x.bi === b.i);
  if (sh.length) { h += `<h3>Компенсация</h3><div class="btns">`; for (const [x, j] of sh) h += `<button data-act="shunt:${j}" class="${x.on ? 'on' : ''}">${esc(x.name)} ${x.q > 0 ? '+' : ''}${x.q} Мвар — ${x.on ? 'вкл' : 'откл'}</button>`; h += `</div>`; }
  h += `<h3>Присоединения</h3><div class="list">`;
  for (const [br, j] of conn) h += `<a data-sel="br:${j}" class="${br.closed ? '' : 'off'}">${esc(br.name)}</a>`;
  for (const s of sim.stations) if (s.bi === b.i) h += `<a data-sel="st:${s.i}">${esc(s.name)}</a>`;
  for (const l of sim.loads) if (l.bi === b.i) h += `<a data-sel="ld:${l.i}">${esc(l.name)}</a>`;
  h += `</div><div class="btns"><button data-act="trendBus:${b.i}">Добавить U в тренд</button></div>`;
  h += instructorFault('bus', b.id, b.faulted);
  return h;
}
function instructorFault(kind, id, faulted, isLine, busSel) {
  return `<details class="instr" ${ui.instrOpen ? 'open' : ''}><summary>Инструктор</summary>
    ${busSel || ''}<div class="frow"><label>Вид КЗ <select id="fType"><option>1ф</option><option>2ф</option><option selected>3ф</option></select></label>
    <label><input type="checkbox" id="fPers" checked> устойчивое</label></div>
    ${isLine ? '<div class="frow"><label>Место, % длины <input id="fD" type="number" min="1" max="99" value="40"></label></div>' : ''}
    <div class="btns"><button class="danger" data-act="fault:${kind}:${id}">Создать КЗ</button>
    ${isLine ? `<button data-act="falseTrip:${id}">Ложное отключение</button>` : ''}
    ${faulted ? `<button data-act="repair:${kind}:${id}">Устранить повреждение</button>` : ''}</div></details>`;
}
function brPanel(br) {
  const isT = br.kind === 'trafo';
  let h = `${titleIn(br.name)}<div class="sub">${isT ? 'Трансформатор ' + br.kv + '/' + br.kvLv + ' кВ, ' + br.snom + ' МВА, uк ' + br.uk + ' %' : 'ВЛ ' + br.kv + ' кВ, ' + br.wire + ', ' + br.len + ' км, Iдоп ' + br.Idop + ' А'}</div>
  <div class="state ${br.closed ? 'on' : 'off'}">${br.closed ? 'Включён' : 'Отключён'}${br.fault ? ' · повреждение' : ''}</div>
  <div class="btns">${br.closed ? `<button data-act="open:${br.id}">Отключить</button>` : `<button data-act="close:${br.id}" class="primary" ${br.repair ? 'disabled title="Линия в ремонте"' : ''}>Включить</button>`}</div>
  <h3>Коммутационные аппараты</h3>${endWidget(br, 0)}${endWidget(br, 1)}`;
  if (isT && br.rpn) {
    h += `<h3>РПН</h3><div class="grp">${row('Положение', '', 'br.tap')}${row('Уставка U (НН)', (br.rpn.vset * br.kvLv).toFixed(1) + ' кВ')}</div>
    <div class="btns"><button data-act="tap:${br.id}:-1">▼ Убавить</button><button data-act="tap:${br.id}:1">▲ Прибавить</button>
    <button data-act="rpnAuto:${br.id}" class="${br.rpn.auto ? 'on' : ''}">АРКТ: ${br.rpn.auto ? 'авто' : 'ручной'}</button></div>`;
  }
  h += `<div class="grp">${row('P начало / конец', '', 'br.p')}${row('Q начало / конец', '', 'br.q')}${row(isT ? 'S' : 'Ток', '', 'br.i')}${row('Загрузка', '', 'br.l')}${row('U начало / конец', '', 'br.u')}${isT ? '' : row('Температура провода', '', 'br.t') + row('Угол по линии', '', 'br.a')}</div>`;
  h += `<p class="hint">«Включить/Отключить» управляет выключателями с двух сторон. Для вывода в ремонт: отключите выключатели, затем разъединители, затем включите ЗН. Ввод — в обратном порядке.</p>`;
  if (br.kind === 'line') h += reconBlock(br);
  h += `<h3>Защиты (уставки фиксированные)</h3><ul class="prot">${protList(br).map(x => '<li>' + x + '</li>').join('')}</ul>`;
  h += instructorFault(isT ? 'br' : 'line', br.id, !!br.fault, !isT);
  return h;
}
function wireSdop(w, kv) { return Math.sqrt(3) * kv * CFG.wires[w].Idop / 1000; }
function autoWire(kv, Sreq, cable) {
  const list = Object.keys(CFG.wires).filter(w => CFG.wires[w].kvs.includes(kv) && !!CFG.wires[w].cable === !!cable).sort((a, b) => CFG.wires[a].Idop - CFG.wires[b].Idop);
  return list.find(w => wireSdop(w, kv) >= Sreq) || list[list.length - 1];
}
function reconBlock(br) {
  const S = Math.max(br.S ? Math.max(br.S[0], br.S[1]) : 0, br.peakS || 0), need = S * 1.3;
  const bigger = Object.keys(CFG.wires).filter(w => CFG.wires[w].kvs.includes(br.kv) && !!CFG.wires[w].cable === !!br.cable && CFG.wires[w].Idop > br.Idop / (br.par || 1)).sort((a, b) => CFG.wires[a].Idop - CFG.wires[b].Idop);
  const par = br.par || 1, rec = bigger.find(w => wireSdop(w, br.kv) * par >= need) || bigger[bigger.length - 1];
  let h = `<h3>Реконструкция линии</h3><div class="grp">${row('Провод', esc(br.wire) + (par > 1 ? ' ×' + par : '') + ' · ' + br.Idop + ' А · ' + br.Sdop.toFixed(0) + ' МВА')}${row('Максимум перетока', S.toFixed(0) + ' МВА (' + (S / br.Sdop * 100).toFixed(0) + ' %)')}</div>`;
  if (br.repair) return h + `<div class="timerline"><span class="pring" data-ring="rep"></span><span>Ремонт: замена на ${esc(br.repair.wire)}. Осталось <b data-v="rep">${fmtDur(br.repair.until - sim.t)}</b>. Линия отключена и включится сама после работ.</span></div>`;
  if (!bigger.length) return h + `<p class="hint">Это самое большое сечение для ${br.kv} кВ. Для роста пропускной способности постройте вторую цепь или линию более высокого напряжения.</p>`;
  h += `<div class="frow"><label>Новый провод <select id="repWire">${bigger.map(w => `<option value="${esc(w)}" ${w === rec ? 'selected' : ''}>${esc(w)}${par > 1 ? ' ×' + par : ''} — ${(wireSdop(w, br.kv) * par).toFixed(0)} МВА${w === rec ? ' (реком.)' : ''}</option>`).join('')}</select></label></div>
  <div class="btns"><button class="primary" data-act="repair-line:${br.id}">Ремонт: увеличить сечение (${fmtDur(CFG.repairT)})</button></div>
  <p class="hint">Линия отключится на время работ. Перед выводом в ремонт проверьте, что соседние линии не перегрузятся.${S > br.Sdop * 0.9 ? ' Сейчас загрузка высокая — замена рекомендуется.' : ''}</p>`;
  return h;
}
function protList(br) {
  const r = CFG.rz;
  if (br.kind === 'trafo') return [r.trafo[0] + ' — ' + r.trafo[1] + ' с', 'Газовая защита (бак, РПН)', 'МТЗ с пуском по U — резерв', 'ТЗНП — КЗ на землю', 'Перегрузка — сигнал; АОПО ' + Math.round(CFG.pa.aopo.act * 100) + ' % / ' + CFG.pa.aopo.tAct + ' с'];
  const m = r.main[br.kv] || r.main[110];
  const L = [m[0] + ' — ' + m[1] + ' с (с выключателем)'];
  if (br.kv >= 110) L.push('ДЗ II ст. — ' + r.zone2 + ' с', 'ДЗ III ст. — ' + r.dz3.t + ' с' + (r.dz3.loadBlock ? '' : ' (без блокировки от нагрузки)'), 'ТЗНП — КЗ на землю');
  L.push((br.kv >= 220 ? 'ОАПВ ' + r.oapv + ' с / ' : '') + 'ТАПВ ' + r.tapv + ' с', 'УРОВ — ' + r.urov + ' с', 'АОПО: ' + Math.round(CFG.pa.aopo.act * 100) + ' % — ' + CFG.pa.aopo.tAct + ' с; ' + Math.round(CFG.pa.aopo.trip * 100) + ' % — ' + CFG.pa.aopo.tTrip + ' с');
  return L;
}
function stPanel(s) {
  const b = sim.buses[s.bi];
  // сначала органы управления (сразу под картинкой), потом измерения и справка
  let h = `${titleIn(s.name)}<div class="sub"><b class="stpow">${stPow(s)}</b> · ${s.ty.label} · ${s.ty.sync ? s.units.length + ' × ' + s.units[0].pnom + ' МВт' : s.n + ' × ' + s.unitP + ' МВт'} · ${esc(b.name)}</div>`;
  const ubtns = `<div class="btns"><button data-act="vset:${s.i}:-0.005">U −</button><button data-act="vset:${s.i}:0.005">U +</button>` + (s.ty.sync && s.ty.droop > 0 ? `<button data-act="arcmSt:${s.i}" class="${s.arcm ? 'on' : ''}">Участие в АРЧМ: ${s.arcm ? 'да' : 'нет'}</button>` : '') + `</div>`;
  const meas = `<div class="grp">${row('P', '', 'st.p')}${row('Q', '', 'st.q')}${row('U шин / уставка', '', 'st.u')}</div>`;
  if (s.ty.sync) {
    const ty = s.ty;
    const rg = sim.stationRange(s), pnow = s.units.reduce((a, u) => a + (u.state === 'on' ? u.pset : 0), 0);
    const dec = x => x >= 100 ? 0 : 1;
    if (rg.hi <= 0) h += `<p class="hint">Нет агрегатов в работе. Пустите агрегат — кнопка «Пуск» ниже.</p>`;
    if (rg.hi > 0) { const smax = rg.inst, sb = stationBand(s); h += `<div class="usl stsl" data-stsl="1" style="--min:${(rg.lo / smax * 100).toFixed(1)}%;--hi:${(rg.hi / smax * 100).toFixed(1)}%;--pm:${(pnow / smax * 100).toFixed(1)}%;--pv:${(pnow / smax).toFixed(4)};--pf:${(pnow / smax).toFixed(4)};--s0:${(sb.lo / smax * 100).toFixed(1)}%;--s1:${(sb.hi / smax * 100).toFixed(1)}%"><div class="uslh"><span>Мощность станции</span><b data-stlbl="1">${pnow.toFixed(dec(smax))} МВт</b></div><div class="utrack"><i class="umin"></i><i class="uoff"></i><i class="uset"></i><i class="upm"></i></div>${tickHTML(smax, sb.step, rg.lo, rg.hi, sb.lo, sb.hi)}<input type="range" class="stslider" data-st="${s.i}" min="0" max="${smax}" step="${sb.step}" value="${pnow}" aria-label="Мощность станции, МВт"><div class="uscale"><span>0</span><span class="umid">${rg.lo.toFixed(0)}–${rg.hi.toFixed(0)} в работе</span><span>${smax.toFixed(0)}</span></div></div>`; }
    h += ubtns;
    h += `<div class="ucards">`;
    s.units.forEach((u, k) => {
      const pmin = u.pnom * ty.pminPct, on = u.state === 'on', ub = on ? unitBand(s, u) : { step: niceStep(u.pnom * 0.05), lo: 0, hi: 0 };
      h += `<div class="ucard us-${u.state}"><div class="uh"><b>${u.name}</b>${chip(u.state)}${u.state === 'starting' ? ' <span class="pring" data-ring="u.' + k + '"></span>' : ''}<span class="pring rmp" data-ring="ur.${k}" data-rmp="${k}" hidden></span><span class="uval" data-v="u.${k}.p"></span>
      <span class="ub">${u.state === 'off' || u.state === 'trip' ? `<button data-act="ustart:${s.i}:${k}">Пуск</button>` : u.state === 'starting' ? `<button data-act="ustop:${s.i}:${k}">Отмена</button>` : on ? `<button data-act="ustop:${s.i}:${k}">Стоп</button><button class="danger sm" title="Аварийное отключение (инструктор)" data-act="utrip:${s.i}:${k}">✕</button>` : ''}</span></div>
      <div class="usl" data-usl="${k}" style="--min:${(pmin / u.pnom * 100).toFixed(1)}%;--pm:${(Math.max(0, u.pm || 0) / u.pnom * 100).toFixed(1)}%;--pv:${(on ? u.pset / u.pnom : 0).toFixed(4)};--pf:${(Math.max(0, u.pm || 0) / u.pnom).toFixed(4)};--s0:${(ub.lo / u.pnom * 100).toFixed(1)}%;--s1:${(ub.hi / u.pnom * 100).toFixed(1)}%"><div class="utrack"><i class="umin"></i>${on ? '<i class="uset"></i>' : ''}<i class="upm"></i></div>${tickHTML(u.pnom, ub.step, pmin, u.pnom, on ? ub.lo : -1, on ? ub.hi : -1)}<input type="range" class="uslider" data-st="${s.i}" data-u="${k}" min="0" max="${u.pnom}" step="${ub.step}" value="${on ? u.pset : 0}" ${on ? '' : 'disabled'} aria-label="${u.name}: уставка, МВт"><div class="uscale"><span>0</span><span class="umid" data-ulbl="${k}">${on ? 'уставка ' + u.pset.toFixed(dec(u.pnom)) + ' МВт' : 'техминимум ' + pmin.toFixed(dec(u.pnom))}</span><span>${u.pnom.toFixed(dec(u.pnom))}</span></div></div></div>`;
    });
    h += `</div>`;
    if (s.units.length > 2) h += `<div class="btns"><button data-act="allStart:${s.i}">Пустить все резервные</button></div>`;
    h += meas;
    h += `<div class="sub">Техминимум ${Math.round(ty.pminPct * 100)} % · скорость ${ty.rampPctMin} %/мин · пуск ${fmtDur(ty.tStart)} · ${ty.droop ? 'статизм ' + ty.droop * 100 + ' %' : 'без первичного регулирования'}</div>`;
    h += `<div class="grp">${row('Установленная мощность', rg.inst.toFixed(0) + ' МВт')}${row('Диапазон (агрегаты в работе)', rg.hi > 0 ? rg.lo.toFixed(0) + ' – ' + rg.hi.toFixed(0) + ' МВт' : 'нет агрегатов в работе')}</div>`;
  } else {
    h += `<div class="btns">${s.state === 'on' ? `<button data-act="vreOff:${s.i}" class="danger">Отключить (инструктор)</button>` : `<button data-act="vreOn:${s.i}" class="primary">Включить</button>`}</div>
    <div class="frow"><label>Ограничение, МВт <input type="number" id="curtail" data-st="${s.i}" min="0" max="${s.pnom}" step="5" value="${s.curtail.toFixed(0)}"></label></div>` + ubtns + meas + `
    <div class="grp">${row('Состояние', STATE_RU[s.state] || s.state)}${row('Доступная мощность', '', 'st.av')}${row('Ограничение', '', 'st.cur')}</div>
    <p class="hint">LFSM-O: снижение мощности при f > ${CFG.vre.lfsmF} Гц со статизмом ${CFG.vre.lfsmDroop * 100} %. Отключение при f < ${CFG.vre.fTripLo} или > ${CFG.vre.fTripHi} Гц. LVRT: 0,15 о.е. — 0,15 с.</p>`;
  }
  h += `<h3>Собственные нужды и пуск с нуля</h3><div class="grp">${row('Собственные нужды', '', 'st.sn')}${row('Питание СН', '', 'st.snsrc')}${s.bsu ? row('ДГ пуска с нуля', '', 'st.bsu') : ''}</div>`;
  if (s.ty.sync) {
    if (s.bsu && s.bsu.state === 'starting') h += `<div class="timerline"><span class="pring" data-ring="bsu"></span> ДГ пускается</div>`;
    if (s.bsu) h += `<div class="btns">${s.bsu.state === 'off' ? `<button data-act="bsuStart:${s.i}" class="primary">Пуск ДГ</button>` : `<button data-act="bsuStop:${s.i}">Стоп ДГ</button>`}</div><p class="hint">Порядок пуска с нуля: 1) пустите ДГ — он подаст напряжение на собственные нужды; 2) пустите один агрегат; 3) после синхронизации агрегат подаст напряжение на шины станции; 4) остановите ДГ.</p>`;
    else if (!s.ty.blackStart) h += `<p class="hint">ДГ пуска с нуля не установлен. Без внешнего напряжения агрегаты не пускаются. Добавьте ДГ в конструкторе.</p>`;
    else h += `<p class="hint">Агрегаты пускаются без внешнего напряжения (собственный пусковой источник).</p>`;
  }
  h += stationORU(s);
  h += `<h3>Защиты агрегатов</h3><ul class="prot">${s.ty.sync ? `<li>81U: f &lt; ${s.ty.f81U[0]} Гц — ${s.ty.f81U[1]} с</li><li>81O: f &gt; ${s.ty.f81O[0]} Гц — ${s.ty.f81O[1]} с</li><li>Защита от асинхронного хода (78): tкр КЗ ${s.ty.cct} с</li><li>Дифзащита, ЗЗГ статора/ротора, потеря возбуждения, обратная мощность — модель упрощена</li>` : '<li>Защиты инвертора по U, f; защита от островного режима</li>'}</ul>`;
  return h;
}
function profileSVG(l) {
  const W = 340, H = 86, L = 26, B = 16, p = CFG.profiles[l.type], mx = Math.max(...p);
  const X = h => L + h / 24 * (W - L - 6), Y = v => 6 + (1 - v / mx) * (H - B - 6);
  let d = ''; for (let h = 0; h <= 24; h += 0.25) { const i = Math.floor(h) % 24, j = (i + 1) % 24, fr = h - Math.floor(h), v = p[i] * (1 - fr) + p[j] * fr; d += (h ? 'L' : 'M') + X(h).toFixed(1) + ' ' + Y(v).toFixed(1); }
  const hr = sim.hour();
  return `<svg class="prof" viewBox="0 0 ${W} ${H}" role="img" aria-label="Суточный график нагрузки"><path d="${d}L${X(24)} ${H - B}L${X(0)} ${H - B}Z" fill="var(--bandA)"/><path d="${d}" fill="none" stroke="var(--accent)" stroke-width="1.6"/>
    ${[0, 6, 12, 18, 24].map(h => `<text x="${X(h)}" y="${H - 3}" class="sldv" text-anchor="middle">${String(h).padStart(2, '0')}</text>`).join('')}
    <text x="2" y="12" class="sldv">${Math.round(l.ppeak)}</text><text x="2" y="${H - B}" class="sldv">0</text>
    <line x1="${X(hr)}" x2="${X(hr)}" y1="4" y2="${H - B}" stroke="var(--warn)" stroke-dasharray="3 3"/><circle cx="${X(hr)}" cy="${Y(sim.profile(l.type, hr))}" r="3.5" fill="var(--warn)"/></svg>`;
}
function ldPanel(l) {
  const b = sim.buses[l.bi];
  const RR = { I: 'I категория', dar: 'ДАР (спецочередь)', zmn: 'Двигатели (ЗМН)', achr: 'АЧР', free: 'II–III категория' };
  let h = `${titleIn(l.name)}<div class="sub">${l.lt.label} · Pмакс ${l.ppeak} МВт · cos φ ${l.pf} · ${l.unfed ? 'не подключён к сети' : esc(b.name)}</div>
  <div class="btns"><button data-act="gao:${l.i}" class="danger">ГАО: отключить 10 %</button><button data-act="rest1:${l.i}">Включить ступень</button><button data-act="restAll:${l.i}" class="primary">Включить всё</button></div>
  <h3>Управление нагрузкой</h3>
  <label class="ck manualck"><input type="checkbox" data-ldman="${l.i}" ${l.manual ? 'checked' : ''}> Ручное управление нагрузкой</label>
  ${l.manual ? `<div class="ldman"><input type="range" data-ldp="${l.i}" min="0" max="${Math.round(l.ppeak * 1.5)}" step="${l.ppeak >= 100 ? 1 : 0.1}" value="${(+l.manualP).toFixed(1)}" aria-label="Нагрузка, МВт"><input type="number" data-ldp="${l.i}" min="0" max="${Math.round(l.ppeak * 1.5)}" step="${l.ppeak >= 100 ? 1 : 0.1}" value="${(+l.manualP).toFixed(l.ppeak >= 100 ? 0 : 1)}"> <span>МВт</span></div>
  <div class="btns">${[0.5, 0.8, 1, 1.2].map(f => `<button data-ldset="${l.i}:${(l.ppeak * f).toFixed(1)}">${Math.round(f * 100)} % Pмакс</button>`).join('')}</div>
  <p class="hint">Спрос задаётся вручную и не зависит от времени суток. Резкое изменение — это наброс или сброс нагрузки: следите за частотой.</p>`
  : `<p class="hint">Авто: спрос меняется по суточному графику (${l.lt.label.toLowerCase()}): ночной минимум, утренний подъём, вечерний максимум.</p>${profileSVG(l)}`}
  <div class="grp">${row('Спрос', '', 'ld.p0')}${row('Потребление', '', 'ld.p')}${row('Q', '', 'ld.q')}${row('Включено', '', 'ld.s')}${row('Напряжение ' + b.kv + ' кВ', '', 'ld.u')}${(() => { const ms = mergedSS(l.i); if (!ms) return ''; const hv = ms.bis.map(x => sim.buses[x]).sort((a, c) => c.kv - a.kv)[0]; return hv === b ? '' : row('Напряжение ' + hv.kv + ' кВ (ВН ПС)', '', 'ld.uh'); })()}</div>
  <h3>Фидеры</h3><table class="blocks"><thead><tr><th>Группа</th><th>Доля</th><th>Уставка</th><th>Состояние</th></tr></thead><tbody>`;
  for (const k of l.blocks) {
    const set = k.role === 'achr' ? CFG.pa.achr1.f[k.stage] + ' / ' + CFG.pa.achr2.f + ' Гц' : k.role === 'zmn' ? CFG.pa.zmn.u * 100 + ' % U' : '—';
    h += `<tr class="${k.on ? '' : 'offrow'}"><td>${RR[k.role]}${k.role === 'achr' ? ' оч.' + (k.stage + 1) : ''}</td><td>${(k.frac * 100).toFixed(0)} %</td><td>${set}</td><td>${k.on ? 'вкл' : 'откл · ' + esc(k.reason)}</td></tr>`;
  }
  h += `</tbody></table>`;
  const ms = mergedSS(l.i); if (ms) h += ssPanel(ms, true);
  return h;
}
function subOf(s) { return sim.subs.find(x => x.id === s.id); }
function tsnBlock(s) {
  const sb = subOf(s); if (!sb) return '';
  const k = sim.subs.indexOf(sb), live = sim.buses[sb.tsnBi].live;
  return `<h3>Собственные нужды подстанции (ТСН)</h3><div class="grp">${row('ТСН ' + sim.buses[sb.tsnBi].kv + ' кВ', sb.tsnOn ? sb.tsnP.toFixed(2) + ' МВт' : 'отключён')}${row('Питание ТСН', live && sb.tsnOn ? 'от шин' : sb.mobile ? 'передвижная ДЭС' : 'нет — работа от АКБ')}${row('АКБ оперативного тока', '', 'ss.batt')}</div>
  <div class="btns"><button data-act="tsn:${k}">${sb.tsnOn ? 'Отключить ТСН' : 'Включить ТСН'}</button>${!live && !sb.mobile ? `<button data-act="mobile:${k}" ${sb.mobileEta ? 'disabled' : ''}>${sb.mobileEta ? '<span class="pring" data-ring="mob"></span> ДЭС в пути' : 'Вызвать передвижную ДЭС'}</button>` : ''}</div>
  <p class="hint">ТСН питает обогрев, освещение, связь, зарядку АКБ. Без напряжения АКБ держит оперативный ток ${CFG.tsn.battH} ч. Когда АКБ разряжена, выключатели подстанции не управляются.</p>`;
}
function ssPanel(s, emb) {
  const bs = s.bis.map(b => sim.buses[b]).sort((a, b) => b.kv - a.kv);
  let h = (emb ? `<h2 class="embh">${esc(s.name)}</h2><div class="sub">${s.mst != null ? 'Своё ОРУ станции' : 'Своя подстанция потребителя'} ${[...new Set(bs.map(b => b.kv))].join('/')} кВ</div>` : `${titleIn(s.name)}<div class="sub">Подстанция ${[...new Set(bs.map(b => b.kv))].join('/')} кВ</div>`) + `
  ${ssUpgradeBtn(s.id)}
  <h3>Однолинейная схема</h3><div class="sldwrap">${sldSVG(s)}</div>${tsnBlock(s)}
  <p class="hint">Нажмите на аппарат, чтобы переключить. ▪ — выключатель, ⟋ — разъединитель, ⏚ — заземляющие ножи. Красный — включён, зелёный — отключён. Разъединитель работает только при отключённом выключателе (оперативная блокировка).</p>`;
  if (s.trs.length) {
    h += `<h3>Трансформаторы</h3>`;
    for (const j of s.trs) {
      const br = sim.branches[j];
      h += `<div class="trow"><div class="trh"><a data-sel="br:${j}">${esc(br.name)}</a><span class="state ${br.closed ? 'on' : 'off'}">${br.closed ? 'вкл' : 'откл'}</span></div>
      <div class="trv"><span data-v="ss.t.${j}"></span>${br.rpn ? `<span data-v="ss.p.${j}"></span>` : ''}</div>
      <div class="btns">${br.rpn ? `<button data-act="tap:${br.id}:-1">РПН ▼</button><button data-act="tap:${br.id}:1">РПН ▲</button><button data-act="rpnAuto:${br.id}" class="${br.rpn.auto ? 'on' : ''}">АРКТ ${br.rpn.auto ? 'авто' : 'ручн.'}</button>` : ''}</div></div>`;
    }
  }
  h += `<h3>Присоединения</h3><div class="list">`;
  sim.branches.forEach((br, j) => { if (s.trs.includes(j)) return; if (s.bis.includes(br.f) || s.bis.includes(br.t)) h += `<a data-sel="br:${j}" class="${br.closed ? '' : 'off'}">${esc(br.name)}</a>`; });
  for (const st of sim.stations) if (s.bis.includes(st.bi)) h += `<a data-sel="st:${st.i}">${esc(st.name)}</a>`;
  for (const l of sim.loads) if (s.bis.includes(l.bi)) h += `<a data-sel="ld:${l.i}">${esc(l.name)}</a>`;
  h += `</div><div class="btns"><button data-act="trendBus:${bs[0].i}">Добавить U ${bs[0].kv} кВ в тренд</button></div>`;
  const busSel = `<div class="frow"><label>Шины <select id="fBus">${bs.map(b => `<option value="${esc(b.id)}">${b.kv} кВ</option>`).join('')}</select></label></div>`;
  h += instructorFault('ss', s.id, bs.some(b => b.faulted), false, busSel);
  return h;
}
function shPanel(sh) {
  return `${titleIn(sh.name)}<div class="sub">${sh.q > 0 ? 'Батарея статических конденсаторов' : 'Шунтирующий реактор'} · ${Math.abs(sh.q)} Мвар · ${esc(sim.buses[sh.bi].name)}</div>
  <div class="state ${sh.on ? 'on' : 'off'}">${sh.on ? 'Включён' : 'Отключён'}</div>
  <div class="btns"><button data-act="shunt:${sh.i != null ? sh.i : sim.shunts.indexOf(sh)}" class="${sh.on ? '' : 'primary'}">${sh.on ? 'Отключить' : 'Включить'}</button></div>
  <p class="hint">${sh.q > 0 ? 'БСК выдаёт реактивную мощность и поднимает напряжение. При исчезновении напряжения отключается защитой минимального напряжения.' : 'Реактор потребляет зарядную мощность ВЛ-500 и снижает напряжение. Включайте в часы малых нагрузок.'}</p>`;
}
function updateSideValues() {
  const V = {}, RG = {};
  const S = sim.summary();
  if (ui.mode === 'run') {
    if (!ui.sel) {
      { const box = document.getElementById('ovU'); if (box) { const list = sim.buses.filter(b => b.kv >= 10).map(b => ({ b, d: b.live ? Math.abs(b.V - 1.0) + (uCls(b) === 'n3crit' ? 1 : uCls(b) === 'n2warn' ? 0.5 : 0) : -1 })).sort((a, c) => c.d - a.d).slice(0, 10); const html = list.map(({ b }) => `<div class="row ${uCls(b)}"><span>${esc(b.name)}</span><b>${uRow(b)}</b></div>`).join(''); if (box.dataset.h !== html) { box.dataset.h = html; box.innerHTML = html; } } }
      V['ov.pg'] = f0(S.Pg) + ' МВт'; V['ov.qg'] = f0(S.Qg) + ' Мвар'; V['ov.ql'] = f0(S.Ql) + ' Мвар'; V['ov.qc'] = (S.Qc >= 0 ? '+' : '') + f0(S.Qc) + ' Мвар'; V['ov.ploss'] = f0(S.Ploss) + ' МВт' + (S.Pg > 1 ? ' (' + (100 * S.Ploss / S.Pg).toFixed(1) + ' %)' : ''); V['ov.cos'] = S.Pl > 1 ? (S.Pl / Math.hypot(S.Pl, S.Ql)).toFixed(3) : '—'; V['ov.pl'] = f0(S.Pl) + ' МВт'; V['ov.pd'] = f0(S.Pd) + ' МВт'; V['ov.res'] = f0(S.res) + ' МВт';
      V['ov.isl'] = S.islands + (S.dead ? ', без напряжения шин: ' + S.dead : '');
      V['ov.t'] = 'с начала ' + Math.floor(sim.t / 60) + ' мин';
      for (const t of ['NPP', 'TPP', 'HPP', 'GTU', 'GPP', 'DG', 'WIND', 'PV']) { let p = 0; for (const s of sim.stations) if (s.type === t) p += s.ty.sync ? s.units.reduce((a, u) => a + (u.state === 'on' || u.state === 'stopping' ? u.pm : 0), 0) : (s.state === 'on' ? s.P : 0); V['ov.g' + t] = f0(p) + ' МВт'; }
      V['ov.arcm'] = sim.flags.arcm ? 'в работе' : 'выведена';
    } else {
      const { k, i } = ui.sel;
      if (k === 'bus') { const b = sim.buses[i]; V['bus.u'] = b.live ? (b.V * b.kv).toFixed(2) + ' кВ' : 'нет'; V['bus.du'] = b.live ? ((b.V - 1) * 100).toFixed(1) + ' %' : '—'; V['bus.f'] = b.live ? b.f.toFixed(3) + ' Гц' : '—'; V['bus.th'] = b.live ? (b.th * 180 / Math.PI).toFixed(1) + '°' : '—'; V['bus.isl'] = b.live ? '№' + (b.isl + 1) : 'погашен'; }
      if (k === 'br') {
        const br = sim.branches[i], u = br.kind === 'trafo';
        V['br.p'] = f0(br.P[0], 1) + ' / ' + f0(br.P[1], 1) + ' МВт'; V['br.q'] = f0(br.Q[0], 1) + ' / ' + f0(br.Q[1], 1) + ' Мвар';
        V['br.i'] = u ? f0(Math.max(...(br.S || [0, 0]))) + ' МВА' : f0(Math.max(br.I[0], br.I[1])) + ' А';
        V['br.l'] = (br.load * 100).toFixed(0) + ' %'; V['br.u'] = (sim.buses[br.f].live ? uTxt(sim.buses[br.f]) : '—') + ' / ' + (sim.buses[br.t].live ? uTxt(sim.buses[br.t]) : '—') + ' кВ'; V['br.t'] = br.temp != null ? br.temp.toFixed(1) + ' °С' : '—'; V['br.a'] = br.closed ? f0(br.dAng, 1) + '°' : '—';
        if (br.rpn) V['br.tap'] = (br.rpn.pos > 0 ? '+' : '') + br.rpn.pos + ' из ±' + br.rpn.max + ' (шаг ' + br.rpn.step + ' %)';
      }
      if (k === 'st') {
        const s = sim.stations[i], b = sim.buses[s.bi];
        V['st.p'] = f0(s.ty.sync ? s.units.reduce((a, u) => a + (u.state === 'on' || u.state === 'stopping' ? u.pm : 0), 0) : s.P, 1) + ' МВт';
        V['st.q'] = f0(s.Q, 1) + ' Мвар'; V['st.u'] = (b.V * b.kv).toFixed(1) + ' / ' + (s.vset * b.kv).toFixed(1) + ' кВ';
        if (s.ty.sync) s.units.forEach((u, k2) => { if (u.state === 'starting') RG['u.' + k2] = 1 - u.tLeft / s.ty.tStart; });
        if (s.bsu && s.bsu.state === 'starting') RG['bsu'] = 1 - s.bsu.tLeft / CFG.bsu.tStart;
        if (s.ty.sync) s.units.forEach((u, k2) => { // индикатор набора/разгрузки агрегата
          const d = u.rtgt != null && u.rr && (u.state === 'on' || u.state === 'stopping') ? u.rtgt - u.pref : 0, act = Math.abs(d) >= Math.max(0.3, u.pnom * 0.02);
          const e = document.querySelector('#sideBody [data-rmp="' + k2 + '"]'); if (e) { e.hidden = !act; e.classList.toggle('dn', d < 0); e.title = act ? (d > 0 ? 'Набор' : 'Разгрузка') + ': ещё ' + fmtDur(Math.abs(d) / u.rr) : ''; }
          if (act) { if (!u.rmpT || Math.sign(d) !== u.rmpS) { u.rmpT = Math.abs(d) / u.rr; u.rmpS = Math.sign(d); } u.rmpT = Math.max(u.rmpT, Math.abs(d) / u.rr); RG['ur.' + k2] = 1 - Math.abs(d) / u.rr / u.rmpT; } else u.rmpT = 0;
        });
        if (s.ty.sync) s.units.forEach((u, k2) => { const w = document.querySelector('#sideBody [data-usl="' + k2 + '"]'); if (w) { const f = clamp((u.state === 'on' || u.state === 'stopping') ? u.pm : 0, 0, u.pnom) / u.pnom; w.style.setProperty('--pm', (f * 100).toFixed(1) + '%'); w.style.setProperty('--pf', f.toFixed(4)); if (!ui.sliding && u.state === 'on') { w.style.setProperty('--pv', (u.pset / u.pnom).toFixed(4)); const inp = w.querySelector('input'); if (inp && document.activeElement !== inp && Math.abs(+inp.value - u.pset) >= +inp.step) inp.value = u.pset; } } });
        { const w = document.querySelector('#sideBody [data-stsl]'); if (w && s.ty.sync) { const r = sim.stationRange(s), p = s.units.reduce((a, u) => a + (u.state === 'on' || u.state === 'stopping' ? u.pm : 0), 0); w.style.setProperty('--pm', (clamp(p / (r.inst || 1), 0, 1) * 100).toFixed(1) + '%'); w.style.setProperty('--pf', clamp(p / (r.inst || 1), 0, 1).toFixed(4)); if (!ui.sliding) { const ps = s.units.reduce((a, u) => a + (u.state === 'on' ? u.pset : 0), 0); w.style.setProperty('--pv', clamp(ps / (r.inst || 1), 0, 1).toFixed(4)); } } }
        if (s.ty.sync) s.units.forEach((u, k2) => V['u.' + k2 + '.p'] = u.state === 'starting' ? (u.tLeft >= 120 ? Math.ceil(u.tLeft / 60) + ' мин' : Math.ceil(u.tLeft) + ' с') : f0(u.pm, u.pnom >= 100 ? 0 : 1) + (u.rtgt != null && (u.state === 'on' || u.state === 'stopping') && Math.abs(u.rtgt - u.pref) >= Math.max(0.3, u.pnom * 0.02) ? ' → ' + f0(u.rtgt, u.pnom >= 100 ? 0 : 1) : ''));
        V['st.sn'] = sim.stationSN(s).toFixed(2) + ' МВт';
        V['st.snsrc'] = b.live ? 'от шин станции' : (s.bsu && s.bsu.state === 'on') ? 'от ДГ пуска с нуля' : s.ty.blackStart ? 'собственный пусковой источник' : 'нет питания';
        if (s.bsu) V['st.bsu'] = s.bsu.n + ' × ' + s.bsu.unitP + ' МВт · ' + ({ off: 'резерв', starting: 'пуск ' + Math.ceil(s.bsu.tLeft) + ' с', on: 'в работе' })[s.bsu.state];
        else { V['st.av'] = f0(s.avail * s.unitP * s.nOn) + ' МВт (' + f0(s.avail * 100) + ' %)'; V['st.cur'] = f0(s.curtail) + ' МВт'; }
      }
      if (k === 'ss' || (k === 'ld' && mergedSS(i)) || (k === 'st' && mergedST(i))) {
        const s = k === 'ss' ? ui.ss[i] : k === 'ld' ? mergedSS(i) : mergedST(i);
        for (const bi of s.bis) { const b = sim.buses[bi]; V['ss.b.' + bi] = b.live ? (b.V * b.kv).toFixed(1) + ' кВ · ' + b.f.toFixed(2) + ' Гц' : 'нет напряжения'; }
        const sbb = subOf(s); if (sbb) V['ss.batt'] = Math.round(sbb.batt * 100) + ' %' + (sbb.opTok ? '' : ' — нет оперативного тока');
        for (const j of s.trs) { const br = sim.branches[j]; V['ss.t.' + j] = br.closed ? 'P ' + f0(br.P[0]) + ' МВт · загрузка ' + f0(br.load * 100) + ' %' : 'отключён'; if (br.rpn) V['ss.p.' + j] = 'РПН ' + (br.rpn.pos > 0 ? '+' : '') + br.rpn.pos; }
      }
      if (k === 'ld') { const l0 = sim.loads[i], b0 = sim.buses[l0.bi], ms0 = mergedSS(i); V['ld.u'] = uRow(b0); if (ms0) { const hv = ms0.bis.map(x => sim.buses[x]).sort((a, c) => c.kv - a.kv)[0]; V['ld.uh'] = uRow(hv); } }
      if (k === 'ld') { const l = sim.loads[i], live = sim.buses[l.bi].live; V['ld.p0'] = f0(l.P0, 1) + ' МВт'; V['ld.p'] = f0(live ? l.P : 0, 1) + ' МВт'; V['ld.q'] = f0(live ? l.Q : 0, 1) + ' Мвар'; V['ld.s'] = live ? f0(l.served * 100) + ' %' : 'нет напряжения'; }
    }
  }
  document.querySelectorAll('#sideBody [data-v]').forEach(e => { const v = V[e.dataset.v]; if (v != null && e.textContent !== v) e.textContent = v; });
  if (ui.sel && ui.sel.k === 'br') { const br = sim.branches[ui.sel.i]; if (br.repair) { RG['rep'] = 1 - (br.repair.until - sim.t) / br.repair.total; V['rep'] = fmtDur(br.repair.until - sim.t); } }
  if (ui.sel && ui.sel.k === 'ss') { const sb = subOf(ui.ss[ui.sel.i]); if (sb && sb.mobileEta) RG['mob'] = 1 - (sb.mobileEta - sim.t) / 1800; }
  { const tl = document.querySelector('#sideBody .timerline[data-ssid]'); if (tl && ui.mode !== 'build') { const sb = sim.subs.find(x => x.id === tl.dataset.ssid); if (sb && sb.rebuild) { RG['ssrb'] = 1 - (sb.rebuild.until - sim.t) / sb.rebuild.total; const b = tl.querySelector('[data-v="ss.rb"]'), t = fmtDur(sb.rebuild.until - sim.t); if (b && b.textContent !== t) b.textContent = t; } else if (!sb || !sb.rebuild) { ui.panelKey = ''; } } }
  document.querySelectorAll('#sideBody [data-ring]').forEach(e => { const v = RG[e.dataset.ring]; if (v != null) e.style.setProperty('--p', (clamp(v, 0, 1) * 100).toFixed(1) + '%'); });
  document.querySelectorAll('#sideBody [data-v="rep"]').forEach(e => { if (V.rep) e.textContent = V.rep; });
}

/* ---------------------------- ДЕЙСТВИЯ ---------------------------- */
function act(a) {
  const p = a.split(':');
  const br = id => sim.branches[sim.brIdx.get(id)];
  switch (p[0] === 'i' ? a : p[0]) {
    case 'open': sim.openBranch(br(p[1]), 'Диспетчер'); break;
    case 'close': sim.closeBranch(br(p[1]), 'Диспетчер'); break;
    case 'tap': { const b = br(p[1]); sim.setTap(b, b.rpn.pos + +p[2], 'Диспетчер'); break; }
    case 'rpnAuto': { const b = br(p[1]); b.rpn.auto = !b.rpn.auto; sim.addLog('Диспетчер', 'info', b.name + ': АРКТ ' + (b.rpn.auto ? 'введён (авто).' : 'выведен (ручное управление).')); break; }
    case 'shunt': sim.toggleShunt(sim.shunts[+p[1]]); break;
    case 'fault': {
      const type = $('#fType').value, pers = $('#fPers').checked, dEl = $('#fD');
      const t = p[1] === 'ss' ? { kind: 'bus', id: $('#fBus').value } : p[1] === 'bus' ? { kind: 'bus', id: p[2] } : { kind: 'line', id: p[2], d: dEl ? clamp(+dEl.value / 100, 0.01, 0.99) : 0.5 };
      sim.applyFault(t, type, pers); break;
    }
    case 'falseTrip': sim.falseTrip(br(p[1])); break;
    case 'disasm': { const dead = new Set(sim.buses.filter(b => !b.live).map(b => b.i)); if (!dead.size) { flash('Погашенных районов нет.'); break; } const n = sim.disassemble(dead); flash(n ? 'Разборка схемы: отключено ' + n + ' выключателей. Подавайте напряжение по частям от станции с пуском с нуля.' : 'Выключатели погашенных районов уже отключены.'); break; }
    case 'repair': if (p[1] === 'ss') { for (const b of ui.ss.find(x => x.id === p[2]).bis) sim.repair('bus', sim.buses[b].id); } else sim.repair(p[1] === 'bus' ? 'bus' : 'br', p[2]); break;
    case 'ustart': { const s = sim.stations[+p[1]]; sim.startUnit(s, s.units[+p[2]]); break; }
    case 'ustop': { const s = sim.stations[+p[1]]; sim.stopUnit(s, s.units[+p[2]]); break; }
    case 'utrip': { const s = sim.stations[+p[1]]; sim.addLog('Инструктор', 'warn', s.name + ' ' + s.units[+p[2]].name + ': аварийное отключение по команде инструктора.'); sim.tripUnit(s, s.units[+p[2]], 'инструктор'); break; }
    case 'allStart': { const s = sim.stations[+p[1]]; for (const u of s.units) if (u.state === 'off' || u.state === 'trip') sim.startUnit(s, u); break; }
    case 'vset': { const s = sim.stations[+p[1]]; sim.setVset(s, s.vset + +p[2]); break; }
    case 'arcmSt': { const s = sim.stations[+p[1]]; s.arcm = !s.arcm; sim.addLog('Диспетчер', 'info', s.name + (s.arcm ? ': подключена к АРЧМ.' : ': отключена от АРЧМ.')); break; }
    case 'vreOn': sim.vreConnect(sim.stations[+p[1]]); break;
    case 'vreOff': { const s = sim.stations[+p[1]]; sim.addLog('Инструктор', 'warn', s.name + ': отключение по команде инструктора.'); sim.tripVRE(s, 'инструктор'); break; }
    case 'gao': sim.gaoShed(sim.loads[+p[1]]); break;
    case 'rest1': sim.gaoRestore(sim.loads[+p[1]], false); break;
    case 'restAll': sim.gaoRestore(sim.loads[+p[1]], true); break;
    case 'trendBus': { const i = +p[1]; if (!sim.trendBuses.includes(i)) { sim.trendBuses.push(i); if (sim.trendBuses.length > 4) sim.trendBuses.shift(); sim.trend.fast = []; sim.trend.slow = []; } setTab('trend'); break; }
    case 'flag': sim.setFlag(p[1], !sim.flags[p[1]]); renderPA(); break;
    case 'startRes': { let n = 0; for (const s of sim.stations) if (s.ty.sync && s.ty.droop > 0) for (const u of s.units) if (u.state === 'off' || u.state === 'trip') { sim.startUnit(s, u); n++; } if (!n) flash('Резервных агрегатов нет.'); break; }
    case 'i:npp': {
      let best = null;
      for (const s of sim.stations) if (s.ty.sync) for (const u of s.units) if (u.state === 'on' && (!best || u.pm > best[1].pm)) best = [s, u];
      if (best) { sim.addLog('Инструктор', 'warn', 'Аварийное отключение ' + best[0].name + ' ' + best[1].name + '.'); sim.tripUnit(best[0], best[1], 'отключение турбины'); }
      break;
    }
    case 'i:wind': sim.windDrop(); break;
    case 'i:cloud': sim.cloudFront(); break;
    case 'i:blackout': sim.blackout(); break;
    case 'repair-line': { const b = br(p[1]), w = $('#repWire').value; if (sim.startRepair(b, w)) { const ml = ui.model.lines.find(l => l.id === b.id); if (ml) { ml.wire = w; saveModel(); } } break; }
    case 'bsuStart': sim.bsuStart(sim.stations[+p[1]]); break;
    case 'bsuStop': sim.bsuStop(sim.stations[+p[1]]); break;
    case 'tsn': sim.toggleTSN(sim.subs[+p[1]]); break;
    case 'mobile': sim.mobileDG(sim.subs[+p[1]]); break;
    case 'i:bf': sim.flags.nextBreakerFail = !sim.flags.nextBreakerFail; sim.addLog('Инструктор', 'warn', sim.flags.nextBreakerFail ? 'Задан отказ выключателя при следующем КЗ.' : 'Отказ выключателя снят.'); break;
    case 'i:reset': newSim({ fresh: true }); break;
  }
  renderSide(true);
  updateMap();
}

/* ---------------------------- ТРЕНДЫ ---------------------------- */
function drawTrends() {
  const data = ui.trendWin <= 600 ? sim.trend.fast : sim.trend.slow;
  if (!data.length) return;
  const tEnd = data[data.length - 1].t, tStart = tEnd - ui.trendWin;
  let i0 = data.length - 1; while (i0 > 0 && data[i0 - 1].t >= tStart) i0--;
  const pts = data.slice(i0);
  const css = getComputedStyle(document.documentElement);
  const C = n => css.getPropertyValue(n).trim();
  chart('#cF', pts, tStart, tEnd, [{ k: 'f', c: C('--accent'), n: 'f, Гц' }], { lo: 49.6, hi: 50.4, band: [[49.8, 50.2], [49.6, 50.4]], dec: 2, minSpan: 0.6 }, C);
  const types = new Set(sim.stations.map(s => s.type));
  const ps = [{ k: 'Pg', c: '#35d0ff', n: 'Генерация' }, { k: 'Pl', c: '#ff4fd8', n: 'Потребление' }, { k: 'NPP', c: '#ff6b5e', n: 'АЭС', w: 1 }, { k: 'TPP', c: '#a8a8a8', n: 'ТЭС', w: 1 }, { k: 'HPP', c: '#4f6dff', n: 'ГЭС', w: 1 }, { k: 'GTU', c: '#e8c547', n: 'ГТЭС', w: 1 }, { k: 'GPP', c: '#d8945a', n: 'ГПЭС', w: 1 }, { k: 'DG', c: '#c39bff', n: 'ДГУ', w: 1 }, { k: 'WIND', c: '#7fd6a8', n: 'ВЭС', w: 1 }, { k: 'PV', c: '#ffb86b', n: 'СЭС', w: 1 }].filter(x => x.k === 'Pg' || x.k === 'Pl' || types.has(x.k));
  chart('#cP', pts, tStart, tEnd, ps, { dec: 0, zero: true }, C);
  const vs = sim.trendBuses.map((bi, j) => ({ k: 'V', j, c: ['#4cc3e6', '#e8c547', '#b39dfa', '#7fd6a8'][j % 4], n: sim.buses[bi].name + ', %' }));
  chart('#cU', pts, tStart, tEnd, vs, { dec: 1, lo: 95, hi: 105 }, C);
}
function chart(sel, pts, t0, t1, series, opt, C) {
  const cv = $(sel); if (!cv) return;
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const val = (p, s) => s.k === 'V' ? p.V[s.j] : p[s.k];
  let lo = Infinity, hi = -Infinity;
  for (const p of pts) for (const s of series) { const v = val(p, s); if (v != null && isFinite(v) && v > 0) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
  if (!isFinite(lo)) { lo = 0; hi = 1; }
  if (opt.lo != null) { lo = Math.min(lo, opt.lo); hi = Math.max(hi, opt.hi); }
  if (opt.zero) lo = 0;
  if (opt.minSpan && hi - lo < opt.minSpan) { const m = (hi + lo) / 2; lo = m - opt.minSpan / 2; hi = m + opt.minSpan / 2; }
  const pad = (hi - lo) * 0.08 || 1; lo -= opt.zero ? 0 : pad; hi += pad;
  const L = 46, R = 8, T = 22, B = 18, w = W - L - R, h = H - T - B;
  const X = t => L + (t - t0) / (t1 - t0) * w, Y = v => T + (1 - (v - lo) / (hi - lo)) * h;
  g.font = '11px "IBM Plex Mono", ui-monospace, monospace';
  if (opt.band) { g.fillStyle = C('--bandA'); g.fillRect(L, Y(opt.band[0][1]), w, Y(opt.band[0][0]) - Y(opt.band[0][1])); g.strokeStyle = C('--warn'); g.setLineDash([3, 4]); g.globalAlpha = 0.6; for (const v of opt.band[1]) { if (v > lo && v < hi) { g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(L + w, Y(v)); g.stroke(); } } g.setLineDash([]); g.globalAlpha = 1; }
  // сетка
  g.strokeStyle = C('--grid2'); g.fillStyle = C('--muted'); g.lineWidth = 1;
  const steps = 4;
  for (let k = 0; k <= steps; k++) { const v = lo + (hi - lo) * k / steps, y = Y(v); g.beginPath(); g.moveTo(L, y); g.lineTo(L + w, y); g.stroke(); g.textAlign = 'right'; g.fillText(v.toFixed(opt.dec), L - 4, y + 4); }
  g.textAlign = 'center';
  const nt = clamp(Math.floor(w / 95), 1, 4);
  for (let k = 0; k <= nt; k++) { const t = t0 + (t1 - t0) * k / nt; g.textAlign = k === 0 ? 'left' : k === nt ? 'right' : 'center'; g.fillText(fmtTime(t).slice(0, ui.trendWin > 600 ? 5 : 8), X(t), H - 4); }
  // серии
  series.forEach(s => {
    g.strokeStyle = s.c; g.lineWidth = s.w || 2; g.beginPath(); let first = true;
    for (const p of pts) { const v = val(p, s); if (v == null || !isFinite(v) || v <= 0) { first = true; continue; } const x = X(p.t), y = Y(v); if (first) { g.moveTo(x, y); first = false; } else g.lineTo(x, y); }
    g.stroke();
    const lp = pts[pts.length - 1], lv = lp && val(lp, s);
    if (lv > 0) { g.fillStyle = s.c; g.beginPath(); g.arc(X(lp.t), Y(lv), 3, 0, 7); g.fill(); }
  });
  // легенда
  let x = L; g.textAlign = 'left'; g.font = '11.5px "IBM Plex Sans Condensed", sans-serif';
  series.forEach(s => { const lp = pts[pts.length - 1], v = lp ? val(lp, s) : null; const t = s.n + ' ' + (v != null ? v.toFixed(opt.dec) : ''); g.fillStyle = s.c; g.fillRect(x, 8, 10, 3); g.fillStyle = C('--fg2'); g.fillText(t, x + 14, 13); x += g.measureText(t).width + 26; });
}

/* ---------------------------- ЖУРНАЛ ---------------------------- */
function updateLog() {
  const list = $('#logList');
  const add = sim.log.filter(e => e.id > ui.lastLog);
  if (!add.length) return;
  if (ui.lastLog) soundForLog(add);
  ui.lastLog = add[add.length - 1].id;
  const frag = document.createDocumentFragment();
  for (const e of add) {
    const d = document.createElement('div');
    d.className = 'lg sev-' + e.sev + ' t-' + e.type;
    d.dataset.type = e.type;
    d.innerHTML = `<span class="lt">${fmtTime(e.t)}</span><span class="ly">${e.type}</span><span class="lx">${esc(e.text)}${e.why ? `<span class="lwhy"><b>Причина:</b> ${esc(e.why)}.${e.root ? ` <b>Корневая причина:</b> ${esc(e.root)}.` : ''}</span>` : ''}</span>`;
    if (!ui.logTypes.has(e.type)) d.hidden = true;
    frag.insertBefore(d, frag.firstChild);
  }
  list.insertBefore(frag, list.firstChild);
  while (list.children.length > 600) list.removeChild(list.lastChild);
  const last = add.filter(e => e.sev === 'alarm').pop();
  if (last) { const t = $('#ticker'); t.textContent = fmtTime(last.t).slice(0, 8) + '  ' + last.text; t.className = 'ticker on'; clearTimeout(ui.tk); ui.tk = setTimeout(() => t.className = 'ticker', 8000); }
}
function applyLogFilter() { document.querySelectorAll('#logList .lg').forEach(d => d.hidden = !ui.logTypes.has(d.dataset.type)); }

/* ---------------------------- ОЦЕНКА ---------------------------- */
function renderScore() {
  const sc = sim.score, p = sc.pen;
  const pct = sim.t > 0 ? sc.normalTime / sim.t * 100 : 100;
  let h = `<div class="score"><div class="sbig"><span>Оценка</span><b>${f0(sc.value)}</b><small>из ${CFG.score.start}</small></div>
  <div class="sgrid">${[['Частота', p.f], ['Напряжение', p.u], ['Перегрузки', p.ovl], ['Недоотпуск', p.ens], ['Погашения', p.blackout]].map(([n, v]) => `<div><span>${n}</span><b>−${f0(v)}</b></div>`).join('')}<div><span>Бонусы</span><b class="okc">+${f0(sc.bonus)}</b></div>
  <div><span>Нормальный режим</span><b>${f0(pct)} %</b></div><div><span>Недоотпуск, МВт·ч</span><b>${f0(sc.ensMWh, 1)}</b></div></div></div>
  <h3>Нарушения</h3><div class="viol">`;
  const vs = sc.viol.slice().reverse().slice(0, 80);
  if (!vs.length) h += `<p class="hint">Нарушений нет.</p>`;
  for (const v of vs) h += `<div class="${v.t1 ? '' : 'act'}"><span class="lt">${fmtTime(v.t0).slice(0, 8)}${v.t1 ? '–' + fmtTime(v.t1).slice(0, 8) : ' · идёт'}</span><span>${esc(v.text)}</span><span class="ref">${esc(v.ref)}</span></div>`;
  h += `</div><p class="hint">Штрафы: |Δf| > 0,2 Гц — 1/с, > 0,4 Гц — ещё 4/с; U вне пределов — 0,2/с на шину; перегрузка — 0,5/с; недоотпуск — 0,5 за МВт·ч с весом категории (I×3, II×2, III×1); погашение города или завода — 100. Восстановление за 15 мин — бонус 30. Ссылки на документы — типовые, уточнить.</p>`;
  $('#paneScore').innerHTML = h;
}
/* ---------------------------- РЗА и ПА ---------------------------- */
function renderPA() {
  const pa = CFG.pa, F = sim.flags;
  const dev = [
    ['achr', 'АЧР-I', `${pa.achr1.f.length} очередей ${pa.achr1.f[0]}…${pa.achr1.f[pa.achr1.f.length - 1]} Гц, ${pa.achr1.t} с. Объём ~45 % нагрузки городов.`],
    ['achr', 'АЧР-II', `${pa.achr2.f} Гц, ${pa.achr2.t[0]}…${pa.achr2.t[pa.achr2.t.length - 1]} с, совмещена с АЧР-I.`],
    ['chapv', 'ЧАПВ', `f ≥ ${pa.chapv.f} Гц, ${pa.chapv.t[pa.chapv.t.length - 1]}…${pa.chapv.t[0]} с.`],
    ['dar', 'ДАР по ФОБ АЭС', 'Отключение спецочереди нагрузки (заводы, 10 % городов) при отключении блока АЭС.'],
    ['chda', 'ЧДА ГПЭС', `f < ${pa.chda.f} Гц, ${pa.chda.t} с — выделение ГПЭС с заводом «Нефтехимический».`],
    ['aopch', 'АОПЧ', pa.aopch.map(s => s.f + ' Гц → ' + ({ IRT: 'ИРТ АЭС', WIND: 'откл. ВЭС', PV: 'откл. СЭС', OG: 'ОГ блока АЭС' }[s.act])).join('; ')],
    ['aosn', 'АОСН', `U < ${pa.aosn.u * 100} % Uном на шинах питающей ПС, ${pa.aosn.t} с, ступени по ${pa.aosn.step * 100} %.`],
    ['aopn', 'АОПН', `U > ${pa.aopn.kV500} кВ на шинах 500 кВ, ${pa.aopn.t} с — отключение ВЛ-500.`],
    ['aopo', 'АОПО', `${Math.round(pa.aopo.act * 100)} % — ${pa.aopo.tAct} с: ОН или разгрузка; ${Math.round(pa.aopo.trip * 100)} % — ${pa.aopo.tTrip} с: отключение.`],
    ['lapnu', 'ЛАПНУ сечения АЭС', `ФОЛ ВЛ-500 АЭС + КПР: P > ${pa.lapnu.pDRT} МВт — ДРТ ${pa.lapnu.dDRT} МВт/блок; 1 ВЛ в работе и P > ${pa.lapnu.pOG} — ОГ.`],
    ['alar', 'АЛАР', `Угол в сечении > ${pa.alar.sepDeg}° (асинхронный режим) — деление сети. Предупреждение > ${pa.alar.warnDeg}°.`],
    ['uprot', 'Защиты потребителей по U', `ЗНН: U < ${pa.uprot.lo1.u * 100} % — ${pa.uprot.lo1.t} с, ступени по ${pa.uprot.lo1.step * 100} %; < ${pa.uprot.lo2.u * 100} % — ${pa.uprot.lo2.t} с, вся II–III категория; < ${pa.uprot.lo3.u * 100} % — ${pa.uprot.lo3.t} с, всё (I категория — на АВР). ЗПН: U > ${pa.uprot.hi1.u * 100} % — ${pa.uprot.hi1.t} с, половина; > ${pa.uprot.hi2.u * 100} % — ${pa.uprot.hi2.t} с, всё. Уровни — на шинах НН потребителя.`],
    ['zmn', 'ЗМН двигателей', `U < ${pa.zmn.u * 100} %, ${pa.zmn.t} с — отключение неответственных двигателей заводов.`],
    ['arcm', 'АРЧМ', `Вторичное регулирование частоты и помощник диспетчера: держит 50 Гц, пускает и останавливает резерв, ограничивает ВИЭ при избытке, синхронизирует острова, компенсирует ваши уставки другими станциями.`]
  ];
  let h = `<div class="pagrid">`;
  for (const [k, n, d] of dev) h += `<div class="pa ${F[k] ? 'on' : 'off'}"><button data-act="flag:${k}">${F[k] ? 'В работе' : 'Выведена'}</button><b>${n}</b><span>${d}</span></div>`;
  h += `</div><p class="hint">Все уставки — типовые. Источники для уточнения: Электросетевые правила РК (приказ МЭ РК №210), Правила по предотвращению аварийных нарушений в ЕЭС РК и их ликвидации, ПТЭ (№247), ПУЭ РК (№230), стандарты СО ЕЭС по АЧР/ЧАПВ/АОПО/АЛАР.</p>`;
  $('#panePA').innerHTML = h;
}
function setTab(t) {
  ui.tab = t;
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  document.querySelectorAll('.pane').forEach(p => p.hidden = p.dataset.pane !== t);
  if (t === 'score') renderScore();
  if (t === 'pa') renderPA();
  if (t === 'trend') drawTrends();
}

/* ---------------------------- КОНСТРУКТОР ---------------------------- */
const TOOLS = [
  ['ss', 'Подстанция'],
  ['cons', 'Потребитель'],
  ['NPP', 'АЭС'], ['TPP', 'ТЭС'], ['HPP', 'ГЭС'], ['GTU', 'ГТЭС'], ['GPP', 'ГПЭС'], ['WIND', 'ВЭС'], ['PV', 'СЭС'],
  ['line', 'Линия'], ['del', 'Удалить']
];
/* класс городского потребителя по мощности: до 200 МВт — деревня, до 1 ГВт — город, выше — мегаполис */
const ldCls = P => P <= 200 ? 'village' : P <= 1000 ? 'city' : 'mega';
const LD_CLS_NAME = { village: 'Деревня', city: 'Город', mega: 'Мегаполис', plant: 'Производство' };
function ldClassName(o) { return LD_CLS_NAME[o.type === 'plant' ? 'plant' : ldCls(+o.ppeak || 0)]; }
function ldReclass(o) { if (o.type !== 'plant') o.type = (+o.ppeak || 0) <= 200 ? 'village' : 'city'; }
const SS_KV = { ss500: [500, 220], ss220: [220, 110], ss220_10: [220, 10], ss110: [110, 10], ss110_35: [110, 35], ss35: [35, 10] };
const ST_KV = { NPP: 500, TPP: 220, HPP: 220, GTU: 220, DG: 10, GPP: 110, WIND: 220, PV: 110 };
function buildPanel() {
  mergedRedirect();
  let h = `<h2>Конструктор</h2>` + (ui.sel ? '' : miniMapHTML()) + `<p class="hint">Модель на паузе. Выберите инструмент и щёлкните по схеме. Объекты перетаскиваются. Схема сохраняется в браузере. Кнопка «Применить и запустить» запускает расчёт с новой схемой.</p><div class="tools">`;
  for (const [k, n] of TOOLS) h += `<button data-tool="${k}" class="${ui.tool === k ? 'on' : ''}">${n}</button>`;
  h += `</div><div class="toolhint">${toolHint()} <button class="sm keepbtn ${ui.toolKeep ? 'on' : ''}" data-keep="1" title="Инструмент остаётся нажатым после постройки">Серия: ${ui.toolKeep ? 'вкл' : 'выкл'}</button></div>`;
  if (ui.tool === 'line') h += lineOptForm();
  if (ui.sel) h += editorForm();
  if (ui.sel && (ui.sel.k === 'ld' || ui.sel.k === 'st')) { const ms = ui.sel.k === 'ld' ? mergedSS(ui.sel.i) : mergedST(ui.sel.i); if (ms) h += `<h3>Своя подстанция</h3>` + ssUpgradeBtn(ms.id); }
  h += `<div class="btns sep"><button class="primary" data-bact="apply">Применить и запустить</button></div>
  <p class="hint">Сохранить и открыть схему — кнопки «Сохранить» и «Открыть» вверху.</p>
  <h3>Готовые схемы</h3><div class="btns"><button data-bact="preset:simple">Простая (2 станции, 3 ПС)</button><button data-bact="preset:extended">Расширенная (5 станций, 12 ПС)</button></div>
  <p class="hint">Загрузка готовой схемы заменяет текущую. Нажмите кнопку дважды для подтверждения.</p>`;
  return h;
}
/* ---- мини-карта энергосистемы: вся схема и рамка видимой части; касание или тяга — перейти ---- */
function miniBox() {
  const f = ui.fitBox || { x: 0, y: 0, w: 1560, h: 900 }, px = f.w * 0.06, py = f.h * 0.08;
  let x = f.x - px, y = f.y - py, w = f.w + 2 * px, h = f.h + 2 * py;
  const ar = 0.56; if (h / w < ar) { const nh = w * ar; y -= (nh - h) / 2; h = nh; } else { const nw = h / ar; x -= (nw - w) / 2; w = nw; }
  return { x, y, w, h };
}
function miniMapHTML() {
  if (!sim || !ui.el || !ui.el.br) return '';
  const b = miniBox(), k = b.w / 360, KC = { 500: '#ff6b5e', 220: '#e8c547', 110: '#4cc3e6', 35: '#d8945a', 10: '#b39dfa' };
  let g = '';
  sim.branches.forEach((br, j) => { const o = ui.el.br[j]; if (!o || !o.P || br.kind !== 'line') return;
    g += `<polyline points="${o.P.map(p => p[0].toFixed(0) + ',' + p[1].toFixed(0)).join(' ')}" stroke="${KC[br.kv] || '#8aa'}" stroke-width="${(br.kv >= 500 ? 2.6 : br.kv >= 220 ? 2 : 1.4) * k}" fill="none" opacity="${br.closed === false ? .35 : .9}"/>`; });
  const dot = (o, c, r, t) => `<circle cx="${o.x.toFixed(0)}" cy="${o.y.toFixed(0)}" r="${(r * k).toFixed(1)}" fill="${c}" stroke="#0b1014" stroke-width="${(0.8 * k).toFixed(1)}"><title>${esc(t)}</title></circle>`;
  for (const s of ui.ss) if (s.mld == null && s.mst == null) g += dot(s, '#7fa7c4', 3.2, s.name);
  for (const l of sim.loads) g += dot(l, sim.buses[l.bi].live ? '#f0a35a' : '#5a5f66', 4, l.name);
  for (const st of sim.stations) g += dot(st, sim.buses[st.bi].live ? '#3fd08a' : '#5a5f66', 4.6, st.name);
  const lbl = (o, t) => `<text x="${o.x.toFixed(0)}" y="${(o.y - 7 * k).toFixed(0)}" font-size="${(8.5 * k).toFixed(1)}" fill="#a9bcc8" text-anchor="middle" paint-order="stroke" stroke="#0a1116" stroke-width="${(2.2 * k).toFixed(1)}">${esc(t.length > 16 ? t.slice(0, 15) + '…' : t)}</text>`;
  if (sim.stations.length + sim.loads.length <= 30) { for (const st of sim.stations) g += lbl(st, shortName(st.name)); for (const l of sim.loads) g += lbl(l, shortName(l.name)); }
  return `<div class="minimap" title="Мини-карта: коснитесь, чтобы перейти к месту схемы"><svg id="miniMap" viewBox="${b.x.toFixed(0)} ${b.y.toFixed(0)} ${b.w.toFixed(0)} ${b.h.toFixed(0)}" preserveAspectRatio="xMidYMid meet">${g}<rect id="miniView" fill="rgba(76,195,230,.10)" stroke="#4cc3e6" stroke-width="${(1.5 * k).toFixed(1)}" rx="${(3 * k).toFixed(1)}"/></svg><span class="mmcap">Мини-карта ЭС · коснитесь, чтобы перейти</span></div>`;
}
function miniMapSync() {
  const r = document.getElementById('miniView'); if (!r || !ui.view) return;
  const v = ui.view, b = miniBox(), x = Math.max(b.x, v.x), y = Math.max(b.y, v.y), w = Math.min(b.x + b.w, v.x + v.w) - x, h = Math.min(b.y + b.h, v.y + v.h) - y;
  const a = [x, y, Math.max(0, w), Math.max(0, h)].map(n => n.toFixed(0)).join(' ');
  if (r.dataset.a !== a) { r.dataset.a = a; const [q, e, ww, hh] = a.split(' '); r.setAttribute('x', q); r.setAttribute('y', e); r.setAttribute('width', ww); r.setAttribute('height', hh); }
}
function miniMapGo(ev) {
  const svg = document.getElementById('miniMap'); if (!svg || !ui.view) return;
  const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
  const p = pt.matrixTransform(svg.getScreenCTM().inverse());
  ui.view.x = p.x - ui.view.w / 2; ui.view.y = p.y - ui.view.h / 2; applyView(); miniMapSync();
}
document.addEventListener('pointerdown', ev => {
  if (!ev.target.closest || !ev.target.closest('#miniMap')) return;
  ev.preventDefault(); miniMapGo(ev);
  const mv = e => miniMapGo(e), up = () => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); };
  document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
});
setInterval(miniMapSync, 200);
function lineOptForm() {
  const o = ui.lineOpt, kv = o.kv === 'auto' ? null : +o.kv;
  const wires = Object.keys(CFG.wires).filter(w => !kv || CFG.wires[w].kvs.includes(kv));
  if (o.wire !== 'auto' && !wires.includes(o.wire)) o.wire = 'auto';
  return `<h3>Тип линии</h3><div class="form">
    <label>Класс напряжения<select data-lo="kv">${[['auto', 'по общим шинам'], ['500', '500 кВ'], ['220', '220 кВ'], ['110', '110 кВ'], ['35', '35 кВ'], ['10', '10 кВ']].map(([v, t]) => `<option value="${v}" ${o.kv === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label>Провод / кабель<select data-lo="wire"><option value="auto">авто — по нагрузке</option>${wires.map(w => `<option ${o.wire === w ? 'selected' : ''}>${esc(w)}</option>`).join('')}</select></label>
    <label>Число цепей<select data-lo="n"><option ${o.n == 1 ? 'selected' : ''}>1</option><option ${o.n == 2 ? 'selected' : ''}>2</option></select></label></div>
    ${ui.pick && ui.pick.pts ? '<div class="btns"><button data-bact="cancelLine">Отменить линию</button></div>' : ''}
    <p class="hint">ВЛ — воздушная линия (провод АС). КЛ — кабель: большая ёмкость, нет провиса и перекрытия на деревья. Длина считается по трассе, её можно изменить в параметрах линии.</p>`;
}
const SAVES_KEY = 'eesim.saves.v1';
function readLocalSaves() { try { return JSON.parse(localStorage.getItem(SAVES_KEY) || '{}') || {}; } catch (e) { return {}; } }
function readSaves() { // схемы этого устройства + облачные (новее — главнее)
  const sv = readLocalSaves();
  if (typeof CLOUD !== 'undefined') for (const [n, c] of Object.entries(CLOUD.saves)) if (!sv[n] || sv[n].t < c.t) { try { sv[n] = { t: c.t, model: JSON.parse(c.json), cloud: true }; } catch (e) { } }
  return sv;
}
function writeSaves(o) { try { localStorage.setItem(SAVES_KEY, JSON.stringify(o)); return true; } catch (e) { return false; } }
function schemesForm(mode) { // mode: 'save' — сохранение; 'open' — загрузка сохранений
  const sv = readSaves(), names = Object.keys(sv).sort((a, b) => sv[b].t - sv[a].t);
  const cnt = m => m.stations.length + ' ст. · ' + (m.substations || []).length + ' ПС · ' + m.loads.length + ' потр.';
  if (mode !== 'open') {
    let h = `<h3 class="mh">Сохранить схему</h3><div id="cloudSt" class="cloudst"></div><div class="frow"><input id="saveName" type="text" placeholder="Название схемы" value="${esc(ui.saveName || '')}" style="flex:1;min-width:0;margin:0"><button class="primary" data-bact="save:">Сохранить</button></div>`;
    h += `<p class="hint">${names.length ? 'Схема с таким же названием будет перезаписана. Сохранено схем: ' + names.length + '. Открыть их — кнопка «Загрузить».' : 'Введите название и нажмите «Сохранить».'}</p>`;
    h += `<details class="io"><summary>Перенос на другое устройство</summary><p class="hint">Скопируйте текст схемы и вставьте его на другом устройстве через «Загрузить».</p><div class="btns"><button data-bact="export">Копировать текст схемы</button></div></details>`;
    return h;
  }
  let h = `<h3 class="mh">Загрузить схему</h3><div id="cloudSt" class="cloudst"></div>`;
  if (!names.length) h += `<p class="hint">Сохранённых схем нет. Сохраните схему кнопкой «Сохранить».</p>`;
  else {
    h += `<div class="saves">`;
    for (const n of names) {
      h += `<div class="sv"><div><b>${esc(n)}</b><span>${schemeCnt(sv[n].model)} · ${fmtT(sv[n].t)}${sv[n].cloud ? ' · ☁ из облака' : ''}</span></div>
      <button data-bact="load:${esc(n)}">Загрузить</button><button class="danger sm" data-bact="delsave:${esc(n)}" aria-label="Удалить">✕</button></div>`;
    }
    h += `</div>`;
  }
  h += `<details class="io"><summary>Из файла или текста</summary>
    <div class="btns"><label class="filebtn">Открыть файл .json<input type="file" id="importFile" accept=".json,application/json,text/plain" hidden></label></div>
    <textarea id="schemeText" rows="4" placeholder="Вставьте сюда текст схемы" spellcheck="false"></textarea>
    <div class="btns"><button data-bact="import">Загрузить из текста</button></div></details>`;
  return h;
}
function renderSchemes(force) { const m = $('#schemeMenu'); if (m && !m.hidden && (force || !m.contains(document.activeElement)) && !$('#saveAsk')) { m.innerHTML = schemesForm(ui.schemeBtn === 'btnOpen' ? 'open' : 'save'); if (typeof syncCloudBadge === 'function') syncCloudBadge(); } }
function loadSchemeObj(m, label) {
  if (!m || !Array.isArray(m.buses) || !Array.isArray(m.lines) || !Array.isArray(m.stations) || !Array.isArray(m.loads)) { flash('Текст не является схемой тренажёра.'); return false; }
  m.trafos = m.trafos || []; m.shunts = m.shunts || []; m.substations = m.substations || []; m.pa = m.pa || {}; m.version = 4;
  ui.model = m; saveModel(); ui.view = null; ui.dirtyModel = false; ui.sel = null; ui.saveName = label || '';
  const bm = ui.mode === 'build'; rebuildFromModel(bm, true); if (!bm) renderSide(true);
  $('#schemeMenu').hidden = true;
  flash('Схема «' + (label || 'без названия') + '» открыта.');
  return true;
}
const BACKUP_NAME = '⟲ До последней загрузки';
const schemeCnt = m => m.stations.length + ' ст. · ' + (m.substations || []).length + ' ПС · ' + m.loads.length + ' потр. · ' + m.lines.length + ' ЛЭП';
const fmtT = t => { const d = new Date(t); return d.toLocaleDateString('ru-RU') + ' ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }); };
function schemeAsk(name, old) { // явный вопрос о замене прямо в окне, без таймера
  const f = $('#schemeMenu'); let q = $('#saveAsk'); if (q) q.remove();
  q = document.createElement('div'); q.id = 'saveAsk'; q.className = 'saveask';
  q.innerHTML = `<p>Схема «${esc(name)}» уже есть:<br><span>${schemeCnt(old.model)} · ${fmtT(old.t)}</span><br>Сейчас: <span>${schemeCnt(ui.model)}</span></p><div class="btns"><button class="primary" data-bact="saveov:${esc(name)}">Заменить</button><button data-bact="saveno">Отмена</button></div>`;
  const row = f.querySelector('.frow'); (row ? row.after(q) : f.appendChild(q));
}
function doSaveScheme(name) {
  const loc = readLocalSaves(), t = Date.now(), json = JSON.stringify(ui.model);
  loc[name] = { t, model: JSON.parse(json) };
  ui.saveName = name;
  const okL = writeSaves(loc), chk = okL && (readLocalSaves()[name] || {}).t === t;
  const q = $('#saveAsk'); if (q) q.remove();
  const msg = 'Схема «' + name + '» сохранена (' + schemeCnt(ui.model) + ')';
  if (!chk) flash('Браузер не дал сохранить схему. Скопируйте текст схемы: «Сохранить» → «Перенос на другое устройство».');
  else if (CLOUD.db) cloudPutSave(name, t, json).then(ok => { if (ok) flash(msg + ' на этом устройстве и в облаке.'); else { flash(msg + ' только на этом устройстве. Облако не приняло схему — повторю позже.'); setTimeout(() => cloudPutSave(name, t, json), 15000); } });
  else flash(msg + ' на этом устройстве. Облако недоступно — на других устройствах её не будет.');
  renderSchemes(true);
}
function backupBeforeLoad(n) { // перед загрузкой — копия текущей схемы, чтобы её можно было вернуть
  if (n === BACKUP_NAME) return;
  try { const loc = readLocalSaves(); loc[BACKUP_NAME] = { t: Date.now(), model: JSON.parse(JSON.stringify(ui.model)) }; writeSaves(loc); } catch (e) { }
}
function schemeAction(a) {
  if (a.startsWith('save:') || a.startsWith('saveov:')) {
    const ov = a.startsWith('saveov:'), name = ov ? a.slice(7) : ($('#saveName').value || '').trim();
    if (!name) { flash('Введите название схемы.'); $('#saveName').focus(); return; }
    const sv = readSaves(), old = sv[name];
    // замена без вопроса — только для схемы, которая сейчас открыта под этим именем
    if (old && !ov && ui.saveName !== name) { schemeAsk(name, old); return; }
    doSaveScheme(name); return;
  }
  if (a === 'saveno') { const q = $('#saveAsk'); if (q) q.remove(); return; }
  if (a.startsWith('load:')) { const n = a.slice(5), sv = readSaves(); if (sv[n]) { backupBeforeLoad(n); loadSchemeObj(JSON.parse(JSON.stringify(sv[n].model)), n); } return; }
  if (a.startsWith('delsave:')) {
    const n = a.slice(8);
    if (ui.confirmDel !== n) { ui.confirmDel = n; flash('Нажмите ✕ ещё раз, чтобы удалить «' + n + '».'); setTimeout(() => ui.confirmDel = null, 4000); return; }
    const sv = readLocalSaves(); delete sv[n]; writeSaves(sv); cloudDelSave(n); delete CLOUD.saves[n]; ui.confirmDel = null; flash('Схема «' + n + '» удалена.'); renderSchemes(); return;
  }
  if (a === 'export') {
    const txt = JSON.stringify(ui.model); let ta = $('#schemeText');
    if (!ta) { ta = document.createElement('textarea'); ta.id = 'schemeText'; ta.rows = 3; ta.spellcheck = false; ($('#schemeMenu details.io') || $('#schemeMenu')).appendChild(ta); }
    ta.value = txt;
    const ok = () => flash('Текст схемы скопирован в буфер обмена.');
    const fb = () => { ta.focus(); ta.select(); flash('Текст выделен в поле ниже. Скопируйте его вручную.'); };
    try { navigator.clipboard.writeText(txt).then(ok, fb); } catch (e) { fb(); }
    return;
  }
  if (a === 'import') {
    const t = ($('#schemeText').value || '').trim();
    if (!t) { flash('Вставьте текст схемы в поле.'); return; }
    try { loadSchemeObj(JSON.parse(t), 'импорт'); } catch (e) { flash('Текст не читается: ' + e.message); }
  }
}
function toolHint() {
  const t = ui.tool;
  if (!t) return 'Инструмент не выбран. Щёлкните объект, чтобы изменить его параметры.';
  if (t === 'ss') return 'Щёлкните на свободном месте карты. Откроется окно: напряжения ВН и НН, мощность трансформаторов.';
  if (SS_KV[t]) return 'Щёлкните на свободном месте. Будет создана подстанция с двумя трансформаторами.';
  if (['cons', 'city', 'plant', 'village'].includes(t)) return 'Щёлкните подстанцию, чтобы подключить потребителя к её шинам НН. Или щёлкните свободное место: потребитель будет без питания.';
  if (ST_KV[t]) return 'Щёлкните на свободном месте. Станция получит ОРУ ' + ST_KV[t] + ' кВ. Затем соедините её линией с подстанцией.';
  if (t === 'line') return ui.pick ? (ui.pick.ld != null ? 'Щёлкните подстанцию, к которой подключить потребителя.' : 'Щёлкайте по свободному месту — это точки излома (' + ui.pick.pts.length + '). Повторное касание начального объекта удаляет последнюю точку. Щёлкните второй объект, чтобы закончить.') : 'Щёлкните подстанцию или станцию — начало линии. Потребитель подключается к подстанции напрямую.';
  if (t === 'del') return 'Щёлкните объект для удаления: линию, подстанцию, станцию, потребителя. Касание связи «подстанция — потребитель» отключает потребителя. Двухцепная линия удаляется по одной цепи.';
  return '';
}
function mFind(k, i) {
  const m = ui.model;
  if (k === 'ss') return { arr: m.substations, o: m.substations.find(x => x.id === ui.ss[i].id) };
  if (k === 'bus') return { arr: m.buses, o: m.buses.find(x => x.id === sim.buses[i].id) };
  if (k === 'st') return { arr: m.stations, o: m.stations.find(x => x.id === sim.stations[i].id) };
  if (k === 'ld') return { arr: m.loads, o: m.loads.find(x => x.id === sim.loads[i].id) };
  if (k === 'sh') return { arr: m.shunts, o: m.shunts.find(x => x.id === sim.shunts[i].id) };
  if (k === 'br') { const b = sim.branches[i]; if (b.kind === 'line') return { arr: m.lines, o: m.lines.find(x => x.id === b.id) }; return { arr: m.trafos, o: m.trafos.find(x => x.id === b.id) }; }
  return {};
}
function fld(lbl, key, val, type, extra) {
  if (type === 'select') return `<label>${lbl}<select data-f="${key}">${extra.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${v == val ? 'selected' : ''}>${esc(t)}</option>`; }).join('')}</select></label>`;
  if (type === 'check') return `<label class="ck"><input type="checkbox" data-f="${key}" ${val ? 'checked' : ''}> ${lbl}</label>`;
  return `<label>${lbl}<input data-f="${key}" type="${type || 'text'}" value="${esc(val == null ? '' : val)}" ${extra || ''}></label>`;
}
function editorForm() {
  const { k } = ui.sel, { o } = mFind(k, ui.sel.i);
  if (!o) return '';
  let h = `<h3>Параметры</h3><div class="form">` + fld('Название', 'name', o.name);
  if (k === 'ss') {
    const s = ui.ss[ui.sel.i];
    h += `</div><div class="sub">Шины: ${s.bis.map(b => sim.buses[b].kv + ' кВ').join(', ')}</div><h3>Трансформаторы</h3><div class="list">`;
    for (const j of s.trs) h += `<a data-sel="br:${j}">${esc(sim.branches[j].name)}</a>`;
    h += `</div><div class="btns"><button data-bact="addT">Добавить трансформатор</button></div>` + ssUpgradeBtn(s.id);
    return h;
  }
  if (k === 'bus') h += `<div class="sub">Класс напряжения ${o.kv} кВ</div>`;
  if (k === 'br' && o.len != null) {
    const kv = sim.branches[ui.sel.i].kv;
    h += fld('Длина, км', 'len', o.len, 'number', 'min="0.5" step="0.5"') + fld('Провод / кабель', 'wire', o.wire || CFG.defaultWire[kv], 'select', Object.keys(CFG.wires).filter(w => CFG.wires[w].kvs.includes(kv))) + fld('Нормально отключена', 'open', o.open, 'check');
    h += `</div><h3>Трасса</h3><p class="hint">Тяните круглые точки, чтобы изменить трассу. Тяните маленькие «+» между точками, чтобы добавить излом. Касание точки удаляет её.</p><div class="btns"><button data-bact="straight">Спрямить</button><button data-bact="relen">Длина по трассе</button></div><div class="form">`;
  }
  if (k === 'br' && o.snom != null) h += fld('Sном, МВА', 'snom', o.snom, 'number', 'min="1"') + fld('uк, %', 'uk', o.uk, 'number', 'min="3" step="0.5"') + fld('РПН', 'rpnOn', !!o.rpn, 'check') + (o.rpn ? fld('Уставка U НН, о.е.', 'rpnV', o.rpn.vset, 'number', 'step="0.005"') + fld('АРКТ авто', 'rpnAuto', o.rpn.auto, 'check') : '');
  if (k === 'st') h += fld('Тип', 'type', o.type, 'select', ['NPP', 'TPP', 'HPP', 'GTU', 'GPP', 'WIND', 'PV'].map(t => [t, CFG.gen[t].label])) + fld('Число агрегатов', 'n', o.n, 'number', 'min="1" max="120"') + fld('Мощность агрегата, МВт', 'unitP', o.unitP || CFG.gen[o.type].unitP, 'number', 'min="0.5" step="0.5"') + fld('Уставка U, о.е.', 'vset', o.vset, 'number', 'step="0.005"') + (CFG.gen[o.type].sync ? (() => { const b = autoBSU(CFG.gen[o.type], o.unitP || CFG.gen[o.type].unitP); return `</div><h3>ДГ пуска с нуля (Black Start Unit)</h3><p class="hint">${b ? 'Рассчитано автоматически: ' + b.n + ' × ' + b.unitP + ' МВт. Нужно на пуск одного агрегата ' + b.need.toFixed(1) + ' МВт (собственные нужды станции + пусковые нужды агрегата), запас 15 %.' : 'Не требуется.'}</p><div class="form">`; })() : '');
  const ms = k === 'ld' ? mergedSS(ui.sel.i) : null;
  if (k === 'ld') h += (ms ? '' : fld('Питание от', 'feed', loadFeed(o), 'select', [['', '— не подключён —'], ...ui.model.substations.map(x => [x.id, x.name])])) + fld('Вид', 'type', o.type === 'plant' ? 'plant' : 'city', 'select', [['city', 'Город'], ['plant', 'Производство']]) + `<p class="hint">Класс: <b>${ldClassName(o)}</b> (город: до 200 МВт — деревня, до 1 ГВт — город, выше — мегаполис)</p>` + fld('Pмакс, МВт', 'ppeak', o.ppeak, 'number', 'min="0.1"') + fld('cos φ', 'pf', o.pf, 'number', 'min="0.6" max="1" step="0.01"') + fld('Доля I категории', 'catI', o.catI, 'number', 'min="0" max="1" step="0.05"') + fld('Доля ДАР', 'dar', o.dar, 'number', 'min="0" max="1" step="0.05"') + fld('Доля ЗМН', 'zmn', o.zmn, 'number', 'min="0" max="1" step="0.05"') + fld('Доля АЧР', 'achr', o.achr, 'number', 'min="0" max="1" step="0.05"');
  if (k === 'sh') h += fld('Q, Мвар (+БСК / −реактор)', 'q', o.q, 'number');
  const mst = k === 'st' ? mergedST(ui.sel.i) : null;
  if (mst) {
    h += `</div><h3>Своё ОРУ: ${esc(mst.name)}</h3><div class="sub">Шины: ${mst.bis.map(b => sim.buses[b].kv + ' кВ').join(', ')}. Станция и её подстанция — один объект.</div><div class="list">`;
    for (const j of mst.trs) h += `<a data-sel="br:${j}">${esc(sim.branches[j].name)}</a>`;
    return h + `</div>`;
  }
  if (ms) {
    h += `</div><h3>Своя подстанция: ${esc(ms.name)}</h3><div class="sub">Шины: ${ms.bis.map(b => sim.buses[b].kv + ' кВ').join(', ')}. Подстанция и потребитель — один объект. Линии подключайте к нему инструментом «Линия».</div><div class="list">`;
    for (const j of ms.trs) h += `<a data-sel="br:${j}">${esc(sim.branches[j].name)}</a>`;
    return h + `</div>`;
  }
  return h + `</div>`;
}
function editField(key, v, chk) {
  const { o } = mFind(ui.sel.k, ui.sel.i); if (!o) return;
  const num = x => { const n = parseFloat(String(x).replace(',', '.')); return isFinite(n) ? n : 0; };
  if (key === 'feed') { setFeed(o, v); saveModel(); const sel = ui.sel, id = o.id; rebuildFromModel(ui.mode === 'build'); const li = sim.loads.findIndex(x => x.id === id); ui.sel = li >= 0 ? { k: 'ld', i: li } : null; renderSide(true); updateMap(); return; }
  if (key === 'name') { o.name = v; }
  else if (key === 'wire') o.wire = v;
  else if (key === 'type') { o.type = v; if (o.unitP) delete o.unitP; }
  else if (key === 'open') o.open = chk;
  else if (key === 'rpnOn') o.rpn = chk ? { min: -9, max: 9, step: 1.78, auto: true, vset: 1.05, pos: 0 } : null;
  else if (key === 'rpnV') o.rpn.vset = num(v);
  else if (key === 'rpnAuto') o.rpn.auto = chk;
  else if (key === 'bsuN') { const n = Math.max(0, Math.round(num(v))); o.bsu = n ? { n, unitP: (o.bsu && o.bsu.unitP) || 3 } : undefined; }
  else if (key === 'bsuP') { if (o.bsu) o.bsu.unitP = Math.max(0.1, num(v)); else o.bsu = { n: 2, unitP: Math.max(0.1, num(v)) }; }
  else if (key === 'n') { o.n = Math.max(1, Math.round(num(v))); if (o.init) o.init.on = Math.min(o.init.on, o.n); }
  else o[key] = num(v);
  if (ui.sel.k === 'ld' && (key === 'type' || key === 'ppeak')) ldReclass(o);
  if (ui.sel.k === 'ld') { const s = o.catI + o.dar + o.zmn + o.achr; if (s > 1) o.achr = Math.max(0, 1 - o.catI - o.dar - o.zmn); }
  // своя ПС потребителя или станции подгоняется под номинал объекта с запасом 20 %
  if (o.pair && ['ppeak', 'n', 'unitP', 'type'].includes(key)) {
    const ss = (ui.model.substations || []).find(x => x.id === o.pair);
    if (ss && autoFitSS(ss, 'exact')) { const t = ui.model.trafos.find(t => ss.buses.includes(t.hv) && ss.buses.includes(t.lv)); flash(ss.name + ': трансформаторы подобраны — ' + (t ? trLabel(t.snom) : '') + ' МВА каждый (номинал объекта + 20 %, резерв N-1).'); }
  }
  saveModel(); if (key !== 'name') ui.dirtyModel = true;
  if (key === 'name') {
    const so = { ss: ui.ss, bus: sim.buses, st: sim.stations, ld: sim.loads, sh: sim.shunts, br: sim.branches }[ui.sel.k];
    so[ui.sel.i].name = v;
    const elx = ui.el[ui.sel.k] && ui.el[ui.sel.k][ui.sel.i];
    if (elx && elx.t1) elx.t1.textContent = v;
    if (ui.sel.k === 'bus' && elx) elx.name.textContent = v;
    if (ui.sel.k === 'ss') { const sb = sim.subs.find(x => x.id === ui.ss[ui.sel.i].id); if (sb) sb.name = v; }
    const mkx = ui.mk && ui.mk[ui.sel.k + ui.sel.i]; if (mkx) mkx.cache.n = null;
    return;
  }
  if (key === 'rpnOn' || key === 'type' || (ui.sel.k === 'ld' && key === 'ppeak')) renderSide(true);
}
function loadFeed(o) { const s = (ui.model.substations || []).find(x => x.buses.includes(o.bus)); return s ? s.id : ''; }
function setFeed(o, ssId) {
  const m = ui.model, old = o.bus;
  if (!ssId) {
    delete o.feedPts;
    if (!loadFeed(o)) return;
    const bid = uid('B10');
    m.buses.push({ id: bid, name: o.name + ' 10 кВ', kv: 10, x: o.x, y: o.y, w: 70 });
    o.bus = bid;
  } else {
    const s = m.substations.find(x => x.id === ssId); if (!s) return;
    const low = s.buses.map(id => m.buses.find(b => b.id === id)).filter(Boolean).sort((a, b) => a.kv - b.kv)[0];
    o.bus = low.id;
  }
  // удалить осиротевшую собственную шину потребителя
  const used = id => m.loads.some(l => l.bus === id) || m.stations.some(x => x.bus === id) || m.lines.some(l => l.from === id || l.to === id) || m.trafos.some(t => t.hv === id || t.lv === id) || (m.substations || []).some(x => x.buses.includes(id));
  if (old !== o.bus && !used(old)) { m.buses = m.buses.filter(b => b.id !== old); m.shunts = m.shunts.filter(x => x.bus !== old); }
}
function uid(p) { return p + '-' + Math.random().toString(36).slice(2, 7); }
function svgPoint(ev) { const [x, y] = toSvg(ev.clientX, ev.clientY); return [Math.round(x / 10) * 10, Math.round(y / 10) * 10]; }
function rebuildFromModel(keepMode, fresh) { newSim({ fresh: !!fresh }); ui.sel = null; if (keepMode) { ui.mode = 'build'; renderSide(true); } }
/* Второе (и следующее) питание потребителя: потребитель получает свою шину (РП),
   каждая связь с подстанцией — кабельная линия-эквивалент распредсети (пучок параллельных кабелей, N-1) */
/* Главная понижающая ПС потребителя: ВН 110 или 220 кВ по мощности, НН 10 кВ, 2 трансформатора (N-1) */
function pairedSS(ld, x, y) {
  const m = ui.model, hk = ld.ppeak > 150 ? 220 : 110, id = uid('SS'), nm = 'ПС ' + shortName(ld.name);
  const hv = { id: uid('B' + hk), name: nm + ' ' + hk + ' кВ', kv: hk, x, y, w: 70 }, lv = { id: uid('B10'), name: nm + ' 10 кВ', kv: 10, x, y, w: 70 };
  m.buses.push(hv, lv);
  const need = ssNeedMVA(ld.ppeak), sn = autoSn(need);
  for (let c = 1; c <= 2; c++) { const tr = trafoDef(hv, lv, 'Т ' + shortName(ld.name) + ' ' + hk + '/10-' + c); tr.snom = sn; tr.open = true; tr.isNew = true; m.trafos.push(tr); }
  m.substations.push({ id, name: nm, x, y, buses: [hv.id, lv.id], pair: ld.id });
  ld.bus = lv.id; ld.pair = id;
  ld.x = x; ld.y = y; // один объект: потребитель и ПС в одной точке
  return { name: nm, kv: hk, sn };
}
function addFeed(lo, cur, tgt, pts) {
  const m = ui.model, bus = id => m.buses.find(b => b.id === id);
  const kv = cur ? bus(lo.bus).kv : bus(lo.bus).kv;
  const Sreq = (lo.manual ? Math.max(lo.manualP || 0, lo.ppeak) : lo.ppeak) / (lo.pf || 0.93) * 1.2;
  let tb = tgt.buses.map(bus).filter(b => b && b.kv === kv)[0], ext = '';
  if (!tb) { // расширение ПС: новое РУ нужного класса и два трансформатора (каждый — на всю нагрузку, N-1)
    const hv = tgt.buses.map(bus).filter(b => b && b.kv > kv).sort((x, y) => y.kv - x.kv)[0]; // от шин высшего напряжения — без транзита через АТ
    if (!hv) { flash('У ' + tgt.name + ' нет шин выше ' + kv + ' кВ. Подключить потребителя нельзя.'); return false; }
    const bid = uid('B' + kv);
    m.buses.push({ id: bid, name: tgt.name + ' ' + kv + ' кВ', kv, x: tgt.x, y: tgt.y, w: 70 });
    tgt.buses.push(bid); tb = bus(bid);
    const STD = [16, 25, 40, 63, 80, 125, 200, 250, 400, 630], sn = STD.find(v => v >= Sreq) || Math.ceil(Sreq / 50) * 50;
    for (let k = 1; k <= 2; k++) { const t = trafoDef(hv, tb, 'Т ' + shortName(tgt.name) + ' ' + hv.kv + '/' + kv + '-' + k); t.snom = sn; m.trafos.push(t); }
    ext = ' На ' + tgt.name + ' добавлено РУ ' + kv + ' кВ и 2 трансформатора ' + hv.kv + '/' + kv + ' по ' + sn + ' МВА.';
  }
  const cable = kv <= 35, wire = autoWire(kv, Sreq, cable), par = Math.max(1, Math.ceil(Sreq / wireSdop(wire, kv)));
  const mk = (fromId, ptsLS, name, neu) => { // ptsLS — точки от потребителя к подстанции; связь 6–35 кВ — эквивалент распредсети длиной 1 км (схема не в масштабе)
    const sb = bus(fromId), node = m.substations.find(x => x.buses.includes(fromId));
    const P = [[node ? node.x : sb.x, node ? node.y : sb.y], ...ptsLS.slice().reverse(), [lo.x, lo.y]];
    let L = 0; for (let k = 1; k < P.length; k++) L += Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]);
    m.lines.push({ id: uid('L' + kv), name, from: fromId, to: lo.bus, len: kv <= 35 ? 1 : Math.max(1, Math.round(L / 5)), wire, par: par > 1 ? par : undefined, pts: ptsLS.length ? ptsLS.slice().reverse().map(p => p.slice()) : undefined, ...(neu ? { open: true, isNew: true } : {}) });
  };
  const pfx = (cable ? 'КЛ-' : 'ВЛ-') + kv + ' ';
  if (cur) { // перевод на собственную шину: первая связь становится линией
    const oldBus = lo.bus, old = lo.feedPts || [], bid = uid('B' + kv);
    m.buses.push({ id: bid, name: lo.name + ' ' + kv + ' кВ', kv, x: lo.x, y: lo.y, w: 70 });
    lo.bus = bid; delete lo.feedPts;
    mk(oldBus, old, pfx + shortName(cur.name) + '–' + shortName(lo.name));
  }
  mk(tb.id, pts, pfx + shortName(tgt.name) + '–' + shortName(lo.name), true);
  flash('«' + lo.name + '» получил ещё одно питание от ' + tgt.name + '. Связь: ' + wire + (par > 1 ? ' ×' + par : '') + ' (' + (wireSdop(wire, kv) * par).toFixed(0) + ' МВА, каждая связь — на всю нагрузку, N-1).' + ext);
  return true;
}
function nodeBuses(hit) {
  if (!hit) return [];
  if (hit.k === 'ss') return ui.ss[hit.i].buses.slice();
  if (hit.k === 'st') return [sim.stations[hit.i].bus];
  if (hit.k === 'bus') return [sim.buses[hit.i].id];
  return [];
}
/* ===================== ПОДСТАНЦИИ: выбор параметров и улучшение ===================== */
/* Шкалы мощностей — ходовые типоразмеры трансформаторов (ГОСТ 12965, 17544, каталоги производителей СНГ):
   500/220 — группы однофазных АТ 3×167 и 3×267 МВА или трёхфазный АТДЦТН-250000; 220/110 — АТДЦТН 63…250 МВА;
   220/35 и 220/10 — ТРДЦН/ТДТН 25…100 МВА; 110/35 — ТДТН 10…63 МВА; 110/10 — ТДН/ТРДН 6,3…63 МВА; 35/10 — ТМН 2,5…16 МВА. */
const TR_LADDER = {
  '500/220': [250, 501, 801], '500/110': [250, 501],
  '220/110': [63, 125, 200, 250], '220/35': [25, 40, 63, 100], '220/10': [25, 40, 63, 100],
  '110/35': [10, 16, 25, 40, 63], '110/10': [6.3, 10, 16, 25, 40, 63], '35/10': [2.5, 4, 6.3, 10, 16],
};
const TR_DEFAULT = { '500/220': 501, '500/110': 250, '220/110': 200, '220/35': 63, '220/10': 63, '110/35': 25, '110/10': 25, '35/10': 6.3 };
const SS_HV = [110, 220, 500], SS_LV_ALL = [10, 35, 110, 220];
const SS_LV_FOR = { 500: [220, 110], 220: [110, 35, 10], 110: [35, 10] };
const SS_HINT = {
  '500/220': 'Системообразующая ПС: связь сети 500 кВ с сетью 220 кВ. Типовой выбор — группы АТ 3×167 МВА.',
  '500/110': 'Редкий вариант: питание сети 110 кВ прямо от 500 кВ. Обычно ставят ПС 500/220 и 220/110.',
  '220/110': 'Узловая ПС: питание распределительной сети 110 кВ. Типовые АТ — 125 или 200 МВА.',
  '220/35': 'Питание района 35 кВ прямо от 220 кВ. Типовые трансформаторы — 40–63 МВА.',
  '220/10': 'Глубокий ввод 220 кВ в крупный город или завод. Типовые ТРДЦН — 63 МВА.',
  '110/35': 'Районная ПС: сеть 35 кВ для сёл, насосных, небольших предприятий. Типовые ТДТН — 16–25 МВА.',
  '110/10': 'Городская или промышленная ПС 10 кВ. Типовые ТРДН — 25–40 МВА.',
};
function trLadder(hk, lk) { return TR_LADDER[hk + '/' + lk] || [10, 16, 25, 40, 63, 100]; }
function trDefault(hk, lk) { return TR_DEFAULT[hk + '/' + lk] || trLadder(hk, lk)[Math.floor(trLadder(hk, lk).length / 2)]; }
function trLabel(sn) { return sn === 501 ? '3×167' : sn === 801 ? '3×267' : String(sn).replace('.', ','); }
function trFit(hk, lk, sn) { const l = trLadder(hk, lk); return l.find(v => v >= sn - 1e-9) || l[l.length - 1]; }

/* ---- общее модальное окно тренажёра ---- */
function simModal(title, html) {
  let w = $('#simDlg');
  if (!w) {
    w = document.createElement('div'); w.id = 'simDlg'; w.className = 'simdlg-wrap';
    w.addEventListener('click', ev => { if (ev.target === w || ev.target.closest('[data-dlgx]')) simModalClose(); });
    document.body.appendChild(w);
  }
  w.innerHTML = `<div class="simdlg" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="simdlg-h"><b>${esc(title)}</b><button data-dlgx="1" aria-label="Закрыть">✕</button></div>${html}</div>`;
  w.hidden = false;
}
function simModalClose() { const w = $('#simDlg'); if (w) { w.hidden = true; w.innerHTML = ''; } ui.ssDlg = null; ui.ssUp = null; }
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && $('#simDlg') && !$('#simDlg').hidden) simModalClose(); });

/* ---- постройка: окно выбора напряжений и мощности ---- */
function ssDialogOpen(x, y) {
  let last = null; try { last = JSON.parse(localStorage.getItem('eesim.ssLast') || 'null'); } catch (e) { }
  const hk = last && SS_LV_FOR[last.hk] ? last.hk : 220, lk = last && SS_LV_FOR[hk].includes(last.lk) ? last.lk : SS_LV_FOR[hk][0];
  const sn = last && trLadder(hk, lk).includes(last.sn) ? last.sn : trDefault(hk, lk);
  ui.ssDlg = { x, y, hk, lk, sn };
  ssDialogRender();
}
function ssDialogRender() {
  const d = ui.ssDlg; if (!d) return;
  const chip = (attr, v, on, label, dis) => `<button data-ssd="${attr}:${v}" class="${on ? 'on' : ''}"${dis ? ' disabled' : ''}>${label}</button>`;
  const pair = d.hk + '/' + d.lk, lad = trLadder(d.hk, d.lk);
  const n1 = d.sn * 0.93; // по N-1 один трансформатор несёт всю нагрузку
  const h = `<h3>Первичное напряжение (ВН)</h3><div class="chips">${[500, 220, 110].map(v => chip('hk', v, d.hk === v, v + ' кВ')).join('')}</div>
    <h3>Вторичное напряжение (НН)</h3><div class="chips">${SS_LV_ALL.slice().reverse().map(v => chip('lk', v, d.lk === v, v + ' кВ', !SS_LV_FOR[d.hk].includes(v))).join('')}</div>
    <h3>Трансформаторы: 2 шт. (резерв N-1)</h3><div class="chips">${lad.map(v => chip('sn', v, d.sn === v, trLabel(v) + ' МВА')).join('')}</div>
    <p class="hint">${esc(SS_HINT[pair] || '')}</p>
    <p class="hint">ПС ${pair} кВ, 2 × ${trLabel(d.sn)} МВА. Нагрузка без перегрузки при отключении одного трансформатора — до ≈ ${n1.toFixed(0)} МВт (cos φ 0,93); в нормальном режиме — до ≈ ${(2 * n1).toFixed(0)} МВт.</p>
    <div class="btns"><button class="primary" data-ssd="ok">Построить</button><button data-ssd="cancel">Отмена</button></div>`;
  simModal('Новая подстанция', h);
}
function ssDialogAct(a) {
  const d = ui.ssDlg; if (!d) return;
  if (a === 'cancel') { simModalClose(); return; }
  if (a === 'ok') {
    try { localStorage.setItem('eesim.ssLast', JSON.stringify({ hk: d.hk, lk: d.lk, sn: d.sn })); } catch (e) { }
    const { x, y, hk, lk, sn } = d; simModalClose();
    buildSubstation(x, y, hk, lk, sn); return;
  }
  const [k, v] = a.split(':'), n = +v;
  if (k === 'hk') { d.hk = n; if (!SS_LV_FOR[n].includes(d.lk)) d.lk = SS_LV_FOR[n][0]; d.sn = trDefault(d.hk, d.lk); }
  if (k === 'lk' && SS_LV_FOR[d.hk].includes(n)) { d.lk = n; d.sn = trDefault(d.hk, d.lk); }
  if (k === 'sn' && trLadder(d.hk, d.lk).includes(n)) d.sn = n;
  ssDialogRender();
}
function buildSubstation(x, y, hk, lk, sn) {
  const m = ui.model; m.substations = m.substations || [];
  const id = uid('SS'), nm = 'ПС Новая-' + (m.substations.length + 1);
  const hv = { id: uid('B' + hk), name: nm + ' ' + hk + ' кВ', kv: hk, x, y, w: 70 }, lv = { id: uid('B' + lk), name: nm + ' ' + lk + ' кВ', kv: lk, x, y, w: 70 };
  m.buses.push(hv, lv);
  for (let c = 1; c <= 2; c++) m.trafos.push({ ...trafoDef(hv, lv, (hk >= 220 && lk >= 110 ? 'АТ ' : 'Т ') + nm.replace('ПС ', '') + ' ' + hk + '/' + lk + '-' + c, sn), open: true, isNew: true });
  m.substations.push({ id, name: nm, x, y, buses: [hv.id, lv.id] });
  flash(nm + ' ' + hk + '/' + lk + ' кВ, 2 × ' + trLabel(sn) + ' МВА построена отключённой. Соедините её линиями с сетью и включите трансформаторы в режиме работы.');
  saveModel(); rebuildFromModel(true);
  toolDone({ k: 'ss', id });
}

/* ---- улучшение действующей подстанции ---- */
function ssInfo(ssId) {
  const m = ui.model, ss = (m.substations || []).find(x => x.id === ssId);
  if (!ss) return null;
  const levels = ss.buses.map(id => m.buses.find(b => b.id === id)).filter(Boolean).sort((a, b) => b.kv - a.kv);
  if (!levels.length) return null;
  const hv = levels[0], lv = levels[levels.length - 1];
  const main = m.trafos.filter(t => t.hv === hv.id && ss.buses.includes(t.lv));
  return { m, ss, levels, hv, lv, main };
}
function ssUpgrades(I) {
  const out = [], m = I.m;
  // мощность главных трансформаторов
  if (I.main.length) {
    const lk = (m.buses.find(b => b.id === I.main[0].lv) || {}).kv, lad = trLadder(I.hv.kv, lk), cur = Math.max(...I.main.map(t => t.snom));
    const nx = lad.find(v => v > cur + 1e-9);
    out.push({ kind: 'power', title: 'Мощность трансформаторов ' + I.hv.kv + '/' + lk + ' кВ', from: I.main.length + ' × ' + trLabel(cur) + ' МВА', to: nx ? I.main.length + ' × ' + trLabel(nx) + ' МВА' : '', ok: !!nx, why: nx ? '' : 'максимум для ' + I.hv.kv + '/' + lk + ' кВ', what: 'замена трансформаторов ' + trLabel(cur) + ' → ' + trLabel(nx || cur) + ' МВА', val: nx });
  } else out.push({ kind: 'power', title: 'Мощность трансформаторов', from: '—', ok: false, why: 'нет трансформаторов' });
  // высшее напряжение: новое ОРУ на класс выше и два АТ к прежним шинам ВН
  {
    const nx = SS_HV.find(v => v > I.hv.kv), ok = !!(nx && TR_LADDER[nx + '/' + I.hv.kv]);
    out.push({ kind: 'hv', title: 'Высшее напряжение', from: I.hv.kv + ' кВ', to: ok ? nx + ' кВ' : '', ok, why: ok ? '' : 'максимум — ' + I.hv.kv + ' кВ', what: 'сооружение ОРУ ' + nx + ' кВ и двух АТ ' + nx + '/' + I.hv.kv + ' кВ', val: nx, note: ok ? 'Шины ' + I.hv.kv + ' кВ остаются (средний класс). Линии ' + nx + ' кВ к новому ОРУ строятся в конструкторе.' : '' });
  }
  // низшее напряжение: перевод шин НН на класс выше
  if (I.levels.length >= 2) {
    const above = I.levels[I.levels.length - 2].kv, nx = SS_LV_ALL.find(v => v > I.lv.kv);
    let why = '';
    if (!nx || nx >= above || !TR_LADDER[above + '/' + nx]) why = 'максимум: НН должно быть ниже ' + above + ' кВ';
    else if (m.lines.some(l => l.from === I.lv.id || l.to === I.lv.id)) why = 'к шинам ' + I.lv.kv + ' кВ подключены линии ' + I.lv.kv + ' кВ — перевод невозможен';
    else if (m.stations.some(st => st.bus === I.lv.id)) why = 'к шинам ' + I.lv.kv + ' кВ подключена станция';
    out.push({ kind: 'lv', title: 'Низшее напряжение', from: I.lv.kv + ' кВ', to: why ? '' : nx + ' кВ', ok: !why, why, what: 'перевод шин НН ' + I.lv.kv + ' → ' + nx + ' кВ', val: nx });
  }
  return out;
}
function ssUpgradeOpen(ssId) {
  const I = ssInfo(ssId); if (!I) return;
  ui.ssUp = { id: ssId, kind: null };
  const live = ui.mode !== 'build', sb = live && sim.subs.find(x => x.id === ssId);
  if (sb && sb.rebuild) { simModal('Улучшить: ' + I.ss.name, `<p class="hint">Идёт реконструкция (${esc(sb.rebuild.what)}). Осталось ${fmtDur(sb.rebuild.until - sim.t)}.</p><div class="btns"><button data-dlgx="1">Закрыть</button></div>`); return; }
  const rows = ssUpgrades(I).map(u => `<div class="uprow"><div><b>${esc(u.title)}</b><span>${esc(u.from)}${u.ok ? ' → <i>' + esc(u.to) + '</i>' : ''}</span>${u.note ? `<span class="upnote">${esc(u.note)}</span>` : ''}</div>${u.ok ? `<button class="primary" data-ssu="${u.kind}">Улучшить</button>` : `<span class="upmax">${esc(u.why)}</span>`}</div>`).join('');
  simModal('Улучшить: ' + I.ss.name, rows + `<p class="hint">${live ? 'Каждое улучшение — на один шаг. На время работ подстанция выводится в ремонт на ' + fmtDur(CFG.ssRebuildT) + ' игрового времени.' : 'В конструкторе улучшение применяется сразу.'}</p>`);
}
function ssUpgradeChoose(kind) {
  const st = ui.ssUp; if (!st) return;
  const I = ssInfo(st.id), u = I && ssUpgrades(I).find(x => x.kind === kind && x.ok);
  if (!u) { simModalClose(); return; }
  if (ui.mode === 'build') { applySSUpgrade(st.id, kind, false); simModalClose(); return; }
  st.kind = kind;
  simModal('Вывод в ремонт: ' + I.ss.name, `<div class="saveask"><p><b>${esc(u.what)}</b></p><p>Подстанция будет выведена в ремонт на ${fmtDur(CFG.ssRebuildT)} игрового времени. Все её линии и трансформаторы отключатся. Потребители и станции на её шинах потеряют связь с сетью — заранее переведите нагрузку на другие подстанции.</p><p>После работ присоединения включатся в прежнее положение.</p></div>
    <div class="btns"><button class="danger" data-ssuc="1">Вывести в ремонт и улучшить</button><button data-ssu="back">Назад</button></div>`);
}
function applySSUpgrade(ssId, kind, live) {
  const I0 = ssInfo(ssId), u = I0 && ssUpgrades(I0).find(x => x.kind === kind && x.ok);
  if (!u) return false;
  const change = () => {
    const I = ssInfo(ssId); if (!I) return;
    const m = I.m, val = u.val, short = shortName(I.ss.name);
    if (kind === 'power') {
      for (const t of I.main) { t.snom = val; if (live) { const j = sim.brIdx.get(t.id); if (j != null) sim.setTrafoSnom(sim.branches[j], val); } }
    } else if (kind === 'lv') {
      const b = I.lv, old = b.kv;
      b.kv = val; b.name = b.name.includes(old + ' кВ') ? b.name.replace(old + ' кВ', val + ' кВ') : b.name + ' ' + val + ' кВ';
      for (const t of m.trafos.filter(t => t.lv === b.id)) {
        const hk = (m.buses.find(x => x.id === t.hv) || {}).kv;
        t.name = t.name.replace('/' + old, '/' + val); t.snom = trFit(hk, val, t.snom); if (t.rpn) t.rpn.vset = val >= 110 ? 1.045 : 1.05;
        if (live) { const j = sim.brIdx.get(t.id); if (j != null) { const br = sim.branches[j]; br.name = t.name; sim.setTrafoSnom(br, t.snom); if (br.rpn) br.rpn.vset = t.rpn.vset; } }
      }
      if (live) { const bi = sim.bIdx.get(b.id); if (bi != null) { sim.setBusKv(bi, val); sim.buses[bi].name = b.name; } }
    } else if (kind === 'hv') {
      const nb = { id: uid('B' + val), name: I.ss.name + ' ' + val + ' кВ', kv: val, x: I.ss.x, y: I.ss.y, w: 70 };
      m.buses.push(nb); I.ss.buses.unshift(nb.id);
      const trs = [1, 2].map(c => trafoDef(nb, I.hv, 'АТ ' + short + ' ' + val + '/' + I.hv.kv + '-' + c));
      m.trafos.push(...trs);
      if (live) { const bi = sim.addBusLive(nb); sim.subAddBus(I.ss.id, bi); for (const tr of trs) sim.addTrafoLive(tr); }
    }
    saveModel();
  };
  if (!live) { change(); const sel = ui.sel; rebuildFromModel(true); ui.sel = sel; renderSide(true); flash(I0.ss.name + ': ' + u.what + '.'); return true; }
  const ok = sim.ssRebuild(ssId, u.what, () => { change(); setTimeout(() => { buildMap(); renderSide(true); updateMap(); }, 0); });
  if (ok) flash(I0.ss.name + ' выведена в ремонт: ' + u.what + '. Работы ' + fmtDur(CFG.ssRebuildT) + '.');
  renderSide(true); updateMap();
  return ok;
}
function ssUpgradeBtn(ssId) {
  const sb = ui.mode !== 'build' && sim.subs.find(x => x.id === ssId);
  if (sb && sb.rebuild) return `<div class="timerline" data-ssid="${esc(ssId)}"><span class="pring" data-ring="ssrb"></span><span>Реконструкция: ${esc(sb.rebuild.what)}. Осталось <b data-v="ss.rb"></b></span></div>`;
  return `<div class="btns"><button class="primary" data-ssup="${esc(ssId)}">Улучшить подстанцию</button></div>`;
}
document.addEventListener('click', ev => {
  const t = ev.target.closest && ev.target.closest('[data-ssd],[data-ssup],[data-ssu],[data-ssuc],[data-ldd]');
  if (!t) return;
  if (t.dataset.ldd) consDialogAct(t.dataset.ldd);
  else if (t.dataset.ssd) ssDialogAct(t.dataset.ssd);
  else if (t.dataset.ssup) ssUpgradeOpen(t.dataset.ssup);
  else if (t.dataset.ssu === 'back') { if (ui.ssUp) ssUpgradeOpen(ui.ssUp.id); }
  else if (t.dataset.ssu) ssUpgradeChoose(t.dataset.ssu);
  else if (t.dataset.ssuc && ui.ssUp && ui.ssUp.kind) { const { id, kind } = ui.ssUp; simModalClose(); applySSUpgrade(id, kind, true); }
});
function trafoDef(hv, lv, name, snom) {
  const sn = snom || trDefault(hv.kv, lv.kv);
  return { id: uid('T'), name, hv: hv.id, lv: lv.id, snom: sn, uk: hv.kv >= 220 ? 11 : hv.kv >= 110 ? 10.5 : 7.5, rpn: { min: -9, max: 9, step: 1.78, auto: true, vset: lv.kv >= 110 ? 1.045 : 1.05, pos: 0 } };
}
/* ---- постройка потребителя: окно выбора вида и мощности ---- */
function consDialogOpen(x, y, hit) {
  let last = null; try { last = JSON.parse(localStorage.getItem('eesim.ldLast') || 'null'); } catch (e) { }
  ui.ldDlg = { x, y, hit, kind: last && last.kind === 'plant' ? 'plant' : 'city', P: last && +last.P > 0 ? +last.P : 300 };
  consDialogRender();
}
function consDialogRender() {
  const d = ui.ldDlg; if (!d) return;
  const chip = (v, label) => `<button data-ldd="kind:${v}" class="${d.kind === v ? 'on' : ''}">${label}</button>`;
  const pre = d.kind === 'plant' ? [50, 100, 200, 450, 800] : [10, 100, 200, 500, 1000, 2000];
  const cls = d.kind === 'plant' ? 'Производство' : LD_CLS_NAME[ldCls(d.P)];
  const h = `<h3>Вид потребителя</h3><div class="chips">${chip('city', 'Город')}${chip('plant', 'Производство')}</div>
    <h3>Максимальная мощность, МВт</h3><div class="chips">${pre.map(v => `<button data-ldd="P:${v}" class="${d.P === v ? 'on' : ''}">${v >= 1000 ? (v / 1000) + ' ГВт' : v}</button>`).join('')}</div>
    <input id="ldP" type="number" min="1" max="5000" step="1" value="${d.P}" style="width:100%;margin:6px 0;box-sizing:border-box;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:6px;padding:8px 10px;font:inherit">
    <p class="hint">Класс: <b>${cls}</b>.${d.kind === 'plant' ? ' Завод, комбинат: ровный график, cos φ 0,92.' : ' До 200 МВт — деревня, до 1 ГВт — город, выше — мегаполис.'} Объект ставится со своей понижающей ПС, трансформаторы подбираются с запасом 20 %.</p>
    <div class="btns"><button class="primary" data-ldd="ok">Построить</button><button data-ldd="cancel">Отмена</button></div>`;
  simModal('Новый потребитель', h);
  const inp = $('#ldP'); if (inp) inp.addEventListener('change', () => { const v = +inp.value; if (v > 0) { d.P = Math.min(5000, v); consDialogRender(); } });
}
function consDialogAct(a) {
  const d = ui.ldDlg; if (!d) return;
  if (a === 'cancel') { ui.ldDlg = null; simModalClose(); return; }
  if (a === 'ok') {
    const inp = $('#ldP'); if (inp && +inp.value > 0) d.P = Math.min(5000, +inp.value);
    try { localStorage.setItem('eesim.ldLast', JSON.stringify({ kind: d.kind, P: d.P })); } catch (e) { }
    const { x, y, hit, kind, P } = d; ui.ldDlg = null; simModalClose();
    const made = placeConsumer(x, y, hit, kind, P);
    saveModel(); rebuildFromModel(true); toolDone(made); return;
  }
  const [k, v] = a.split(':');
  if (k === 'kind') d.kind = v === 'plant' ? 'plant' : 'city';
  if (k === 'P') d.P = +v;
  consDialogRender();
}
function placeConsumer(x, y, hit, kind, P) {
  const m = ui.model;
    const t = kind === 'plant' ? 'plant' : (P <= 200 ? 'village' : 'city');
    const nm = kind === 'plant' ? 'Новое производство' : { village: 'Новая деревня', city: 'Новый город', mega: 'Новый мегаполис' }[ldCls(P)];
    const ld = { id: uid('LD'), name: nm, type: t, bus: null, ppeak: P, pf: t === 'plant' ? 0.92 : 0.95, catI: 0.2, dar: t === 'plant' ? 0.3 : 0, zmn: t === 'plant' ? 0.2 : 0, achr: t === 'plant' ? 0.2 : 0.45, x, y };
    if (hit && hit.k === 'ss') {
      const s = ui.ss[hit.i]; ld.bus = s.bis.map(b => sim.buses[b]).sort((a, b) => a.kv - b.kv)[0].id;
      const occ = [...ui.ss, ...sim.stations, ...sim.loads].map(o => [o.x, o.y]);
      const offs = [[210, 0], [-210, 0], [0, -110], [0, 110], [210, -110], [210, 110], [-210, -110], [-210, 110], [0, -220], [0, 220]];
      const free = offs.find(([dx, dy]) => occ.every(([x, y]) => Math.abs(x - (s.x + dx)) > 175 || Math.abs(y - (s.y + dy)) > 70)) || offs[0];
      ld.x = s.x + free[0]; ld.y = s.y + free[1];
      flash('Потребитель подключён к ' + s.name + '. Проверьте мощность трансформаторов.');
    } else { // потребитель всегда ставится в паре со своей главной понижающей подстанцией
      const ss = pairedSS(ld, x, y);
      flash('«' + nm + '» поставлен вместе со своей ' + ss.name + ' ' + ss.kv + '/10 кВ (2×' + ss.sn + ' МВА). Это один объект. Подключите его линией ' + ss.kv + ' кВ к сети.');
    }
    m.loads.push(ld); return { k: 'ld', id: ld.id };
}
function toolClick(ev, hit) {
  const m = ui.model, t = ui.tool; let made = null;
  let [x, y] = svgPoint(ev);
  const mk = t === 'ss' || ST_KV[t] || ['cons', 'city', 'plant', 'village'].includes(t);
  if (mk && (t === 'ss' || !(hit && hit.k === 'ss'))) [x, y] = freeSpot(x, y); // новый объект не ставится поверх другого
  if (t === 'ss') { ssDialogOpen(x, y); return; } // параметры подстанции — в окне выбора
  if (t === 'cons') { consDialogOpen(x, y, hit); return; } // вид и мощность потребителя — в окне выбора
  m.substations = m.substations || [];
  if (t === 'line' && hit && (hit.k === 'ld' || hit.k === 'st')) { // у потребителя или станции с парной ПС линия строится от этой ПС
    const arr = hit.k === 'ld' ? m.loads : m.stations, so = hit.k === 'ld' ? sim.loads : sim.stations;
    const lo = arr.find(q => q.id === so[hit.i].id), j = lo && lo.pair ? ui.ss.findIndex(x => x.id === lo.pair) : -1;
    if (j >= 0) hit = { k: 'ss', i: j };
  }
  if (SS_KV[t]) { // старые инструменты (схемы прежних версий)
    const [hk, lk] = SS_KV[t], id = uid('SS'), nm = 'ПС Новая-' + (m.substations.length + 1);
    const hv = { id: uid('B' + hk), name: nm + ' ' + hk + ' кВ', kv: hk, x, y, w: 70 }, lv = { id: uid('B' + lk), name: nm + ' ' + lk + ' кВ', kv: lk, x, y, w: 70 };
    m.buses.push(hv, lv);
    for (let c = 1; c <= 2; c++) m.trafos.push(trafoDef(hv, lv, (hk >= 220 && lk >= 110 ? 'АТ ' : 'Т ') + nm.replace('ПС ', '') + ' ' + hk + '/' + lk + '-' + c));
    m.substations.push({ id, name: nm, x, y, buses: [hv.id, lv.id] }); made = { k: 'ss', id };
  } else if (['city', 'plant', 'village'].includes(t)) {
    made = placeConsumer(x, y, hit, t === 'plant' ? 'plant' : 'city', { city: 200, plant: 100, village: 5 }[t]);
  } else if (ST_KV[t]) {
    const ty = CFG.gen[t], n = { NPP: 1, TPP: 2, HPP: 4, GTU: 2, GPP: 6, DG: 4, WIND: 25, PV: 20 }[t], kv = ST_KV[t];
    const hs = hit && hit.k === 'ss' ? m.substations.find(q => q.id === ui.ss[hit.i].id) : null;
    const free = hs && !hs.pair && !m.loads.some(l => hs.buses.includes(l.bus)) && !m.stations.some(q => hs.buses.includes(q.bus));
    if (hs && !free) { flash(hs.name + ' уже занята потребителем или станцией. Поставьте станцию на свободное место.'); renderSide(true); return; }
    // новая станция — все агрегаты остановлены (ВИЭ отключена): ввод в работу делает диспетчер
    const st = { id: uid(t), name: ty.label + ' новая', type: t, bus: null, n, x, y, vset: 1.03, init: ty.sync ? { on: 0, p: 0 } : undefined, startOff: ty.sync ? undefined : true, isNew: true };
    if (hs) { // станция на свободной ПС — совмещённый объект «станция + её ОРУ»
      const bs = hs.buses.map(id => m.buses.find(b => b.id === id)).filter(Boolean).sort((a, b) => b.kv - a.kv);
      st.bus = (bs.find(b => b.kv === kv) || bs[0]).id; st.x = hs.x; st.y = hs.y; st.pair = hs.id; hs.pair = st.id;
      m.stations.push(st); autoFitSS(hs, 'up'); m.stations.pop();
      flash(st.name + ' совмещена с ' + hs.name + ': шины ' + m.buses.find(b => b.id === st.bus).kv + ' кВ. Это один объект.');
    } else {
      const bid = uid('B' + kv);
      m.buses.push({ id: bid, name: ty.label + ' ОРУ-' + kv, kv, x, y, w: 70 }); st.bus = bid;
    }
    m.stations.push(st); made = { k: 'st', id: st.id };
  } else if (t === 'line' && ((hit && hit.k === 'ld') || (ui.pick && ui.pick.ld != null))) {
    // подключение потребителя к подстанции (с точками излома)
    if (!ui.pick) { ui.pick = { ld: hit.i, key: okey(hit), bl: [sim.buses[sim.loads[hit.i].bi].id], pts: [] }; renderSide(true); drawPreview(); return; }
    let ldIdx, ssIdx, pts = ui.pick.pts || [];
    if (ui.pick.ld != null) {
      if (!hit || (hit.k !== 'ss' && hit.k !== 'ld')) { ui.pick.pts.push([x, y]); renderSide(true); drawPreview(); return; }
      if (hit.k === 'ld') { if (hit.i === ui.pick.ld && pts.length) { pts.pop(); drawPreview(); renderSide(true); } return; }
      ldIdx = ui.pick.ld; ssIdx = hit.i;
    } else {
      if (ui.pick.ss == null) { ui.pick = null; drawPreview(); flash('Потребитель подключается только к подстанции.'); renderSide(true); return; }
      ldIdx = hit.i; ssIdx = ui.pick.ss; pts = pts.slice().reverse();
    }
    ui.pick = null; drawPreview();
    const lo = m.loads.find(q => q.id === sim.loads[ldIdx].id);
    const tgt = m.substations.find(x => x.id === ui.ss[ssIdx].id);
    const cur = m.substations.find(x => x.buses.includes(lo.bus));
    const own = !cur && m.lines.some(l => l.from === lo.bus || l.to === lo.bus);
    if (cur && cur.id === tgt.id) { flash('«' + lo.name + '» уже подключён к ' + tgt.name + '.'); }
    else if (cur || own) { if (!addFeed(lo, cur, tgt, pts)) { renderSide(true); return; } }
    else {
      setFeed(lo, tgt.id);
      if (pts.length) lo.feedPts = pts.map(p => p.slice()); else delete lo.feedPts;
      flash('«' + lo.name + '» подключён к ' + tgt.name + ' по шинам НН.');
    }
    made = { k: 'ld', id: lo.id };
  } else if (t === 'line') {
    const bl = nodeBuses(hit);
    if (!ui.pick) {
      if (!bl.length) { flash('Начните линию с подстанции или станции.'); return; }
      ui.pick = { bl, key: okey(hit), ss: hit.k === 'ss' ? hit.i : null, pts: [] };
      renderSide(true); drawPreview(); return;
    }
    if (!bl.length || hit.k === 'br') { // точка излома
      ui.pick.pts.push([x, y]); renderSide(true); drawPreview(); return;
    }
    const a = ui.pick;
    if (a.key === okey(hit)) { if (a.pts.length) { a.pts.pop(); drawPreview(); renderSide(true); } return; }
    ui.pick = null; drawPreview();
    const o = ui.lineOpt, want = o.kv === 'auto' ? null : +o.kv;
    let best = null;
    for (const ia of a.bl) for (const ib of bl) {
      const A = m.buses.find(b => b.id === ia), B = m.buses.find(b => b.id === ib);
      if (A && B && A.kv === B.kv && (want == null || A.kv === want) && (!best || A.kv > best[0].kv)) best = [A, B];
    }
    if (!best) { flash(want ? 'У объектов нет шин ' + want + ' кВ.' : 'У объектов нет общего класса напряжения.'); renderSide(true); return; }
    const [A, B] = best;
    let wire = o.wire === 'auto' ? null : o.wire;
    if (wire && !CFG.wires[wire].kvs.includes(A.kv)) { flash('Провод «' + wire + '» не для ' + A.kv + ' кВ. Выбран провод по умолчанию.'); wire = null; }
    let autoNote = '';
    if (!wire) { // подбор сечения по мощности потребителей и станций на концах линии (с запасом 20 %, каждая цепь — на всю мощность, N-1)
      const dem = key => { const kk = key.replace(/\d+$/, ''), i = +key.slice(kk.length); let p = 0;
        if (kk === 'st') { const st = sim.stations[i]; p = st.ty.sync ? st.units.reduce((a, u) => a + u.pnom, 0) : st.pnom; }
        else { const bis = kk === 'ss' ? ui.ss[i].bis : kk === 'bus' ? [i] : [sim.loads[i].bi]; for (const l of sim.loads) if (bis.includes(l.bi)) p += l.ppeak; for (const st of sim.stations) if (bis.includes(st.bi)) p += st.ty.sync ? st.units.reduce((a, u) => a + u.pnom, 0) : st.pnom; }
        return p; };
      const Sreq = Math.max(dem(okey(ui.owner[sim.bIdx.get(A.id)])), dem(okey(ui.owner[sim.bIdx.get(B.id)]))) / 0.93 * 1.2;
      wire = autoWire(A.kv, Sreq, false);
      autoNote = ' Провод ' + wire + ' (' + wireSdop(wire, A.kv).toFixed(0) + ' МВА) подобран под ' + Sreq.toFixed(0) + ' МВА.' + (wireSdop(wire, A.kv) < Sreq ? ' Сечения не хватает — нужна вторая цепь.' : '');
    }
    const na = nodeObj(ui.owner[sim.bIdx.get(A.id)]), nb = nodeObj(ui.owner[sim.bIdx.get(B.id)]);
    const P = [[na.x, na.y], ...a.pts, [nb.x, nb.y]];
    let L = 0; for (let k = 1; k < P.length; k++) L += Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]);
    const len = Math.max(1, Math.round(L / 5));
    const cab = wire && CFG.wires[wire].cable, base = uid('L' + A.kv), nm = (cab ? 'КЛ-' : 'ВЛ-') + A.kv + ' ' + shortName(na.name) + '–' + shortName(nb.name);
    const nc = +o.n || 1;
    made = { k: 'br', id: nc > 1 ? base + '-1' : base };
    for (let c = 1; c <= nc; c++) m.lines.push({ id: nc > 1 ? base + '-' + c : base, name: nm + (nc > 1 ? ' Ц' + c : ''), from: A.id, to: B.id, len, wire, pts: a.pts.length ? a.pts.map(p => p.slice()) : undefined, open: true, isNew: true });
    flash('Построена ' + nm + ', ' + len + ' км' + (nc > 1 ? ', ' + nc + ' цепи' : '') + '.' + autoNote + ' Линия построена отключённой — включите её в режиме работы.');
  } else if (t === 'del') {
    if (!hit) return;
    const ghost = captureGhost(hit);
    deleteObj(hit); made = { k: 'del', ghost };
  }
  saveModel(); rebuildFromModel(true);
  if (made) toolDone(made);
}
/* Инструмент одноразовый: после постройки или удаления он отжимается сам.
   Построенный объект сразу выбран — видны его настройки. «Серия» оставляет инструмент нажатым. */
function freeSpot(x, y) { // ближайшее место, где карточка не перекрывает другие
  const occ = [...ui.ss.filter(s => s.mld == null && s.mst == null), ...sim.stations, ...sim.loads].map(o => [o.x, o.y]);
  const ok = (px, py) => occ.every(([ox, oy]) => Math.abs(ox - px) > 180 || Math.abs(oy - py) > 72);
  if (ok(x, y)) return [x, y];
  for (let r = 1; r <= 6; r++) for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]]) { const px = x + dx * 190 * r * (dy ? 0.6 : 1), py = y + dy * 80 * r; if (ok(px, py)) return [px, py]; }
  return [x, y];
}
function toolDone(made) {
  requestAnimationFrame(() => { try { if (made.k === 'del') { fxDemolish(made.ghost); sfx('demolish'); } else { const g = captureGhost(findMade(made)); if (g) { fxBuild(g); sfx('build'); } } } catch (e) { } });
  if (ui.toolKeep) { renderSide(true); return; }
  ui.tool = null; ui.pick = null; drawPreview();
  let sel = null;
  if (made.k === 'ss') { const i = ui.ss.findIndex(q => q.id === made.id); if (i >= 0) sel = { k: 'ss', i }; }
  else if (made.k === 'ld') { const i = sim.loads.findIndex(q => q.id === made.id); if (i >= 0) sel = { k: 'ld', i }; }
  else if (made.k === 'st') { const i = sim.stations.findIndex(q => q.id === made.id); if (i >= 0) sel = { k: 'st', i }; }
  else if (made.k === 'br') { const i = sim.branches.findIndex(q => q.id === made.id); if (i >= 0) sel = { k: 'br', i }; }
  ui.sel = sel; renderSide(true); updateMap(); drawEditHandles();
  if (typeof phoneOnSelect === 'function') phoneOnSelect();
}
/* Новый объект строится отключённым (флаги open/startOff + isNew в модели).
   После первого включения диспетчером признак снимается: при следующей пересборке объект остаётся в работе. */
function clearNewFlags() {
  if (!sim || ui.mode === 'build') return;
  const m = ui.model; let ch = false;
  for (const arr of [m.lines, m.trafos]) for (const o of arr) {
    if (!o.isNew) continue;
    const j = sim.brIdx.get(o.id), br = j != null ? sim.branches[j] : null;
    if (br && br.closed) { delete o.isNew; delete o.open; ch = true; }
  }
  for (const o of m.stations) {
    if (!o.isNew) continue;
    const s = sim.stations[sim.stIdx.get(o.id)]; if (!s) continue;
    if (s.ty.sync) { const on = s.units.filter(u => u.state === 'on'); if (on.length) { o.init = { on: on.length, p: Math.round(on.reduce((a, u) => a + u.pset, 0) / on.length) }; delete o.isNew; ch = true; } }
    else if (s.state === 'on') { delete o.startOff; delete o.isNew; ch = true; }
  }
  if (ch) saveModel();
}
/* ---- пропускная способность своих подстанций: номинал объекта + 20 % (N-1: каждый трансформатор несёт всё) ---- */
const SN_AUTO = [6.3, 10, 16, 25, 40, 63, 80, 100, 125, 160, 200, 250, 400, 630, 1000, 1250];
function ssNeedMVA(P) { return 1.2 * P / 0.93; }
function autoSn(need) { return SN_AUTO.find(v => v >= need - 1e-9) || Math.ceil(need / 250) * 250; }
function stInstalled(st) { return st.n * (st.unitP || (CFG.gen[st.type] || {}).unitP || 0); }
function autoFitSS(ss, mode) {
  const m = ui.model; if (!ss || !ss.pair) return false;
  let P = 0;
  for (const l of m.loads) if (ss.buses.includes(l.bus)) P += l.ppeak || 0;
  for (const st of m.stations) if (ss.buses.includes(st.bus)) P += stInstalled(st);
  if (P <= 0) return false;
  const sn = autoSn(ssNeedMVA(P)); let ch = false;
  for (const t of m.trafos) if (ss.buses.includes(t.hv) && ss.buses.includes(t.lv)) {
    const nv = mode === 'up' ? Math.max(t.snom, sn) : sn;
    if (nv !== t.snom) { t.snom = nv; ch = true; }
  }
  return ch;
}
function autoFitAll() { let ch = false; for (const ss of ui.model.substations || []) if (autoFitSS(ss, 'up')) ch = true; return ch; }
/* ---- дискретные безопасные ползунки мощности ----
   Шаг — «круглое» значение около 5 % номинала. За одну команду мощность меняется не больше, чем могут
   компенсировать остальные агрегаты острова (80 % их резерва на загрузку / диапазона на разгрузку) и не больше 10 % нагрузки острова. */
/* дискретная шкала: риска на каждый шаг ползунка; зелёные — можно задать за один раз, жёлтые — ниже техминимума, серые — нет агрегатов */
function tickHTML(max, step, lo, hi, s0, s1) {
  let n = Math.round(max / step); if (n < 1) return '';
  const every = Math.ceil(n / 40); let h = '';
  for (let k = 0; k <= n; k += every) {
    const v = k * step, c = v < lo - 1e-6 ? 'tm' : v > hi + 1e-6 ? 'na' : (v >= s0 - 1e-6 && v <= s1 + 1e-6) ? 'ok' : '';
    h += `<i class="${c}${k % (5 * every) === 0 ? ' mj' : ''}" style="--f:${(v / max).toFixed(4)}"></i>`;
  }
  return `<div class="uticks">${h}</div>`;
}
function niceStep(x) { return [0.5, 1, 2, 5, 10, 20, 25, 50, 100].find(v => v >= x - 1e-9) || 100; }
function safeDelta(s, exceptUnit, step) {
  const isl = sim.islands.find(i => i.live && i.buses.includes(s.bi)); if (!isl) return { up: Infinity, down: Infinity };
  const set = new Set(isl.buses); let res = 0, reg = 0, load = 0;
  for (const st of sim.stations) {
    if (!set.has(st.bi) || !st.ty.sync) continue;
    for (const u of st.units) { if (u.state !== 'on' || (st === s && (exceptUnit === 'all' || u === exceptUnit))) continue; res += Math.max(0, u.pnom - u.pm); reg += Math.max(0, u.pm - u.pnom * st.ty.pminPct); }
  }
  for (const l of sim.loads) if (set.has(l.bi)) load += l.P || 0;
  const lim = Math.max(step, 0.1 * load);
  return { up: Math.max(step, Math.min(lim, 0.8 * reg)), down: Math.max(step, Math.min(lim, 0.8 * res)) };
}
function unitBand(s, u) {
  const step = niceStep(u.pnom * 0.05), pmin = u.pnom * s.ty.pminPct, d = safeDelta(s, u, step), cur = u.pset;
  const snap = v => Math.round(v / step) * step;
  return { step, lo: Math.max(pmin, snap(cur - d.down)), hi: Math.min(u.pnom, snap(cur + d.up)), pmin, cur };
}
function stationBand(s) {
  const rg = sim.stationRange(s), step = niceStep(rg.inst * 0.05), d = safeDelta(s, 'all', step);
  const cur = s.units.reduce((a, u) => a + (u.state === 'on' ? u.pset : 0), 0), snap = v => Math.round(v / step) * step;
  return { step, lo: Math.max(rg.lo, snap(cur - d.down)), hi: Math.min(rg.hi, snap(cur + d.up)), cur, rg };
}
/* ---- анимации постройки и сноса (короткие, только в момент действия) ---- */
function findMade(made) {
  if (made.k === 'ss') { const i = ui.ss.findIndex(q => q.id === made.id); return i >= 0 ? { k: 'ss', i } : null; }
  if (made.k === 'ld') { const i = sim.loads.findIndex(q => q.id === made.id); return i >= 0 ? { k: 'ld', i } : null; }
  if (made.k === 'st') { const i = sim.stations.findIndex(q => q.id === made.id); return i >= 0 ? { k: 'st', i } : null; }
  if (made.k === 'br') { const i = sim.branches.findIndex(q => q.id === made.id); return i >= 0 ? { k: 'br', i } : null; }
  return null;
}
function captureGhost(hit) {
  if (!hit || !ui.el) return null;
  if (hit.k === 'br') { const o = ui.el.br[hit.i]; return o && o.base ? { path: o.base.getAttribute('d'), el: o.base } : null; }
  const o = (ui.el[hit.k] || [])[hit.i]; const g = o && (o.g || o.bar); if (!g || !g.getBoundingClientRect) return null;
  const r = g.getBoundingClientRect(); if (!r.width) return null;
  const [x0, y0] = toSvg(r.left, r.top), [x1, y1] = toSvg(r.right, r.bottom);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, el: g };
}
function fxRun(dur, step, done) {
  const t0 = performance.now();
  const f = now => { const p = Math.min(1, (now - t0) / dur); step(p); if (p < 1) requestAnimationFrame(f); else if (done) done(); };
  requestAnimationFrame(f);
}
function fxBuild(g) {
  const L = ui.el.gFx; if (!L || !g) return;
  if (g.path) {
    const p = el('path', { d: g.path, class: 'fxline build' }, L), len = p.getTotalLength ? p.getTotalLength() : 1000;
    p.setAttribute('stroke-dasharray', len); p.setAttribute('stroke-dashoffset', len);
    fxRun(750, k => { const e = 1 - Math.pow(1 - k, 3); p.setAttribute('stroke-dashoffset', (len * (1 - e)).toFixed(1)); p.setAttribute('opacity', k < 0.75 ? 1 : (1 - (k - 0.75) * 4).toFixed(2)); }, () => p.remove());
    return;
  }
  const cx = g.x + g.w / 2, cy = g.y + g.h / 2;
  const r = el('rect', { class: 'fxbox build', rx: 6 }, L), ring = el('circle', { class: 'fxring build', cx, cy }, L);
  const sp = [...Array(8)].map((_, k) => ({ a: k * Math.PI / 4 + 0.2, e: el('path', { class: 'fxspark' }, L) }));
  if (g.el && g.el.style) g.el.style.opacity = '0';
  fxRun(700, k => {
    const e = 1 - Math.pow(1 - k, 3), w = g.w * (0.3 + 0.7 * e), h = g.h * (0.3 + 0.7 * e);
    r.setAttribute('x', cx - w / 2); r.setAttribute('y', cy - h / 2); r.setAttribute('width', w); r.setAttribute('height', h); r.setAttribute('opacity', (1 - k * 0.9).toFixed(2));
    ring.setAttribute('r', (Math.max(g.w, g.h) * (0.25 + 0.4 * e)).toFixed(1)); ring.setAttribute('opacity', (0.8 * (1 - k)).toFixed(2));
    const R1 = Math.max(g.w, g.h) * (0.3 + 0.25 * e), R2 = R1 + Math.max(g.w, g.h) * 0.08;
    for (const s of sp) s.e.setAttribute('d', `M${cx + Math.cos(s.a) * R1} ${cy + Math.sin(s.a) * R1 * 0.6}L${cx + Math.cos(s.a) * R2} ${cy + Math.sin(s.a) * R2 * 0.6}`), s.e.setAttribute('opacity', (1 - k).toFixed(2));
    if (g.el && g.el.style) g.el.style.opacity = Math.min(1, k * 1.6).toFixed(2);
  }, () => { r.remove(); ring.remove(); sp.forEach(s => s.e.remove()); if (g.el && g.el.style) g.el.style.opacity = ''; });
}
function fxDemolish(g) {
  const L = ui.el && ui.el.gFx; if (!L || !g) return;
  if (g.path) {
    const p = el('path', { d: g.path, class: 'fxline demo' }, L);
    fxRun(650, k => { p.setAttribute('stroke-dasharray', `${(14 * (1 - k)).toFixed(1)} ${(4 + 30 * k).toFixed(1)}`); p.setAttribute('opacity', (1 - k).toFixed(2)); }, () => p.remove());
    return;
  }
  const r = el('rect', { class: 'fxbox demo', rx: 6, x: g.x, y: g.y, width: g.w, height: g.h }, L);
  const cx = g.x + g.w / 2, by = g.y + g.h;
  const dust = [...Array(14)].map(() => ({ dx: Math.random() * 2 - 1, up: 0.2 + Math.random() * 1.1, r0: 0.03 + Math.random() * 0.05, e: el('circle', { class: 'fxdust' }, L) }));
  fxRun(800, k => {
    const e = k * k, h = g.h * (1 - e);
    r.setAttribute('y', by - h); r.setAttribute('height', Math.max(0, h)); r.setAttribute('opacity', (1 - k).toFixed(2));
    for (const d of dust) { d.e.setAttribute('cx', cx + d.dx * g.w * (0.3 + 0.5 * k)); d.e.setAttribute('cy', by - d.up * g.h * k); d.e.setAttribute('r', (g.h * (d.r0 + 0.08 * k)).toFixed(1)); d.e.setAttribute('opacity', (0.7 * (1 - k)).toFixed(2)); }
  }, () => { r.remove(); dust.forEach(d => d.e.remove()); });
}
function shortName(n) { return n.replace(/^ПС(-\d+)?\s*/, '').replace(/\s+\d+\s*(кВ)?$/, '').replace(/ ОРУ.*$/, '').replace(/[«»]/g, ''); }
function deleteBus(m, id) {
  m.buses = m.buses.filter(b => b.id !== id);
  m.lines = m.lines.filter(l => l.from !== id && l.to !== id);
  m.trafos = m.trafos.filter(t => t.hv !== id && t.lv !== id);
  m.stations = m.stations.filter(s => s.bus !== id);
  m.loads = m.loads.filter(l => l.bus !== id);
  m.shunts = m.shunts.filter(s => s.bus !== id);
  (m.substations || []).forEach(s => s.buses = s.buses.filter(b => b !== id));
}
function deleteObj(hit) {
  const m = ui.model, { k, i } = hit;
  if (k === 'ss') { const s = m.substations.find(x => x.id === ui.ss[i].id); for (const b of s.buses.slice()) deleteBus(m, b); m.substations = m.substations.filter(x => x !== s); if (s.pair) flash('Удалена ' + s.name + ' вместе со своим потребителем.'); }
  else if (k === 'ld' && m.loads.find(q => q.id === sim.loads[i].id && q.pair)) { // потребитель удаляется вместе с парной ПС
    const lo = m.loads.find(q => q.id === sim.loads[i].id), s = m.substations.find(x => x.id === lo.pair);
    m.loads = m.loads.filter(q => q !== lo);
    if (s) { for (const b of s.buses.slice()) deleteBus(m, b); m.substations = m.substations.filter(x => x !== s); }
    flash('Удалён ' + lo.name + ' вместе со своей ПС.');
  }
  else if (k === 'bus') deleteBus(m, sim.buses[i].id);
  else if (k === 'st' && m.stations.find(q => q.id === sim.stations[i].id && q.pair)) { // станция удаляется вместе со своим ОРУ
    const so = m.stations.find(q => q.id === sim.stations[i].id), ss = m.substations.find(x => x.id === so.pair);
    m.stations = m.stations.filter(q => q !== so);
    if (ss) { for (const b of ss.buses.slice()) deleteBus(m, b); m.substations = m.substations.filter(x => x !== ss); }
    flash('Удалена ' + so.name + ' вместе со своим ОРУ.');
  }
  else if (k === 'st') { const s = sim.stations[i]; const own = okey(ui.owner[s.bi]) === 'st' + i; m.stations = m.stations.filter(x => x.id !== s.id); if (own) deleteBus(m, s.bus); }
  else { const { arr, o } = mFind(k, i); if (arr && o) { arr.splice(arr.indexOf(o), 1); flash('Удалено: ' + o.name + '.'); } }
  ui.sel = null;
}
function flash(t) { const e = $('#toast'); e.textContent = t; e.className = 'toast on'; clearTimeout(ui.ft); ui.ft = setTimeout(() => e.className = 'toast', 3500); }
function setMode(m) {
  if (m === ui.mode) return;
  if (ui.mode === 'build' && ui.dirtyModel) { ui.dirtyModel = false; newSim(); }
  ui.mode = m; ui.tool = null; ui.pick = null; ui.sel = null;
  document.body.classList.toggle('building', m === 'build');
  renderSide(true); updateTop(); updateMap(); drawPreview(); drawEditHandles();
}

/* ---------------------------- СОБЫТИЯ ---------------------------- */
function hitOf(t) { const n = t.closest('[data-k]'); return n ? { k: n.dataset.k, i: +n.dataset.i } : null; }
function initEvents() {
  const svg = $('#map');
  const P = new Map();   // активные касания
  let g = null;          // жест
  svg.addEventListener('pointerdown', ev => {
    try { svg.setPointerCapture(ev.pointerId); } catch (e) { }
    P.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (P.size === 1) {
      const vt = ev.target.closest('.vtx, .vmid');
      if (vt && ui.sel && ui.sel.k === 'br') {
        const br = sim.branches[ui.sel.i], pts = (br.pts || []).map(p => p.slice());
        let k;
        if (vt.dataset.vtx != null) k = +vt.dataset.vtx;
        else { k = +vt.dataset.mid; const A = nodeObj(ui.owner[br.f]), B = nodeObj(ui.owner[br.t]), Q = [[A.x, A.y], ...pts, [B.x, B.y]]; pts.splice(k, 0, [(Q[k][0] + Q[k + 1][0]) / 2, (Q[k][1] + Q[k + 1][1]) / 2]); }
        g = { type: 'vtap', k, pts, isNew: vt.dataset.mid != null, sx: ev.clientX, sy: ev.clientY, bi: ui.sel.i };
        return;
      }
      const hit = hitOf(ev.target);
      g = { type: 'tap', hit, sx: ev.clientX, sy: ev.clientY, view: { ...ui.view }, ev };
      if (ui.mode === 'build' && !ui.tool && hit && ['ss', 'st', 'ld', 'bus'].includes(hit.k)) {
        const obj = nodeObj(hit), [x, y] = toSvg(ev.clientX, ev.clientY);
        g.obj = obj; g.dx = obj.x - x; g.dy = obj.y - y;
      }
    } else if (P.size === 2) {
      const [a, b] = [...P.values()];
      g = { type: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), view: { ...ui.view }, mid: toSvg((a.x + b.x) / 2, (a.y + b.y) / 2) };
    }
  });
  svg.addEventListener('pointermove', ev => {
    if (!P.size && ui.pick && ui.pick.pts && ui.mode === 'build') { ui.hover = toSvg(ev.clientX, ev.clientY); drawPreview(); }
    if (!P.has(ev.pointerId) || !g) return;
    if (g.type === 'vtap' || g.type === 'vdrag') {
      if (g.type === 'vtap' && Math.hypot(ev.clientX - g.sx, ev.clientY - g.sy) > 5) g.type = 'vdrag';
      if (g.type === 'vdrag') { const [x, y] = toSvg(ev.clientX, ev.clientY); g.pts[g.k] = [Math.round(x / 5) * 5, Math.round(y / 5) * 5]; setRoute(g.bi, g.pts); layoutMap(); }
      return;
    }
    P.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (g.type === 'pinch' && P.size >= 2) {
      const [a, b] = [...P.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const r = mapRect(), v0 = g.view, w = clamp(v0.w * g.d0 / d, 250, 200000), h = w * r.height / r.width;
      const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
      ui.view = { x: g.mid[0] - mx * w / r.width, y: g.mid[1] - my * h / r.height, w, h };
      applyView(); return;
    }
    const dx = ev.clientX - g.sx, dy = ev.clientY - g.sy;
    if (g.type === 'tap' && Math.hypot(dx, dy) > 6) g.type = g.obj ? 'drag' : 'pan';
    if (g.type === 'pan') { const r = mapRect(); ui.view.x = g.view.x - dx * g.view.w / r.width; ui.view.y = g.view.y - dy * g.view.h / r.height; applyView(); }
    if (g.type === 'drag') {
      const [x, y] = toSvg(ev.clientX, ev.clientY);
      const ox = g.obj.x, oy = g.obj.y;
      g.obj.x = Math.round((x + g.dx) / 10) * 10; g.obj.y = Math.round((y + g.dy) / 10) * 10;
      const { o } = mFind(g.hit.k, g.hit.i); if (o) { o.x = g.obj.x; o.y = g.obj.y; }
      if (o && o.pair && (g.hit.k === 'ld' || g.hit.k === 'ss' || g.hit.k === 'st')) { // пара «объект — его ПС» движется вместе
        const mate = g.hit.k !== 'ss' ? ui.model.substations.find(q => q.id === o.pair) : (ui.model.loads.find(q => q.id === o.pair) || ui.model.stations.find(q => q.id === o.pair));
        const ddx = g.obj.x - ox, ddy = g.obj.y - oy;
        if (mate) { mate.x += ddx; mate.y += ddy; const live = g.hit.k !== 'ss' ? ui.ss.find(q => q.id === mate.id) : (sim.loads.find(q => q.id === mate.id) || sim.stations.find(q => q.id === mate.id)); if (live && live !== mate) { live.x = mate.x; live.y = mate.y; } }
      }
      if (g.hit.k === 'st' || g.hit.k === 'bus') { // шина станции движется вместе со станцией
        const bus = g.hit.k === 'st' ? ui.model.buses.find(b => b.id === sim.stations[g.hit.i].bus) : null;
        if (bus && okey(ui.owner[sim.stations[g.hit.i].bi]) === 'st' + g.hit.i) { bus.x = g.obj.x; bus.y = g.obj.y; }
      }
      layoutMap();
    }
  });
  const end = ev => {
    if (!P.has(ev.pointerId)) return;
    P.delete(ev.pointerId);
    if (g && g.type === 'tap' && P.size === 0) onTap(g.ev, g.hit);
    if (g && g.type === 'vtap' && !g.isNew) { g.pts.splice(g.k, 1); setRoute(g.bi, g.pts); layoutMap(); saveModel(); ui.dirtyModel = true; }
    if (g && g.type === 'vdrag') { saveModel(); ui.dirtyModel = true; }
    if (g && g.type === 'drag') saveModel();
    if (P.size === 0) g = null;
    else if (g && g.type === 'pinch') { const [a] = [...P.values()]; g = { type: 'pan', sx: a.x, sy: a.y, view: { ...ui.view } }; }
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('wheel', ev => { ev.preventDefault(); zoomAt(ev.clientX, ev.clientY, Math.pow(1.0015, ev.deltaY)); }, { passive: false });
  new ResizeObserver(() => { if (ui.view) { applyView(); drawTrends(); } }).observe($('#mapWrap'));

  document.addEventListener('click', ev => {
    const zb = ev.target.closest('[data-zoom]'); if (zb) { const r = mapRect(); if (zb.dataset.zoom === 'fit') { fitView(); applyView(); } else zoomAt(r.left + r.width / 2, r.top + r.height / 2, zb.dataset.zoom === 'in' ? 0.75 : 1.33); return; }
    const a = ev.target.closest('[data-act]'); if (a) { act(a.dataset.act); return; }
    const ls = ev.target.closest('[data-ldset]'); if (ls) { const [i, v] = ls.dataset.ldset.split(':'); setLoadManual(+i, v); renderSide(true); return; }
    const s = ev.target.closest('[data-sel]'); if (s) { const [k, i] = s.dataset.sel.split(':'); ui.sel = { k, i: +i }; renderSide(true); updateMap(); return; }
    const sp = ev.target.closest('[data-speed]'); if (sp) { setSpeed(sp.dataset.speed); return; }
    const tb = ev.target.closest('.tabs [data-tab]'); if (tb) { setTab(tb.dataset.tab); return; }
    const tw = ev.target.closest('[data-win]'); if (tw) { ui.trendWin = +tw.dataset.win; document.querySelectorAll('[data-win]').forEach(b => b.classList.toggle('on', b === tw)); drawTrends(); return; }
    const lf = ev.target.closest('[data-lf]'); if (lf) { const t = lf.dataset.lf; if (ui.logTypes.has(t)) ui.logTypes.delete(t); else ui.logTypes.add(t); lf.classList.toggle('on'); applyLogFilter(); return; }
    const kp = ev.target.closest('[data-keep]'); if (kp) { pbCommon('keep'); renderSide(true); return; }
    const tl = ev.target.closest('[data-tool]'); if (tl) { ui.tool = ui.tool === tl.dataset.tool ? null : tl.dataset.tool; ui.pick = null; drawPreview(); renderSide(true); return; }
    const ba = ev.target.closest('[data-bact]'); if (ba) { buildAction(ba.dataset.bact); return; }
    const lb = ev.target.closest('[data-labels]'); if (lb) { ui.labels = lb.dataset.labels; document.querySelectorAll('[data-labels]').forEach(b => b.classList.toggle('on', b === lb)); updateMap(); return; }
    if (ev.target.closest('#btnMode')) { setMode(ui.mode === 'build' ? 'run' : 'build'); return; }
    if (ev.target.closest('#btnInstr')) { $('#instrMenu').hidden = !$('#instrMenu').hidden; $('#schemeMenu').hidden = true; return; }
    const sb = ev.target.closest('#btnSave, #btnOpen');
    if (sb) {
      const m = $('#schemeMenu'), same = !m.hidden && ui.schemeBtn === sb.id;
      m.hidden = same; ui.schemeBtn = sb.id; $('#instrMenu').hidden = true;
      if (!same) { m.innerHTML = schemesForm(sb.id === 'btnOpen' ? 'open' : 'save'); setTimeout(syncCloudBadge, 0); m.classList.toggle('open-mode', sb.id === 'btnOpen'); if (sb.id === 'btnSave') setTimeout(() => { const i = $('#saveName'); if (i) i.focus(); }, 0); }
      return;
    }
    if (!ev.target.closest('#instrMenu')) $('#instrMenu').hidden = true;
    if (!ev.target.closest('#schemeMenu') && !ev.target.closest('.toast')) $('#schemeMenu').hidden = true;
  });
  document.addEventListener('pointerdown', ev => { if (ev.target.classList && (ev.target.classList.contains('uslider') || ev.target.classList.contains('stslider'))) { ui.sliding = true; ev.target._band = null; } }, true);
  document.addEventListener('pointerup', () => { setTimeout(() => { ui.sliding = false; }, 50); }, true);
  document.addEventListener('input', ev => {
    const t = ev.target;
    if (t.dataset && t.dataset.ldp != null) { setLoadManual(+t.dataset.ldp, t.value, t); return; }
    if (t.classList && t.classList.contains('uslider')) { // ползунок агрегата: подпись в реальном времени
      const s = sim.stations[+t.dataset.st], u = s.units[+t.dataset.u], b = t._band || (t._band = unitBand(s, u)), d = b.step < 1 ? 1 : 0;
      const raw = +t.value, v = clamp(raw, b.lo, b.hi); if (v !== raw) t.value = v;
      t.parentElement.style.setProperty('--pv', (v / u.pnom).toFixed(4));
      const lb = document.querySelector('[data-ulbl="' + t.dataset.u + '"]'); if (lb) { lb.textContent = (v !== raw ? 'за раз безопасно ' + b.lo.toFixed(d) + '–' + b.hi.toFixed(d) + ' · ' : 'уставка ') + v.toFixed(d) + ' МВт'; lb.classList.toggle('warn', v !== raw); }
      return;
    }
    if (t.classList && t.classList.contains('stslider')) {
      const s = sim.stations[+t.dataset.st], b = t._band || (t._band = stationBand(s)), d = b.step < 1 ? 1 : 0;
      const raw = +t.value, v = clamp(raw, b.lo, b.hi); if (v !== raw) t.value = v;
      t.parentElement.style.setProperty('--pv', (v / (+t.max || 1)).toFixed(4));
      const lb = document.querySelector('[data-stlbl]'); if (lb) { lb.textContent = v !== raw ? 'за раз безопасно ' + b.lo.toFixed(d) + '–' + b.hi.toFixed(d) + ' МВт' : v.toFixed(d) + ' МВт'; lb.classList.toggle('warn', v !== raw); }
      return;
    }
    if (t.dataset && t.dataset.f === 'name') {
      if (!ui.renameFrom && ui.sel) { const { o } = mFind(ui.sel.k, ui.sel.i); if (o) ui.renameFrom = { k: ui.sel.k, i: ui.sel.i, name: o.name, obj: o }; }
      ui.keepFocus = true; editField('name', t.value); ui.keepFocus = false;
    }
  });
  document.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.matches && ev.target.matches('#sideBody input')) ev.target.blur(); }, true);
  document.addEventListener('change', ev => {
    const t = ev.target;
    if (t.dataset && t.dataset.f === 'name' && ui.renameFrom) { const r = ui.renameFrom; ui.renameFrom = null; if (r.k === 'br' || r.k === 'bus' || r.k === 'sh') { if (r.obj && r.name !== t.value) { r.obj.customName = true; saveModel(); } } else propagateRename(r.k, r.name, t.value); }
    if (t.classList.contains('uslider')) { ui.sliding = false; const s = sim.stations[+t.dataset.st], u = s.units[+t.dataset.u], b = t._band || unitBand(s, u), v = clamp(+t.value, b.lo, b.hi), r = sim.setPset(s, u, v); t._band = null; if (r.lim === 'min') { flash(u.name + ': техминимум ' + r.pmin.toFixed(0) + ' МВт. Чтобы снизить до нуля — кнопка «Стоп».'); sfx('deny'); } renderSide(true); return; }
    if (t.classList.contains('stslider')) { ui.sliding = false; const s = sim.stations[+t.dataset.st], b = t._band || stationBand(s), v = clamp(+t.value, b.lo, b.hi), r = sim.setStationP(s, v); t._band = null; if (r.lim) { flash(s.name + ': в работе ' + r.lo.toFixed(0) + '–' + r.hi.toFixed(0) + ' МВт' + (r.lim === 'max' && r.hi < r.inst - 0.5 ? '. Для большей мощности пустите резервные агрегаты.' : '.') + ' Принято ' + r.v.toFixed(0) + ' МВт.'); sfx('deny'); } renderSide(true); return; }
    if (t.classList.contains('pset')) { const s = sim.stations[+t.dataset.st], u = s.units[+t.dataset.u], p = parseFloat(String(t.value).replace(',', '.')); if (isFinite(p)) { const r = sim.setPset(s, u, p); if (r.lim) { flash(u.name + ': диапазон ' + r.pmin.toFixed(0) + '–' + r.pmax.toFixed(0) + ' МВт. Задано ' + p.toFixed(0) + ' — принято ' + r.v.toFixed(0) + ' МВт.'); sfx('deny'); } } renderSide(true); }
    if (t.classList.contains('stp')) { const s = sim.stations[+t.dataset.st], p = parseFloat(String(t.value).replace(',', '.')); if (isFinite(p)) { const r = sim.setStationP(s, p); if (r.lim) { flash(s.name + ': диапазон ' + r.lo.toFixed(0) + '–' + r.hi.toFixed(0) + ' МВт' + (r.lim === 'max' ? (r.hi < r.inst - 0.5 ? ' (установленная ' + r.inst.toFixed(0) + ' МВт — для большей мощности пустите резервные агрегаты)' : ' — это предел станции') : '') + '. Принято ' + r.v.toFixed(0) + ' МВт.'); sfx('deny'); } } renderSide(true); }
    if (t.id === 'curtail') { const s = sim.stations[+t.dataset.st], p = +t.value; if (p > s.pnom || p < 0) { flash(s.name + ': ограничение возможно в пределах 0–' + s.pnom.toFixed(0) + ' МВт.'); sfx('deny'); } sim.vreCurtail(s, clamp(p, 0, s.pnom)); }
    if (t.dataset.f && t.dataset.f !== 'name') editField(t.dataset.f, t.value, t.checked);
    if (t.dataset.lo) { ui.lineOpt[t.dataset.lo] = t.value; renderSide(true); }
    if (t.dataset.ldman != null) {
      const l = sim.loads[+t.dataset.ldman], ml = ui.model.loads.find(x => x.id === l.id);
      l.manual = t.checked; if (l.manual) l.manualP = Math.round(l.P0 * 10) / 10;
      if (ml) { ml.manual = l.manual; ml.manualP = l.manualP; saveModel(); }
      sim.addLog('Диспетчер', 'info', l.name + ': ' + (l.manual ? 'ручное управление нагрузкой, ' + l.manualP + ' МВт.' : 'нагрузка по суточному графику.'));
      renderSide(true);
    }
    if (t.id === 'saveName') ui.saveName = t.value;
    if (t.id === 'importFile' && t.files && t.files[0]) {
      const fr = new FileReader(), nm = t.files[0].name.replace(/\.json$/i, '');
      fr.onload = () => { try { loadSchemeObj(JSON.parse(fr.result), nm); } catch (e) { flash('Файл не читается: ' + e.message); } };
      fr.readAsText(t.files[0]);
    }
  });
  document.addEventListener('toggle', ev => { if (ev.target.classList && ev.target.classList.contains('instr')) ui.instrOpen = ev.target.open; }, true);
  document.addEventListener('keydown', ev => {
    if (ev.target.matches('input,select,textarea')) return;
    if (ev.code === 'Space') { ev.preventDefault(); setSpeed(ui.paused ? String(ui.speed) : 'pause'); }
    if (ev.key === 'Escape') { ui.sel = null; ui.tool = null; ui.pick = null; drawPreview(); drawEditHandles(); renderSide(true); updateMap(); }
  });
}
/* Переименование объекта: имена линий, трансформаторов, шин и подстанций, созданные из старого имени, меняются тоже */
function propagateRename(k, oldName, newName) {
  oldName = (oldName || '').trim(); newName = (newName || '').trim();
  if (!newName || oldName === newName) return;
  if (k === 'br' || k === 'bus' || k === 'sh') { const { o } = mFind(k, ui.sel ? ui.sel.i : -1); if (o) o.customName = true; saveModel(); return; }
  if (k === 'ss') { const o = ui.model.substations.find(x => x.name === newName); if (o && o.pair) o.customName = true; }
  const n = refreshAutoNames(); applyNamesToSim(); saveModel();
  layoutMap(); renderSide(true); updateMap();
  if (n) sim.addLog('Диспетчер', 'info', 'Переименование: «' + oldName + '» → «' + newName + '». Обновлены названия связанных элементов: ' + n + '.');
}
function setLoadManual(i, v, src) {
  const l = sim.loads[i], val = Math.max(0, parseFloat(String(v).replace(',', '.')) || 0);
  l.manualP = val; sim.dirty = true;
  const ml = ui.model.loads.find(x => x.id === l.id); if (ml) { ml.manualP = val; ml.manual = true; }
  clearTimeout(ui.ldLogT); ui.ldLogT = setTimeout(() => { saveModel(); sim.addLog('Диспетчер', 'info', l.name + ': задана нагрузка ' + val.toFixed(val >= 100 ? 0 : 1) + ' МВт.'); }, 600);
  document.querySelectorAll('[data-ldp="' + i + '"]').forEach(e => { if (e !== src) e.value = e.type === 'number' ? val.toFixed(l.ppeak >= 100 ? 0 : 1) : val; });
}
function onTap(ev, hit) {
  const co = ev.target && ev.target.closest && ev.target.closest('.callout');
  if (co && !(ui.mode === 'build' && ui.tool)) { zoomToCallout(co); return; }
  if (hit && hit.k === 'ldl') {
    if (ui.mode === 'build' && ui.tool === 'del') {
      const o = ui.model.loads.find(x => x.id === sim.loads[hit.i].id);
      if (o) { setFeed(o, ''); saveModel(); rebuildFromModel(true); flash('Потребитель «' + o.name + '» отключён от подстанции.'); }
      return;
    }
    hit = { k: 'ld', i: hit.i };
  }
  if (ui.mode === 'build' && ui.tool) { toolClick(ev, hit); return; }
  const prevSel = ui.sel;
  ui.sel = hit && hit.k ? hit : null;
  if (ui.sel && (!prevSel || prevSel.k !== ui.sel.k || prevSel.i !== ui.sel.i) && typeof sfx === 'function') sfx('select');
  renderSide(true); updateMap(); drawEditHandles();
  if (typeof phoneOnSelect === 'function') phoneOnSelect();
}
function buildAction(a) {
  if (a === 'apply') { ui.dirtyModel = false; newSim(); setMode('run'); ui.paused = false; syncSpeedBtns(); return; }
  if (a === 'cancelLine') { ui.pick = null; drawPreview(); renderSide(true); return; }
  if (a === 'straight' && ui.sel && ui.sel.k === 'br') { setRoute(ui.sel.i, null); layoutMap(); saveModel(); return; }
  if (a === 'relen' && ui.sel && ui.sel.k === 'br') {
    const br = sim.branches[ui.sel.i], A = nodeObj(ui.owner[br.f]), B = nodeObj(ui.owner[br.t]);
    const Q = [[A.x, A.y], ...(br.pts || []), [B.x, B.y]]; let L = 0; for (let k = 1; k < Q.length; k++) L += dist(Q[k - 1], Q[k]);
    const len = Math.max(1, Math.round(L / 5));
    for (const j of groupLines(ui.sel.i)) { const ml = ui.model.lines.find(l => l.id === sim.branches[j].id); if (ml) ml.len = len; }
    saveModel(); ui.dirtyModel = true; renderSide(true); flash('Длина по трассе: ' + len + ' км.'); return;
  }
  if (a.startsWith('save:') || a.startsWith('saveov:') || a === 'saveno' || a.startsWith('load:') || a.startsWith('delsave:') || a === 'export' || a === 'import') { schemeAction(a); return; }
  if (a === 'addT') {
    const s = ui.ss[ui.sel.i], bs = s.buses.map(id => ui.model.buses.find(b => b.id === id)).sort((x, y) => y.kv - x.kv);
    if (bs.length < 2) return;
    ui.model.trafos.push(trafoDef(bs[0], bs[bs.length - 1], 'Т ' + shortName(s.name) + ' ' + bs[0].kv + '/' + bs[bs.length - 1].kv + '-' + (s.trs.length + 1)));
    saveModel(); const sel = ui.sel; rebuildFromModel(true); ui.sel = sel; renderSide(true); return;
  }
  if (a.startsWith('preset:')) {
    const p = a.slice(7);
    if (ui.confirmPreset === p) {
      ui.model = defaultModel(p); saveModel(); ui.confirmPreset = null; ui.view = null; rebuildFromModel(true, true);
      flash(p === 'simple' ? 'Загружена простая схема.' : 'Загружена расширенная схема.');
    } else { ui.confirmPreset = p; flash('Нажмите кнопку ещё раз, чтобы заменить текущую схему.'); setTimeout(() => ui.confirmPreset = null, 4000); }
  }
}
function setSpeed(v) { if (v === 'pause') ui.paused = true; else { ui.paused = false; ui.speed = +v; } syncSpeedBtns(); }
function syncSpeedBtns() { document.querySelectorAll('[data-speed]').forEach(b => b.classList.toggle('on', b.dataset.speed === 'pause' ? ui.paused : (!ui.paused && +b.dataset.speed === ui.speed))); }


/* ---------------------------- ЦИКЛ ---------------------------- */
let last = performance.now(), acc1 = 0, acc2 = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!ui.paused && ui.mode === 'run') {
    try { sim.advance(dt * ui.speed, ui.speed); } catch (e) { console.error(e); }
  }
  animateFlows(dt);
  updateWaves(now);
  drawIllus(now / 1000);
  acc1 += dt; acc2 += dt;
  if (acc1 > 0.12) { acc1 = 0; updateMap(); updateLODStatus(); updateTop(); updateLog(); renderSide(false); }
  if (acc2 > 0.3) { acc2 = 0; updateTimers(); try { scanHazards(); } catch (e) { } if (ui.tab === 'trend') drawTrends(); if (ui.tab === 'score') renderScore(); }
  requestAnimationFrame(frame);
}
function boot() {
  initEvents();
  initSound();
  initSLD();
  initAssistant();
  newSim();
  ui.booted = true;
  initCloud();
  syncSpeedBtns(); setTab('trend');
  requestAnimationFrame(frame);
}
boot();
