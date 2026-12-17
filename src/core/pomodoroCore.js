'use strict';

/* ==========================================================
   Слой: бизнес-логика (ядро)
   Машина состояний таймера Pomodoro: режимы, интервалы,
   цикл помодор, переходы между состояниями.
   Не зависит от DOM, таймеров и браузерных API:
   время передаётся снаружи (параметр now) — это делает
   ядро детерминированным и легко тестируемым.
   ========================================================== */

/** Режимы таймера и их названия. */
const MODES = {
  work:  { label: 'Работа' },
  short: { label: 'Короткий перерыв' },
  long:  { label: 'Длинный перерыв' }
};

/**
 * Настройки по умолчанию при первом запуске.
 * Единый источник истины — validateSettings(): дефолты чисел и флагов
 * заданы один раз в validation.js и не дублируются.
 */
const DEFAULTS = validateSettings({});

class PomodoroCore {
  /**
   * @param {object} [settings] — настройки; пропускаются через validateSettings()
   */
  constructor(settings) {
    this.settings = validateSettings(settings || DEFAULTS);
    this.mode = 'work';
    this.remaining = this.durationMs(this.mode); // мс до конца интервала
    this.running = false;
    this.endTime = null;                          // момент окончания (Date.now() + остаток)
    this.completed = 0;                           // завершённых помодор в текущем цикле
  }

  /** Длительность режима в миллисекундах. */
  durationMs(mode) {
    return this.settings[mode] * 60000;
  }

  /**
   * Запуск/продолжение отсчёта.
   * @param {number} now — текущее время (Date.now())
   * @returns {boolean} true, если отсчёт реально запущен
   */
  start(now) {
    if (this.running || this.remaining <= 0) return false;
    this.running = true;
    this.endTime = now + this.remaining;
    return true;
  }

  /**
   * Пауза: фиксирует остаток времени.
   * @param {number} now — текущее время
   * @returns {boolean} true, если таймер был запущен
   */
  pause(now) {
    if (!this.running) return false;
    this.remaining = Math.max(0, this.endTime - now);
    this.running = false;
    this.endTime = null;
    return true;
  }

  /** Сброс текущего интервала (счётчик цикла сохраняется). */
  reset() {
    this.running = false;
    this.endTime = null;
    this.remaining = this.durationMs(this.mode);
  }

  /**
   * Переключение режима (Работа / Перерыв / Длинный перерыв).
   * Останавливает отсчёт и устанавливает длительность нового режима.
   * @param {string} mode — один из ключей MODES
   */
  switchMode(mode) {
    if (!MODES[mode]) {
      throw new Error('Неизвестный режим: ' + mode);
    }
    this.mode = mode;
    this.running = false;
    this.endTime = null;
    this.remaining = this.durationMs(mode);
  }

  /**
   * Шаг отсчёта. Вызывается извне (setInterval в UI) с текущим временем.
   * Если интервал истёк — выполняет переход и возвращает событие завершения.
   *
   * @param {number} now — текущее время
   * @returns {object} {
   *   status: 'idle' | 'running' | 'done',
   *   remaining: остаток мс,
   *   completedInterval: null | { finishedMode, nextMode, sessionAdded, focusMinutes }
   * }
   */
  tick(now) {
    if (!this.running) {
      return { status: 'idle', remaining: this.remaining, completedInterval: null };
    }
    this.remaining = this.endTime - now;
    if (this.remaining > 0) {
      return { status: 'running', remaining: this.remaining, completedInterval: null };
    }
    const completedInterval = this.complete();
    return { status: 'done', remaining: this.remaining, completedInterval };
  }

  /**
   * Завершение текущего интервала: подсчёт цикла и переход к следующему режиму.
   * Правила: работа → перерыв; после N помодор → длинный перерыв;
   * после длинного перерыва счётчик цикла обнуляется.
   *
   * @returns {object} событие завершения интервала
   */
  complete() {
    const finishedMode = this.mode;
    let sessionAdded = false;
    let focusMinutes = 0;

    if (finishedMode === 'work') {
      sessionAdded = true;
      focusMinutes = this.settings.work;
      this.completed += 1;
      this.switchMode(
        this.completed >= this.settings.pomodorosBeforeLong ? 'long' : 'short'
      );
    } else {
      if (finishedMode === 'long') this.completed = 0;
      this.switchMode('work');
    }

    return {
      finishedMode,
      nextMode: this.mode,
      sessionAdded,
      focusMinutes
    };
  }

  /**
   * Обновление настроек с валидацией.
   * Во время отсчёта длительность текущего интервала не меняется —
   * новая длительность применится при следующем сбросе/переключении.
   */
  updateSettings(raw) {
    this.settings = validateSettings(raw);
    this.completed = Math.min(this.completed, this.settings.pomodorosBeforeLong);
    if (!this.running) {
      this.remaining = this.durationMs(this.mode);
    }
    return this.settings;
  }

  /** Снимок состояния для отображения. */
  snapshot() {
    return {
      mode: this.mode,
      modeLabel: MODES[this.mode].label,
      remaining: this.remaining,
      running: this.running,
      completed: this.completed,
      settings: Object.assign({}, this.settings)
    };
  }
}
