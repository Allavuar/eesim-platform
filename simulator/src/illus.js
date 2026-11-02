/* =====================================================================
   АНИМИРОВАННЫЕ ИЛЛЮСТРАЦИИ ОБЪЕКТОВ (canvas, генерируются кодом)
   Картинка отражает состояние: есть ли напряжение, загрузка, ветер, солнце, переток
   ===================================================================== */
'use strict';
const ILL = { W: 360, H: 150, parts: [], seed: 1 };
/* Выбор фото по объекту: станции — по типу, потребители — по типу и мощности, ПС и шины — по высшему напряжению, ВЛ — по классу напряжения */
function photoKey() {
  const s = ui.sel; if (!s) return null;
  const ssKey = kv => kv >= 500 ? 'ss500' : kv >= 220 ? 'ss220' : 'ss110a';
  if (s.k === 'st') { const t = sim.stations[s.i].type; return PHOTO[t] ? t : t === 'DG' ? 'GPP' : null; }
  if (s.k === 'ld') { const l = sim.loads[s.i], P = l.manual ? Math.max(+l.manualP || 0, l.ppeak) : l.ppeak; if (l.type === 'plant') return 'plant'; return P <= 200 ? 'village' : P <= 1000 ? 'city' : 'mega'; } // населённый пункт по мощности: ПГТ < 10 МВт, город до 1 ГВт, мегаполис от 1 ГВт
  if (s.k === 'ss') return ssKey(Math.max(...ui.ss[s.i].bis.map(b => sim.buses[b].kv)));
  if (s.k === 'br') { const br = sim.branches[s.i]; if (br.kind === 'trafo') return ssKey(br.kv); if (br.cable) return null; return br.kv >= 500 ? 'L500' : br.kv >= 220 ? 'L220' : br.kv >= 110 ? 'L110' : br.kv >= 35 ? 'L35' : 'L10'; }
  if (s.k === 'bus') return ssKey(sim.buses[s.i].kv);
  if (s.k === 'sh') return ssKey(sim.buses[sim.shunts[s.i].bi].kv);
  return null;
}
function illusHTML() {
  if (!ui.sel) return '';
  const pk = photoKey();
  if (pk) return `<div class="illus photo" id="illusBox"><img id="illusImg" src="${PHOTO[pk]}" alt="" draggable="false"><canvas id="illusFx" class="illus-fx" aria-hidden="true"></canvas><span id="illusCap" class="illus-cap"></span><button class="illus-zoom" data-illzoom="1" title="Открыть крупно" aria-label="Открыть крупно">⤢</button></div>`;
  return `<div class="illus"><canvas id="illus" width="720" height="300" aria-label="Иллюстрация объекта"></canvas><span id="illusCap" class="illus-cap"></span></div>`;
}
function rnd(i) { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function illusState() {
  const s = ui.sel; if (!s) return null;
  const hr = sim.hour(), night = hr < 6.5 || hr > 19.5, dusk = !night && (hr < 8 || hr > 18);
  const base = { hr, night, dusk };
  if (s.k === 'ld') { const l = sim.loads[s.i], live = sim.buses[l.bi].live; return { ...base, kind: l.type, live, served: live ? l.served : 0, load: l.P0 / l.ppeak, cap: live ? (l.served >= 0.99 ? 'Электроснабжение в норме' : 'Часть нагрузки отключена') : 'Нет напряжения — потребитель погашен' }; }
  if (s.k === 'st') {
    const st = sim.stations[s.i], live = sim.buses[st.bi].live;
    if (st.ty.sync) {
      const units = st.units.map(u => ({ on: u.state === 'on' || u.state === 'stopping', load: (u.state === 'on' || u.state === 'stopping') ? u.pm / u.pnom : 0, trip: u.state === 'trip', start: u.state === 'starting' }));
      const n = units.filter(u => u.on).length;
      return { ...base, kind: st.type, live, units, cap: n + ' из ' + units.length + ' агрегатов в работе' + (units.some(u => u.trip) ? ' · есть аварийное отключение' : '') };
    }
    const on = st.state === 'on';
    return { ...base, kind: st.type, live, on, avail: st.avail, load: on ? st.P / st.pnom : 0, wind: sim.wx.wind, cloud: sim.wx.cloud, cap: on ? (st.type === 'WIND' ? 'Ветер ' + Math.round(sim.wx.wind * 100) + ' % от номинального' : 'Солнце ' + Math.round(st.avail * 100) + ' %') : 'Станция отключена' };
  }
  if (s.k === 'ss') { const ss = ui.ss[s.i], bs = ss.bis.map(b => sim.buses[b]); const live = bs.some(b => b.live); let L = 0; for (const j of ss.trs) L = Math.max(L, sim.branches[j].closed ? sim.branches[j].load : 0); return { ...base, kind: 'ss', live, load: L, n: Math.max(1, ss.trs.length), fault: bs.some(b => b.faulted), cap: live ? 'Трансформаторы загружены на ' + Math.round(L * 100) + ' %' : 'Подстанция без напряжения' }; }
  if (s.k === 'br') {
    const br = sim.branches[s.i], live = br.closed && sim.buses[br.f].live;
    if (br.kind === 'trafo') return { ...base, kind: 'trafo', live, load: live ? br.load : 0, cap: live ? 'Загрузка ' + Math.round(br.load * 100) + ' %' + (br.rpn ? ' · РПН ' + br.rpn.pos : '') : 'Трансформатор отключён' };
    return { ...base, kind: br.cable ? 'cable' : 'line', kv: br.kv, live, closed: br.closed, load: live ? br.load : 0, P: live ? br.P[0] : 0, temp: br.temp || 25, fault: !!br.fault, cap: live ? Math.abs(br.P[0]).toFixed(0) + ' МВт · ' + Math.round(br.load * 100) + ' % · провод ' + (br.temp || 25).toFixed(0) + ' °С' : (br.fault ? 'Повреждение на линии' : 'Линия отключена') };
  }
  if (s.k === 'bus') { const b = sim.buses[s.i]; return { ...base, kind: 'bus', live: b.live, kv: b.kv, cap: b.live ? (b.V * b.kv).toFixed(1) + ' кВ' : 'Нет напряжения' }; }
  if (s.k === 'sh') { const sh = sim.shunts[s.i]; return { ...base, kind: sh.q > 0 ? 'bsk' : 'reactor', live: sh.on && sim.buses[sh.bi].live, cap: sh.on ? 'В работе' : 'Отключён' }; }
  return null;
}
/* --- общие элементы сцены --- */
function sky(g, S, t) {
  const W = ILL.W, H = ILL.H, gr = g.createLinearGradient(0, 0, 0, H);
  if (S.night) { gr.addColorStop(0, '#060b14'); gr.addColorStop(1, '#0f1824'); }
  else if (S.dusk) { gr.addColorStop(0, '#16233a'); gr.addColorStop(0.7, '#3a3346'); gr.addColorStop(1, '#4a3a3a'); }
  else { gr.addColorStop(0, '#132a40'); gr.addColorStop(1, '#25445a'); }
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  if (S.night) for (let i = 0; i < 40; i++) { const a = 0.3 + 0.5 * Math.abs(Math.sin(t * 0.7 + i)); g.fillStyle = `rgba(220,230,255,${a * 0.6})`; g.fillRect(rnd(i) * W, rnd(i + 50) * H * 0.55, 1.2, 1.2); }
  else { const sx = W * ((S.hr - 6) / 13.5), sy = H * 0.15 + H * 0.35 * Math.pow((S.hr - 12.75) / 6.75, 2); g.fillStyle = S.dusk ? 'rgba(255,170,90,.75)' : 'rgba(255,236,170,.8)'; g.beginPath(); g.arc(sx, sy, 9, 0, 7); g.fill(); }
}
function ground(g, y, col) { g.fillStyle = col || '#0d1418'; g.fillRect(0, y, ILL.W, ILL.H - y); g.fillStyle = 'rgba(255,255,255,.04)'; g.fillRect(0, y, ILL.W, 1); }
function smoke(g, x, y, amt, t, col, spread) {
  if (amt <= 0.01) return;
  const n = Math.round(6 + amt * 14);
  for (let i = 0; i < n; i++) {
    const ph = ((t * 0.25 + i / n) % 1);
    const px = x + ph * 46 * (spread || 1) + Math.sin(t + i) * 4 * ph, py = y - ph * 55, r = 3 + ph * 14 * amt;
    g.fillStyle = (col || 'rgba(200,205,210,') + (0.35 * (1 - ph) * Math.min(1, amt + 0.2)) + ')';
    g.beginPath(); g.arc(px, py, r, 0, 7); g.fill();
  }
}
function windowGrid(g, x, y, w, h, lit, t, seed) {
  for (let yy = y + 4; yy < y + h - 4; yy += 7) for (let xx = x + 3; xx < x + w - 4; xx += 6) {
    const k = seed + xx * 3.1 + yy * 7.7, on = rnd(k) < lit * (0.8 + 0.2 * Math.sin(t * 0.3 + k));
    g.fillStyle = on ? (rnd(k + 1) < 0.15 ? 'rgba(170,210,255,.85)' : 'rgba(255,214,120,.85)') : 'rgba(255,255,255,.05)';
    g.fillRect(xx, yy, 3, 3.5);
  }
}
function lightning(g, x, y, t) { if (Math.floor(t * 6) % 3) return; g.strokeStyle = 'rgba(255,240,140,.9)'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x - 6, y + 12); g.lineTo(x + 2, y + 12); g.lineTo(x - 4, y + 26); g.stroke(); }
/* --- сцены --- */
const SCENES = {
  city(g, S, t) {
    sky(g, S, t); const gy = 120; ground(g, gy);
    const lit = S.live ? S.served * (S.night ? 1 : S.dusk ? 0.75 : 0.35) : 0;
    for (let i = 0; i < 14; i++) {
      const w = 18 + rnd(i) * 16, h = 30 + rnd(i + 9) * 70, x = i * 25 - 6;
      g.fillStyle = S.live ? '#1b2833' : '#141a1f'; g.fillRect(x, gy - h, w, h);
      windowGrid(g, x, gy - h, w, h, lit, t, i * 13);
    }
    if (S.live && S.served > 0.2) for (let i = 0; i < 6; i++) { const x = ((t * (30 + i * 9) + i * 70) % (ILL.W + 40)) - 20; g.fillStyle = i % 2 ? 'rgba(255,90,80,.9)' : 'rgba(255,240,200,.9)'; g.fillRect(i % 2 ? ILL.W - x : x, gy + 9 + (i % 2) * 6, 4, 2); }
    if (S.live) { g.strokeStyle = 'rgba(255,214,120,.25)'; for (let x = 10; x < ILL.W; x += 40) { g.fillStyle = 'rgba(255,214,120,.6)'; g.fillRect(x, gy + 3, 2, 2); } }
  },
  village(g, S, t) {
    sky(g, S, t); const gy = 118; ground(g, gy, '#10170f');
    const lit = S.live ? S.served * (S.night ? 1 : S.dusk ? 0.8 : 0.3) : 0;
    for (let i = 0; i < 7; i++) {
      const x = 15 + i * 50, w = 30, h = 20;
      g.fillStyle = '#1d2621'; g.fillRect(x, gy - h, w, h);
      g.fillStyle = '#2a2420'; g.beginPath(); g.moveTo(x - 4, gy - h); g.lineTo(x + w / 2, gy - h - 14); g.lineTo(x + w + 4, gy - h); g.fill();
      g.fillStyle = rnd(i) < lit ? 'rgba(255,205,110,.9)' : 'rgba(255,255,255,.05)'; g.fillRect(x + 8, gy - 13, 6, 6); g.fillRect(x + 18, gy - 13, 6, 6);
      g.fillStyle = '#0f2014'; g.beginPath(); g.arc(x + 42, gy - 10, 7, 0, 7); g.fill();
    }
    g.strokeStyle = 'rgba(180,170,140,.35)'; g.lineWidth = 1; g.beginPath(); for (let x = 0; x <= ILL.W; x += 60) { g.moveTo(x, gy - 40); g.lineTo(x, gy); } g.stroke();
    g.beginPath(); for (let x = 0; x < ILL.W; x += 60) { g.moveTo(x, gy - 38); g.quadraticCurveTo(x + 30, gy - 32, x + 60, gy - 38); } g.stroke();
  },
  plant(g, S, t) {
    sky(g, S, t); const gy = 122; ground(g, gy);
    g.fillStyle = S.live ? '#1e2a31' : '#151b20';
    g.fillRect(20, gy - 45, 200, 45);
    g.beginPath(); for (let i = 0; i < 5; i++) { g.moveTo(20 + i * 40, gy - 45); g.lineTo(20 + i * 40 + 40, gy - 62); g.lineTo(20 + i * 40 + 40, gy - 45); } g.fill();
    for (let i = 0; i < 3; i++) { g.fillStyle = '#26323a'; g.fillRect(240 + i * 28, gy - 95 + i * 8, 10, 95 - i * 8); smoke(g, 245 + i * 28, gy - 95 + i * 8, S.live ? S.served * 0.9 : 0, t + i, 'rgba(190,190,195,'); }
    if (S.live && S.served > 0.1) { const a = 0.5 + 0.4 * Math.sin(t * 5); g.fillStyle = `rgba(255,120,40,${a * S.served})`; for (let i = 0; i < 4; i++) g.fillRect(36 + i * 46, gy - 26, 22, 14); }
    windowGrid(g, 20, gy - 44, 200, 16, S.live ? S.served * 0.6 : 0, t, 3);
    if (S.live) { g.fillStyle = 'rgba(255,200,90,.9)'; const x = 20 + ((t * 40) % 200); g.fillRect(x, gy - 4, 8, 3); }
  },
  NPP(g, S, t) {
    sky(g, S, t); const gy = 124; ground(g, gy);
    const towers = Math.max(2, S.units.length);
    for (let i = 0; i < towers; i++) {
      const u = S.units[i % S.units.length], x = 30 + i * 85;
      g.fillStyle = '#26323a'; g.beginPath(); g.moveTo(x, gy); g.quadraticCurveTo(x + 18, gy - 40, x + 6, gy - 72); g.lineTo(x + 54, gy - 72); g.quadraticCurveTo(x + 42, gy - 40, x + 60, gy); g.fill();
      g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(x + 8, gy - 72, 44, 3);
      smoke(g, x + 20, gy - 74, u.on ? 0.4 + u.load * 0.8 : 0, t + i * 1.3, 'rgba(225,230,235,', 0.9);
      if (u.trip) lightning(g, x + 30, gy - 60, t);
    }
    const rx = 30 + towers * 85; g.fillStyle = '#2a363e'; g.fillRect(rx, gy - 40, 46, 40); g.beginPath(); g.arc(rx + 23, gy - 40, 23, Math.PI, 0); g.fill();
    g.fillStyle = S.units.some(u => u.on) ? 'rgba(120,200,255,.5)' : 'rgba(255,255,255,.06)'; g.fillRect(rx + 18, gy - 22, 10, 22);
  },
  TPP(g, S, t) {
    sky(g, S, t); const gy = 124; ground(g, gy);
    g.fillStyle = '#222c33'; g.fillRect(20, gy - 70, 150, 70); g.fillStyle = '#2a353d'; g.fillRect(170, gy - 50, 80, 50);
    g.fillStyle = '#2f3a42'; g.beginPath(); g.moveTo(275, gy); g.lineTo(281, gy - 115); g.lineTo(291, gy - 115); g.lineTo(297, gy); g.fill();
    g.fillStyle = 'rgba(255,80,60,.8)'; if (Math.floor(t * 1.5) % 2) g.fillRect(283, gy - 110, 6, 3);
    const P = S.units.reduce((a, u) => a + u.load, 0) / S.units.length;
    smoke(g, 286, gy - 117, P * 1.2, t, 'rgba(170,170,175,', 1.3);
    S.units.forEach((u, i) => { g.fillStyle = u.trip ? 'rgba(255,90,90,.8)' : u.on ? 'rgba(255,190,90,.75)' : 'rgba(255,255,255,.06)'; g.fillRect(32 + i * 28, gy - 58, 18, 10); if (u.trip) lightning(g, 41 + i * 28, gy - 90, t); });
    g.fillStyle = '#151a1d'; g.beginPath(); g.moveTo(300, gy); g.lineTo(330, gy - 20); g.lineTo(360, gy); g.fill();
    g.strokeStyle = '#3a454c'; g.lineWidth = 3; g.beginPath(); g.moveTo(320, gy - 8); g.lineTo(250, gy - 45); g.stroke();
    if (P > 0) { g.fillStyle = '#0b0d0e'; for (let i = 0; i < 4; i++) { const ph = (t * 0.4 + i / 4) % 1; g.fillRect(320 - ph * 70, gy - 10 - ph * 37, 4, 3); } }
  },
  GTU(g, S, t) {
    sky(g, S, t); const gy = 124; ground(g, gy);
    const n = S.units.length, w = Math.min(44, (ILL.W - 30) / n - 6);
    S.units.forEach((u, i) => {
      const x = 15 + i * (w + 6);
      g.fillStyle = '#24303a'; g.fillRect(x, gy - 34, w, 34);
      g.fillStyle = '#2d3943'; g.fillRect(x + w * 0.6, gy - 70, w * 0.3, 36);
      if (u.on) for (let k = 0; k < 6; k++) { const ph = (t * 0.9 + k / 6 + i * 0.13) % 1; g.strokeStyle = `rgba(255,190,120,${0.25 * (1 - ph) * (0.3 + u.load)})`; g.lineWidth = 1.2; g.beginPath(); g.moveTo(x + w * 0.62, gy - 72 - ph * 30); g.quadraticCurveTo(x + w * 0.75 + Math.sin(t * 6 + k) * 3, gy - 78 - ph * 30, x + w * 0.88, gy - 72 - ph * 30); g.stroke(); }
      const cx = x + w * 0.3, cy = gy - 17, a = t * (u.on ? 12 : u.start ? 3 : 0);
      g.strokeStyle = u.trip ? '#ff6b5e' : u.on ? '#8cc8ff' : '#4f626c'; g.lineWidth = 1.5; g.beginPath(); g.arc(cx, cy, 8, 0, 7); g.stroke();
      for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a + k * 1.57) * 7, cy + Math.sin(a + k * 1.57) * 7); g.stroke(); }
    });
  },
  GPP(g, S, t) {
    sky(g, S, t); const gy = 124; ground(g, gy);
    const n = S.units.length, w = Math.min(36, (ILL.W - 20) / n - 4);
    S.units.forEach((u, i) => {
      const x = 10 + i * (w + 4);
      g.fillStyle = '#26333b'; g.fillRect(x, gy - 26, w, 26); g.fillStyle = '#33404a'; g.fillRect(x + w / 2 - 2, gy - 40, 4, 14);
      if (u.on) { const ph = (t * 2 + i * 0.37) % 1; g.fillStyle = `rgba(200,200,205,${0.4 * (1 - ph)})`; g.beginPath(); g.arc(x + w / 2 + ph * 6, gy - 42 - ph * 16, 2 + ph * 5, 0, 7); g.fill(); }
      g.fillStyle = u.trip ? '#ff6b5e' : u.on ? '#3ecf8e' : u.start ? '#f2b440' : '#3f4c55'; g.fillRect(x + 3, gy - 22, 4, 4);
      if (u.on) { const v = Math.sin(t * 40 + i) * 0.6; g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(x + 2, gy - 12 + v, w - 4, 2); }
    });
  },
  WIND(g, S, t) {
    sky(g, S, t); const gy = 126; ground(g, gy, '#10160f');
    ILL.windA = (ILL.windA || 0) + (S.on ? S.wind * 7 : 0) * ILL.dt;
    for (let i = 0; i < 6; i++) {
      const x = 30 + i * 58, sc = 0.7 + (i % 3) * 0.15, h = 80 * sc, hy = gy - h;
      g.strokeStyle = '#b8c4cc'; g.lineWidth = 2.2 * sc; g.beginPath(); g.moveTo(x, gy); g.lineTo(x, hy); g.stroke();
      const a = ILL.windA + i * 0.9;
      g.lineWidth = 2.2 * sc; for (let k = 0; k < 3; k++) { const ang = a + k * 2.094; g.beginPath(); g.moveTo(x, hy); g.lineTo(x + Math.cos(ang) * 30 * sc, hy + Math.sin(ang) * 30 * sc); g.stroke(); }
      g.fillStyle = S.on ? (Math.floor(t * 1.2 + i) % 2 ? '#ff4d4d' : '#802626') : '#3f4c55'; g.beginPath(); g.arc(x, hy, 2.5, 0, 7); g.fill();
    }
    if (S.on) for (let i = 0; i < 8; i++) { const x = ((t * 60 * (0.3 + S.wind) + i * 50) % (ILL.W + 60)) - 30; g.strokeStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.moveTo(x, 20 + i * 9); g.lineTo(x + 24, 20 + i * 9); g.stroke(); }
  },
  PV(g, S, t) {
    sky(g, S, t); const gy = 120; ground(g, gy, '#13140f');
    if (!S.night) for (let i = 0; i < 3; i++) { const x = ((t * 8 + i * 140) % (ILL.W + 120)) - 60, op = 0.12 + (1 - S.cloud) * 0.6; g.fillStyle = `rgba(160,170,180,${op})`; g.beginPath(); g.ellipse(x, 22 + i * 10, 40, 10, 0, 0, 7); g.fill(); }
    for (let r = 0; r < 3; r++) for (let c = 0; c < 7; c++) {
      const x = 12 + c * 50 + r * 6, y = gy - 10 + r * 9;
      g.fillStyle = '#1b3550'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 40, y); g.lineTo(x + 34, y - 14); g.lineTo(x - 6, y - 14); g.fill();
      const sh = S.on ? S.avail * (0.4 + 0.6 * Math.max(0, Math.sin(t * 0.8 - c * 0.4 + r))) : 0;
      g.fillStyle = `rgba(150,210,255,${0.35 * sh})`; g.beginPath(); g.moveTo(x + 4, y - 2); g.lineTo(x + 16, y - 2); g.lineTo(x + 12, y - 12); g.lineTo(x, y - 12); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.08)'; g.beginPath(); g.moveTo(x + 13, y); g.lineTo(x + 8, y - 14); g.moveTo(x + 27, y); g.lineTo(x + 21, y - 14); g.stroke();
    }
  },
  ss(g, S, t) {
    sky(g, S, t); const gy = 126; ground(g, gy, '#121615');
    g.strokeStyle = '#59656c'; g.lineWidth = 1.5; for (let x = 20; x < ILL.W; x += 80) { g.beginPath(); g.moveTo(x, gy); g.lineTo(x + 10, gy - 75); g.lineTo(x + 20, gy); g.moveTo(x + 4, gy - 40); g.lineTo(x + 16, gy - 40); g.stroke(); }
    g.strokeStyle = S.live ? '#c9a24a' : '#3f4c55'; g.lineWidth = 2; for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(0, gy - 72 + k * 5); g.lineTo(ILL.W, gy - 72 + k * 5); g.stroke(); }
    const n = Math.min(3, S.n);
    for (let i = 0; i < n; i++) {
      const x = 60 + i * 110;
      g.fillStyle = '#2a353d'; g.fillRect(x, gy - 38, 60, 38);
      g.fillStyle = '#323e47'; for (let k = 0; k < 6; k++) g.fillRect(x - 10, gy - 34 + k * 5, 8, 3);
      g.fillStyle = '#c2b7a0'; for (let k = 0; k < 3; k++) { g.fillRect(x + 10 + k * 18, gy - 56, 4, 18); }
      if (S.live) { const a = 0.15 + 0.15 * Math.sin(t * 50) * S.load + 0.3 * S.load; g.fillStyle = `rgba(140,200,255,${a})`; g.beginPath(); g.arc(x + 30, gy - 20, 12 + 3 * Math.sin(t * 3), 0, 7); g.fill(); }
      g.fillStyle = S.load > 1 ? '#ff5a5a' : S.load > 0.9 ? '#f2b440' : '#3ecf8e'; if (S.live) g.fillRect(x + 4, gy - 34, 5, 5);
    }
    if (S.fault) lightning(g, 180, gy - 70, t);
  },
  trafo(g, S, t) {
    sky(g, S, t); const gy = 128; ground(g, gy, '#121615');
    const x = 110, hot = clamp(S.load, 0, 1.4);
    g.fillStyle = `rgb(${42 + hot * 40},${53 - hot * 10},${61 - hot * 20})`; g.fillRect(x, gy - 64, 140, 64);
    g.fillStyle = '#323e47'; for (let k = 0; k < 10; k++) { g.fillRect(x - 18, gy - 60 + k * 6, 14, 3); g.fillRect(x + 144, gy - 60 + k * 6, 14, 3); }
    g.fillStyle = '#c2b7a0'; for (let k = 0; k < 3; k++) { g.fillRect(x + 20 + k * 22, gy - 96, 6, 32); g.fillRect(x + 92 + k * 14, gy - 84, 4, 20); }
    g.fillStyle = '#3a464f'; g.fillRect(x + 100, gy - 92, 34, 14);
    if (S.live) { g.strokeStyle = `rgba(140,200,255,${0.25 + 0.2 * Math.sin(t * 60)})`; g.lineWidth = 1; for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(x + 70, gy - 32, 14 + k * 9 + (t * 20 % 9), 0, 7); g.stroke(); } }
  },
  line(g, S, t) {
    sky(g, S, t); const gy = 132; ground(g, gy, '#111612');
    const towers = [30, 180, 330], ht = S.kv >= 500 ? 100 : S.kv >= 220 ? 86 : S.kv >= 110 ? 72 : 54;
    const sag = 10 + clamp((S.temp - 25) / 70, 0, 1.5) * 26;
    const col = S.load > 1 ? '#ff5a5a' : S.load > 0.9 ? '#f2b440' : (S.live ? '#9fb0ba' : '#4f626c');
    for (const x of towers) {
      g.strokeStyle = '#6c7a82'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x - 12, gy); g.lineTo(x - 3, gy - ht); g.lineTo(x + 3, gy - ht); g.lineTo(x + 12, gy); g.moveTo(x - 10, gy - 10); g.lineTo(x + 8, gy - ht * 0.5); g.moveTo(x + 10, gy - 10); g.lineTo(x - 8, gy - ht * 0.5); g.stroke();
      g.beginPath(); g.moveTo(x - 22, gy - ht + 10); g.lineTo(x + 22, gy - ht + 10); g.moveTo(x - 16, gy - ht + 24); g.lineTo(x + 16, gy - ht + 24); g.stroke();
    }
    const phases = [[-22, 10], [22, 10], [-16, 24]];
    const path = (k, u) => { const seg = Math.min(1, Math.floor(u * 2)), uu = u * 2 - seg; const x0 = towers[seg] + phases[k][0], x1 = towers[seg + 1] + phases[k][0], y = gy - ht + phases[k][1] + 4; return [x0 + (x1 - x0) * uu, y + sag * 4 * uu * (1 - uu)]; };
    g.strokeStyle = col; g.lineWidth = 1.4;
    for (let k = 0; k < 3; k++) for (let s = 0; s < 2; s++) { g.beginPath(); for (let i = 0; i <= 20; i++) { const [x, y] = path(k, (s + i / 20) / 2); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
    if (S.live && Math.abs(S.P) > 0.5) {
      const dir = Math.sign(S.P), sp = 0.08 + Math.min(0.5, S.load * 0.3);
      for (let k = 0; k < 3; k++) for (let i = 0; i < 9; i++) { let u = ((t * sp + i / 9 + k * 0.05) % 1); if (dir < 0) u = 1 - u; const [x, y] = path(k, u); g.fillStyle = S.load > 1 ? 'rgba(255,140,120,.95)' : 'rgba(255,245,200,.9)'; g.beginPath(); g.arc(x, y, 1.8, 0, 7); g.fill(); }
    }
    if (S.temp > 70) { g.fillStyle = `rgba(255,120,60,${clamp((S.temp - 70) / 40, 0, 0.5)})`; g.fillRect(0, gy - ht, ILL.W, ht); }
    if (S.fault) lightning(g, 250, gy - ht + 30, t);
    g.fillStyle = '#0f2014'; for (let i = 0; i < 8; i++) { const x = rnd(i) * ILL.W; g.beginPath(); g.arc(x, gy - 6, 6 + rnd(i + 3) * 6, 0, 7); g.fill(); }
  },
  cable(g, S, t) {
    sky(g, S, t); const gy = 70; ground(g, gy, '#16120e');
    g.fillStyle = '#1d1712'; g.fillRect(0, gy + 30, ILL.W, 50); g.strokeStyle = 'rgba(255,255,255,.05)'; g.strokeRect(-1, gy + 30, ILL.W + 2, 50);
    for (let k = 0; k < 3; k++) { const y = gy + 48 + k * 9; g.strokeStyle = S.live ? (S.load > 1 ? '#ff5a5a' : '#556570') : '#3f4c55'; g.lineWidth = 6; g.beginPath(); g.moveTo(0, y); g.lineTo(ILL.W, y); g.stroke(); g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 1; g.stroke();
      if (S.live && Math.abs(S.P) > 0.5) for (let i = 0; i < 12; i++) { let u = (t * 0.15 + i / 12 + k * 0.03) % 1; if (S.P < 0) u = 1 - u; g.fillStyle = 'rgba(255,245,200,.85)'; g.fillRect(u * ILL.W, y - 1, 3, 2); } }
    g.fillStyle = '#c9a24a'; g.font = '11px sans-serif'; g.fillText('КЛ — кабельная линия в траншее', 10, gy + 20);
  },
  DG(g, S, t) {
    sky(g, S, t); const gy = 124; ground(g, gy);
    S.units.forEach((u, i) => {
      const x = 30 + i * 80;
      g.fillStyle = '#2b3a33'; g.fillRect(x, gy - 34, 64, 34); g.fillStyle = '#34463d'; g.fillRect(x + 4, gy - 30, 18, 26);
      for (let k = 0; k < 4; k++) { g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(x + 28, gy - 28 + k * 6, 30, 2); }
      g.fillStyle = '#3a4a42'; g.fillRect(x + 50, gy - 52, 6, 18);
      if (u.on || u.start) { for (let k = 0; k < 4; k++) { const ph = (t * 1.6 + k / 4 + i * 0.3) % 1; g.fillStyle = `rgba(90,90,95,${0.5 * (1 - ph) * (u.start ? 1.4 : 0.6 + u.load)})`; g.beginPath(); g.arc(x + 53 + ph * 10, gy - 54 - ph * 22, 3 + ph * 7, 0, 7); g.fill(); } }
      g.fillStyle = u.trip ? '#ff6b5e' : u.on ? '#3ecf8e' : u.start ? '#f2b440' : '#3f4c55'; g.fillRect(x + 8, gy - 26, 6, 6);
      if (u.on) { g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(x + 4, gy - 4 + Math.sin(t * 50 + i), 56, 1.5); }
    });
    g.fillStyle = '#c9a24a'; g.font = '11px sans-serif'; g.fillText('Дизель-генераторы: пуск без внешнего напряжения', 12, 18);
  },
  bus(g, S, t) { sky(g, S, t); const gy = 126; ground(g, gy); g.strokeStyle = S.live ? '#c9a24a' : '#3f4c55'; g.lineWidth = 4; for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(20, 50 + k * 12); g.lineTo(ILL.W - 20, 50 + k * 12); g.stroke(); } g.strokeStyle = '#6c7a82'; g.lineWidth = 2; for (let x = 40; x < ILL.W; x += 70) { g.beginPath(); g.moveTo(x, gy); g.lineTo(x, 44); g.stroke(); } },
  bsk(g, S, t) { sky(g, S, t); const gy = 126; ground(g, gy); for (let r = 0; r < 3; r++) for (let c = 0; c < 8; c++) { g.fillStyle = S.live ? '#3a4a55' : '#252d33'; g.fillRect(40 + c * 36, gy - 30 - r * 24, 24, 18); g.fillStyle = '#c2b7a0'; g.fillRect(50 + c * 36, gy - 36 - r * 24, 4, 6); } if (S.live) { g.fillStyle = `rgba(140,200,255,${0.15 + 0.1 * Math.sin(t * 4)})`; g.fillRect(30, gy - 90, 300, 90); } },
  reactor(g, S, t) { sky(g, S, t); const gy = 126; ground(g, gy); for (let i = 0; i < 3; i++) { const x = 70 + i * 90; g.fillStyle = S.live ? '#3a4650' : '#252d33'; g.fillRect(x, gy - 60, 50, 60); g.strokeStyle = '#59656c'; for (let k = 0; k < 8; k++) { g.beginPath(); g.moveTo(x, gy - 55 + k * 7); g.lineTo(x + 50, gy - 55 + k * 7); g.stroke(); } } }
};
function drawIllus(now) {
  if (ILL.lastDraw && now - ILL.lastDraw < 1 / 30) return; // эффекты фото — 30 кадров/с достаточно
  ILL.lastDraw = now;
  const box = document.getElementById('illusBox');
  if (box) { // фото: состояние объекта — затемнение и подпись
    const S = illusState(); if (!S) return;
    const dead = S.live === false || (S.kind === 'line' && !S.closed) || S.on === false;
    box.classList.toggle('dead', !!dead); box.classList.toggle('fault', !!S.fault);
    const cap = document.getElementById('illusCap'); if (cap && cap.textContent !== S.cap) cap.textContent = S.cap;
    const lb = document.getElementById('illusLB'); if (lb) { lb.classList.toggle('dead', !!dead); const c2 = lb.querySelector('.lbcap'); if (c2 && c2.textContent !== S.cap) c2.textContent = S.cap; }
    try { const pk = photoKey(), fx = document.getElementById('illusFx'); if (fx) drawPhotoFx(fx, pk, S, now); const lf = lb && lb.querySelector('.lbfx'); if (lf) drawPhotoFx(lf, pk, S, now); } catch (e) { }
    return;
  }
  const cv = document.getElementById('illus'); if (!cv) return;
  ILL.dt = ILL.last ? Math.min(0.1, now - ILL.last) : 0; ILL.last = now;
  const S = illusState(); if (!S) return;
  const g = cv.getContext('2d'); g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, ILL.W, ILL.H);
  const f = SCENES[S.kind] || SCENES.bus;
  try { f(g, S, now); } catch (e) { }
  if (S.live === false && S.kind !== 'line') { g.fillStyle = 'rgba(6,9,12,.45)'; g.fillRect(0, 0, ILL.W, ILL.H); }
  if (ui.sel && ui.sel.k === 'st') { const st = sim.stations[ui.sel.i]; if (st.bsu && st.bsu.state !== 'off') { const x = ILL.W - 62, y = ILL.H - 30; g.fillStyle = '#2b3a33'; g.fillRect(x, y, 48, 22); g.fillStyle = '#3a4a42'; g.fillRect(x + 38, y - 12, 5, 12); for (let k = 0; k < 4; k++) { const ph = (now * 1.6 + k / 4) % 1; g.fillStyle = `rgba(80,80,85,${0.6 * (1 - ph)})`; g.beginPath(); g.arc(x + 40 + ph * 8, y - 14 - ph * 18, 2 + ph * 6, 0, 7); g.fill(); } g.fillStyle = st.bsu.state === 'on' ? '#3ecf8e' : '#f2b440'; g.fillRect(x + 5, y + 6, 6, 6); g.fillStyle = '#dce6ea'; g.font = '10px sans-serif'; g.fillText('ДГ', x + 15, y + 15); } }
  const cap = document.getElementById('illusCap'); if (cap && cap.textContent !== S.cap) cap.textContent = S.cap;
}

/* крупный просмотр фото */
document.addEventListener('click', ev => {
  if (ev.target.closest('[data-illzoom]') || ev.target.id === 'illusImg') {
    const img = document.getElementById('illusImg'); if (!img) return;
    let lb = document.getElementById('illusLB'); if (lb) lb.remove();
    lb = document.createElement('div'); lb.id = 'illusLB'; lb.className = 'illus-lb'; lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-label', 'Фото объекта');
    lb.innerHTML = `<div class="lbwrap"><img src="${img.src}" alt=""><canvas class="lbfx" aria-hidden="true"></canvas></div><span class="lbcap"></span><button class="lbx" aria-label="Закрыть">✕</button>`;
    document.body.appendChild(lb); return;
  }
  const lb = ev.target.closest('#illusLB'); if (lb) lb.remove();
});
document.addEventListener('keydown', ev => { if (ev.key === 'Escape') { const lb = document.getElementById('illusLB'); if (lb) lb.remove(); } });
