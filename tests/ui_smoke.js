'use strict';

/* ==========================================================
   Дымовой проверка UI-слоя (без браузера, через jsdom)
   Запуск:  node tests/ui_smoke.js
   Проверяет: загрузку страницы без ошибок JS, старт/пауза,
   завершение интервала, валидацию в настройках, а также
   экспорт/импорт данных (файловый механизм) и вывод ошибок.
   ========================================================== */

const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

const virtualConsole = new VirtualConsole();
const pageErrors = [];
virtualConsole.on('jsdomError', (e) => pageErrors.push('jsdomError: ' + e.message));
virtualConsole.on('error', (...args) => pageErrors.push('console.error: ' + args.join(' ')));

const dom = new JSDOM(html, {
  url: 'http://localhost/index.html',
  runScripts: 'outside-only',
  pretendToBeVisual: true,
  virtualConsole
});
const { window } = dom;

/* Хук для ускорения времени */
const timeHook = `
(function () {
  var origNow = Date.now.bind(Date);
  var offset = 0;
  Date.now = function () { return origNow() + offset; };
  window.__advance = function (ms) { offset += ms; };
})();
`;

const scriptFiles = [
  'src/core/validation.js',
  'src/core/stats.js',
  'src/core/pomodoroCore.js',
  'src/core/presets.js',
  'src/data/jsonStore.js',
  'src/data/timerRepository.js',
  'src/ui/app.js'
];
const code =
  timeHook + '\n' +
  scriptFiles.map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n;\n');

try {
  window.eval(code);
} catch (e) {
  console.error('FATAL: ошибка загрузки скриптов:', e.message);
  process.exit(1);
}

/* ---------- Мини-фреймворк ---------- */
let passed = 0;
let failed = 0;
const failures = [];
function check(name, cond, extra) {
  if (cond) {
    passed += 1;
    console.log('  PASS  ' + name);
  } else {
    failed += 1;
    failures.push(name);
    console.log('  FAIL  ' + name + (extra !== undefined ? ' -> ' + extra : ''));
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const doc = window.document;
const $ = (id) => doc.getElementById(id);
const toastText = () => ($('toast').hidden ? '' : $('toast').textContent);

(async function main() {
  /* init() асинхронный — ждём завершения загрузки данных */
  await sleep(150);

  console.log('\n[S1] Начальная отрисовка');
  check('время 25:00', $('time').textContent === '25:00', $('time').textContent);
  check('кнопка «Старт»', $('startPauseBtn').textContent === 'Старт');
  check('режим «Работа»', $('modeLabel').textContent === 'Работа');
  check('заголовок вкладки содержит время', doc.title.indexOf('25:00') !== -1, doc.title);
  check('4 точки цикла помодор', $('dots').children.length === 4, $('dots').children.length);
  check('кнопки экспорта/импорта на месте', !!$('exportBtn') && !!$('importBtn'));

  console.log('\n[S2] Старт таймера');
  $('startPauseBtn').click();
  check('после клика кнопка «Пауза»', $('startPauseBtn').textContent === 'Пауза', $('startPauseBtn').textContent);

  console.log('\n[S3] Завершение интервала (ускоренное время)');
  window.__advance(25 * 60 * 1000 + 1500);
  await sleep(700);

  check('после 25 мин режим «Короткий перерыв»',
    $('modeLabel').textContent === 'Короткий перерыв', $('modeLabel').textContent);
  check('на дисплее 05:00', $('time').textContent === '05:00', $('time').textContent);
  check('кнопка снова «Старт» (автостарт выкл.)',
    $('startPauseBtn').textContent === 'Старт', $('startPauseBtn').textContent);
  check('активна кнопка «Перерыв»',
    doc.querySelector('.mode-btn.active').dataset.mode === 'short');
  check('статистика: 1 сессия сегодня', $('todaySessions').textContent === '1', $('todaySessions').textContent);
  check('статистика: 25 минут сегодня', $('todayMinutes').textContent === '25', $('todayMinutes').textContent);
  check('статистика: 1 сессия всего', $('totalSessions').textContent === '1');

  let saved = null;
  try { saved = JSON.parse(window.localStorage.getItem('pomodoro:stats')); } catch (e) {}
  check('статистика записана в localStorage', saved && Object.values(saved)[0] &&
    Object.values(saved)[0].sessions === 1, JSON.stringify(saved));

  console.log('\n[S4] Переключение режима');
  doc.querySelector('[data-mode="long"]').click();
  check('режим «Длинный перерыв»', $('modeLabel').textContent === 'Длинный перерыв');
  check('длительность 15:00', $('time').textContent === '15:00', $('time').textContent);

  console.log('\n[S5] Валидация настроек в UI');
  $('setWork').value = '9999';
  $('setWork').dispatchEvent(new window.Event('change', { bubbles: true }));
  check('поле «Работа» ограничено 180', $('setWork').value === '180', $('setWork').value);
  $('setShort').value = '-7';
  $('setShort').dispatchEvent(new window.Event('change', { bubbles: true }));
  check('поле «Перерыв» ограничено 1', $('setShort').value === '1', $('setShort').value);

  console.log('\n[S6] Экспорт: обработка ошибки среды');
  $('exportBtn').click();
  await sleep(100);
  check('в jsdom нет URL.createObjectURL -> показана ошибка',
    toastText().indexOf('Ошибка данных') !== -1, toastText());
  check('текст ошибки экспорта понятен',
    toastText().indexOf('Экспорт') !== -1, toastText());

  console.log('\n[S7] Импорт: неверный формат файла');
  const badFile = new window.File(['{oops, json'], 'bad.json', { type: 'application/json' });
  Object.defineProperty($('importFile'), 'files', { value: [badFile], configurable: true });
  $('importFile').dispatchEvent(new window.Event('change', { bubbles: true }));
  await sleep(150);
  check('битый JSON -> сообщение об ошибке формата',
    toastText().indexOf('не является корректным JSON') !== -1, toastText());

  console.log('\n[S8] Импорт: корректная резервная копия');
  const backup = {
    type: 'pomodoro-backup',
    version: 1,
    settings: { work: 40, short: 9, long: 12, pomodorosBeforeLong: 3 },
    stats: { '2026-01-01': { sessions: 5, focusMinutes: 125 } }
  };
  const goodFile = new window.File([JSON.stringify(backup)], 'backup.json', { type: 'application/json' });
  Object.defineProperty($('importFile'), 'files', { value: [goodFile], configurable: true });
  $('importFile').dispatchEvent(new window.Event('change', { bubbles: true }));
  await sleep(200);
  check('успех: сообщение об импорте', toastText().indexOf('импортированы') !== -1, toastText());
  check('настройки применены (40 мин)', $('setWork').value === '40', $('setWork').value);
  check('число помодор применено (3)', $('setCycles').value === '3', $('setCycles').value);
  check('точек цикла стало 3', $('dots').children.length === 3, $('dots').children.length);
  check('статистика из файла: 5 сессий всего', $('totalSessions').textContent === '5', $('totalSessions').textContent);

  console.log('\n[S9] Навигация между экранами (день 6)');
  doc.querySelector('[data-screen="presets"]').click();
  check('экран «Режимы» открыт', !$('screen-presets').hidden && $('screen-timer').hidden);
  check('вкладка «Режимы» активна', doc.querySelector('.tab.active').dataset.screen === 'presets');
  check('пустое состояние показано', !$('presetsEmpty').hidden);
  check('список пресетов пуст', $('presetsList').children.length === 0);
  doc.querySelector('[data-screen="settings"]').click();
  check('экран «Настройки» открыт', !$('screen-settings').hidden && $('screen-presets').hidden);
  doc.querySelector('[data-screen="presets"]').click();

  console.log('\n[S10] Форма пресета: валидация ввода');
  $('addPresetBtn').click();
  check('форма открыта', !$('presetModal').hidden);
  check('заголовок «Новый режим»', $('presetModalTitle').textContent === 'Новый режим', $('presetModalTitle').textContent);

  // BUG-002: горячие клавиши таймера должны быть заблокированы при открытой форме
  doc.body.dispatchEvent(new window.KeyboardEvent('keydown',
    { code: 'Space', key: ' ', bubbles: true, cancelable: true }));
  check('Space при открытой форме не запускает таймер (фикс BUG-002)',
    $('startPauseBtn').textContent === 'Старт', $('startPauseBtn').textContent);

  $('pName').value = '';
  $('pWork').value = '9999';
  $('pShort').value = '';
  $('pLong').value = '0';
  $('pCycles').value = '';
  $('presetForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  check('пустое название -> ошибка', $('errName').textContent.indexOf('название') !== -1, $('errName').textContent);
  check('work 9999 -> ошибка диапазона', $('errWork').textContent.indexOf('180') !== -1, $('errWork').textContent);
  check('пустой короткий перерыв -> ошибка', $('errShort').textContent.length > 0, $('errShort').textContent);
  check('long 0 -> ошибка диапазона', $('errLong').textContent.indexOf('60') !== -1, $('errLong').textContent);
  check('пустые помодоры -> ошибка', $('errCycles').textContent.length > 0, $('errCycles').textContent);
  check('форма не закрылась при ошибках', !$('presetModal').hidden);

  console.log('\n[S11] Создание пресета');
  $('pName').value = 'Спринт';
  $('pWork').value = '15';
  $('pShort').value = '3';
  $('pLong').value = '10';
  $('pCycles').value = '3';
  $('presetForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await sleep(60);
  check('форма закрылась', $('presetModal').hidden);
  check('карточка в списке', $('presetsList').children.length === 1, $('presetsList').children.length);
  check('имя пресета отображено', $('presetsList').textContent.indexOf('Спринт') !== -1);
  check('интервалы отображены (15 / 3 / 10)', $('presetsList').textContent.indexOf('15 / 3 / 10') !== -1,
    $('presetsList').textContent);
  check('пустое состояние скрыто', $('presetsEmpty').hidden);
  check('сообщение о создании', toastText().indexOf('создан') !== -1, toastText());

  console.log('\n[S12] Применение пресета (связка UI с логикой)');
  $('presetsList').querySelector('.apply').click();
  check('экран вернулся на «Таймер»', !$('screen-timer').hidden && $('screen-presets').hidden);
  check('настройка «Работа» = 15', $('setWork').value === '15', $('setWork').value);
  check('настройка «Перерыв» = 3', $('setShort').value === '3', $('setShort').value);
  check('помодоров 3 -> 3 точки', $('dots').children.length === 3, $('dots').children.length);
  doc.querySelector('[data-mode="work"]').click();
  check('таймер сброшен под новый режим (15:00)', $('time').textContent === '15:00', $('time').textContent);
  check('сообщение о применении', toastText().indexOf('применён') !== -1, toastText());

  console.log('\n[S13] Редактирование пресета');
  doc.querySelector('[data-screen="presets"]').click();
  $('presetsList').querySelectorAll('button')[1].click(); // ✏️
  check('форма открыта для редактирования', !$('presetModal').hidden);
  check('заголовок «Редактирование режима»',
    $('presetModalTitle').textContent === 'Редактирование режима', $('presetModalTitle').textContent);
  check('значения подставлены', $('pName').value === 'Спринт' && $('pWork').value === '15',
    $('pName').value + '/' + $('pWork').value);
  $('pName').value = 'Спринт вечерний';
  $('presetForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await sleep(60);
  check('имя обновлено, карточек по-прежнему 1',
    $('presetsList').children.length === 1 &&
    $('presetsList').textContent.indexOf('Спринт вечерний') !== -1);

  console.log('\n[S14] Удаление пресета');
  window.confirm = () => true; // в jsdom confirm не реализован — подменяем
  $('presetsList').querySelector('.danger').click();
  await sleep(60);
  check('список пуст после удаления', $('presetsList').children.length === 0);
  check('пустое состояние снова видно', !$('presetsEmpty').hidden);
  check('сообщение об удалении', toastText().indexOf('удалён') !== -1, toastText());

  console.log('\n[S14b] Импорт копии с пресетами (фикс BUG-001)');
  const backupWithPresets = {
    type: 'pomodoro-backup',
    version: 1,
    settings: { work: 30, short: 6, long: 18, pomodorosBeforeLong: 3 },
    stats: {},
    presets: [{ id: 'imp1', name: 'Импортированный', work: 30, short: 6, long: 18, cycles: 3 }]
  };
  const backupFile = new window.File([JSON.stringify(backupWithPresets)], 'backup.json',
    { type: 'application/json' });
  Object.defineProperty($('importFile'), 'files', { value: [backupFile], configurable: true });
  $('importFile').dispatchEvent(new window.Event('change', { bubbles: true }));
  await sleep(250);
  check('пресеты из копии восстановлены',
    $('presetsList').children.length === 1 &&
    $('presetsList').textContent.indexOf('Импортированный') !== -1,
    $('presetsList').textContent);
  check('пустое состояние скрыто', $('presetsEmpty').hidden);
  check('настройки из копии применены (30 мин)', $('setWork').value === '30', $('setWork').value);
  check('сообщение об импорте', toastText().indexOf('импортированы') !== -1, toastText());

  console.log('\n[S15] Ошибки исполнения');
  check('ошибок JS на странице нет', pageErrors.length === 0, pageErrors.join(' | '));

  console.log('\n========================================');
  console.log('Итог: ' + passed + ' PASS, ' + failed + ' FAIL');
  if (failed > 0) {
    console.log('Проваленные проверки:\n  - ' + failures.join('\n  - '));
    dom.window.close();
    process.exit(1);
  }
  console.log('UI-слой и слой данных работают без критических ошибок.');
  dom.window.close();
})().catch((e) => {
  console.error('FATAL:', e);
  dom.window.close();
  process.exit(1);
});
