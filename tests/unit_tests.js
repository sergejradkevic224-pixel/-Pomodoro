'use strict';

/* ==========================================================
   Unit-тесты ключевых функций (день 7)
   Запуск:  node tests/unit_tests.js
   Независимые и быстрые: каждый тест не опирается на
   результаты предыдущих, сеть и DOM не используются.

   Ключевые функции (5):
   1. validateSettings   — валидация настроек таймера
   2. validatePreset     — валидация пресета с ошибками по полям
   3. PomodoroCore.tick  — машина состояний таймера
   4. StatsTracker.addSession/getTotals — статистика
   5. JsonStore.save/load — хранилище данных
   ========================================================== */

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const files = [
  'src/core/validation.js',
  'src/core/stats.js',
  'src/core/pomodoroCore.js',
  'src/core/presets.js',
  'src/data/jsonStore.js'
];
const source = files.map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
const api = new Function(
  source +
    '\nreturn { validateSettings, StatsTracker, PomodoroCore, ' +
    'validatePreset, createPreset, presetToSettings, ' +
    'JsonStore, DataError, DataErrorCodes, MemoryDriver };'
)();
const {
  validateSettings, StatsTracker, PomodoroCore,
  validatePreset, createPreset, presetToSettings,
  JsonStore, DataError, DataErrorCodes, MemoryDriver
} = api;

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

/* ---------- 1. validateSettings ---------- */
console.log('\n[У1] validateSettings — валидация настроек');
{
  const def = validateSettings({});
  check('дефолты: 25/5/15/4', def.work === 25 && def.short === 5 && def.long === 15 && def.pomodorosBeforeLong === 4);
  check('дефолты флагов: false/true/true', def.autoStart === false && def.sound === true && def.notifications === true);
  const lim = validateSettings({ work: 0, short: 100000, long: -5, pomodorosBeforeLong: '99' });
  check('граничные значения зажимаются в диапазон',
    lim.work === 1 && lim.short === 60 && lim.long === 1 && lim.pomodorosBeforeLong === 10,
    JSON.stringify(lim));
  check('строки-числа приводятся', validateSettings({ work: '40' }).work === 40);
  check('мусор -> дефолты', validateSettings(null).work === 25 && validateSettings(42).sound === true);
}

/* ---------- 2. validatePreset ---------- */
console.log('\n[У2] validatePreset — валидация пресета');
{
  const ok = validatePreset({ name: 'Фокус', work: '45', short: '8', long: '20', cycles: '3' });
  check('валидный пресет: valid=true, errors пустой', ok.valid === true && Object.keys(ok.errors).length === 0);
  check('значения приведены к числам', ok.value.work === 45 && ok.value.cycles === 3);
  check('имя обрезано (trim)', validatePreset({ name: '  Х  ' }).value.name === 'Х');

  const bad = validatePreset({ name: '', work: 'abc', short: 0, long: 500, cycles: '' });
  check('ошибки есть у всех 5 полей', Object.keys(bad.errors).length === 5, JSON.stringify(bad.errors));
  check('пустое имя -> сообщение', /название/i.test(bad.errors.name || ''));
  check('не-число -> сообщение', /Укажите число/.test(bad.errors.work || ''));
  check('вне диапазона -> сообщение', /Допустимо/.test(bad.errors.long || ''));
  check('valid=false', bad.valid === false);

  let threw = false;
  try { createPreset({ name: '', work: 1, short: 1, long: 1, cycles: 1 }); } catch (e) { threw = true; }
  check('createPreset отклоняет невалидные данные', threw);
  const created = createPreset({ name: 'A', work: 25, short: 5, long: 15, cycles: 4 });
  check('createPreset: есть id и значения', typeof created.id === 'string' && created.work === 25);
  check('presetToSettings: ключи ядра', presetToSettings(created).pomodorosBeforeLong === 4);
}

/* ---------- 3. PomodoroCore.tick ---------- */
console.log('\n[У3] PomodoroCore.tick — машина состояний');
{
  const core = new PomodoroCore({ work: 1, short: 1, long: 1, pomodorosBeforeLong: 2 });
  check('конструктор: остаток = длительность', core.remaining === 60000 && core.mode === 'work');
  check('tick без запуска -> idle', core.tick(0).status === 'idle');
  core.start(1000);
  const mid = core.tick(31000);
  check('tick в процессе -> running, остаток 30000', mid.status === 'running' && mid.remaining === 30000);
  const done = core.tick(61001);
  check('tick по истечении -> done + событие', done.status === 'done' && done.completedInterval.finishedMode === 'work');
  check('переход work -> short', done.completedInterval.nextMode === 'short');
  check('сессия засчитана', done.completedInterval.sessionAdded === true);
  // полный цикл: 1-я работа -> короткий перерыв -> 2-я работа -> длинный перерыв
  core.start(100000);
  const b1 = core.tick(160001);
  check('после короткого перерыва -> work', b1.completedInterval.nextMode === 'work', b1.completedInterval.nextMode);
  core.start(200000);
  const w2 = core.tick(260001);
  check('после 2-го pomodoro (pomodorosBeforeLong=2) -> long', w2.completedInterval.nextMode === 'long', w2.completedInterval.nextMode);
  check('счётчик после 2-х работ = 2', core.completed === 2, core.completed);
  core.start(300000);
  const b2 = core.tick(360001);
  check('после длинного перерыва -> work, счётчик 0',
    b2.completedInterval.nextMode === 'work' && core.completed === 0,
    b2.completedInterval.nextMode + '/' + core.completed);
  core.start(400000);
  core.pause(430000);
  check('pause фиксирует остаток', core.remaining === 30000, core.remaining);
  core.reset();
  check('reset возвращает полный интервал', core.remaining === 60000 && !core.running,
    core.remaining + '/' + core.running);
}

/* ---------- 4. StatsTracker ---------- */
console.log('\n[У4] StatsTracker — статистика');
{
  const st = new StatsTracker({});
  st.addSession(25, '2026-12-17');
  st.addSession(30, '2026-12-17');
  st.addSession(10, '2026-12-16');
  check('день: 2 сессии / 55 мин', st.getDay('2026-12-17').sessions === 2 && st.getDay('2026-12-17').focusMinutes === 55);
  check('итог: 3 сессии / 65 мин', st.getTotals().sessions === 3 && st.getTotals().focusMinutes === 65);
  check('getDay не отдаёт ссылку на внутренний объект',
    (st.getDay('2026-12-17').sessions = 999, st.getDay('2026-12-17').sessions === 2));
  check('неизвестный день -> пустая запись', st.getDay('2030-05-05').sessions === 0);
  check('формат todayKey', /^\d{4}-\d{2}-\d{2}$/.test(StatsTracker.todayKey()));
  const restored = new StatsTracker(st.toJSON());
  check('сериализация/восстановление', restored.getTotals().sessions === 3);
  st.clear();
  check('clear()', st.getTotals().sessions === 0);
}

/* ---------- 5. JsonStore ---------- */
console.log('\n[У5] JsonStore — хранилище');
(async () => {
  const driver = new MemoryDriver();
  const store = new JsonStore({ namespace: 'unit', driver: driver });

  await store.save('k', { a: 1, b: [1, 2] });
  check('save/load: roundtrip', JSON.stringify(await store.load('k', null)) === '{"a":1,"b":[1,2]}');
  check('load отсутствующего ключа -> fallback', (await store.load('nope', 'x')) === 'x');
  await store.save('col', { d1: { n: 1 }, d2: { n: 5 } });
  const found = await store.search('col', (v) => v.n > 2);
  check('search: фильтрация коллекции', found.length === 1 && found[0].key === 'd2');
  await store.delete('k');
  check('delete: ключ удалён', (await store.load('k', null)) === null);

  driver.set('unit:bad', '{oops');
  try {
    await store.load('bad', null);
    check('битый JSON -> DataError(INVALID_FORMAT)', false, 'ошибка не выброшена');
  } catch (e) {
    check('битый JSON -> DataError(INVALID_FORMAT)',
      e instanceof DataError && e.code === DataErrorCodes.INVALID_FORMAT, e.code);
  }
  try {
    await store.readFile(null);
    check('нет файла -> DataError(NO_FILE)', false);
  } catch (e) {
    check('нет файла -> DataError(NO_FILE)', e instanceof DataError && e.code === DataErrorCodes.NO_FILE, e.code);
  }
  const slow = new JsonStore({ namespace: 'slow', driver: driver, timeoutMs: 5, latencyMs: 60 });
  try {
    await slow.save('k', 1);
    check('зависание -> DataError(TIMEOUT)', false);
  } catch (e) {
    check('зависание -> DataError(TIMEOUT)', e instanceof DataError && e.code === DataErrorCodes.TIMEOUT, e.code);
  }

  console.log('\n========================================');
  console.log('Итог unit-тестов: ' + passed + ' PASS, ' + failed + ' FAIL');
  if (failed > 0) {
    console.log('Проваленные:\n  - ' + failures.join('\n  - '));
    process.exit(1);
  }
  console.log('Все unit-тесты ключевых функций пройдены.');
})().catch((e) => {
  console.error('FATAL:', e);
  process.exit(1);
});
