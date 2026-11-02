/* =====================================================================
   ЗВУКОВАЯ СИГНАЛИЗАЦИЯ (WebAudio, синтез — без файлов)
   стиль Frostpunk: только аварийные сигналы — удар, металл, паровой гудок;
   повторяющаяся тревога при |Δf| > 0,4 Гц или погашенных потребителях — до квитирования
   ===================================================================== */
'use strict';
const SND = { bus: null, noise: null, ctx: null, on: true, last: 0, rep: 0, acked: false, active: false };
try { const v = localStorage.getItem('eesim.sound'); if (v != null) SND.on = v === '1'; } catch (e) { }
function sndCtx() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { } // iOS 17+: звук и при беззвучном режиме
  if (!SND.ctx) { try { const C = window.AudioContext || window.webkitAudioContext; if (C) SND.ctx = new C(); } catch (e) { } }
  if (SND.ctx && SND.ctx.state !== 'running') SND.ctx.resume().catch(() => { });
  if (!SND.unlocked) { // iOS: короткий беззвучный HTML-звук переводит WebAudio в канал воспроизведения
    SND.unlocked = true;
    try { const a = new Audio('data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQQAAAAAAA=='); a.setAttribute('playsinline', ''); a.volume = 0.01; a.play().catch(() => { SND.unlocked = false; }); } catch (e) { SND.unlocked = false; }
    try { const c = SND.ctx, b = c.createBuffer(1, 1, 22050), s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0); } catch (e) { }
  }
  return SND.ctx;
}
/* Звук в стиле Frostpunk: паровой гудок, металлический удар, низкий гул и диссонанс. Без писков и мелодий.
   Основные частоты 80–200 Гц с богатыми гармониками — слышно и на динамиках планшета */
function bus() {
  const c = SND.ctx; if (SND.bus) return SND.bus;
  const inp = c.createGain(), sh = c.createWaveShaper(), dry = c.createGain(), wet = c.createGain(), rev = c.createConvolver(), comp = c.createDynamicsCompressor(), out = c.createGain();
  const curve = new Float32Array(2048); for (let n = 0; n < 2048; n++) { const x = n / 1023.5 - 1; curve[n] = Math.tanh(1.8 * x); } sh.curve = curve;
  const len = Math.floor(c.sampleRate * 3.5), ir = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lp = 0; for (let n = 0; n < len; n++) { lp = lp * 0.7 + (Math.random() * 2 - 1) * 0.3; d[n] = lp * Math.pow(1 - n / len, 3); } }
  rev.buffer = ir; dry.gain.value = 0.8; wet.gain.value = 0.7; comp.threshold.value = -14; comp.ratio.value = 4;
  inp.connect(sh); sh.connect(dry); sh.connect(rev); rev.connect(wet); dry.connect(comp); wet.connect(comp);
  out.gain.value = 0.62; comp.connect(out); out.connect(c.destination);
  return (SND.bus = inp);
}
function noiseBuf() {
  const c = SND.ctx; if (SND.noise) return SND.noise;
  const b = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = b.getChannelData(0); for (let n = 0; n < d.length; n++) d[n] = Math.random() * 2 - 1;
  return (SND.noise = b);
}
/* паровой гудок: аккорд пил с диссонансом, медленная атака, шипение пара */
function steamHorn(f, t0, dur, vol, rise) {
  const c = SND.ctx, out = bus(), g = c.createGain(), lp = c.createBiquadFilter(), pk = c.createBiquadFilter();
  lp.type = 'lowpass'; lp.Q.value = 3; lp.frequency.setValueAtTime(300, t0); lp.frequency.linearRampToValueAtTime(1800, t0 + Math.min(0.8, dur * 0.4)); lp.frequency.linearRampToValueAtTime(600, t0 + dur);
  pk.type = 'peaking'; pk.frequency.value = 480; pk.Q.value = 2; pk.gain.value = 8;
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.5, dur * 0.25)); g.gain.setValueAtTime(vol, t0 + dur * 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  lp.connect(pk); pk.connect(g); g.connect(out);
  for (const [m, d, a] of [[1, -6, 1], [1, 6, 1], [1.06, 0, 0.55], [1.5, 3, 0.6], [2, -4, 0.35]]) {
    const o = c.createOscillator(), og = c.createGain(); o.type = 'sawtooth'; og.gain.value = a; o.detune.value = d;
    o.frequency.setValueAtTime(f * m * (rise ? 0.94 : 1), t0); o.frequency.exponentialRampToValueAtTime(f * m, t0 + Math.min(0.6, dur * 0.3));
    o.connect(og); og.connect(lp); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  const s = c.createBufferSource(), hp = c.createBiquadFilter(), hg = c.createGain(); // пар
  s.buffer = noiseBuf(); hp.type = 'bandpass'; hp.frequency.value = 2800; hp.Q.value = 0.8;
  hg.gain.setValueAtTime(0.0001, t0); hg.gain.exponentialRampToValueAtTime(vol * 0.35, t0 + 0.15); hg.gain.exponentialRampToValueAtTime(vol * 0.12, t0 + dur * 0.5); hg.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(hp); hp.connect(hg); hg.connect(out); s.start(t0); s.stop(t0 + dur + 0.05);
}
/* клаксон тревоги: низкий основной тон, но яркий режущий тембр — открытый фильтр с резонансом около 2,5 кГц,
   верхний «зуд» и дрожание амплитуды */
function klaxon(f, t0, dur, vol) {
  const c = SND.ctx, out = bus(), g = c.createGain(), lp = c.createBiquadFilter(), pk = c.createBiquadFilter(), hp = c.createBiquadFilter();
  lp.type = 'lowpass'; lp.Q.value = 6; lp.frequency.setValueAtTime(1200, t0); lp.frequency.exponentialRampToValueAtTime(6500, t0 + 0.12); lp.frequency.setValueAtTime(6500, t0 + dur * 0.75); lp.frequency.exponentialRampToValueAtTime(1500, t0 + dur);
  pk.type = 'peaking'; pk.frequency.value = 2500; pk.Q.value = 3; pk.gain.value = 10;
  hp.type = 'highpass'; hp.frequency.value = 45;
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.04); g.gain.setValueAtTime(vol, t0 + dur * 0.85); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  const trem = c.createOscillator(), tg = c.createGain(), am = c.createGain(); trem.frequency.value = 28; tg.gain.value = 0.28; am.gain.value = 0.72; trem.connect(tg); tg.connect(am.gain);
  hp.connect(lp); lp.connect(pk); pk.connect(am); am.connect(g); g.connect(out);
  for (const [m, ty, a, d] of [[1, 'square', 0.9, 0], [1, 'sawtooth', 0.8, 8], [2, 'sawtooth', 0.45, -6], [1.189, 'square', 0.35, 0], [8, 'sawtooth', 0.12, 3], [12, 'square', 0.07, 0]]) {
    const o = c.createOscillator(), og = c.createGain(); o.type = ty; o.frequency.value = f * m; o.detune.value = d; og.gain.value = a; o.connect(og); og.connect(hp); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  trem.start(t0); trem.stop(t0 + dur + 0.05);
}
/* тревога «боевой трипод»: оглушительный низкий рёв (~50 Гц) с перегрузом, металлическими резонансами,
   гулом шума и медленным изгибом высоты; заканчивается провалом тона вниз. Синтез — без записей */
function tripod(t0, vol) {
  const c = SND.ctx, out = bus(), dur = 4.6;
  const sh = c.createWaveShaper(), cv = new Float32Array(2048); for (let n = 0; n < 2048; n++) { const x = n / 1023.5 - 1; cv[n] = Math.tanh(4 * x) * 0.9; } sh.curve = cv;
  const pre = c.createGain(); pre.gain.value = 0.9;
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.35); g.gain.setValueAtTime(vol, t0 + 3.4); g.gain.exponentialRampToValueAtTime(vol * 0.6, t0 + 3.9); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  const f1 = c.createBiquadFilter(), f2 = c.createBiquadFilter(), f3 = c.createBiquadFilter(), lp = c.createBiquadFilter(), mix = c.createGain();
  f1.type = 'peaking'; f1.frequency.value = 230; f1.Q.value = 2.5; f1.gain.value = 12;
  f2.type = 'peaking'; f2.frequency.value = 610; f2.Q.value = 4; f2.gain.value = 9;
  f3.type = 'peaking'; f3.frequency.value = 1450; f3.Q.value = 6; f3.gain.value = 7;
  lp.type = 'lowpass'; lp.Q.value = 1; lp.frequency.setValueAtTime(700, t0); lp.frequency.exponentialRampToValueAtTime(4200, t0 + 0.5); lp.frequency.setValueAtTime(4200, t0 + 3.4); lp.frequency.exponentialRampToValueAtTime(500, t0 + dur);
  pre.connect(sh); sh.connect(f1); f1.connect(f2); f2.connect(f3); f3.connect(lp); lp.connect(g); g.connect(out);
  const vib = c.createOscillator(), vg = c.createGain(); vib.frequency.value = 3.2; vg.gain.value = 0.6; vib.connect(vg);
  const base = 48;
  for (const [m, a, ty, d] of [[1, 1, 'sawtooth', 0], [1, 0.8, 'sawtooth', 14], [1.5, 0.45, 'sawtooth', -9], [2, 0.6, 'square', 5], [3.02, 0.3, 'sawtooth', 0], [4.05, 0.22, 'sawtooth', 0], [6.1, 0.12, 'square', 0]]) {
    const o = c.createOscillator(), og = c.createGain(); o.type = ty; o.detune.value = d; og.gain.value = a * 0.5;
    o.frequency.setValueAtTime(base * m * 0.8, t0); o.frequency.exponentialRampToValueAtTime(base * m, t0 + 0.45); // заход снизу
    o.frequency.setValueAtTime(base * m, t0 + 3.4); o.frequency.exponentialRampToValueAtTime(base * m * 0.7, t0 + dur); // провал в конце
    vg.connect(o.frequency); o.connect(og); og.connect(pre); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  vib.start(t0); vib.stop(t0 + dur + 0.05);
  // рёв воздуха
  const s = c.createBufferSource(), bp = c.createBiquadFilter(), ng = c.createGain(); s.buffer = noiseBuf(); s.loop = true; bp.type = 'bandpass'; bp.frequency.value = 380; bp.Q.value = 0.8;
  ng.gain.setValueAtTime(0.0001, t0); ng.gain.exponentialRampToValueAtTime(vol * 0.5, t0 + 0.4); ng.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); s.connect(bp); bp.connect(ng); ng.connect(out); s.start(t0); s.stop(t0 + dur + 0.05);
  // суб-давление
  const so = c.createOscillator(), sg = c.createGain(); so.type = 'sine'; so.frequency.setValueAtTime(base / 2, t0); so.frequency.exponentialRampToValueAtTime(base / 2 * 0.75, t0 + dur);
  sg.gain.setValueAtTime(0.0001, t0); sg.gain.exponentialRampToValueAtTime(vol * 1.6, t0 + 0.4); sg.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); so.connect(sg); sg.connect(out); so.start(t0); so.stop(t0 + dur + 0.05);
}
/* металлический удар: негармонические обертоны с долгим затуханием */
function clang(t0, vol, f) {
  const c = SND.ctx, out = bus(); f = f || 110;
  for (const [m, dec, a] of [[1, 2.4, 1], [2.76, 1.6, 0.6], [5.4, 0.9, 0.35], [8.93, 0.5, 0.2], [1.5, 2.0, 0.4]]) {
    const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = f * m;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol * a, t0 + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dec);
    o.connect(g); g.connect(out); o.start(t0); o.stop(t0 + dec + 0.05);
  }
  const s = c.createBufferSource(), bp = c.createBiquadFilter(), ng = c.createGain(); s.buffer = noiseBuf(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 1;
  ng.gain.setValueAtTime(vol * 0.8, t0); ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12); s.connect(bp); bp.connect(ng); ng.connect(out); s.start(t0); s.stop(t0 + 0.15);
}
/* глухой удар-взрыв: низкий синус с падением высоты */
function boom(t0, vol) {
  const c = SND.ctx, o = c.createOscillator(), g = c.createGain(), o2 = c.createOscillator(), g2 = c.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(120, t0); o.frequency.exponentialRampToValueAtTime(38, t0 + 0.8);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.2);
  o2.type = 'triangle'; o2.frequency.setValueAtTime(240, t0); o2.frequency.exponentialRampToValueAtTime(90, t0 + 0.4);
  g2.gain.setValueAtTime(0.0001, t0); g2.gain.exponentialRampToValueAtTime(vol * 0.4, t0 + 0.006); g2.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.5);
  o.connect(g); g.connect(bus()); o2.connect(g2); g2.connect(bus()); o.start(t0); o.stop(t0 + 1.25); o2.start(t0); o2.stop(t0 + 0.55);
}
/* тревога из записи пользователя (10 с). Возвращает false, если запись ещё не готова */
function playAlarmRec(vol) {
  const c = SND.ctx; if (!c || typeof VCLIP === 'undefined' || !VCLIP.alarm_rec) return false;
  const b = VOX.buf.alarm_rec;
  if (!b) { voxBuf('alarm_rec').then(bb => { if (bb) playAlarmRec(vol); }); return true; }
  if (SND.alarmSrc) { try { SND.alarmSrc.stop(); } catch (e) { } }
  const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; g.gain.value = vol; s.connect(g); g.connect(c.destination); s.start(); SND.alarmSrc = s;
  return true;
}
function playSound(kind) {
  if (!SND.on) return;
  const c = sndCtx(); if (!c) return;
  if (c.state !== 'running') { if (!SND.retry) { SND.retry = true; c.resume().then(() => { SND.retry = false; if (c.state === 'running') playSound(kind); }).catch(() => { SND.retry = false; }); } return; }
  const t = c.currentTime + 0.03;
  try { playVoices(c, t, kind); } catch (e) { console.warn('Звук:', e); SND.bus = null; }
}
function playVoices(c, t, kind) {
  if (kind === 'alarm') { // авария: удар, металл, тревожный паровой гудок
    if (!playAlarmRec(0.9)) tripod(t, 0.22); // запись тревоги пользователя; синтез — запасной вариант
  } else if (kind === 'siren') { // повтор тревоги: два долгих гудка, второй ниже
    if (!playAlarmRec(0.8)) tripod(t, 0.2);
  } else if (kind === 'toggle') { // включение звука: одиночный металлический удар
    clang(t, 0.28, 98);
  }
}

/* ---------- звуки оборудования (Frostpunk / «Дюна»: металл, пар, моторы, низкий гул) ---------- */
function env2(g, t0, a, peak, dur) { g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); }
function nburst(t0, dur, vol, type, f, q) { // шумовая пачка
  const c = SND.ctx, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
  s.buffer = noiseBuf(); fl.type = type || 'bandpass'; fl.frequency.value = f || 1500; fl.Q.value = q || 1;
  env2(g, t0, 0.003, vol, dur); s.connect(fl); fl.connect(g); g.connect(bus()); s.start(t0, Math.random() * 2); s.stop(t0 + dur + 0.05);
}
function clangHard(t0, vol, f) { // лязг металла: двойной удар защёлки, яркие негармонические обертоны, долгий звон
  const c = SND.ctx, out = bus(); f = f || 180;
  for (const [dt, a] of [[0, 1], [0.045, 0.55], [0.11, 0.25]]) {
    for (const [m, dec, p] of [[1, 1.8, 0.8], [2.32, 1.4, 0.9], [4.25, 1.0, 0.7], [6.8, 0.7, 0.5], [9.4, 0.45, 0.35], [13.1, 0.3, 0.2]]) {
      const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = f * m * (1 + (Math.random() - 0.5) * 0.01);
      g.gain.setValueAtTime(0.0001, t0 + dt); g.gain.exponentialRampToValueAtTime(vol * a * p, t0 + dt + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + dec * (dt ? 0.5 : 1));
      o.connect(g); g.connect(out); o.start(t0 + dt); o.stop(t0 + dt + dec + 0.05);
    }
    nburst(t0 + dt, 0.04, vol * a * 1.2, 'highpass', 3500, 0.8);
  }
}
function uiTick(t0, vol, f) { // тихий щелчок интерфейса
  const c = SND.ctx, o = c.createOscillator(), g = c.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(f || 1250, t0); o.frequency.exponentialRampToValueAtTime((f || 1250) * 0.7, t0 + 0.035);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.05);
  o.connect(g); g.connect(c.destination); o.start(t0); o.stop(t0 + 0.06);
}
function drumHit(t0, vol) { // глухой удар в барабан: низкий тон с падением высоты и приглушённый шум
  const c = SND.ctx, o = c.createOscillator(), g = c.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(95, t0); o.frequency.exponentialRampToValueAtTime(48, t0 + 0.16);
  env2(g, t0, 0.004, vol, 0.28); o.connect(g); g.connect(bus()); o.start(t0); o.stop(t0 + 0.3);
  const o2 = c.createOscillator(), g2 = c.createGain(); o2.type = 'triangle'; o2.frequency.setValueAtTime(180, t0); o2.frequency.exponentialRampToValueAtTime(110, t0 + 0.06);
  env2(g2, t0, 0.002, vol * 0.35, 0.09); o2.connect(g2); g2.connect(bus()); o2.start(t0); o2.stop(t0 + 0.12);
  nburst(t0, 0.06, vol * 0.4, 'lowpass', 350, 0.7);
}
function thud(t0, vol) { // приглушённый тяжёлый удар в большой барабан: один раз, без звона
  const c = SND.ctx, lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 240; lp.Q.value = 0.5; lp.connect(bus());
  const o = c.createOscillator(), g = c.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(120, t0); o.frequency.exponentialRampToValueAtTime(42, t0 + 0.12);
  env2(g, t0, 0.003, vol, 0.32); o.connect(g); g.connect(lp); o.start(t0); o.stop(t0 + 0.36);
  const sh = c.createWaveShaper(), cu = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 128 - 1; cu[i] = Math.tanh(2.2 * x); } sh.curve = cu;
  const o2 = c.createOscillator(), g2 = c.createGain(); o2.type = 'triangle'; o2.frequency.setValueAtTime(70, t0); o2.frequency.exponentialRampToValueAtTime(38, t0 + 0.2);
  env2(g2, t0, 0.002, vol * 0.5, 0.22); o2.connect(sh); sh.connect(g2); g2.connect(lp); o2.start(t0); o2.stop(t0 + 0.26);
  nburst(t0, 0.035, vol * 0.3, 'lowpass', 180, 0.6);
}
function rumble(t0, dur, vol) { // низкий рёв: суб-гул и рычащий шум
  const c = SND.ctx, o = c.createOscillator(), g = c.createGain(), o2 = c.createOscillator();
  o.type = 'sawtooth'; o.frequency.setValueAtTime(28, t0); o.frequency.exponentialRampToValueAtTime(55, t0 + dur * 0.7);
  o2.type = 'sine'; o2.frequency.setValueAtTime(40, t0); o2.frequency.exponentialRampToValueAtTime(80, t0 + dur * 0.7);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260;
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + dur * 0.5); g.gain.setValueAtTime(vol, t0 + dur * 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(lp); o2.connect(lp); lp.connect(g); g.connect(bus()); o.start(t0); o2.start(t0); o.stop(t0 + dur + 0.05); o2.stop(t0 + dur + 0.05);
  const s = c.createBufferSource(), bp = c.createBiquadFilter(), ng = c.createGain(); s.buffer = noiseBuf(); bp.type = 'bandpass'; bp.Q.value = 0.7;
  bp.frequency.setValueAtTime(200, t0); bp.frequency.exponentialRampToValueAtTime(1400, t0 + dur * 0.8);
  ng.gain.setValueAtTime(0.0001, t0); ng.gain.exponentialRampToValueAtTime(vol * 0.9, t0 + dur * 0.6); ng.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(bp); bp.connect(ng); ng.connect(bus()); s.start(t0); s.stop(t0 + dur + 0.05);
}
function thud(t0, vol, f) { // тяжёлый механический удар
  const c = SND.ctx, o = c.createOscillator(), g = c.createGain(); f = f || 140;
  o.type = 'triangle'; o.frequency.setValueAtTime(f, t0); o.frequency.exponentialRampToValueAtTime(f * 0.45, t0 + 0.18);
  env2(g, t0, 0.003, vol, 0.25); o.connect(g); g.connect(bus()); o.start(t0); o.stop(t0 + 0.3);
  nburst(t0, 0.05, vol * 0.7, 'lowpass', 2500, 0.7);
}
function motor(t0, dur, vol, f0, f1) { // привод: гул мотора с редуктором
  const c = SND.ctx, o = c.createOscillator(), o2 = c.createOscillator(), bp = c.createBiquadFilter(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
  o.type = 'sawtooth'; o2.type = 'square'; o.frequency.setValueAtTime(f0, t0); o.frequency.linearRampToValueAtTime(f1, t0 + dur * 0.3); o.frequency.setValueAtTime(f1, t0 + dur * 0.8); o.frequency.linearRampToValueAtTime(f0, t0 + dur);
  o2.frequency.setValueAtTime(f0 * 0.5, t0); o2.frequency.linearRampToValueAtTime(f1 * 0.5, t0 + dur * 0.3);
  lfo.frequency.value = 23; lg.gain.value = vol * 0.4; lfo.connect(lg); lg.connect(g.gain);
  bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 1.4;
  g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(vol, t0 + 0.08); g.gain.setValueAtTime(vol, t0 + dur - 0.08); g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
  o.connect(bp); o2.connect(bp); bp.connect(g); g.connect(bus());
  for (const x of [o, o2, lfo]) { x.start(t0); x.stop(t0 + dur + 0.05); }
}
function spool(t0, dur, vol, f0, f1, kind) { // раскрутка/выбег турбины
  const c = SND.ctx, g = c.createGain(), lp = c.createBiquadFilter();
  lp.type = 'lowpass'; lp.Q.value = 4; lp.frequency.setValueAtTime(f0 * 6, t0); lp.frequency.exponentialRampToValueAtTime(f1 * 6, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + dur * (kind === 'down' ? 0.05 : 0.6)); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  lp.connect(g); g.connect(bus());
  for (const [m, a, ty] of [[1, 1, 'sawtooth'], [2.02, 0.5, 'sawtooth'], [3.97, 0.25, 'triangle']]) {
    const o = c.createOscillator(), og = c.createGain(); o.type = ty; og.gain.value = a;
    o.frequency.setValueAtTime(f0 * m, t0); o.frequency.exponentialRampToValueAtTime(f1 * m, t0 + dur);
    o.connect(og); og.connect(lp); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  nburst(t0, dur, vol * 0.35, 'bandpass', 900, 0.6); // поток воздуха/пара
}
function engineCrank(t0, dur, vol) { // поршневой двигатель: стуки с растущей частотой
  let t = t0, rate = 4;
  while (t < t0 + dur) { thud(t, vol * (0.6 + 0.4 * Math.random()), 90 + rate * 2); t += 1 / rate; rate = Math.min(22, rate * 1.18); }
  spool(t0 + dur * 0.4, dur * 0.8, vol * 0.5, 45, 75);
}
function hum(t0, dur, vol) { // гул генератора 50 Гц (гармоники 100/150/300)
  const c = SND.ctx, g = c.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); g.connect(bus());
  for (const [f, a] of [[100, 1], [150, 0.5], [300, 0.3]]) { const o = c.createOscillator(), og = c.createGain(); o.frequency.value = f; og.gain.value = a; o.connect(og); og.connect(g); o.start(t0); o.stop(t0 + dur + 0.05); }
}

/* бросок тока намагничивания силового трансформатора: удар, резкий рёв магнитострикции 100 Гц с гармониками
   и постоянной составляющей (50 Гц), дребезг сердечника, затухание до ровного гула */
function inrush(t0, vol) {
  const c = SND.ctx, out = bus(), g = c.createGain(), lp = c.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.setValueAtTime(2400, t0); lp.frequency.exponentialRampToValueAtTime(700, t0 + 1.6);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012); g.gain.exponentialRampToValueAtTime(vol * 0.32, t0 + 0.7); g.gain.exponentialRampToValueAtTime(vol * 0.12, t0 + 1.8); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 3.0);
  lp.connect(g); g.connect(out);
  for (const [f, a, ty] of [[50, 0.9, 'sine'], [100, 1, 'sawtooth'], [150, 0.45, 'square'], [200, 0.55, 'sawtooth'], [300, 0.3, 'sawtooth'], [400, 0.18, 'square']]) {
    const o = c.createOscillator(), og = c.createGain(); o.type = ty; o.frequency.value = f; o.detune.value = (Math.random() - 0.5) * 6;
    og.gain.setValueAtTime(a, t0); if (f === 50) og.gain.exponentialRampToValueAtTime(a * 0.05, t0 + 0.9); // постоянная составляющая броска затухает
    o.connect(og); og.connect(lp); o.start(t0); o.stop(t0 + 3.05);
  }
  // дребезг: шум, модулированный 100 Гц
  const s = c.createBufferSource(), bp = c.createBiquadFilter(), ng = c.createGain(), am = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
  s.buffer = noiseBuf(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 1.2;
  lfo.frequency.value = 100; lg.gain.value = 0.5; am.gain.value = 0.5; lfo.connect(lg); lg.connect(am.gain);
  ng.gain.setValueAtTime(0.0001, t0); ng.gain.exponentialRampToValueAtTime(vol * 0.6, t0 + 0.01); ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.4);
  s.connect(bp); bp.connect(am); am.connect(ng); ng.connect(out); s.start(t0, Math.random()); s.stop(t0 + 1.5); lfo.start(t0); lfo.stop(t0 + 1.5);
  // удар включения
  const o = c.createOscillator(), og = c.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(90, t0); o.frequency.exponentialRampToValueAtTime(40, t0 + 0.25);
  og.gain.setValueAtTime(0.0001, t0); og.gain.exponentialRampToValueAtTime(vol * 1.4, t0 + 0.004); og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35); o.connect(og); og.connect(out); o.start(t0); o.stop(t0 + 0.4);
}
/* вакуумный выключатель: сухой короткий щелчок пружинного привода, без газа и дуги; два мелких отскока контактов */
function vacClack(t0, vol, hard) {
  const c = SND.ctx, out = bus();
  for (const [dt, a] of [[0, 1], [0.018, 0.35], [0.034, 0.18]]) {
    nburst(t0 + dt, 0.012, vol * a * 1.3, 'highpass', 3200, 0.7); // щелчок
    const o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(hard ? 520 : 610, t0 + dt); o.frequency.exponentialRampToValueAtTime(hard ? 180 : 230, t0 + dt + 0.05);
    g.gain.setValueAtTime(0.0001, t0 + dt); g.gain.exponentialRampToValueAtTime(vol * a, t0 + dt + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.07);
    o.connect(g); g.connect(out); o.start(t0 + dt); o.stop(t0 + dt + 0.08);
  }
  const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(150, t0); o.frequency.exponentialRampToValueAtTime(70, t0 + 0.09); // корпус привода
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol * 0.9, t0 + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12); o.connect(g); g.connect(out); o.start(t0); o.stop(t0 + 0.13);
  if (hard) nburst(t0 + 0.004, 0.03, vol * 0.5, 'bandpass', 5200, 2); // короткий треск при отключении тока КЗ
}
const FX_LAST = {};
function sfx(kind, d) {
  if (!SND.on) return;
  try { voxFx(kind, d); } catch (e) { }
  const c = SND.ctx; if (!c || c.state !== 'running') return;
  const now = performance.now(); if (FX_LAST[kind] && now - FX_LAST[kind] < (kind === 'trip' ? 90 : 140)) return; FX_LAST[kind] = now;
  SND.fxN = (SND.fxN || 0) + 1; setTimeout(() => SND.fxN--, 1500); if (SND.fxN > 6) return; // не больше 6 звуков одновременно
  const t = c.currentTime + 0.01, ty = d && d.type;
  try {
    if (kind === 'brClose') { vacClack(t, 1.0); inrush(t + 0.02, 0.2); motor(t + 0.5, 0.5, 0.035, 140, 190); }
    else if (kind === 'brOpen') { vacClack(t, 1.5); }
    else if (kind === 'trip') { vacClack(t, 1.9, true); }
    else if (kind === 'disc') { motor(t, 0.95, 0.09, 95, 135); thud(t + 0.95, 0.45, 120); clangHard(t + 0.955, 0.14, 230); }
    else if (kind === 'earth') { motor(t, 0.5, 0.07, 110, 150); thud(t + 0.5, 0.6, 100); clangHard(t + 0.505, 0.2, 150); }
    else if (kind === 'deny') { thud(t, 0.45, 70); steamHorn(61.7, t + 0.02, 0.45, 0.1, false); }
    else if (kind === 'unitStart') {
      if (ty === 'GPP' || ty === 'DG') engineCrank(t, 2.4, 0.35);
      else if (ty === 'HPP') { nburst(t, 3.2, 0.12, 'lowpass', 600, 0.5); spool(t + 0.3, 3, 0.12, 40, 110); }
      else if (ty === 'WIND' || ty === 'PV') { motor(t, 0.8, 0.06, 120, 160); }
      else { // турбина: мощная раскрутка с рёвом; у ГТУ — хлопок зажигания
        if (ty === 'GTU') { nburst(t + 1.4, 0.3, 0.4, 'lowpass', 400, 0.7); thud(t + 1.4, 0.7, 60); }
        spool(t, 5.5, 0.22, 30, ty === 'GTU' ? 190 : 125); rumble(t, 6, 0.25); spool(t + 0.4, 5, 0.08, 60, ty === 'GTU' ? 380 : 250);
      }
    }
    else if (kind === 'unitSync') { vacClack(t, 1.0); inrush(t + 0.02, 0.24); }
    else if (kind === 'unitStop') { spool(t, 3.2, 0.12, ty === 'GTU' ? 150 : 100, 30, 'down'); }
    else if (kind === 'unitTrip') { thud(t, 0.7, 85); nburst(t, 0.6, 0.25, 'highpass', 1500, 0.6); spool(t + 0.05, 3.5, 0.14, ty === 'GTU' ? 170 : 110, 28, 'down'); }
    else if (kind === 'diesel') engineCrank(t, 2.6, 0.38);
    else if (kind === 'click') { drumHit(t, 0.45); }
    else if (kind === 'select') { thud(t, 0.22); } // выбор объекта — один глухой удар барабана
    else if (kind === 'build') { thud(t, 0.35, 110); clang(t + 0.12, 0.05, 330); uiTick(t + 0.3, 0.06, 1500); }
    else if (kind === 'demolish') { boom(t, 0.35); nburst(t + 0.02, 0.9, 0.12, 'lowpass', 900, 0.6); }
  } catch (e) { }
}

/* ---------- голос: синтез речи браузера, низкий тембр, перед фразой — помехи связи ---------- */
const VOICE = { q: [], speaking: false, v: null, unlocked: false };
function pickVoice() {
  if (VOICE.v || !window.speechSynthesis) return VOICE.v;
  const vs = speechSynthesis.getVoices().filter(v => /^ru/i.test(v.lang)); if (!vs.length) return null;
  VOICE.v = vs.find(v => /yuri|юрий|maxim|максим|pavel|павел|dmitr|дмитр|male/i.test(v.name)) || vs.find(v => /google/i.test(v.name)) || vs[0];
  return VOICE.v;
}
const CYR = 'А-Яа-яЁёA-Za-z0-9';
const W = (w, r) => [new RegExp('(^|[^' + CYR + '])(' + w + ')(?=$|[^' + CYR + '])', 'g'), typeof r === 'function' ? (m, a, b) => a + r(b) : '$1' + r];
const SAY_DICT = [[/ВЛ-(\d+)/g, 'линия $1'], [/КЛ-(\d+)/g, 'кабельная линия $1'], W('ПС', 'подстанция'), W('АТ', 'автотрансформатор'), W('Т', 'трансформатор'),
  W('РЗ', 'релейная защита'), W('ПА', 'противоаварийная автоматика'), W('Гц', 'герц'), W('МВт', 'мегаватт'), W('Мвар', 'мегавар'), W('кВ', 'киловольт'), W('ЗН', 'заземляющие ножи'),
  W('ГТЭС', 'гэ тэ эс'), W('ГПЭС', 'гэ пэ эс'), W('АЭС', 'а эс'), W('ТЭС', 'тэс'), W('ГЭС', 'гэс'), W('ВЭС', 'вэс'), W('СЭС', 'сэс'), W('ГТУ', 'гэ тэ у'), W('ГПА', 'гэ пэ а'), W('ВЭУ', 'вэ э у'),
  W('АЧР|ЧАПВ|ОАПВ|ТАПВ|АПВ|ДАР|ЧДА|АОПЧ|АОСН|АОПН|АОПО|ЛАПНУ|АЛАР|УРОВ|ДЗШ|ДЗЛ|ДФЗ|ДЗ|ЗМН|ДГ|ТСН|АКБ|КЗ|АРЧМ|ГАО|ДЭС', m => m.split('').join(' ')),
  [/[«»"]/g, ''], [/ Ц(\d)/g, ' цепь $1'], [/(\d+)\.(\d+)/g, '$1,$2'], [/Δf/g, 'дельта эф'], [/(\d)-(\d)/g, '$1 $2'], [/-(\d)/g, ' $1'], [/\s+/g, ' ']];
function sayText(t) { let s = t; for (const [re, r] of SAY_DICT) s = s.replace(re, r); return s.trim(); }
function radio(t0) { if (!SND.ctx) return; nburst(t0, 0.18, 0.12, 'bandpass', 1800, 2); nburst(t0 + 0.2, 0.05, 0.08, 'bandpass', 2400, 3); }
function speak(text) {
  if (!SND.on || !window.speechSynthesis) return;
  VOICE.q.push(text); if (VOICE.q.length > 2) VOICE.q.splice(0, VOICE.q.length - 2);
  if (!VOICE.speaking) nextSpeak();
}
function nextSpeak() {
  const text = VOICE.q.shift(); if (!text) { VOICE.speaking = false; return; }
  VOICE.speaking = true;
  if (SND.ctx && SND.ctx.state === 'running') radio(SND.ctx.currentTime + 0.01);
  const u = new SpeechSynthesisUtterance(sayText(text)); u.lang = 'ru-RU'; const v = pickVoice(); if (v) u.voice = v;
  u.pitch = 0.15; u.rate = 0.93; u.volume = 1;
  u.onend = u.onerror = () => setTimeout(nextSpeak, 250);
  setTimeout(() => { try { speechSynthesis.speak(u); } catch (e) { VOICE.speaking = false; } }, 260);
}
function voiceForLog(list) {
  const al = list.filter(e => e.sev === 'alarm'); if (!al.length) return;
  const first = al[0].text.split(/[.!]\s/)[0].replace(/\s*\(ПТЭ[^)]*\)/, '').slice(0, 140);
  speak('Внимание. ' + first + (al.length > 1 ? ' Ещё аварийных событий: ' + (al.length - 1) + '.' : ''));
}
// важные отключения: агрегаты и станции, линии и трансформаторы защитой, шины, отключение нагрузки, деление и развал сети
const IMPORTANT_TRIP = /аварийное отключение|отключение всех|: отключён \(|ДЗШ|УРОВ|АЧР|ДАР|АОСН|ЧДА|АЛАР|деление сети|АОПЧ.*отключение|ОГ |\): ОН |Погашение потребителя|лавин|Потеря устойчивости|полное погашение|выход из синхронизма/i;
function soundForLog(list) {
  try { voxForLog(list); } catch (e) { } // свой голос вместо синтезатора речи
  const now = performance.now(); if (now - SND.last < 700) return;
  let kind = null;
  for (const e of list) {
    if (e.sev === 'alarm' && IMPORTANT_TRIP.test(e.text)) { kind = 'alarm'; break; } // тревога — только при важных отключениях
  }
  if (kind) { SND.acked = false; if (now - (SND.alarmT || -1e9) < 60000) return; SND.alarmT = now; SND.rep = now; SND.last = now; playSound(kind); } // тревога не чаще раза в минуту
}
function soundTick() { // повторяющаяся тревога
  const m = sim.mainIsland();
  const bad = !m || Math.abs(m.f - CFG.f0) > 0.4 || sim.loads.some(l => !l.unfed && (l.type === 'city' || l.type === 'plant') && !sim.buses[l.bi].live);
  if (!bad) { SND.acked = false; }
  SND.active = bad && !SND.acked;
  const btn = document.getElementById('btnAck'); if (btn) btn.hidden = !SND.active;
  const now = performance.now();
  if (SND.active && SND.on && now - (SND.alarmT || -1e9) > 60000 && !ui.paused) { SND.alarmT = now; SND.rep = now; playSound('siren'); } // повтор — не чаще раза в минуту
}
function syncSoundBtn() { const b = document.getElementById('btnSound'); if (b) { b.classList.toggle('on', SND.on); b.setAttribute('aria-pressed', SND.on); b.title = SND.on ? 'Звук включён' : 'Звук выключен'; b.querySelector('.sx').style.display = SND.on ? 'none' : ''; } }
function initSound() {
  const unlock = () => { sndCtx(); if (!VOICE.unlocked && window.speechSynthesis) { VOICE.unlocked = true; try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch (e) { } } };
  if (window.speechSynthesis) speechSynthesis.onvoiceschanged = () => { VOICE.v = null; pickVoice(); };
  document.addEventListener('pointerdown', ev => { // щелчок любой кнопки панели
    if (ev.target.closest('button, [role="button"], .sw, select, input[type="checkbox"], [data-tool], .tabs a')) sfx('click');
  }, true);
  document.addEventListener('pointerdown', unlock, { capture: true });
  document.addEventListener('keydown', unlock, { capture: true });
  document.addEventListener('click', ev => {
    if (ev.target.closest('#btnSound')) { SND.on = !SND.on; if (!SND.on && window.speechSynthesis) speechSynthesis.cancel(); try { localStorage.setItem('eesim.sound', SND.on ? '1' : '0'); } catch (e) { } syncSoundBtn(); if (SND.on) { sndCtx(); setTimeout(() => playSound('toggle'), 50); } }
    if (ev.target.closest('#btnAck')) { if (SND.alarmSrc) { try { SND.alarmSrc.stop(); } catch (e) { } } SND.acked = true; SND.active = false; document.getElementById('btnAck').hidden = true; }
  });
  syncSoundBtn();
  setInterval(() => { try { soundTick(); } catch (e) { } try { voxTick(); } catch (e) { } }, 500);
}
