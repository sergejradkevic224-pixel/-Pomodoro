'use strict';

/* ==========================================================
   Ручная проверка ядра таймера (консольный запуск)
   Запуск:  node tests/core_check.js
   Скрипт загружает модули src/core и src/data как обычные
   скрипты (без DOM) и прогоняет ключевые сценарии ядра.
   ========================================================== */

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const files = [
  'src/core/validation.js',
  'src/core/stats.js',
  'src/core/pomodoroCore.js',
  'src/data/storage.js'
];

/* Загрузка модулей: склейка источников + возврат публичных имён */
const source = files
  .map((f) => fs.readFileSync(path.join(root, f), 'utf8'))
  .join('\n');
const api = new Function(
  source +
    '\nreturn { validateSettings, StatsTracker, PomodoroCore, PersistentStorage, MODES, DEFAULTS };'
)();
const { validateSettings, StatsTracker, PomodoroCore, PersistentStorage } = api;

/* Мини-фреймворк проверок */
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
function eq(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/* ---------- [1] Валидация настроек ---------- */
console.log('\n[1] Валидация настроек');
const d = validateSettings({});
check('пустой объект -> значения по умолчанию (25/5/15/4)',
  d.work === 25 && d.short === 5 && d.long === 15 && d.pomodorosBeforeLong === 4);
check('флаги по умолчанию (автостарт выкл., звук и уведомления вкл.)',
  d.autoStart === false && d.sound === true && d.notifications === true);

const c = validateSettings({ work: 9999, short: -3, long: 'abc', pomodorosBeforeLong: 'x' });
check('work 9999 -> 180 (верхний предел)', c.work === 180, c.work);
check('short -3 -> 1 (нижний предел)', c.short === 1, c.short);
check('long "abc" -> 15 (fallback)', c.long === 15, c.long);
check('pomodorosBeforeLong "x" -> 4 (fallback)', c.pomodorosBeforeLong === 4, c.pomodorosBeforeLong);
check('строка-число "45" -> 45', validateSettings({ work: '45' }).work === 45);
check('мусор вместо объекта -> дефолты',
  eq(validateSettings('мусор'), validateSettings({})));

/* ---------- [2] Ядро: запуск, пауза, завершение интервала ---------- */
console.log('\n[2] Ядро: запуск, пауза, завершение интервала');
const core = new PomodoroCore({ work: 1, short: 1, long: 2, pomodorosBeforeLong: 4 });
check('интервал 1 мин = 60000 мс', core.remaining === 60000);
check('start(0) -> true, таймер запущен', core.start(0) === true && core.running);

let ev = core.tick(30000);
check('через 30 c: статус running, остаток 30000 мс',
  ev.status === 'running' && ev.remaining === 30000, JSON.stringify(ev));

ev = core.tick(61000);
check('после конца интервала: статус done', ev.status === 'done');
check('событие: завершён режим work',
  ev.completedInterval.finishedMode === 'work');
check('следующий режим: short', ev.completedInterval.nextMode === 'short');
check('сессия засчитана: 1 мин фокуса',
  ev.completedInterval.sessionAdded === true && ev.completedInterval.focusMinutes === 1);
check('после завершения running = false', core.running === false);
check('остаток = длительность нового режима (60000 мс)', core.remaining === 60000);

/* ---------- [3] Пауза, сброс, переключение режима ---------- */
console.log('\n[3] Пауза, сброс, переключение режима');
const c2 = new PomodoroCore({ work: 25 });
c2.start(1000);
c2.pause(61000);
check('после паузы остаток 24 мин', c2.remaining === 24 * 60000, c2.remaining);
check('pause на остановленном таймере -> false', c2.pause(200000) === false);
c2.reset();
check('сброс -> снова 25:00', c2.remaining === 25 * 60000);
c2.completed = 3;
c2.reset();
check('сброс сохраняет счётчик цикла (3)', c2.completed === 3);
c2.switchMode('long');
check('switchMode("long") -> 15 мин', c2.mode === 'long' && c2.remaining === 15 * 60000);
let threw = false;
try { c2.switchMode('nope'); } catch (e) { threw = true; }
check('неизвестный режим -> исключение', threw);
check('start при остатке 0 -> false', (c2.remaining = 0, c2.start(0)) === false);

/* ---------- [4] Полный цикл: 4 помодора -> длинный перерыв ---------- */
console.log('\n[4] Полный цикл: 4 помодора -> длинный перерыв');
const c3 = new PomodoroCore({ work: 1, short: 1, long: 2, pomodorosBeforeLong: 4 });
let now = 0;
const nextModes = [];
// Полный цикл: 4 раза «работа -> перерыв» (после 4-й работы — длинный перерыв)
for (let i = 0; i < 4; i++) {
  c3.start(now);
  now += c3.durationMs('work') + 1;
  const eWork = c3.tick(now);
  nextModes.push(eWork.completedInterval.nextMode);
  if (i < 3) {
    c3.start(now);
    now += c3.durationMs('short') + 1;
    c3.tick(now); // короткий перерыв -> снова работа
  }
}
check('после 1-3 помодор -> short', nextModes[0] === 'short' && nextModes[1] === 'short' && nextModes[2] === 'short', JSON.stringify(nextModes));
check('после 4-го помодора -> long', nextModes[3] === 'long', nextModes[3]);
check('во время длинного перерыва completed = 4', c3.completed === 4, c3.completed);
c3.start(now);
now += c3.durationMs('long') + 1;
const e2 = c3.tick(now);
check('после длинного перерыва -> work', e2.completedInterval.nextMode === 'work');
check('счётчик цикла обнулён', c3.completed === 0, c3.completed);

/* ---------- [5] Статистика ---------- */
console.log('\n[5] Статистика сессий');
const st = new StatsTracker({});
st.addSession(25, '2026-12-17');
st.addSession(25, '2026-12-17');
st.addSession(15, '2026-12-16');
check('день: 2 сессии / 50 мин', eq(st.getDay('2026-12-17'), { sessions: 2, focusMinutes: 50 }), JSON.stringify(st.getDay('2026-12-17')));
check('всего: 3 сессии / 65 мин', eq(st.getTotals(), { sessions: 3, focusMinutes: 65 }));
check('неизвестный день -> нули', eq(st.getDay('2030-01-01'), { sessions: 0, focusMinutes: 0 }));
const key = StatsTracker.todayKey();
check('todayKey формата ГГГГ-ММ-ДД', /^\d{4}-\d{2}-\d{2}$/.test(key), key);
st.clear();
check('clear() -> пустая статистика', Object.keys(st.toJSON()).length === 0);

/* ---------- [6] Хранилище (в Node нет localStorage -> память) ---------- */
console.log('\n[6] Хранилище данных (запасной вариант в памяти)');
const store = new PersistentStorage('test');
check('get неизвестного ключа -> fallback', store.get('nothing', 'def') === 'def');
store.set('k', { a: 1 });
check('set/get: объект', eq(store.get('k'), { a: 1 }));
store.set('k2', [1, 2, 3]);
check('set/get: массив', eq(store.get('k2'), [1, 2, 3]));

/* ---------- [7] Интеграция: ядро + статистика + хранилище ---------- */
console.log('\n[7] Интеграция (как в приложении): ядро + статистика + хранилище');
const storage = new PersistentStorage('pomodoro');
const settings = validateSettings(storage.get('settings', { work: 1 }));
const stats = new StatsTracker(storage.get('stats', {}));
const coreInt = new PomodoroCore(settings);
coreInt.start(0);
const evInt = coreInt.tick(coreInt.durationMs('work') + 1);
if (evInt.completedInterval.sessionAdded) {
  stats.addSession(evInt.completedInterval.focusMinutes);
}
storage.set('stats', stats.toJSON());
const restored = new StatsTracker(storage.get('stats', {}));
check('сессия сохранена и восстановлена из хранилища',
  restored.getDay().sessions === 1 && restored.getDay().focusMinutes === 1,
  JSON.stringify(restored.getDay()));

/* ---------- Итог ---------- */
console.log('\n========================================');
console.log('Итог: ' + passed + ' PASS, ' + failed + ' FAIL');
if (failed > 0) {
  console.log('Проваленные проверки:\n  - ' + failures.join('\n  - '));
  process.exit(1);
}
console.log('Все проверки ядра пройдены.');
