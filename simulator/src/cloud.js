/* =====================================================================
   ОБЛАКО: схемы и текущая схема пользователя на всех его устройствах.
   Хранение — личная часть базы артефакта data/users/<id>/ (видит только сам пользователь).
   Без входа в claude.ai работает только память браузера.
   ===================================================================== */
'use strict';
const CLOUD = { db: null, uid: null, ready: false, saves: {}, cur: null, curApplied: false, lastCurJson: '', timer: null, dev: Math.random().toString(36).slice(2, 10) };
const cloudId = n => { let h = 2166136261; for (const ch of n) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return 's' + (h >>> 0).toString(36); };
async function initCloud() {
  try {
    if (!window.claude || !window.claude.use) return;
    const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
    if (!db || !user) return;
    const uid = await user.id(); if (!uid) return;
    CLOUD.db = db; CLOUD.uid = uid;
    const col = db.collection('data/users/' + uid);
    const to = setTimeout(() => { if (!CLOUD.ready) flash('Облачные схемы пока недоступны. Работает память этого устройства.'); }, 10000);
    col.onSnapshot(snap => {
      const sv = {};
      for (const d of snap.docs) {
        const x = d.data() || {};
        if (d.id === 'cur') CLOUD.cur = x;
        else if (x.name && x.json) sv[x.name] = { t: x.t || 0, json: x.json };
      }
      CLOUD.saves = sv;
      if (!snap.metadata || !snap.metadata.fromCache) { clearTimeout(to); if (!CLOUD.ready) { CLOUD.ready = true; onCloudReady(); } }
      renderSchemes(); syncCloudBadge();
    }, e => { clearTimeout(to); console.warn('Облако:', e); syncCloudBadge(); });
  } catch (e) { console.warn('Облако:', e); }
}
function onCloudReady() {
  // текущая схема: если в облаке новее, чем на этом устройстве, — открыть её
  const c = CLOUD.cur, lt = +(localStorage.getItem(STORE_KEY + '.t') || 0);
  if (c && c.json && (c.t || 0) > lt && c.json !== JSON.stringify(ui.model)) {
    try { const m = JSON.parse(c.json); if (loadSchemeObj(m, c.name || '')) { localStorage.setItem(STORE_KEY + '.t', String(c.t)); flash('Открыта последняя схема с другого устройства' + (c.name ? ': «' + c.name + '»' : '') + '.'); } } catch (e) { }
  } else if (!c || lt > (c.t || 0)) cloudPushCur(true);
  // локальные сохранения, которых нет в облаке, — выгрузить
  const loc = readLocalSaves();
  for (const n of Object.keys(loc)) if (n !== BACKUP_NAME && (!CLOUD.saves[n] || (CLOUD.saves[n].t || 0) < loc[n].t)) cloudPutSave(n, loc[n].t, JSON.stringify(loc[n].model));
  CLOUD.curApplied = true;
}
async function cloudPutSave(name, t, json) {
  if (!CLOUD.db) return false;
  if (json.length > 250000) { flash('Схема слишком большая для облака — сохранена только на этом устройстве.'); return false; }
  try { await CLOUD.db.collection('data/users/' + CLOUD.uid).doc(cloudId(name)).set({ name, t, json }); return true; } catch (e) { console.warn(e); return false; }
}
async function cloudDelSave(name) { if (!CLOUD.db) return; try { await CLOUD.db.collection('data/users/' + CLOUD.uid).doc(cloudId(name)).delete(); } catch (e) { console.warn(e); } }
function cloudPushCur(now) { // текущая схема — не чаще раза в 4 с и только при изменении
  if (!CLOUD.db) return;
  clearTimeout(CLOUD.timer);
  CLOUD.timer = setTimeout(async () => {
    const json = JSON.stringify(ui.model); if (json === CLOUD.lastCurJson || json.length > 250000) return;
    const t = +(localStorage.getItem(STORE_KEY + '.t') || Date.now());
    try { await CLOUD.db.collection('data/users/' + CLOUD.uid).doc('cur').set({ t, json, name: ui.saveName || '', dev: CLOUD.dev }); CLOUD.lastCurJson = json; } catch (e) { console.warn(e); }
  }, now ? 50 : 4000);
}
function syncCloudBadge() { const b = document.getElementById('cloudSt'); if (!b) return; b.textContent = CLOUD.ready ? '☁ схемы синхронизируются между устройствами' : CLOUD.db ? '☁ подключение…' : 'схемы хранятся только на этом устройстве'; b.className = 'cloudst ' + (CLOUD.ready ? 'on' : ''); }
