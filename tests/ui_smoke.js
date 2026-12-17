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

  console.log('\n[S9] Ошибки исполнения');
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
