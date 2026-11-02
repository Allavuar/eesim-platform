/* =====================================================================
   РАСКЛАДКИ ИНТЕРФЕЙСА: телефон / планшет / ПК.
   Планшет — исходная раскладка без изменений. Правила телефона и ПК
   действуют только при html[data-layout="phone"|"desktop"].
   ===================================================================== */
'use strict';
const LAYOUT_KEY = 'eesim.layout';
const LY = { mode: 'tablet', sheet: 'closed', panel: null, tip: null, tipT: 0 };
function layoutPref() { try { return localStorage.getItem(LAYOUT_KEY) || 'auto'; } catch (e) { return 'auto'; } }
function detectLayout() {
  const p = layoutPref(); if (p === 'phone' || p === 'tablet' || p === 'desktop') return p;
  const w = window.innerWidth, h = window.innerHeight, coarse = matchMedia('(pointer: coarse)').matches;
  if (w < 600 || (coarse && Math.min(w, h) < 560)) return 'phone';
  return coarse ? 'tablet' : 'desktop';
}
function applyLayout() {
  const m = detectLayout(), changed = m !== LY.mode || document.documentElement.dataset.layout !== m;
  LY.mode = m; document.documentElement.dataset.layout = m;
  if (m === 'desktop') applyDesktopSizes();
  if (changed) {
    setSheet(m === 'phone' ? (ui.mode === 'build' ? (ui.sel ? 'half' : 'tools') : ui.sel ? 'half' : 'closed') : 'closed'); setPanel(null);
    requestAnimationFrame(() => { if (ui.view) { fitView(); applyView(); layoutMap(); } drawTrends(); });
  }
}

/* ---------------- телефон ---------------- */
function phoneDom() {
  if (document.getElementById('phNav')) return;
  const nav = document.createElement('nav'); nav.id = 'phNav'; nav.className = 'phnav'; nav.setAttribute('aria-label', 'Разделы');
  const items = [['map', 'Схема', 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z'], ['obj', 'Объект', 'M4 4h16v16H4zM4 9h16'], ['trend', 'Тренды', 'M3 17l5-6 4 3 7-9'], ['build', 'Конструктор', 'M4 20h16M6 20V10l6-5 6 5v10M10 20v-5h4v5'], ['more', 'Ещё', 'M5 12h.01M12 12h.01M19 12h.01']];
  nav.innerHTML = items.map(([k, n, d]) => `<button data-ph="${k}"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="${k === 'more' ? 4 : 1.8}" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${n}</span></button>`).join('');
  document.body.appendChild(nav);
  // ручка нижней панели объекта
  const side = document.getElementById('side');
  const grip = document.createElement('div'); grip.className = 'phgrip'; grip.innerHTML = '<i></i><button class="phx" aria-label="Закрыть">✕</button>';
  side.insertBefore(grip, side.firstChild);
  // меню «Ещё»
  const more = document.createElement('section'); more.id = 'phMore'; more.className = 'phmore'; more.hidden = true;
  document.body.appendChild(more);
  // панель конструктора: «Построить ▾», «Удалить», «Запустить»
  const pb = document.createElement('div'); pb.id = 'phBuild'; pb.className = 'phbuild';
  pb.innerHTML = '<div class="pbrow"><button class="pbmain primary" data-pb="menu">＋ Построить ▾</button><button data-pb="del" class="pbdel">✕ Удалить</button><button data-pb="run" class="pbrun" title="Применить схему и запустить расчёт">▶ Пуск</button></div><div class="pbstat"><span class="pbtxt"></span><button data-pb="cancel" class="pbx" hidden>Отменить</button><button data-pb="keep" class="pbkeep" title="Инструмент остаётся нажатым после постройки">Серия</button></div>';
  side.insertBefore(pb, grip.nextSibling);
  const pm = document.createElement('section'); pm.id = 'phBuildMenu'; pm.className = 'phbmenu'; pm.hidden = true;
  const grp = (t, keys) => `<h3>${t}</h3><div class="phgrid">${TOOLS.filter(([k]) => keys(k)).map(([k, n]) => `<button data-tool="${k}" data-pbt="1">${n}</button>`).join('')}</div>`;
  pm.innerHTML = `<div class="phmh"><b>Построить</b><button data-pb="close" aria-label="Закрыть">✕</button></div>${grp('Потребители', k => k === 'cons')}${grp('Линии', k => k === 'line')}${grp('Подстанции', k => k.startsWith('ss'))}${grp('Электростанции', k => !!ST_KV[k])}<p class="hint">Выберите объект, затем нажмите на свободное место карты. Линия: нажмите на первый объект, затем на второй; промежуточные касания — изломы трассы.</p>`;
  document.body.appendChild(pm);
  const onPb = ev => {
    const b = ev.target.closest('[data-pb]'); if (!b) return;
    const a = b.dataset.pb;
    if (a === 'menu') { pm.hidden = !pm.hidden; return; }
    if (a === 'close') { pm.hidden = true; return; }
    if (a === 'del') { ui.tool = ui.tool === 'del' ? null : 'del'; ui.pick = null; drawPreview(); renderSide(true); phoneBuildSync(); return; }
    if (pbCommon(a)) { phoneBuildSync(); return; }
    if (a === 'run') { pm.hidden = true; buildAction('apply'); setSheet(ui.sel ? 'half' : 'closed'); return; }
  };
  pb.addEventListener('click', onPb); pm.addEventListener('click', ev => { onPb(ev); if (ev.target.closest('[data-pbt]')) setTimeout(() => { pm.hidden = true; phoneBuildSync(); if (!ui.sel) setSheet('tools'); }, 20); });
  // компактная строка показателей: f, P и Q генерации и потребления
  const bar = document.createElement('div'); bar.id = 'phBar'; bar.className = 'phbar'; bar.title = 'Нажмите, чтобы показать все показатели';
  bar.innerHTML = [['f', 'Гц'], ['pg', 'Pг, МВт'], ['pl', 'Pп, МВт'], ['qg', 'Qг, Мвар'], ['ql', 'Qп, Мвар']].map(([k, n]) => `<div class="phc" data-c="${k}"><b>—</b><span>${n}</span></div>`).join('');
  document.getElementById('top').appendChild(bar);
  bar.addEventListener('click', () => document.documentElement.classList.toggle('phkpi'));
  // кнопка скорости
  const sp = document.querySelector('#top .speed');
  const spb = document.createElement('button'); spb.id = 'phSpeed'; spb.className = 'phspeed'; sp.parentNode.insertBefore(spb, sp);
  phoneEvents(grip);
}
function phoneMoreHTML() {
  const b = (act, label, cls) => `<button data-phm="${act}" class="${cls || ''}">${label}</button>`;
  return `<div class="phmh"><b>Меню</b><button data-phm="close" aria-label="Закрыть">✕</button></div>
  <h3>Схема</h3><div class="phgrid">${b('save', 'Сохранить')}${b('open', 'Загрузить')}${b('mode', ui.mode === 'build' ? 'Применить и запустить' : 'Конструктор', ui.mode === 'build' ? 'primary' : '')}${b('as', 'Помощник')}</div>
  <h3>Режим</h3><div class="phgrid">${b('arcm', 'АРЧМ: ' + (sim.flags.arcm ? 'в работе' : 'выведена'), sim.flags.arcm ? 'on' : '')}${b('sound', 'Звук: ' + (SND.on ? 'вкл' : 'выкл'), SND.on ? 'on' : '')}${b('tab:score', 'Оценка')}${b('tab:pa', 'РЗА и ПА')}</div>
  <h3>Инструктор</h3><div class="phgrid">${b('i:npp', 'Отключить блок АЭС')}${b('i:wind', 'Сброс ветра')}${b('i:cloud', 'Облачный фронт')}${b('i:bf', 'Отказ выключателя')}${b('i:blackout', 'Полное погашение')}${b('i:reset', 'Перезапустить режим', 'danger')}</div>
  <h3>Подписи на схеме</h3><div class="phgrid four">${['P', 'PQ', 'I', '%'].map(k => `<button data-phm="lbl:${k}" class="${ui.labels === k ? 'on' : ''}">${k === 'PQ' ? 'P/Q' : k}</button>`).join('')}</div>
  <h3>Вид интерфейса</h3><div class="phgrid four">${[['auto', 'Авто'], ['phone', 'Телефон'], ['tablet', 'Планшет'], ['desktop', 'ПК']].map(([k, n]) => `<button data-phm="ly:${k}" class="${layoutPref() === k ? 'on' : ''}">${n}</button>`).join('')}</div>
  <p class="hint">${document.getElementById('buildVer') ? document.getElementById('buildVer').textContent : ''}</p>`;
}
function setSheet(s) { // closed | half | full
  LY.sheet = s; document.documentElement.dataset.sheet = s;
  document.querySelectorAll('#phNav [data-ph]').forEach(b => b.classList.toggle('on', (b.dataset.ph === 'obj' && s !== 'closed' && !LY.panel) || (b.dataset.ph === LY.panel) || (b.dataset.ph === 'map' && s === 'closed' && !LY.panel)));
}
function setPanel(p) { // null | trend | log | more | score | pa
  LY.panel = p; document.documentElement.dataset.panel = p || '';
  const more = document.getElementById('phMore');
  if (more) { more.hidden = p !== 'more'; if (p === 'more') more.innerHTML = phoneMoreHTML(); }
  if (p === 'trend' || p === 'log' || p === 'score' || p === 'pa') { setTab(p); setTimeout(drawTrends, 30); }
  setSheet(LY.sheet);
}
function phoneEvents(grip) {
  document.getElementById('phNav').addEventListener('click', ev => {
    const b = ev.target.closest('[data-ph]'); if (!b) return;
    const k = b.dataset.ph;
    if (k === 'map') { setPanel(null); setSheet('closed'); }
    else if (k === 'build') { setPanel(null); if (ui.mode === 'build') { buildAction('apply'); setSheet(ui.sel ? 'half' : 'closed'); } else { setMode('build'); setTimeout(() => { setSheet('tools'); phoneBuildSync(); }, 30); } }
    else if (k === 'obj') { setPanel(null); setSheet(LY.sheet === 'closed' ? (ui.mode === 'build' && !ui.sel ? 'tools' : 'half') : LY.sheet); renderSide(true); }
    else { setPanel(LY.panel === k ? null : k); }
  });
  document.getElementById('phMore').addEventListener('click', ev => {
    const b = ev.target.closest('[data-phm]'); if (!b) return;
    const a = b.dataset.phm, click = id => setTimeout(() => { const e = document.getElementById(id); if (e) e.click(); }, 0);
    if (a === 'close') setPanel(null);
    else if (a === 'save' || a === 'open') { setPanel(null); setSheet('closed'); click(a === 'save' ? 'btnSave' : 'btnOpen'); }
    else if (a === 'mode') { setPanel(null); if (ui.mode === 'build') buildAction('apply'); else { click('btnMode'); setTimeout(() => setSheet('tools'), 30); } }
    else if (a === 'as') { setPanel(null); click('asBtn'); }
    else if (a === 'arcm') { click('btnArcm'); setTimeout(() => setPanel('more'), 50); }
    else if (a === 'sound') { click('btnSound'); setTimeout(() => setPanel('more'), 50); }
    else if (a.startsWith('tab:')) setPanel(a.slice(4));
    else if (a.startsWith('i:')) { setPanel(null); act(a); }
    else if (a.startsWith('lbl:')) { const e = document.querySelector('[data-labels="' + a.slice(4) + '"]'); if (e) e.click(); setTimeout(() => setPanel('more'), 50); }
    else if (a.startsWith('ly:')) { try { localStorage.setItem(LAYOUT_KEY, a.slice(3)); } catch (e) { } applyLayout(); if (LY.mode === 'phone') setPanel('more'); }
  });
  // ручка: касание — половина/весь экран, тяга — смена положения
  let y0 = null, s0 = null;
  grip.addEventListener('pointerdown', ev => { if (ev.target.closest('.phx')) return; y0 = ev.clientY; s0 = LY.sheet; grip.setPointerCapture(ev.pointerId); });
  grip.addEventListener('pointerup', ev => {
    if (y0 == null) return; const dy = ev.clientY - y0; y0 = null;
    const low = ui.mode === 'build' ? 'tools' : 'half';
    if (Math.abs(dy) < 8) setSheet(s0 === 'full' ? low : 'full');
    else if (dy < -40) setSheet(s0 === 'tools' ? 'half' : 'full');
    else if (dy > 40) { if (s0 === 'full') setSheet(low); else if (s0 === 'half' && ui.mode === 'build') setSheet('tools'); else setSheet(ui.mode === 'build' ? 'tools' : 'closed'); }
  });
  grip.querySelector('.phx').addEventListener('click', () => { ui.sel = null; setSheet(ui.mode === 'build' ? 'tools' : 'closed'); renderSide(true); updateMap(); });
  // конструктор: выбор инструмента сворачивает панель до ленты инструментов, карта свободна
  document.getElementById('side').addEventListener('click', ev => { if (LY.mode === 'phone' && ui.mode === 'build' && ev.target.closest('[data-tool]')) setTimeout(() => { if (!ui.sel) setSheet('tools'); }, 30); });
  // скорость: пауза ↔ ход, долгое меню — по кнопке
  document.getElementById('phSpeed').addEventListener('click', () => { document.documentElement.classList.toggle('phspeedopen'); });
  document.querySelector('#top .speed').addEventListener('click', ev => { if (ev.target.closest('[data-speed]')) setTimeout(() => document.documentElement.classList.remove('phspeedopen'), 120); });
  // меню схем и инструктора закрываются при выборе раздела
}
function phoneBuildSync() { // состояние панели конструктора на телефоне
  const pb = document.getElementById('phBuild'); if (!pb) return;
  const nm = (TOOLS.find(t => t[0] === ui.tool) || [])[1];
  const st = pb.querySelector('.pbtxt'), txt = ui.tool === 'del' ? 'Удаление: нажмите на объект или линию' : nm ? 'Строим: ' + nm + (ui.pick ? ' — выберите второй объект' : ' — нажмите на карту') : 'Выберите, что построить';
  if (st.textContent !== txt) st.textContent = txt;
  pbSyncBtns(pb);
  const ph = pb.offsetHeight; if (ph && LY.pbH !== ph) { LY.pbH = ph; document.documentElement.style.setProperty('--pbH', (24 + ph) + 'px'); }
  pb.querySelector('.pbdel').classList.toggle('on', ui.tool === 'del');
  pb.querySelector('.pbmain').textContent = nm && ui.tool !== 'del' ? '＋ ' + nm + ' ▾' : '＋ Построить ▾';
  const nb = document.querySelector('#phNav [data-ph="build"]'); if (nb) { nb.classList.toggle('on', ui.mode === 'build'); const sp = nb.querySelector('span'); const t = ui.mode === 'build' ? 'Запустить' : 'Конструктор'; if (sp.textContent !== t) sp.textContent = t; }
  document.documentElement.classList.toggle('phbuildmode', ui.mode === 'build');
}
function phoneTick() {
  phoneBuildSync();
  const bar = document.getElementById('phBar');
  if (bar) {
    const set = (k, v, cls) => { const c = bar.querySelector('[data-c="' + k + '"]'); if (!c) return; const b = c.firstChild; if (b.textContent !== v) b.textContent = v; if (cls != null && c.dataset.s !== cls) { c.dataset.s = cls; c.className = 'phc ' + cls; } };
    const fb = document.getElementById('kpiFbox'); set('f', document.getElementById('kpiF').textContent, fb ? fb.className.replace(/kpi|big/g, '').trim() : '');
    set('pg', document.getElementById('kpiPg').textContent); set('pl', document.getElementById('kpiPl').textContent);
    let qg = 0, ql = 0; for (const s of sim.stations) if (sim.buses[s.bi].live) qg += s.Q || 0; for (const l of sim.loads) if (sim.buses[l.bi].live) ql += l.Q || 0;
    set('qg', qg.toFixed(0)); set('ql', ql.toFixed(0));
  }
  const b = document.getElementById('phSpeed'); if (!b) return;
  const t = ui.paused ? '❚❚ пауза' : '▶ ×' + (ui.speed === 0.25 ? '¼' : ui.speed === 0.5 ? '½' : ui.speed);
  if (b.textContent !== t) { b.textContent = t; b.classList.toggle('paused', ui.paused); }
}
/* выбор объекта на телефоне: открыть панель и сдвинуть карту, чтобы объект был виден над ней */
function phoneOnSelect() {
  if (LY.mode !== 'phone') return;
  if (ui.mode === 'build') { setPanel(null); setSheet(ui.sel ? (LY.sheet === 'full' ? 'full' : 'half') : 'tools'); if (!ui.sel) return; }
  else if (!ui.sel) { if (LY.sheet !== 'closed' && !LY.panel) setSheet('closed'); return; }
  setPanel(null); if (LY.sheet === 'closed' || LY.sheet === 'tools') setSheet('half');
  try {
    const { k, i } = ui.sel; let o = null;
    if (k === 'br') { const e = ui.el.br[i]; if (e && e.P) { const m = splitHalf(e.P).mid; o = { x: m[0], y: m[1] }; } }
    else o = nodeObj({ k, i });
    if (!o) return;
    const r = mapRect(), v = ui.view, sy = r.top + (o.y - v.y) * r.height / v.h, lim = r.top + r.height * 0.42;
    if (sy > lim) { v.y += (sy - r.top - r.height * 0.28) * v.h / r.height; applyView(); }
  } catch (e) { }
}

function pbCommon(a) { // общие кнопки ленты конструктора (телефон и планшет)
  if (a === 'cancel') { ui.tool = null; ui.pick = null; drawPreview(); renderSide(true); return true; }
  if (a === 'keep') { ui.toolKeep = !ui.toolKeep; try { localStorage.setItem('eesim.toolKeep', ui.toolKeep ? '1' : ''); } catch (e) { } flash(ui.toolKeep ? 'Серия: инструмент остаётся нажатым — можно строить подряд. «Отменить» — отжать.' : 'Инструмент отжимается сам после каждой постройки или удаления.'); return true; }
  return false;
}
function pbSyncBtns(root) {
  const x = root.querySelector('.pbx'); if (x) { const h = !ui.tool; if (x.hidden !== h) x.hidden = h; }
  const k = root.querySelector('.pbkeep'); if (k) k.classList.toggle('on', !!ui.toolKeep);
}
/* ---------------- планшет: конструктор поверх карты (v45) ----------------
   Лента «＋ Построить ▾ / ✕ Удалить / ▶ Пуск» в углу карты, список объектов — выпадающий.
   Большая сетка инструментов в правой панели в этом режиме скрыта. */
function tabletDom() {
  if (document.getElementById('tbBuild')) return;
  const mw = document.getElementById('mapWrap');
  const tb = document.createElement('div'); tb.id = 'tbBuild'; tb.className = 'tbbuild';
  tb.innerHTML = '<div class="pbrow"><button class="pbmain primary" data-pb="menu">＋ Построить ▾</button><button data-pb="del" class="pbdel">✕ Удалить</button><button data-pb="run" class="pbrun" title="Применить схему и запустить расчёт">▶ Пуск</button></div><div class="pbstat"><span class="pbtxt"></span><button data-pb="cancel" class="pbx" hidden>Отменить</button><button data-pb="keep" class="pbkeep" title="Инструмент остаётся нажатым после постройки">Серия</button></div>';
  mw.appendChild(tb);
  const tm = document.createElement('section'); tm.id = 'tbMenu'; tm.className = 'tbmenu'; tm.hidden = true;
  const grp = (t, keys) => `<h3>${t}</h3><div class="phgrid">${TOOLS.filter(([k]) => keys(k)).map(([k, n]) => `<button data-tool="${k}" data-pbt="1">${n}</button>`).join('')}</div>`;
  tm.innerHTML = `${grp('Потребители', k => k === 'cons')}${grp('Электростанции', k => !!ST_KV[k])}${grp('Подстанции', k => k.startsWith('ss'))}${grp('Линии', k => k === 'line')}<p class="hint">Выберите объект, затем коснитесь свободного места карты. Город или станция, поставленные на подстанцию, совмещаются с ней. Линия: коснитесь первого объекта, затем второго; касания между ними — изломы трассы.</p>`;
  mw.appendChild(tm);
  tb.addEventListener('click', ev => {
    const b = ev.target.closest('[data-pb]'); if (!b) return; ev.stopPropagation();
    const a = b.dataset.pb;
    if (a === 'menu') { tm.hidden = !tm.hidden; tabletBuildSync(); return; }
    tm.hidden = true;
    if (a === 'del') { ui.tool = ui.tool === 'del' ? null : 'del'; ui.pick = null; drawPreview(); renderSide(true); }
    pbCommon(a);
    if (a === 'run') buildAction('apply');
    tabletBuildSync();
  });
  tm.addEventListener('click', ev => { // выбор в списке всегда включает инструмент (не переключает)
    const t = ev.target.closest('[data-tool]'); if (!t) return;
    if (ui.tool === t.dataset.tool) ui.tool = null;
    setTimeout(() => { tm.hidden = true; tabletBuildSync(); }, 20);
  });
  // касание карты закрывает список
  document.getElementById('map').addEventListener('pointerdown', () => { if (!tm.hidden) { tm.hidden = true; tabletBuildSync(); } });
}
function tabletBuildSync() {
  const tb = document.getElementById('tbBuild'); if (!tb) return;
  const on = LY.mode === 'tablet' && ui.mode === 'build';
  document.documentElement.classList.toggle('tbbuildmode', on);
  if (!on) { const tm = document.getElementById('tbMenu'); if (tm && !tm.hidden) tm.hidden = true; return; }
  const nm = (TOOLS.find(t => t[0] === ui.tool) || [])[1];
  const txt = ui.tool === 'del' ? 'Удаление: коснитесь объекта или линии' : nm ? 'Строим: ' + nm + (ui.pick ? ' — коснитесь второго объекта' : ' — коснитесь карты') : 'Выберите, что построить. Коснитесь объекта, чтобы изменить его';
  const st = tb.querySelector('.pbtxt'); if (st.textContent !== txt) st.textContent = txt; pbSyncBtns(tb);
  tb.querySelector('.pbdel').classList.toggle('on', ui.tool === 'del');
  const mt = nm && ui.tool !== 'del' ? '＋ ' + nm + ' ▾' : '＋ Построить ▾', mb = tb.querySelector('.pbmain'); if (mb.textContent !== mt) mb.textContent = mt;
  document.querySelectorAll('#tbMenu [data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === ui.tool));
}

/* ---------------- ПК: изменяемые размеры, подсказки, горячие клавиши ---------------- */
function applyDesktopSizes() {
  const st = document.documentElement.style;
  let sw = 0, bh = 0; try { sw = +localStorage.getItem('eesim.sideW') || 0; bh = +localStorage.getItem('eesim.botH') || 0; } catch (e) { }
  if (!bh && window.innerHeight < 860) bh = 214; // ноутбук: больше места карте
  if (sw) st.setProperty('--sideW', sw + 'px'); else st.removeProperty('--sideW');
  if (bh) st.setProperty('--botH', bh + 'px'); else st.removeProperty('--botH');
  document.documentElement.toggleAttribute('data-sidew', !!sw); document.documentElement.toggleAttribute('data-both', !!bh);
}
function desktopEvents() {
  const side = document.getElementById('side'), bottom = document.getElementById('bottom');
  let drag = null;
  const edge = (el, ev) => { const r = el.getBoundingClientRect(); return el === side ? ev.clientX - r.left < 7 : ev.clientY - r.top < 7; };
  for (const el of [side, bottom]) {
    el.addEventListener('pointermove', ev => { if (LY.mode !== 'desktop' || drag || window.innerWidth <= 1100) return; el.style.cursor = edge(el, ev) ? (el === side ? 'col-resize' : 'row-resize') : ''; });
    el.addEventListener('pointerdown', ev => {
      if (LY.mode !== 'desktop' || window.innerWidth <= 1100 || !edge(el, ev)) return;
      ev.preventDefault(); drag = { el, x: ev.clientX, y: ev.clientY, w: side.getBoundingClientRect().width, h: bottom.getBoundingClientRect().height };
      el.setPointerCapture(ev.pointerId);
    });
    el.addEventListener('pointermove', ev => {
      if (!drag || drag.el !== el) return;
      if (el === side) { const w = Math.round(Math.max(320, Math.min(760, drag.w - (ev.clientX - drag.x)))); try { localStorage.setItem('eesim.sideW', w); } catch (e) { } }
      else { const h = Math.round(Math.max(150, Math.min(window.innerHeight * 0.55, drag.h - (ev.clientY - drag.y)))); try { localStorage.setItem('eesim.botH', h); } catch (e) { } }
      applyDesktopSizes();
    });
    el.addEventListener('pointerup', () => { if (drag) { drag = null; drawTrends(); } });
    el.addEventListener('dblclick', ev => { if (LY.mode === 'desktop' && edge(el, ev)) { try { localStorage.removeItem(el === side ? 'eesim.sideW' : 'eesim.botH'); } catch (e) { } applyDesktopSizes(); drawTrends(); } });
  }
  // подсказка при наведении мыши
  const tip = document.createElement('div'); tip.className = 'hovtip'; tip.hidden = true; document.body.appendChild(tip); LY.tip = tip;
  const svg = document.getElementById('map');
  svg.addEventListener('mousemove', ev => {
    if (LY.mode !== 'desktop') return;
    const t = ev.target.closest && ev.target.closest('[data-k]');
    if (!t || !['br', 'st', 'ld', 'ss', 'bus', 'sh'].includes(t.dataset.k)) { tip.hidden = true; LY.tipKey = null; return; }
    LY.tipKey = { k: t.dataset.k, i: +t.dataset.i }; LY.tipX = ev.clientX; LY.tipY = ev.clientY; tipRender(true);
  });
  svg.addEventListener('mouseleave', () => { tip.hidden = true; LY.tipKey = null; });
  // горячие клавиши
  document.addEventListener('keydown', ev => {
    if (LY.mode !== 'desktop' || (ev.target.matches && ev.target.matches('input,select,textarea'))) return;
    const sp = { '1': '0.25', '2': '0.5', '3': '1', '4': '2', '5': '5', '6': '10', '7': '60' }[ev.key];
    if (sp && !ev.ctrlKey && !ev.metaKey && !ev.altKey) { setSpeed(sp); return; }
    if ((ev.ctrlKey || ev.metaKey) && (ev.key === 's' || ev.key === 'ы')) { ev.preventDefault(); document.getElementById('btnSave').click(); return; }
    if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'o' || ev.key === 'щ')) { ev.preventDefault(); document.getElementById('btnOpen').click(); return; }
    if ((ev.key === 'Delete' || ev.key === 'Backspace') && ui.mode === 'build' && ui.sel) { deleteObj(ui.sel); saveModel(); rebuildFromModel(true); return; }
    if (ev.key === '+' || ev.key === '=') { const r = mapRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, 0.8); }
    if (ev.key === '-') { const r = mapRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1.25); }
    if (ev.key === '0') { fitView(); applyView(); }
  });
}
function tipRender(move) {
  const tip = LY.tip, s = LY.tipKey; if (!tip || !s) return;
  const now = performance.now(); if (!move && now - LY.tipT < 300) return; LY.tipT = now;
  let h = '';
  const U = b => b.live ? (b.V * b.kv).toFixed(b.kv >= 100 ? 0 : 1) + ' кВ (' + (b.V * 100).toFixed(0) + ' %)' : 'нет напряжения';
  try {
    if (s.k === 'br') { const br = sim.branches[s.i]; h = `<b>${esc(br.name)}</b><span>${br.closed ? 'P ' + Math.abs(br.P[0]).toFixed(0) + ' МВт · Q ' + Math.abs(br.Q[0]).toFixed(0) + ' Мвар' : 'отключена'}</span><span>${br.closed ? 'загрузка ' + (br.load * 100).toFixed(0) + ' %' + (br.kind === 'line' ? ' · ' + (br.temp || 25).toFixed(0) + ' °С' : '') : ''}</span><span>U: ${U(sim.buses[br.f])} / ${U(sim.buses[br.t])}</span>`; }
    else if (s.k === 'st') { const st = sim.stations[s.i], P = st.ty.sync ? st.units.reduce((a, u) => a + (u.state === 'on' || u.state === 'stopping' ? u.pm : 0), 0) : st.P; h = `<b>${esc(stTitle(st))}</b><span>P ${P.toFixed(0)} МВт · Q ${(st.Q || 0).toFixed(0)} Мвар</span><span>${st.ty.sync ? st.units.filter(u => u.state === 'on').length + ' из ' + st.units.length + ' агрегатов' : ''}</span><span>U: ${U(sim.buses[st.bi])}</span>`; }
    else if (s.k === 'ld') { const l = sim.loads[s.i], b = sim.buses[l.bi]; h = `<b>${esc(l.name)}</b><span>${b.live ? (l.P || 0).toFixed(0) + ' из ' + (l.P0 || 0).toFixed(0) + ' МВт' : 'нет напряжения'}</span><span>U: ${U(b)}</span>`; }
    else if (s.k === 'ss') { const ss = ui.ss[s.i]; h = `<b>${esc(ss.name)}</b>` + ss.bis.map(bi => `<span>${sim.buses[bi].kv} кВ: ${U(sim.buses[bi])}</span>`).join(''); }
    else if (s.k === 'bus') { const b = sim.buses[s.i]; h = `<b>${esc(b.name)}</b><span>${U(b)}</span>`; }
    else if (s.k === 'sh') { const x = sim.shunts[s.i]; h = `<b>${esc(x.name)}</b><span>${x.on ? 'в работе' : 'отключён'} · ${Math.abs(x.q)} Мвар</span>`; }
  } catch (e) { h = ''; }
  if (!h) { tip.hidden = true; return; }
  if (tip.innerHTML !== h) tip.innerHTML = h;
  tip.hidden = false;
  const x = Math.min(window.innerWidth - tip.offsetWidth - 8, LY.tipX + 16), y = Math.min(window.innerHeight - tip.offsetHeight - 8, LY.tipY + 18);
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
}

function initLayout() {
  try { ui.toolKeep = localStorage.getItem('eesim.toolKeep') === '1'; } catch (e) { }
  phoneDom(); tabletDom(); desktopEvents();
  new ResizeObserver(() => { if (LY.mode !== 'phone') return; const h = Math.round(document.getElementById('top').getBoundingClientRect().height); if (h !== LY.topH) { LY.topH = h; document.documentElement.style.setProperty('--phTop', h + 'px'); } }).observe(document.getElementById('top'));
  applyLayout();
  let rt = 0; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(applyLayout, 150); });
  matchMedia('(pointer: coarse)').addEventListener && matchMedia('(pointer: coarse)').addEventListener('change', applyLayout);
  setInterval(() => { tabletBuildSync(); if (LY.mode === 'phone') phoneTick(); if (LY.mode === 'desktop') tipRender(false); }, 250);
}
initLayout();
