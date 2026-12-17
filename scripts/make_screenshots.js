'use strict';

/* ==========================================================
   Генерация скриншотов экранов прототипа (день 6)
   Запуск: сервер http://localhost:8000 + node scripts/make_screenshots.js
   Требует playwright (devDependencies) и Chromium.
   ========================================================== */

const path = require('path');
const { chromium } = require('playwright');

const BASE = process.env.APP_URL || 'http://localhost:8000/';
const OUT = path.join(__dirname, '..', 'docs', 'day6', 'screens');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1000, height: 1000 } });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);

  // 1. Главный экран — таймер
  await page.screenshot({ path: path.join(OUT, '01_timer.png'), fullPage: true });
  console.log('01_timer.png');

  // 2. Экран «Режимы» — пустое состояние
  await page.click('[data-screen="presets"]');
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(OUT, '02_presets_empty.png'), fullPage: true });
  console.log('02_presets_empty.png');

  // 3. Форма добавления (заполненная)
  await page.click('#addPresetBtn');
  await page.fill('#pName', 'Спринт');
  await page.fill('#pWork', '15');
  await page.fill('#pShort', '3');
  await page.fill('#pLong', '10');
  await page.fill('#pCycles', '3');
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(OUT, '03_preset_form.png') });
  console.log('03_preset_form.png');

  // 4. Список после создания двух пресетов
  await page.click('#presetForm button[type="submit"]');
  await page.waitForTimeout(300);
  await page.click('#addPresetBtn');
  await page.fill('#pName', 'Классика');
  await page.fill('#pWork', '25');
  await page.fill('#pShort', '5');
  await page.fill('#pLong', '15');
  await page.fill('#pCycles', '4');
  await page.click('#presetForm button[type="submit"]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, '04_presets_list.png'), fullPage: true });
  console.log('04_presets_list.png');

  // 5. Экран «Настройки»
  await page.click('[data-screen="settings"]');
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(OUT, '05_settings.png'), fullPage: true });
  console.log('05_settings.png');

  await browser.close();
  console.log('Готово: скриншоты в docs/day6/screens/');
})().catch((e) => {
  console.error('ОШИБКА:', e.message);
  process.exit(1);
});
