'use strict';

/* ==========================================================
   Димовая проверка UI-слоя (без браузера, через jsdom)
   Запуск:  node tests/ui_smoke.js
   Проверяет, что index.html + src/ загружаются без ошибок JS,
   старт/пауза работают, завершение интервала обновляет
   режим и статистику, настройки валидируются.
   ========================================================== */

const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

/* Перехватываем ошибки JS внутри страницы */
const virtualConsole = new VirtualConsole();
const pageErrors = [];
virtualConsole.on('jsdomError', (e) => pageErrors.push('jsdomError: ' + e.message));
virtualConsole.on('error', (...args) => pageErrors.push('console.error: ' + args.join(' ')));

const dom = new JSDOM(html, {
  url: 'http://localhost/index.html',
  runScripts: 'outside-only', // внешние <script src> не грузим — вставляем сами
  pretendToBeVisual: true,
  virtualConsole
});
const { window } = dom;

/* Хук для ускорения времени: ядро получает время через Date.now() */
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
  'src/data/storage.js',
  'src/ui/app.js'
];
const code =
  timeHook +
  '\n' +
  scriptFiles.map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n;\n');

try {
  window.eval(code);
} catch (e) {
  console.error('FATAL: ошибка загрузки скриптов:', e.message);
  process.exit(1);
}

/* ---------- Мини-фреймворк проверок ---------- */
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

const doc = window.document;
const $ = (id) => doc.getElementById(id);

console.log('\n[S1] Начальная отрисовка');
check('время 25:00', $('time').textContent === '25:00', $('time').textContent);
check('кнопка «Старт»', $('startPauseBtn').textContent === 'Старт');
check('режим «Работа»', $('modeLabel').textContent === 'Работа');
check('заголовок вкладки содержит время', doc.title.indexOf('25:00') !== -1, doc.title);
check('4 точки цикла помодор', $('dots').children.length === 4, $('dots').children.length);
check('нет точек на старте', doc.querySelectorAll('.dot.filled').length === 0);

console.log('\n[S2] Старт таймера');
$('startPauseBtn').click();
check('после клика кнопка «Пауза»', $('startPauseBtn').textContent === 'Пауза', $('startPauseBtn').textContent);

console.log('\n[S3] Завершение интервала (ускоренное время)');
window.__advance(25 * 60 * 1000 + 1500); // +25 мин и 1.5 с — перепрыгиваем конец

setTimeout(() => {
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
  check('статистика записана в localStorage',
    saved && Object.values(saved)[0] && Object.values(saved)[0].sessions === 1,
    JSON.stringify(saved));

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

  console.log('\n[S6] Ошибки исполнения');
  check('ошибок JS на странице нет', pageErrors.length === 0, pageErrors.join(' | '));

  console.log('\n========================================');
  console.log('Итог: ' + passed + ' PASS, ' + failed + ' FAIL');
  if (failed > 0) {
    console.log('Проваленные проверки:\n  - ' + failures.join('\n  - '));
    dom.window.close();
    process.exit(1);
  }
  console.log('UI-слой работает без критических ошибок.');
  dom.window.close();
}, 700);
