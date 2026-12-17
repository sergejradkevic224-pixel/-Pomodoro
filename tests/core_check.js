'use strict';

/* ==========================================================
   Ручная проверка ядра и слоя данных (консольный запуск)
   Запуск:  node tests/core_check.js
   Загружает модули src/core и src/data как обычные скрипты
   (без DOM) и прогоняет ключевые сценарии.
   ========================================================== */

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const files = [
  'src/core/validation.js',
  'src/core/stats.js',
  'src/core/pomodoroCore.js',
  'src/core/presets.js',
  'src/data/jsonStore.js',
  'src/data/timerRepository.js'
];

const source = files
  .map((f) => fs.readFileSync(path.join(root, f), 'utf8'))
  .join('\n');
const api = new Function(
  source +
    '\nreturn { validateSettings, StatsTracker, PomodoroCore, DEFAULTS, MODES, ' +
    'validatePreset, createPreset, updatePreset, presetToSettings, formatPreset, PRESET_DEFAULTS, ' +
    'JsonStore, TimerRepository, DataError, DataErrorCodes, MemoryDriver };'
)();
const {
  validateSettings, StatsTracker, PomodoroCore,
  validatePreset, createPreset, updatePreset, presetToSettings, formatPreset,
  JsonStore, TimerRepository, DataError, DataErrorCodes, MemoryDriver
} = api;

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
async function expectError(fn, code, name) {
  try {
    await fn();
    check(name, false, 'ошибка не выброшена');
  } catch (e) {
    check(name, e instanceof DataError && e.code === code, 'получен ' + (e && e.code) + ': ' + (e && e.message));
  }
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
for (let i = 0; i < 4; i++) {
  c3.start(now);
  now += c3.durationMs('work') + 1;
  const eWork = c3.tick(now);
  nextModes.push(eWork.completedInterval.nextMode);
  if (i < 3) {
    c3.start(now);
    now += c3.durationMs('short') + 1;
    c3.tick(now);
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

/* ---------- [6–7] Асинхронный слой данных и репозиторий ---------- */
(async function main() {
  /* ---------- [6] JsonStore: save/load/search/delete, файлы, ошибки ---------- */
  console.log('\n[6] Слой данных JsonStore (save / load / search / delete)');
  const driver = new MemoryDriver(); // общий «диск» для симуляции перезапуска
  const store = new JsonStore({ namespace: 'pomodoro', driver: driver });

  await store.save('settings', { work: 40, short: 7 });
  const loaded = await store.load('settings', null);
  check('save -> load: данные не изменились', eq(loaded, { work: 40, short: 7 }));

  await store.save('stats', {
    '2026-12-17': { sessions: 2, focusMinutes: 50 },
    '2026-12-16': { sessions: 1, focusMinutes: 15 }
  });
  const found = await store.search('stats', (value) => value.sessions >= 2);
  check('search: найден день с 2+ сессиями', found.length === 1 && found[0].key === '2026-12-17', JSON.stringify(found));

  // «Перезапуск»: новый экземпляр хранилища на том же диске
  const store2 = new JsonStore({ namespace: 'pomodoro', driver: driver });
  const afterRestart = await store2.load('stats', null);
  check('сохранение -> перезапуск -> загрузка', eq(afterRestart, {
    '2026-12-17': { sessions: 2, focusMinutes: 50 },
    '2026-12-16': { sessions: 1, focusMinutes: 15 }
  }));

  const missing = await store2.load('nope', 'дефолт');
  check('нет ключа -> fallback (не ошибка)', missing === 'дефолт');

  const emptySearch = await store.search('absent', () => true);
  check('пустая коллекция -> пустой массив поиска', Array.isArray(emptySearch) && emptySearch.length === 0);

  await store.delete('settings');
  check('delete -> ключ исчез', (await store.load('settings', null)) === null);

  // Неверный формат: кладём «битый» JSON напрямую в драйвер
  driver.set('pomodoro:broken', '{"work": 25,,');
  await expectError(() => store.load('broken', null), DataErrorCodes.INVALID_FORMAT,
    'битый JSON -> DataError(INVALID_FORMAT)');

  // Неверный формат данных для поиска (не объект)
  driver.set('pomodoro:notobj', '[1,2,3]');
  await expectError(() => store.search('notobj', () => true), DataErrorCodes.INVALID_FORMAT,
    'коллекция-массив -> DataError(INVALID_FORMAT)');

  // Таймаут: задержка носителя больше таймаута
  const slowStore = new JsonStore({ namespace: 'slow', driver: driver, timeoutMs: 10, latencyMs: 80 });
  await expectError(() => slowStore.save('k', { a: 1 }), DataErrorCodes.TIMEOUT,
    'медленное хранилище -> DataError(TIMEOUT)');

  // Файлы: в Node нет DOM -> ENV_UNSUPPORTED; нет файла -> NO_FILE
  await expectError(() => store.saveFile('x.json', { a: 1 }), DataErrorCodes.ENV_UNSUPPORTED,
    'экспорт без браузера -> DataError(ENV_UNSUPPORTED)');
  await expectError(() => store.readFile(null), DataErrorCodes.NO_FILE,
    'импорт без файла -> DataError(NO_FILE)');

  check('lastError фиксируется для диагностики', store.lastError !== null);
  await store.save('clean', 1);
  check('после успеха lastError сбрасывается', store.lastError === null);

  /* ---------- [7] Репозиторий: интеграция ядра со слоем данных ---------- */
  console.log('\n[7] Репозиторий: ядро + слой данных');
  const repo = new TimerRepository(new JsonStore({ namespace: 'pomodoro', driver: driver }));

  const settings = await repo.loadSettings(api.DEFAULTS);
  check('loadSettings: настройки валидны', validateSettings(settings).work === settings.work);

  const statsFromRepo = await repo.loadStats();
  check('loadStats -> объект StatsTracker', statsFromRepo instanceof StatsTracker);
  check('статистика восстановлена из хранилища',
    statsFromRepo.getDay('2026-12-17').sessions === 2 &&
    statsFromRepo.getDay('2026-12-17').focusMinutes === 50);

  // Ядро работает с новым слоем: сессия ядра сохраняется через репозиторий
  const coreInt = new PomodoroCore(settings);
  coreInt.start(0);
  const evInt = coreInt.tick(coreInt.durationMs('work') + 1);
  if (evInt.completedInterval.sessionAdded) {
    statsFromRepo.addSession(evInt.completedInterval.focusMinutes);
    await repo.saveStats(statsFromRepo);
  }
  const stats2 = await repo.loadStats();
  check('сессия ядра сохранена и пережила перезапуск',
    stats2.getTotals().sessions === 4 && stats2.getTotals().focusMinutes === 90,
    JSON.stringify(stats2.getTotals()));

  const days = await repo.searchDays((day) => day.sessions > 0);
  check('searchDays: два дня с сессиями', days.length === 2, days.length);

  // Импорт: валидация формата резервной копии
  await expectError(
    () => repo.importBackup(null),
    DataErrorCodes.NO_FILE,
    'importBackup без файла -> DataError(NO_FILE)'
  );

  /* ---------- [8] Пресеты: модель и валидация (день 6) ---------- */
  console.log('\n[8] Пресеты: валидация и модель');
  const goodPreset = validatePreset({ name: '  Спринт  ', work: '15', short: '3', long: '10', cycles: '3' });
  check('валидный пресет проходит', goodPreset.valid === true, JSON.stringify(goodPreset.errors));
  check('числа и имя приведены (trim)', goodPreset.value.name === 'Спринт' &&
    goodPreset.value.work === 15 && goodPreset.value.cycles === 3);

  const badPreset = validatePreset({ name: '   ', work: '9999', short: 'x', long: '0', cycles: 'abc' });
  check('пустое имя -> ошибка', !!badPreset.errors.name, badPreset.errors.name);
  check('work 9999 -> ошибка диапазона', !!badPreset.errors.work, badPreset.errors.work);
  check('short "x" -> ошибка числа', !!badPreset.errors.short, badPreset.errors.short);
  check('long 0 -> ошибка диапазона', !!badPreset.errors.long, badPreset.errors.long);
  check('cycles "abc" -> ошибка числа', !!badPreset.errors.cycles, badPreset.errors.cycles);
  check('valid = false при ошибках', badPreset.valid === false);

  const created = createPreset({ name: 'Классика', work: 25, short: 5, long: 15, cycles: 4 });
  check('createPreset генерирует id', typeof created.id === 'string' && created.id.length > 0);
  check('presetToSettings -> настройки таймера',
    eq(presetToSettings(created), { work: 25, short: 5, long: 15, pomodorosBeforeLong: 4 }));
  check('formatPreset: читаемая строка', formatPreset(created) === '25 / 5 / 15 · 4 помодора',
    formatPreset(created));
  let threwPreset = false;
  try { createPreset({ name: '', work: 1, short: 1, long: 1, cycles: 1 }); } catch (e) { threwPreset = true; }
  check('createPreset с невалидными данными -> исключение', threwPreset);

  const updated = updatePreset(created, { name: 'Классика v2', work: 50, short: 10, long: 20, cycles: 2 });
  check('updatePreset сохраняет id', updated.id === created.id);
  check('updatePreset применяет новые значения', updated.work === 50 && updated.name === 'Классика v2');

  /* ---------- [9] Репозиторий пресетов ---------- */
  console.log('\n[9] Репозиторий пресетов (данные + ядро)');
  await repo.savePresets([created]);
  const presetsLoaded = await repo.loadPresets();
  check('пресет сохранился и загрузился', presetsLoaded.length === 1 &&
    presetsLoaded[0].name === 'Классика' && presetsLoaded[0].id === created.id);

  driver.set('pomodoro:presets', '"не массив"');
  const notArray = await repo.loadPresets();
  check('повреждённые данные (не массив) -> []', Array.isArray(notArray) && notArray.length === 0);

  await repo.savePresets([created, updated]);
  const twoPresets = await repo.loadPresets();
  check('список из двух пресетов', twoPresets.length === 2);
  check('пресет валиден для ядра', eq(validateSettings(presetToSettings(twoPresets[1])).work, 50));

  /* ---------- [10] Резервная копия: пресеты в копии (фикс BUG-001) ---------- */
  console.log('\n[10] Резервная копия: buildBackup / applyBackup (день 7)');
  await repo.saveSettings({ work: 30, short: 8, long: 20, pomodorosBeforeLong: 3 });
  const payload = await repo.buildBackup();
  check('payload имеет тип pomodoro-backup', payload.type === 'pomodoro-backup');
  check('payload содержит настройки, статистику и пресеты',
    payload.settings && payload.settings.work === 30 &&
    payload.stats !== null &&
    Array.isArray(payload.presets) && payload.presets.length === 2,
    JSON.stringify(Object.keys(payload)));

  // «Перенос» на чистое хранилище
  const repo2 = new TimerRepository(new JsonStore({ namespace: 'pomodoro', driver: new MemoryDriver() }));
  const applied = await repo2.applyBackup(payload);
  check('после применения пресеты восстановлены', applied.presets.length === 2);
  const presetsBack = await repo2.loadPresets();
  check('пресеты читаются из нового хранилища',
    presetsBack.some((p) => p.name === 'Классика v2'), JSON.stringify(presetsBack.map((p) => p.name)));
  check('настройки и статистика перенесены',
    (await repo2.loadSettings(api.DEFAULTS)).work === 30 && (await repo2.loadStats()).getTotals().sessions === 4);

  // Обратная совместимость: старая копия без presets
  await repo2.savePresets([{ id: 'keep1', name: 'Оставшийся', work: 10, short: 5, long: 10, cycles: 2 }]);
  const appliedOld = await repo2.applyBackup({ type: 'pomodoro-backup', version: 1, settings: { work: 33 }, stats: {} });
  check('старая копия без presets не трогает пресеты',
    appliedOld.presets.length === 1 && appliedOld.presets[0].name === 'Оставшийся');
  check('настройки старой копии применены', appliedOld.settings.work === 33);

  try {
    await repo2.applyBackup({ type: 'wrong' });
    check('чужой тип payload -> INVALID_FORMAT', false, 'ошибка не выброшена');
  } catch (e) {
    check('чужой тип payload -> INVALID_FORMAT', e.code === DataErrorCodes.INVALID_FORMAT, e.code);
  }

  const emptyRepo = new TimerRepository(new JsonStore({ namespace: 'empty', driver: new MemoryDriver() }));
  try {
    await emptyRepo.buildBackup();
    check('пустое хранилище -> EMPTY_DATA', false, 'ошибка не выброшена');
  } catch (e) {
    check('пустое хранилище -> EMPTY_DATA', e.code === DataErrorCodes.EMPTY_DATA, e.code);
  }

  /* ---------- Итог ---------- */
  console.log('\n========================================');
  console.log('Итог: ' + passed + ' PASS, ' + failed + ' FAIL');
  if (failed > 0) {
    console.log('Проваленные проверки:\n  - ' + failures.join('\n  - '));
    process.exit(1);
  }
  console.log('Все проверки ядра и слоя данных пройдены.');
})().catch((e) => {
  console.error('FATAL:', e);
  process.exit(1);
});
