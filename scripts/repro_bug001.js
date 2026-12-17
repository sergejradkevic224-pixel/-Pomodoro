'use strict';

/* ==========================================================
   Проверка исправления BUG-001 (день 7)
   Сценарий: создать пресет -> экспортировать копию ->
   очистить localStorage -> импортировать копию ->
   пресеты должны ВОССТАНОВИТЬСЯ.

   Скриншоты:
     bug001_before.png        — пресет перед экспортом
     bug001_fixed_after.png   — после импорта пресеты на месте
   (до фикса: bug001_broken_after.png — пустой список)
   Запуск: node scripts/repro_bug001.js  (сервер на :8000)
   ========================================================== */

const { chromium } = require('playwright');
const fs = require('fs');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto('http://localhost:8000/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);

  // 1. Создаём пресет
  await page.click('[data-screen="presets"]');
  await page.click('#addPresetBtn');
  await page.fill('#pName', 'Вечерний режим');
  await page.fill('#pWork', '40');
  await page.fill('#pShort', '8');
  await page.fill('#pLong', '20');
  await page.fill('#pCycles', '3');
  await page.click('#presetForm button[type="submit"]');
  await page.waitForSelector('.preset-card');
  await page.screenshot({ path: 'docs/day7/screens/bug001_before.png' });
  console.log('1. Пресет создан, скриншот bug001_before.png');

  // 2. Экспорт: меняем настройку, чтобы сохранить settings, затем выгружаем копию
  await page.click('[data-screen="settings"]');
  await page.click('#setAutoStart'); // change -> saveSettings()
  await page.waitForTimeout(300);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#exportBtn')
  ]);
  const savePath = '/tmp/pomodoro-backup-fixed.json';
  await download.saveAs(savePath);
  const backup = JSON.parse(fs.readFileSync(savePath, 'utf8'));
  console.log('2. Копия сохранена. Ключи:', JSON.stringify(Object.keys(backup)));
  console.log('   presets в копии:',
    Array.isArray(backup.presets) && backup.presets.length ? 'ЕСТЬ (' + backup.presets.length + ')' : 'ОТСУТСТВУЕТ');
  if (!Array.isArray(backup.presets) || backup.presets.length !== 1) {
    console.log('>>> ФИКС НЕ РАБОТАЕТ: пресетов в копии нет');
    await browser.close();
    process.exit(1);
  }

  // 3. Полная очистка данных (как «новое устройство»)
  await page.evaluate(() => localStorage.clear());
  console.log('3. localStorage очищен');

  // 4. Импорт копии — пресеты должны восстановиться
  await page.click('[data-screen="settings"]');
  await page.setInputFiles('#importFile', savePath);
  await page.waitForTimeout(600);
  const cards = await page.$$eval('.preset-card', (els) => els.map((e) => e.textContent.trim()));
  const emptyHidden = await page.$eval('#presetsEmpty', (el) => el.hidden);
  await page.click('[data-screen="presets"]');
  await page.screenshot({ path: 'docs/day7/screens/bug001_fixed_after.png' });
  console.log('4. После импорта: карточек =', cards.length,
    '| пустое состояние скрыто =', emptyHidden);

  await browser.close();
  if (cards.length === 1 && emptyHidden && cards[0].includes('Вечерний режим')) {
    console.log('>>> ФИКС ПОДТВЕРЖДЁН: пресеты восстановлены из копии');
    process.exit(0);
  }
  console.log('>>> ФИКС НЕ РАБОТАЕТ: пресеты не восстановлены');
  process.exit(1);
})().catch((e) => {
  console.error('ОШИБКА:', e.message);
  process.exit(1);
});
