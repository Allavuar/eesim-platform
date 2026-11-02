/* =====================================================================
   АНИМАЦИЯ ФОТО ОБЪЕКТОВ: поверх фото рисуется слой эффектов.
   Координаты — в пикселях исходного фото 960×540.
   Над ВЭС плывут облака, из труб идёт дым и пар, по проводам бегут неоновые импульсы,
   в окнах мерцает свет, едут машины, горит факел, падает вода, на изоляторах — коронные вспышки.
   Скорость и сила эффектов зависят от режима: мощности, загрузки, ветра; без напряжения всё замирает.
   ===================================================================== */
'use strict';
const Q = (x0, y0, cx, cy, x1, y1) => [x0, y0, cx, cy, x1, y1];
const PFX = {
  WIND: { rotors: [[228, 92, 138], [467, 145, 80], [605, 180, 40], [686, 207, 26], [372, 210, 22], [500, 225, 14], [545, 228, 12]], blink: [[188, 90], [452, 143], [218, 207], [218, 308], [600, 178]], wires: [Q(770, 330, 800, 300, 860, 250), Q(860, 250, 905, 262, 960, 252), Q(820, 345, 860, 300, 935, 255)], lamps: [[495, 335], [585, 330], [745, 322]] },
  TPP: { smoke: [[417, 38, 1.4], [633, 118, 0.9]], blink: [[406, 42], [428, 42], [402, 130], [431, 130], [627, 122], [641, 212]], wires: [Q(530, 305, 700, 318, 950, 300), Q(520, 322, 660, 336, 820, 322), Q(800, 265, 880, 280, 950, 300)], windows: [[560, 262, 760, 300, 40], [300, 200, 400, 240, 14]] },
  GTU: { smoke: [[380, 84, 1.1], [505, 97, 1.1], [615, 112, 1.0]], blink: [[371, 85], [389, 85], [496, 98], [514, 98], [607, 113], [623, 113], [372, 175], [497, 172], [611, 170]], wires: [Q(760, 290, 840, 250, 915, 160), Q(915, 160, 940, 168, 960, 165), Q(780, 300, 850, 240, 850, 220)], windows: [[165, 240, 300, 262, 18]] },
  GPP: { heat: [[357, 146, 0.8], [489, 171, 0.8], [603, 191, 0.8], [694, 210, 0.75], [772, 224, 0.75]], windows: [[340, 285, 860, 360, 50]], lamps: [[155, 285], [300, 285], [905, 233]] },
  NPP: { steam: [[135, 92, 2.2], [270, 122, 1.6], [605, 158, 1.3], [690, 158, 1.3]], blink: [[86, 95], [186, 95], [232, 124], [306, 124], [478, 104], [575, 160], [636, 160]], wires: [Q(575, 305, 750, 316, 950, 300), Q(600, 330, 760, 340, 940, 330)], windows: [[540, 265, 780, 300, 40], [360, 310, 530, 335, 20]] },
  HPP: { water: [[680, 185, 840, 290]], mist: [[700, 280, 960, 340]], wires: [Q(0, 92, 40, 100, 75, 90), Q(0, 200, 30, 205, 60, 195), Q(60, 205, 180, 270, 300, 300), Q(75, 100, 150, 120, 200, 160)], windows: [[440, 282, 690, 330, 40], [180, 150, 900, 160, 30]] },
  PV: { glint: [[0, 185, 960, 300]], blink: [[68, 292], [325, 283], [860, 260]], wires: [Q(665, 300, 780, 295, 910, 305), Q(730, 285, 820, 280, 910, 290)], windows: [[530, 362, 630, 385, 12]] },
  city: { windows: [[0, 140, 320, 520, 140], [300, 250, 500, 380, 50], [860, 290, 960, 520, 40], [360, 110, 480, 200, 30], [500, 180, 700, 240, 30]], cars: [[[830, 245], [760, 330], [700, 410], [640, 480]], [[650, 470], [715, 400], [770, 330], [840, 255]]], wires: [Q(560, 100, 650, 96, 727, 90), Q(727, 90, 810, 72, 890, 62), Q(890, 62, 925, 60, 960, 58)], blink: [[890, 28], [727, 70], [388, 88], [73, 62]] },
  mega: { windows: [[480, 60, 960, 260, 220], [380, 180, 480, 300, 40]], cars: [[[560, 318], [700, 328], [850, 375], [960, 390]], [[960, 410], [850, 400], [720, 365], [600, 350]], [[620, 390], [760, 395], [860, 440], [960, 470]]], wires: [Q(40, 95, 180, 125, 320, 160), Q(130, 30, 230, 95, 320, 150), Q(0, 140, 60, 150, 110, 150)], blink: [[132, 10], [172, 42], [320, 150], [700, 25]], steam: [[818, 212, 0.6], [852, 212, 0.6], [888, 218, 0.6]] },
  village: { windows: [[200, 320, 400, 360, 10], [600, 300, 780, 360, 12], [480, 255, 560, 280, 6], [180, 380, 230, 395, 3]], wires: [Q(60, 92, 190, 150, 300, 186), Q(140, 118, 230, 160, 320, 192), Q(305, 165, 345, 190, 380, 205), Q(450, 300, 500, 300, 555, 298), Q(555, 298, 700, 320, 850, 335)], blink: [[650, 117], [665, 117]], lamps: [[100, 340], [196, 362], [62, 365], [835, 352]] },
  plant: { flare: [[681, 116, 1.0], [742, 184, 0.6]], smoke: [[684, 104, 0.7]], blink: [[80, 40], [225, 150], [448, 105], [678, 125]], windows: [[400, 120, 960, 345, 120]], wires: [Q(0, 60, 40, 70, 80, 50), Q(80, 80, 160, 125, 225, 165), Q(225, 165, 250, 190, 275, 205), Q(0, 120, 40, 125, 80, 95)] },
  ss110a: { sparks: [[415, 188], [450, 196], [580, 172], [642, 166], [700, 172], [490, 238], [520, 240], [565, 240], [630, 250], [665, 252], [705, 250]], wires: [Q(365, 158, 430, 172, 500, 168), Q(505, 145, 630, 150, 760, 136), Q(770, 145, 820, 175, 880, 205), Q(880, 205, 910, 225, 945, 240)], lamps: [[78, 205], [330, 225], [825, 252]] },
  ss220: { sparks: [[95, 245], [140, 245], [175, 245], [205, 245], [232, 245], [262, 245], [330, 245], [402, 245], [440, 245], [480, 245], [518, 245], [560, 245], [600, 245], [640, 245], [690, 245], [722, 245], [760, 245], [800, 245], [850, 245], [890, 245]], wires: [Q(95, 152, 230, 154, 362, 152), Q(150, 186, 360, 188, 570, 185), Q(392, 152, 630, 154, 868, 152), Q(585, 186, 700, 188, 820, 185)], lamps: [[75, 128], [378, 125], [575, 145], [887, 128], [35, 440], [280, 440], [685, 440], [935, 440]] },
  ss500: { sparks: [[180, 150], [325, 168], [410, 190], [525, 200], [590, 212], [660, 225], [740, 238], [790, 242], [855, 262], [300, 300], [380, 305], [460, 305], [600, 300]], wires: [Q(180, 150, 260, 210, 325, 168), Q(410, 190, 470, 240, 525, 200), Q(590, 212, 630, 250, 660, 225), Q(40, 260, 300, 290, 560, 285), Q(560, 285, 760, 280, 950, 260)], lamps: [[465, 70], [705, 140], [818, 177], [375, 207]] },
  L10: { wires: [Q(0, 2, 90, 32, 172, 62), Q(100, 0, 200, 28, 288, 48), Q(172, 62, 340, 172, 505, 200), Q(288, 48, 420, 142, 553, 198), Q(505, 200, 575, 238, 640, 252), Q(553, 198, 610, 232, 652, 252), Q(640, 252, 670, 268, 700, 280)], lamps: [[265, 162], [545, 252], [650, 290], [700, 307]] },
  L35: { wires: [Q(0, 40, 160, 82, 310, 112), Q(0, 105, 160, 142, 300, 172), Q(0, 160, 170, 202, 325, 228), Q(455, 108, 560, 202, 650, 265), Q(468, 172, 570, 242, 645, 293), Q(450, 233, 560, 292, 660, 320), Q(710, 265, 750, 290, 780, 315), Q(712, 293, 755, 318, 790, 330)], blink: [[385, 32], [678, 235], [788, 308]] },
  L110: { wires: [Q(0, 62, 120, 112, 228, 108), Q(0, 142, 100, 172, 210, 195), Q(0, 8, 150, 62, 250, 40), Q(402, 100, 520, 212, 600, 248), Q(422, 190, 530, 266, 600, 295), Q(650, 250, 700, 292, 730, 322), Q(680, 296, 720, 320, 750, 330)] },
  L220: { wires: [Q(735, 95, 850, 62, 960, 30), Q(760, 160, 860, 136, 960, 110), Q(745, 225, 860, 206, 960, 180), Q(615, 100, 450, 202, 268, 262), Q(598, 165, 430, 242, 248, 282), Q(615, 225, 450, 282, 268, 300), Q(248, 282, 200, 300, 160, 316)], blink: [[673, 20], [263, 210], [160, 275]] },
  L500: { wires: [Q(0, 195, 60, 206, 110, 222), Q(110, 222, 380, 352, 705, 295), Q(340, 210, 520, 332, 745, 300), Q(572, 205, 640, 302, 782, 300), Q(705, 295, 760, 320, 820, 320)], blink: [[163, 38], [522, 28], [790, 268]] }
};
const PF = { key: null, parts: [], sprites: {}, last: 0, flash: [], sky: {} };
/* цвет неба вокруг крупных ветроколёс — по пикселям фото (тёмная часть кольца) */
function pfSky(key, spec) {
  if (!spec.rotors) return null;
  if (PF.sky[key] !== undefined) return PF.sky[key];
  PF.sky[key] = null;
  const im = new Image(); im.onload = () => {
    try {
      const c = document.createElement('canvas'); c.width = 960; c.height = 540; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 960, 540);
      PF.sky[key] = spec.rotors.map(r => {
        if (r[2] < 60) return null;
        const px = [];
        for (let k = 0; k < 400; k++) { const an = rnd2(k) * 6.283, rr = r[2] * (0.35 + 0.65 * rnd2(k + 50)); const x = Math.round(r[0] + Math.cos(an) * rr), y = Math.round(r[1] + Math.sin(an) * rr); if (x < 0 || y < 0 || x >= 960 || y >= 540) continue; const d = g.getImageData(x, y, 1, 1).data; px.push([d[0] + d[1] + d[2], d]); }
        px.sort((a, b) => a[0] - b[0]); const sel = px.slice(0, Math.floor(px.length * 0.7)); let R = 0, G = 0, B = 0; for (const [, d] of sel) { R += d[0]; G += d[1]; B += d[2]; }
        const n = sel.length || 1; return Math.round(R / n) + ',' + Math.round(G / n) + ',' + Math.round(B / n);
      });
    } catch (e) { PF.sky[key] = null; }
  };
  im.src = PHOTO[key];
  return null;
}
function pfSprite(name, col, r) {
  if (PF.sprites[name]) return PF.sprites[name];
  const c = document.createElement('canvas'); c.width = c.height = r * 2; const g = c.getContext('2d');
  const gr = g.createRadialGradient(r, r, 0, r, r, r); gr.addColorStop(0, col[0]); gr.addColorStop(0.35, col[1]); gr.addColorStop(1, col[2]);
  g.fillStyle = gr; g.fillRect(0, 0, r * 2, r * 2); return (PF.sprites[name] = c);
}
const rnd2 = i => { const x = Math.sin(i * 91.7 + 13.3) * 43758.5453; return x - Math.floor(x); };
function qPt(w, t) { const u = 1 - t; return [u * u * w[0] + 2 * u * t * w[2] + t * t * w[4], u * u * w[1] + 2 * u * t * w[3] + t * t * w[5]]; }
/* интенсивность эффектов из состояния объекта */
function pfLevel(S) {
  if (!S) return { on: false, load: 0 };
  const dead = S.live === false || (S.kind === 'line' && !S.closed) || S.on === false;
  let load = S.load != null ? S.load : 0.6;
  if (S.units) { const on = S.units.filter(u => u.on); load = on.length ? on.reduce((a, u) => a + u.load, 0) / S.units.length : 0; }
  if (S.served != null) load = S.served;
  return { on: !dead, load: clamp(load, 0, 1.3), wind: S.wind != null ? S.wind : 0.6, fault: !!S.fault };
}
function drawPhotoFx(cv, key, S, now) {
  const spec = PFX[key]; const g = cv.getContext('2d');
  const W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const s = Math.max(W / 960, H / 540), ox = (W - 960 * s) / 2, oy = (H - 540 * s) / 2;
  g.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy); g.clearRect(-ox / s, -oy / s, W / s, H / s);
  if (!spec) return;
  if (PF.key !== key) { PF.key = key; PF.parts = []; PF.flash = []; }
  const L = pfLevel(S), dt = PF.last ? Math.min(0.1, now - PF.last) : 0.016; PF.last = now;
  const glowC = pfSprite('neon', ['rgba(220,255,255,1)', 'rgba(70,220,255,.55)', 'rgba(40,160,255,0)'], 24);
  const glowR = pfSprite('red', ['rgba(255,220,220,1)', 'rgba(255,40,40,.6)', 'rgba(255,0,0,0)'], 16);
  const glowW = pfSprite('warm', ['rgba(255,240,200,1)', 'rgba(255,190,90,.5)', 'rgba(255,160,60,0)'], 12);
  const glowF = pfSprite('flame', ['rgba(255,250,210,1)', 'rgba(255,140,30,.65)', 'rgba(255,60,0,0)'], 40);
  const smokeG = pfSprite('smoke', ['rgba(150,150,155,.55)', 'rgba(120,120,128,.28)', 'rgba(100,100,110,0)'], 40);
  const steamG = pfSprite('steam', ['rgba(235,238,242,.6)', 'rgba(210,215,222,.3)', 'rgba(200,205,215,0)'], 48);
  const put = (img, x, y, r, a) => { g.globalAlpha = a; g.drawImage(img, x - r, y - r, r * 2, r * 2); };
  // --- красные заградительные огни: мигают всегда (свой источник питания)
  if (L.on) {
    // --- окна: мерцание
    g.globalCompositeOperation = 'lighter';
    for (const [ri, w] of (spec.windows || []).entries()) {
      const n = w[4];
      for (let k = 0; k < n; k++) {
        const id = ri * 1000 + k, x = w[0] + rnd2(id) * (w[2] - w[0]), y = w[1] + rnd2(id + 7) * (w[3] - w[1]);
        const ph = Math.sin(now * (0.3 + rnd2(id + 3) * 1.4) + rnd2(id + 5) * 30);
        if (ph > 0.55 * (1.2 - Math.min(1, L.load))) put(glowW, x, y, 3 + rnd2(id + 9) * 3, 0.35 + 0.35 * ph);
      }
    }
    // --- фонари: мягкая пульсация
    for (const [i, p] of (spec.lamps || []).entries()) put(glowW, p[0], p[1], 14 + 2 * Math.sin(now * 2 + i), 0.25 + 0.1 * Math.sin(now * 3.1 + i * 2));
    // --- ток: ровный импульс раз в секунду, все провода в одной фазе и в одну сторону
    const fl = L.fault ? 0.4 + 0.6 * Math.abs(Math.sin(now * 31)) : 1, hot = L.load > 1 ? 1.25 : 1;
    const ph = now % 1, on = L.load > 0.02;
    for (const w of (spec.wires || [])) {
      g.globalAlpha = 0.14 * fl; g.strokeStyle = L.load > 1 ? 'rgb(255,120,90)' : 'rgb(70,220,255)'; g.lineWidth = 2.4;
      g.beginPath(); g.moveTo(w[0], w[1]); g.quadraticCurveTo(w[2], w[3], w[4], w[5]); g.stroke();
      if (!on) continue;
      const t = ph / 0.7; if (t > 1) continue;            // луч идёт 0,7 с, потом пауза
      const fade = Math.sin(Math.PI * t) * fl;
      for (let j = 0; j < 10; j++) { const tt = t - j * 0.018; if (tt < 0) break; const [x, y] = qPt(w, tt); put(glowC, x, y, (8 - j * 0.6) * hot, (0.5 - j * 0.045) * fade); }
      const [hx, hy] = qPt(w, t); put(glowC, hx, hy, 14 * hot, 0.7 * fade); put(glowW, hx, hy, 4 * hot, 0.9 * fade);
    }
    // --- коронные вспышки на изоляторах отключены (лишний шум)
    if (0)
    for (const [i, p] of (spec.sparks || []).entries()) { const ph = (now * (0.7 + rnd2(i) * 0.8) + rnd2(i + 4)) % 1; if (ph < 0.06) put(glowC, p[0] + (rnd2(i * 3 + Math.floor(now * 9)) - 0.5) * 4, p[1], 8 + 6 * (1 - ph / 0.06), 0.9 * (1 - ph / 0.06)); }
    // --- машины: фары и стоп-сигналы
    for (const [ci, path] of (spec.cars || []).entries()) {
      for (let k = 0; k < 6; k++) {
        const t = (now * 0.05 * (0.8 + rnd2(ci * 10 + k) * 0.5) + k / 6 + rnd2(ci)) % 1, seg = t * (path.length - 1), a = Math.floor(seg), f = seg - a;
        const p0 = path[a], p1 = path[Math.min(path.length - 1, a + 1)], x = p0[0] + (p1[0] - p0[0]) * f, y = p0[1] + (p1[1] - p0[1]) * f;
        put(ci % 2 ? glowR : glowW, x, y, 4 + y / 140, 0.8);
      }
    }
    // --- огонь из труб: языки пламени, искры, отблеск
    const stacks = [...(spec.smoke || []).map(e => [e, 1]), ...(spec.heat || []).map(e => [e, 0.55])];
    for (const [si, [e, k]] of stacks.entries()) {
      const sc = (e[2] || 1) * k * (0.5 + 0.3 * Math.min(1.2, L.load));
      for (let f = 0; f < 4; f++) {
        const ph = now * (9 + f * 3) + si * 2 + f, fx = e[0] + Math.sin(ph) * 2.5 * sc + (f - 1.5) * 2.5 * sc, h = (14 + 8 * Math.sin(ph * 1.7) + 6 * rnd2(Math.floor(now * 15) + si * 5 + f)) * sc;
        put(glowF, fx, e[1] - h * 0.32, h * 0.5, 0.75); put(glowW, fx, e[1] - h * 0.15, h * 0.22, 0.8); // основание пламени — на срезе трубы
      }
      put(glowF, e[0], e[1] + 2, 26 * sc, 0.35); // отблеск на трубе
      if (Math.random() < dt * 14 * sc) PF.parts.push({ ty: 'ember', x: e[0] + (Math.random() - 0.5) * 6 * sc, y: e[1] - 4 * sc, r: 1.8, vx: (Math.random() - 0.3) * 20, vy: -30 - Math.random() * 40, life: 0, max: 0.8 + Math.random() * 0.8, sc: 1 });
    }
    // --- факел
    for (const [i, f] of (spec.flare || []).entries()) { const fl = 0.75 + 0.25 * Math.sin(now * 17 + i) * Math.sin(now * 7.3 + i * 2) + 0.1 * rnd2(Math.floor(now * 20) + i); put(glowF, f[0], f[1] - 6 * f[2], 16 * f[2] * fl, 0.85); put(glowF, f[0] + 2, f[1] - 15 * f[2], 9 * f[2] * fl, 0.6); }
    // --- блики на панелях СЭС
    g.globalCompositeOperation = 'lighter';
    for (const r of (spec.glint || [])) { const x = r[0] + ((now * 60) % (r[2] - r[0] + 300)) - 150; const gr = g.createLinearGradient(x - 90, 0, x + 90, 0); gr.addColorStop(0, 'rgba(150,200,255,0)'); gr.addColorStop(0.5, 'rgba(170,215,255,' + (0.10 + 0.08 * L.load) + ')'); gr.addColorStop(1, 'rgba(150,200,255,0)'); g.globalAlpha = 1; g.fillStyle = gr; g.fillRect(r[0], r[1], r[2] - r[0], r[3] - r[1]); }
    // --- вода: падающие струи
    for (const r of (spec.water || [])) { g.strokeStyle = 'rgba(210,235,255,.35)'; g.lineWidth = 2; g.globalAlpha = 1; for (let k = 0; k < 26; k++) { const x = r[0] + rnd2(k) * (r[2] - r[0]), y = r[1] + ((now * 160 + rnd2(k + 3) * 400) % (r[3] - r[1])); g.beginPath(); g.moveTo(x, y); g.lineTo(x + 3, y + 22); g.stroke(); } }
    g.globalCompositeOperation = 'source-over';
  }
  // --- ВЭС: без вращения; по небу медленно плывут лёгкие облака, тени скользят по земле
  if (spec.rotors) {
    const v = 6 + 14 * Math.min(1, L.wind || 0);
    for (let k = 0; k < 5; k++) {
      const span = 960 + 400, x = ((now * v * (0.7 + rnd2(k) * 0.6) + rnd2(k + 7) * span) % span) - 200, y = 30 + rnd2(k + 3) * 110, r = 70 + rnd2(k + 5) * 70;
      for (let j = 0; j < 4; j++) {
        const cx = x + (j - 1.5) * r * 0.55, cy = y + Math.sin(j * 1.7 + k) * r * 0.12, rr = r * (0.55 + 0.25 * Math.sin(j + k));
        const gr = g.createRadialGradient(cx, cy, 0, cx, cy, rr);
        gr.addColorStop(0, 'rgba(255,255,255,0.16)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.globalAlpha = 1; g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, rr, 0, 7); g.fill();
      }
      const sx = x * 0.9 + 60, gs = g.createRadialGradient(sx, 470, 0, sx, 470, r * 1.6);
      gs.addColorStop(0, 'rgba(0,10,20,0.10)'); gs.addColorStop(1, 'rgba(0,10,20,0)');
      g.fillStyle = gs; g.beginPath(); g.ellipse(sx, 470, r * 1.6, r * 0.5, 0, 0, 7); g.fill();
    }
  }
  // --- дым, пар, марево: частицы
  const em = [];
  for (const e of (spec.smoke || [])) em.push([e, 'smoke']);
  for (const e of (spec.steam || [])) em.push([e, 'steam']);
  for (const e of (spec.heat || [])) em.push([e, 'heat']);
  for (const e of (spec.mist || [])) em.push([[e[0], e[1], 1, e], 'mist']);
  for (const e of (spec.flare || [])) em.push([[e[0], e[1] - 14 * e[2], 0.5], 'smoke']);
  const rate = L.on ? 0.4 + Math.min(1.2, L.load) : 0;
  for (const [i, [e, ty]] of em.entries()) {
    const k = ty === 'steam' ? 5 : ty === 'mist' ? 8 : ty === 'heat' ? 3 : 4;
    if (Math.random() < rate * k * dt * 4) {
      const sc = e[2] || 1, x0 = 0, x = ty === 'mist' ? e[3][0] + Math.random() * (e[3][2] - e[3][0]) : e[0] + (Math.random() - 0.5) * 10 * sc, y = ty === 'mist' ? e[3][1] + Math.random() * (e[3][3] - e[3][1]) : e[1];
      PF.parts.push({ ty, x, y, r: (ty === 'steam' ? 16 : ty === 'heat' ? 6 : 10) * sc, vx: (ty === 'mist' ? 6 : 10 + Math.random() * 8) * sc, vy: (ty === 'mist' ? -6 : -(18 + Math.random() * 10)) * sc, life: 0, max: ty === 'heat' ? 1.6 : ty === 'mist' ? 3 : 4.5 + Math.random() * 2, sc });
    }
  }
  if (PF.parts.length > 420) PF.parts.splice(0, PF.parts.length - 420);
  PF.parts = PF.parts.filter(p => {
    p.life += dt; if (p.life > p.max) return false;
    p.x += p.vx * dt; p.y += p.vy * dt; p.vx += 4 * dt * p.sc; p.vy *= 0.995; p.r += (p.ty === 'steam' ? 9 : p.ty === 'heat' ? 3 : 6) * dt * p.sc;
    const f = p.life / p.max, a = (f < 0.15 ? f / 0.15 : 1 - (f - 0.15) / 0.85);
    if (p.ty === 'spark' || p.ty === 'ember') { p.vy += (p.ty === 'spark' ? 220 : -10) * dt; p.r = 0.8 + 1.6 * (1 - f); g.globalCompositeOperation = 'lighter'; put(p.ty === 'spark' ? glowC : glowF, p.x, p.y, p.r * 3, (1 - f)); g.globalCompositeOperation = 'source-over'; return true; }
    put(p.ty === 'steam' || p.ty === 'mist' ? steamG : smokeG, p.x, p.y, p.r, a * (p.ty === 'heat' ? 0.25 : p.ty === 'mist' ? 0.35 : 0.55));
    return true;
  });
  // --- красные заградительные огни: мигают всегда (свой источник питания), поверх всего
  g.globalCompositeOperation = 'lighter';
  for (const [i, b] of (spec.blink || []).entries()) { // резкая вспышка с ореолом и лучами, период ~1,5 с, в разнобой
    const ph = (now / 1.5 + rnd2(i) * 0.5) % 1;
    if (ph < 0.22) { const a = ph < 0.04 ? ph / 0.04 : 1 - (ph - 0.04) / 0.18;
      put(glowR, b[0], b[1], 30, 0.5 * a); put(glowR, b[0], b[1], 13, a); put(glowW, b[0], b[1], 4, a);
      g.globalAlpha = 0.6 * a; g.strokeStyle = 'rgb(255,90,80)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(b[0] - 20, b[1]); g.lineTo(b[0] + 20, b[1]); g.moveTo(b[0], b[1] - 14); g.lineTo(b[0], b[1] + 14); g.stroke(); }
    else put(glowR, b[0], b[1], 5, 0.35); // тусклый огонь между вспышками
  }
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
}
