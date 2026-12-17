'use strict';

/* ==========================================================
   Слой: бизнес-логика
   Валидация настроек таймера Pomodoro.
   Модуль не зависит от DOM и браузерных API — тестируется в Node.
   ========================================================== */

/** Допустимые диапазоны числовых настроек и значения по умолчанию. */
const SETTINGS_LIMITS = {
  work:               { min: 1, max: 180, fallback: 25 }, // минут работы
  short:              { min: 1, max: 60,  fallback: 5 },  // короткий перерыв
  long:               { min: 1, max: 60,  fallback: 15 }, // длинный перерыв
  pomodorosBeforeLong: { min: 1, max: 10, fallback: 4 }   // помодор до длинного перерыва
};

/** Значения по умолчанию для булевых настроек. */
const BOOL_DEFAULTS = {
  autoStart: false,
  sound: true,
  notifications: true
};

/**
 * Приводит одно значение к целому в допустимом диапазоне.
 * Если значение не число или вне диапазона — возвращает безопасный запасной вариант.
 */
function clampInt(value, min, max, fallback) {
  const n = parseInt(value, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * Булево значение с явным дефолтом: undefined/null -> дефолт, иначе Boolean().
 */
function boolOr(value, fallback) {
  return value === undefined || value === null ? fallback : Boolean(value);
}

/**
 * Приводит произвольный объект настроек к корректному виду.
 * Единая точка валидации: используется и UI, и ядром, и тестами.
 *
 * @param {object} raw — «сырые» настройки (например, из полей формы или localStorage)
 * @returns {object} валидированные настройки
 */
function validateSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const limits = SETTINGS_LIMITS;
  return {
    work: clampInt(s.work, limits.work.min, limits.work.max, limits.work.fallback),
    short: clampInt(s.short, limits.short.min, limits.short.max, limits.short.fallback),
    long: clampInt(s.long, limits.long.min, limits.long.max, limits.long.fallback),
    pomodorosBeforeLong: clampInt(
      s.pomodorosBeforeLong,
      limits.pomodorosBeforeLong.min,
      limits.pomodorosBeforeLong.max,
      limits.pomodorosBeforeLong.fallback
    ),
    autoStart: boolOr(s.autoStart, BOOL_DEFAULTS.autoStart),
    sound: boolOr(s.sound, BOOL_DEFAULTS.sound),
    notifications: boolOr(s.notifications, BOOL_DEFAULTS.notifications)
  };
}
