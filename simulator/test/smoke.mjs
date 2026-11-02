/* Быстрая проверка собранного артефакта: страница открывается без ошибок, модель считает режим.
   Запуск: node test/smoke.mjs [путь-к-html]   (нужен Playwright с Chromium) */
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(process.argv[2] || path.join(here, '..', 'dist', 'dispatcher.html'));
const browser = await chromium.launch();
let fail = 0;
for (const vp of [{ width: 1600, height: 1000 }, { width: 1180, height: 820 }, { width: 390, height: 844 }]) {
  const page = await browser.newPage({ viewport: vp, hasTouch: vp.width < 1300 });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(pathToFileURL(file).href);
  await page.waitForTimeout(2000);
  const r = await page.evaluate(() => {
    for (let k = 0; k < 20; k++) sim.step(0.5);
    const S = sim.summary();
    return { layout: document.documentElement.dataset.layout, f: S.f, Pg: S.Pg, Pl: S.Pl };
  });
  const ok = !errs.length && Math.abs(r.f - 50) < 0.3 && r.Pg > 0;
  if (!ok) fail++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${vp.width}×${vp.height} ${r.layout} f=${r.f.toFixed(3)} Pг=${r.Pg.toFixed(0)} Pп=${r.Pl.toFixed(0)} ${errs.join(' | ')}`);
  await page.close();
}
await browser.close();
process.exit(fail ? 1 : 0);
