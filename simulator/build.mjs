/* Сборка тренажёра для платформы.
   Источник — те же файлы, что у одностраничной версии; вместо облака артефакта — bridge.js (API платформы).
   Результат: index.html без встроенных скриптов (строгая CSP), sim.<hash>.js, sim.<hash>.css, локальные шрифты. */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(process.argv[2] || path.join(here, 'dist'));
const src = (f) => readFileSync(path.join(here, 'src', f), 'utf8');
const ORDER = ['engine.js', 'geo.js', 'geow.js', 'photos.js', 'illus.js', 'photofx.js', 'assistant.js', 'sld.js', 'lod.js', 'sound.js', 'voice.js', 'ui.js', 'layout.js'];

const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);

/* ---- разбор head.html: стили и разметка ---- */
const head = src('head.html');
const sm = head.match(/<style>([\s\S]*?)<\/style>/);
if (!sm) throw new Error('head.html: нет блока <style>');
const markup = head.slice(head.indexOf('</style>') + '</style>'.length).trim();
if (/<script/i.test(markup)) throw new Error('head.html: встроенные скрипты запрещены CSP');
if (/\son[a-z]+=/i.test(markup)) throw new Error('head.html: обработчики событий в атрибутах запрещены CSP');
const title = (head.match(/<title>([^<]*)<\/title>/) || [null, 'Диспетчер ЕЭС'])[1];

/* ---- шрифты (локально, без Google Fonts) ---- */
rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(out, 'fonts'), { recursive: true });
const fontCss = [];
const FONTS = [
  ['ibm-plex-mono', [400, 500, 600]],
  ['ibm-plex-sans-condensed', [400, 500, 600, 700]],
];
for (const [pkg, weights] of FONTS) {
  const dir = path.join(here, 'node_modules', '@fontsource', pkg);
  if (!existsSync(dir)) throw new Error('нет пакета @fontsource/' + pkg + ' — выполните npm ci в simulator/');
  for (const w of weights) {
    const css = readFileSync(path.join(dir, `${w}.css`), 'utf8');
    for (const block of css.split('/* ').slice(1)) {
      const name = block.slice(0, block.indexOf(' */'));
      if (!/-(cyrillic|cyrillic-ext|latin|latin-ext)-\d+-normal$/.test(name)) continue;
      const file = `${name}.woff2`;
      copyFileSync(path.join(dir, 'files', file), path.join(out, 'fonts', file));
      const face = block.slice(block.indexOf('@font-face')).replace(/src:[^;]+;/, `src: url(fonts/${file}) format('woff2');`);
      fontCss.push(face.trim());
    }
  }
}

/* ---- стили и скрипты ---- */
const css = fontCss.join('\n') + '\n' + sm[1];
const version = process.env.SIM_VERSION || 'платформа · ' + new Date().toISOString().slice(0, 10);
let js = ORDER.map((f) => `/* ---- ${f} ---- */\n` + src(f)).join('\n;\n') + '\n;\n/* ---- bridge.js ---- */\n' + readFileSync(path.join(here, 'bridge.js'), 'utf8');
const htmlBody = markup.replace('__BUILD__', version.replace(/[<>&"]/g, ''));
const cssName = `sim.${hash(css)}.css`;
const jsName = `sim.${hash(js)}.js`;
writeFileSync(path.join(out, cssName), css);
writeFileSync(path.join(out, jsName), js);

const html = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="referrer" content="no-referrer">
<title>${title}</title>
<link rel="stylesheet" href="${cssName}">
</head>
<body>
${htmlBody}
<script src="${jsName}" defer></script>
</body>
</html>
`;
writeFileSync(path.join(out, 'index.html'), html);
const files = readdirSync(out);
process.stdout.write(`тренажёр собран: ${out} (${files.length} файлов, js ${(js.length / 1048576).toFixed(1)} МБ)\n`);
