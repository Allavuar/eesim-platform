/* =====================================================================
   МОСТ ТРЕНАЖЁРА К ПЛАТФОРМЕ (заменяет облако артефакта).
   Подключается последним: объявления функций ниже заменяют одноимённые функции ui.js.
   boot() вызывается раньше этого кода, поэтому состояние создаётся лениво (var / plS()).
   Режимы: гость — весь тренажёр без сохранения схем; пользователь — схемы в PostgreSQL через API;
   публичная ссылка — схема только для просмотра.
   ===================================================================== */
'use strict';
var PL_SESSION_KEY = 'eesim.platform.work';
function plS() {
  if (!window.__PL) window.__PL = { mode: 'loading', user: null, csrf: '', grid: null, readOnly: false, publicTitle: '', loading: false, timer: 0, saving: false, lastJson: '', status: '', conflict: null, list: null, listErr: '', confirmDel: '' };
  return window.__PL;
}
function plParams() { try { return new URLSearchParams(location.search); } catch (e) { return new URLSearchParams(''); } }

/* ---- рабочая копия: только на время вкладки (sessionStorage), без сохранения между сеансами ---- */
function loadModel() {
  try { const t = sessionStorage.getItem(PL_SESSION_KEY); if (t) { const m = JSON.parse(t); if (m && m.version === 4 && Array.isArray(m.buses)) return m; } } catch (e) { }
  return defaultModel();
}
function saveModel() {
  try { sessionStorage.setItem(PL_SESSION_KEY, JSON.stringify(ui.model)); } catch (e) { }
  const s = plS();
  if (s.grid && !s.readOnly && !s.loading && s.mode === 'user') plSchedule();
}

/* ---- API ---- */
async function plApi(method, url, body, opt) {
  const s = plS(), h = { 'Accept': 'application/json' };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (method !== 'GET' && s.csrf) h['X-CSRF-Token'] = s.csrf;
  let r;
  try {
    r = await fetch(url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin', cache: 'no-store', keepalive: !!(opt && opt.keepalive) });
  } catch (e) { return { status: 0, body: { message: 'Нет связи с сервером.' } }; }
  let data = null;
  try { data = r.status === 204 ? null : await r.json(); } catch (e) { data = null; }
  if (r.status === 401 && s.mode === 'user') plAuthLost();
  return { status: r.status, body: data };
}
function plAuthLost() {
  const s = plS();
  s.mode = 'guest'; s.user = null; s.csrf = ''; s.grid = null; clearTimeout(s.timer);
  flash('Сеанс завершён. Войдите снова, чтобы сохранять схемы. Работа в тренажёре продолжается.');
  plNotify({ type: 'eesim:auth', user: null });
  renderSchemes(true); syncCloudBadge();
}
function plNotify(msg) { try { if (window.parent && window.parent !== window) window.parent.postMessage(msg, location.origin); } catch (e) { } }
function plTop(path) { try { (window.top || window).location.href = path; } catch (e) { location.href = path; } }

/* ---- запуск: кто вошёл, какую схему открыть ---- */
function initCloud() { plInit(); }
async function plInit() {
  const s = plS(), p = plParams();
  const me = await plApi('GET', '/api/auth/me');
  if (me.status === 200 && me.body && me.body.user) { s.mode = 'user'; s.user = me.body.user; s.csrf = me.body.csrfToken; }
  else s.mode = 'guest';
  const slug = p.get('public'), gid = p.get('grid');
  if (slug && /^[A-Za-z0-9_-]{16,32}$/.test(slug)) {
    const r = await plApi('GET', '/api/public/grids/' + encodeURIComponent(slug));
    if (r.status === 200) {
      s.loading = true; loadSchemeObj(r.body.schemaData, r.body.title); s.loading = false;
      s.readOnly = true; s.publicTitle = r.body.title; s.grid = null;
      flash('Схема «' + r.body.title + '» открыта по ссылке только для просмотра. Изменения не сохраняются' + (s.mode === 'user' ? '; можно сохранить копию в свои схемы.' : '.'));
    } else flash(r.status === 404 ? 'Ссылка на схему недействительна или закрыта владельцем.' : 'Не удалось открыть схему по ссылке.');
  } else if (gid && s.mode === 'user') {
    await plOpenGrid(gid, true);
  } else if (s.mode === 'guest' && gid) {
    flash('Войдите, чтобы открыть свою схему.');
  }
  plNotify({ type: 'eesim:ready', mode: s.mode, readOnly: s.readOnly });
  syncCloudBadge(); renderSchemes(true);
}
async function plOpenGrid(id, quiet) {
  const s = plS();
  if (s.grid && s.grid.id !== id) await plFlush();
  const r = await plApi('GET', '/api/grids/' + encodeURIComponent(id));
  if (r.status !== 200) { flash(r.status === 404 ? 'Схема не найдена (её удалили или она принадлежит другому пользователю).' : (r.body && r.body.message) || 'Не удалось открыть схему.'); return false; }
  s.loading = true;
  const ok = loadSchemeObj(r.body.schemaData, r.body.title);
  s.loading = false;
  if (!ok) return false;
  s.grid = { id: r.body.id, title: r.body.title, version: r.body.version };
  s.readOnly = false; s.conflict = null; s.lastJson = JSON.stringify(ui.model); s.status = 'сохранено';
  plNotify({ type: 'eesim:grid', id: s.grid.id, title: s.grid.title });
  if (!quiet) flash('Схема «' + s.grid.title + '» открыта. Изменения сохраняются автоматически.');
  syncCloudBadge();
  return true;
}

/* ---- автосохранение: через 4 с после последнего изменения ---- */
function plSchedule() {
  const s = plS();
  clearTimeout(s.timer);
  s.status = 'есть несохранённые изменения'; syncCloudBadge();
  s.timer = setTimeout(plAutosave, 4000);
}
async function plAutosave(keepalive) {
  const s = plS();
  if (!s.grid || s.readOnly || s.mode !== 'user' || s.saving || s.conflict) return;
  const json = JSON.stringify(ui.model);
  if (json === s.lastJson) { s.status = 'сохранено'; syncCloudBadge(); return; }
  s.saving = true; s.status = 'сохранение…'; syncCloudBadge();
  const g = s.grid;
  const r = await plApi('PUT', '/api/grids/' + g.id, { version: g.version, schemaData: ui.model }, { keepalive: !!keepalive });
  s.saving = false;
  if (r.status === 200) {
    if (s.grid && s.grid.id === g.id) { s.grid.version = r.body.version; s.lastJson = json; s.status = 'сохранено ' + new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }); }
    if (JSON.stringify(ui.model) !== json) plSchedule();
  } else if (r.status === 409) {
    s.conflict = r.body && r.body.details ? r.body.details : { currentVersion: '?' };
    s.status = 'конфликт версий';
    flash('Схему уже изменили в другом окне. Откройте «Сохранить», чтобы выбрать: загрузить версию с сервера или сохранить вашу как копию.');
  } else if (r.status === 400 || r.status === 413) {
    s.status = 'не сохранено'; flash((r.body && r.body.message) || 'Сервер не принял схему.');
  } else if (r.status !== 401) {
    s.status = 'нет связи — повтор через 15 с'; clearTimeout(s.timer); s.timer = setTimeout(plAutosave, 15000);
  }
  syncCloudBadge(); renderSchemes(true);
}
async function plFlush() { const s = plS(); clearTimeout(s.timer); if (s.grid && s.mode === 'user' && !s.readOnly) await plAutosave(); }
window.addEventListener('pagehide', () => { const s = plS(); if (s.grid && s.mode === 'user' && JSON.stringify(ui.model) !== s.lastJson) plAutosave(true); });
window.addEventListener('beforeunload', ev => { const s = plS(); if (s.grid && s.mode === 'user' && (s.saving || JSON.stringify(ui.model) !== s.lastJson)) { ev.preventDefault(); ev.returnValue = ''; } });
window.addEventListener('message', ev => {
  if (ev.origin !== location.origin || ev.source !== window.parent || !ev.data) return;
  if (ev.data.type === 'eesim:flush') plFlush().then(() => plNotify({ type: 'eesim:flushed' }));
});

async function plCreate(title, model) {
  const s = plS();
  const r = await plApi('POST', '/api/grids', { title, schemaData: model });
  if (r.status === 201) {
    s.grid = { id: r.body.id, title: r.body.title, version: r.body.version }; s.readOnly = false; s.conflict = null;
    s.lastJson = JSON.stringify(ui.model); s.status = 'сохранено'; ui.saveName = r.body.title; s.list = null;
    plNotify({ type: 'eesim:grid', id: s.grid.id, title: s.grid.title });
    flash('Схема «' + r.body.title + '» сохранена в вашем аккаунте. Дальше изменения сохраняются автоматически.');
    return true;
  }
  flash((r.body && r.body.message) || 'Не удалось сохранить схему.' + (r.body && r.body.details ? ' ' + plDetails(r.body.details) : ''));
  return false;
}
function plDetails(d) { try { return Array.isArray(d) ? d.slice(0, 3).map(x => (x.path ? x.path + ': ' : '') + x.message).join('; ') : ''; } catch (e) { return ''; } }

/* ---- меню «Сохранить» / «Загрузить» ---- */
function readSaves() { return {}; }
function readLocalSaves() { return {}; }
function writeSaves() { return false; }
function backupBeforeLoad() { }
function cloudPushCur() { }
function cloudPutSave() { return Promise.resolve(false); }
function cloudDelSave() { }
function syncCloudBadge() {
  const b = document.getElementById('cloudSt'); if (!b) return;
  const s = plS();
  const t = s.mode === 'loading' ? 'подключение к серверу…'
    : s.readOnly ? 'схема по ссылке — только просмотр'
      : s.mode === 'guest' ? 'гостевой режим: сохранение схем — после входа'
        : s.grid ? '«' + s.grid.title + '» · ' + (s.status || 'сохранено')
          : 'вы вошли как ' + (s.user ? s.user.email : '') + ' · схема ещё не сохранена';
  b.textContent = t; b.className = 'cloudst ' + (s.mode === 'user' && !s.conflict ? 'on' : '');
}
function plAuthBox(what) {
  const next = encodeURIComponent((window.top || window).location.pathname + (window.top || window).location.search);
  return `<p class="hint">${what} доступно после входа. В гостевом режиме весь тренажёр работает, но схемы не сохраняются.</p>
  <div class="btns"><button class="primary" data-bact="saveov:login:${next}">Войти</button><button data-bact="saveov:register">Регистрация</button></div>`;
}
function schemesForm(mode) {
  const s = plS();
  const io = `<details class="io"><summary>Из файла или текста</summary>
    <div class="btns"><label class="filebtn">Открыть файл .json<input type="file" id="importFile" accept=".json,application/json,text/plain" hidden></label></div>
    <textarea id="schemeText" rows="4" placeholder="Вставьте сюда текст схемы" spellcheck="false"></textarea>
    <div class="btns"><button data-bact="import">Загрузить из текста</button></div></details>`;
  if (mode !== 'open') {
    let h = `<h3 class="mh">Сохранить схему</h3><div id="cloudSt" class="cloudst"></div>`;
    if (s.mode === 'loading') return h + '<p class="hint">Подключение к серверу…</p>';
    if (s.mode === 'guest') return h + plAuthBox('Сохранение схем');
    if (s.conflict) {
      return h + `<div class="saveask"><p>Схему «${esc(s.grid ? s.grid.title : '')}» изменили в другом окне или на другом устройстве (версия на сервере: ${esc(String(s.conflict.currentVersion))}). Ваши изменения пока не сохранены.</p>
        <div class="btns"><button class="primary" data-bact="saveov:copy">Сохранить мою как копию</button><button data-bact="saveov:reload">Загрузить версию с сервера</button></div></div>`;
    }
    const title = s.grid ? s.grid.title : (s.readOnly ? s.publicTitle + ' (копия)' : (ui.saveName || ''));
    h += `<div class="frow"><input id="saveName" type="text" maxlength="255" placeholder="Название схемы" value="${esc(title)}" style="flex:1;min-width:0;margin:0"><button class="primary" data-bact="save:">${s.grid ? 'Сохранить' : 'Сохранить в мои схемы'}</button></div>`;
    if (s.grid) h += `<div class="btns"><button data-bact="saveov:asnew">Сохранить как новую</button></div><p class="hint">Изменения открытой схемы сохраняются автоматически через 4 секунды. «Сохранить» с новым названием — переименование.</p>`;
    else h += `<p class="hint">Схема сохранится в вашем аккаунте и будет доступна на любом устройстве.</p>`;
    h += `<details class="io"><summary>Перенос как текст</summary><div class="btns"><button data-bact="export">Копировать текст схемы</button></div></details>`;
    h += `<p class="hint"><a href="/grids" target="_top">Все мои схемы →</a></p>`;
    return h;
  }
  let h = `<h3 class="mh">Загрузить схему</h3><div id="cloudSt" class="cloudst"></div>`;
  if (s.mode === 'guest') return h + plAuthBox('Список сохранённых схем') + `<p class="hint">Готовые схемы — в конструкторе. Открыть схему из файла можно и без входа:</p>` + io;
  if (s.mode === 'loading') return h + '<p class="hint">Подключение к серверу…</p>';
  if (!s.list) { plLoadList(); return h + '<p class="hint">Загрузка списка…</p>' + io; }
  if (s.listErr) return h + `<p class="hint">${esc(s.listErr)}</p>` + io;
  if (!s.list.length) h += '<p class="hint">Сохранённых схем нет. Сохраните схему кнопкой «Сохранить».</p>';
  else {
    h += '<div class="saves">';
    for (const g of s.list) {
      const d = new Date(g.updatedAt), c = g.counts || {};
      h += `<div class="sv"><div><b>${esc(g.title)}</b><span>${c.stations || 0} ст. · ${c.substations || 0} ПС · ${c.loads || 0} потр. · ${c.lines || 0} ЛЭП · ${d.toLocaleDateString('ru-RU')} ${d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}${s.grid && s.grid.id === g.id ? ' · открыта' : ''}</span></div>
      <button data-bact="load:${esc(g.id)}">Загрузить</button><button class="danger sm" data-bact="delsave:${esc(g.id)}" aria-label="Удалить">✕</button></div>`;
    }
    h += '</div>';
  }
  return h + `<p class="hint"><a href="/grids" target="_top">Управление схемами →</a></p>` + io;
}
async function plLoadList() {
  const s = plS();
  if (s.listLoading) return; s.listLoading = true;
  const r = await plApi('GET', '/api/grids?limit=100&sort=updated');
  s.listLoading = false;
  if (r.status === 200) { s.list = r.body.items; s.listErr = ''; }
  else { s.list = []; s.listErr = (r.body && r.body.message) || 'Список схем недоступен.'; }
  renderSchemes(true);
}
function renderSchemes(force) {
  const m = $('#schemeMenu');
  if (m && !m.hidden && (force || !m.contains(document.activeElement))) { m.innerHTML = schemesForm(ui.schemeBtn === 'btnOpen' ? 'open' : 'save'); syncCloudBadge(); }
}
async function schemeAction(a) {
  const s = plS();
  if (a === 'saveov:register') { plTop('/register'); return; }
  if (a.startsWith('saveov:login:')) { plTop('/login?next=' + a.slice(13)); return; }
  if (s.mode !== 'user' && a !== 'import') { flash('Сохранение доступно после входа.'); renderSchemes(true); return; }
  if (a === 'save:') {
    const name = (($('#saveName') || {}).value || '').trim();
    if (!name) { flash('Введите название схемы.'); return; }
    if (!s.grid) { await plCreate(name, ui.model); $('#schemeMenu').hidden = true; return; }
    clearTimeout(s.timer);
    const body = { version: s.grid.version, schemaData: ui.model };
    if (name !== s.grid.title) body.title = name;
    s.saving = true;
    const r = await plApi('PUT', '/api/grids/' + s.grid.id, body);
    s.saving = false;
    if (r.status === 200) { s.grid.version = r.body.version; s.grid.title = r.body.title; ui.saveName = r.body.title; s.lastJson = JSON.stringify(ui.model); s.status = 'сохранено'; s.list = null; plNotify({ type: 'eesim:grid', id: s.grid.id, title: s.grid.title }); flash('Схема «' + r.body.title + '» сохранена.'); $('#schemeMenu').hidden = true; }
    else if (r.status === 409) { s.conflict = r.body.details; renderSchemes(true); }
    else if (r.status !== 401) flash((r.body && r.body.message) || 'Не удалось сохранить.');
    syncCloudBadge(); return;
  }
  if (a === 'saveov:asnew' || a === 'saveov:copy') {
    const base = (($('#saveName') || {}).value || (s.grid && s.grid.title) || 'Схема').trim();
    const title = a === 'saveov:copy' ? base + ' (моя версия)' : (s.grid && base === s.grid.title ? base + ' (копия)' : base);
    clearTimeout(s.timer);
    if (await plCreate(title.slice(0, 255), ui.model)) $('#schemeMenu').hidden = true;
    return;
  }
  if (a === 'saveov:reload') { const id = s.grid && s.grid.id; s.conflict = null; s.grid = null; if (id) await plOpenGrid(id); $('#schemeMenu').hidden = true; return; }
  if (a.startsWith('load:')) { const id = a.slice(5); if (await plOpenGrid(id)) $('#schemeMenu').hidden = true; return; }
  if (a.startsWith('delsave:')) {
    const id = a.slice(8), g = (s.list || []).find(x => x.id === id);
    if (s.confirmDel !== id) { s.confirmDel = id; flash('Нажмите ✕ ещё раз, чтобы удалить «' + (g ? g.title : 'схему') + '». Это действие нельзя отменить.'); setTimeout(() => { if (s.confirmDel === id) s.confirmDel = ''; }, 4000); return; }
    s.confirmDel = '';
    const r = await plApi('DELETE', '/api/grids/' + encodeURIComponent(id));
    if (r.status === 204) { if (s.grid && s.grid.id === id) { s.grid = null; clearTimeout(s.timer); plNotify({ type: 'eesim:grid', id: null, title: '' }); } s.list = null; flash('Схема удалена.'); renderSchemes(true); }
    else if (r.status !== 401) flash((r.body && r.body.message) || 'Не удалось удалить схему.');
    return;
  }
  if (a === 'export') {
    const txt = JSON.stringify(ui.model); let ta = $('#schemeText');
    if (!ta) { ta = document.createElement('textarea'); ta.id = 'schemeText'; ta.rows = 3; ta.spellcheck = false; ($('#schemeMenu details.io') || $('#schemeMenu')).appendChild(ta); }
    ta.value = txt;
    try { navigator.clipboard.writeText(txt).then(() => flash('Текст схемы скопирован в буфер обмена.'), () => { ta.focus(); ta.select(); flash('Текст выделен в поле ниже. Скопируйте его вручную.'); }); } catch (e) { ta.focus(); ta.select(); }
    return;
  }
  if (a === 'import') {
    const t = (($('#schemeText') || {}).value || '').trim();
    if (!t) { flash('Вставьте текст схемы в поле.'); return; }
    try { plDetach(); loadSchemeObj(JSON.parse(t), 'импорт'); } catch (e) { flash('Текст не читается: ' + e.message); }
  }
}
/* схема из файла, текста или готовая схема — новая несохранённая схема (не перезаписывает открытую) */
function plDetach() {
  const s = plS();
  if (s.grid) { plFlush(); s.grid = null; plNotify({ type: 'eesim:grid', id: null, title: '' }); }
  s.readOnly = false; s.conflict = null;
}
document.addEventListener('change', ev => { if (ev.target && ev.target.id === 'importFile') plDetach(); }, true);
document.addEventListener('click', ev => { const b = ev.target.closest && ev.target.closest('[data-bact^="preset:"]'); if (b && ui.confirmPreset === b.dataset.bact.slice(7)) plDetach(); }, true);
