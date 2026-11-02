/* Сборка одностраничной версии тренажёра (артефакт Claude): один HTML со всеми скриптами.
   Источник — тот же simulator/src, что и для платформы. Облако схем — cloud.js (возможности артефакта).
   Запуск: node build-artifact.mjs [путь-к-результату]   (по умолчанию dist/dispatcher.html)
   Номер версии — из файла VERSION. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(process.argv[2] || path.join(here, 'dist', 'dispatcher.html'));
const src = (f) => readFileSync(path.join(here, 'src', f), 'utf8');
const ORDER = ['engine.js', 'geo.js', 'geow.js', 'photos.js', 'illus.js', 'photofx.js', 'assistant.js', 'sld.js', 'lod.js', 'sound.js', 'voice.js', 'cloud.js', 'ui.js', 'layout.js'];

const ver = readFileSync(path.join(here, 'VERSION'), 'utf8').trim();
const stamp = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Aqtau', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date()).replace(',', '');
const html = src('head.html') + '<script>' + ORDER.map(src).join('\n') + '</script>';
if (!html.includes('__BUILD__')) throw new Error('head.html: нет метки __BUILD__');
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, html.replace('__BUILD__', `${ver} · ${stamp}`));
console.log(`артефакт собран: ${out} (${ver}, ${(html.length / 1e6).toFixed(1)} МБ)`);
