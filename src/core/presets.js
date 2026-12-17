'use strict';

/* ==========================================================
   Слой: бизнес-логика
   Пользовательские пресеты (режимы) интервалов таймера.
   Модель + валидация с ошибками по полям — для форм UI.
   Не зависит от DOM и хранилища.
   ========================================================== */

/** Значения по умолчанию для полей пресета. */
const PRESET_DEFAULTS = { work: 25, short: 5, long: 15, cycles: 4 };

/** Границы полей пресета (совпадают с границами настроек таймера). */
const PRESET_LIMITS = {
  work:    { min: 1, max: 180 },
  short:   { min: 1, max: 60 },
  long:    { min: 1, max: 60 },
  cycles:  { min: 1, max: 10 }
};

/** Уникальный идентификатор пресета. */
function generatePresetId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/**
 * Валидация пресета с ошибками по каждому полю (для отображения в форме).
 *
 * @param {object} raw — «сырые» данные из формы
 * @returns {{valid: boolean, errors: object, value: object}}
 *   errors — { field: 'сообщение' }; value — приведённые значения
 */
function validatePreset(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const errors = {};

  const name = typeof r.name === 'string' ? r.name.trim() : '';
  if (!name) errors.name = 'Введите название режима';
  else if (name.length > 40) errors.name = 'Не длиннее 40 символов';

  function checkInt(field, label) {
    const n = parseInt(r[field], 10);
    const lim = PRESET_LIMITS[field];
    if (Number.isNaN(n)) {
      errors[field] = 'Укажите число (' + label + ')';
      return null;
    }
    if (n < lim.min || n > lim.max) {
      errors[field] = 'Допустимо от ' + lim.min + ' до ' + lim.max;
      return null;
    }
    return n;
  }

  const work = checkInt('work', 'минуты работы');
  const short = checkInt('short', 'минуты перерыва');
  const long = checkInt('long', 'минуты длинного перерыва');
  const cycles = checkInt('cycles', 'количество помодор');

  return {
    valid: Object.keys(errors).length === 0,
    errors: errors,
    value: {
      name: name,
      work: work === null ? PRESET_DEFAULTS.work : work,
      short: short === null ? PRESET_DEFAULTS.short : short,
      long: long === null ? PRESET_DEFAULTS.long : long,
      cycles: cycles === null ? PRESET_DEFAULTS.cycles : cycles
    }
  };
}

/**
 * Создание нового пресета. Бросает исключение, если данные невалидны —
 * форма обязана сначала показать ошибки и дождаться исправления.
 */
function createPreset(raw) {
  const result = validatePreset(raw);
  if (!result.valid) {
    const firstField = Object.keys(result.errors)[0];
    throw new Error('Пресет не сохранён: ' + result.errors[firstField]);
  }
  return Object.assign({ id: generatePresetId() }, result.value);
}

/** Обновление существующего пресета (валидация как при создании). */
function updatePreset(existing, raw) {
  const preset = createPreset(raw);
  preset.id = existing && existing.id ? existing.id : preset.id;
  return preset;
}

/** Пресет → настройки таймера (для PomodoroCore.updateSettings). */
function presetToSettings(preset) {
  return {
    work: preset.work,
    short: preset.short,
    long: preset.long,
    pomodorosBeforeLong: preset.cycles
  };
}

/** Человекочитаемая строка пресета: «25 / 5 / 15 · 4 помодора». */
function formatPreset(preset) {
  return preset.work + ' / ' + preset.short + ' / ' + preset.long +
    ' · ' + preset.cycles + ' помодора';
}
