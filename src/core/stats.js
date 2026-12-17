'use strict';

/* ==========================================================
   Слой: бизнес-логика
   Статистика сессий: учёт завершённых помодор и минут фокуса.
   Чистый класс без привязки к хранилищу — сериализуется через toJSON().
   ========================================================== */

class StatsTracker {
  /**
   * @param {object} [initialStats] — ранее сохранённые данные
   *   формата { 'ГГГГ-ММ-ДД': { sessions, focusMinutes } }
   */
  constructor(initialStats) {
    this.stats =
      initialStats && typeof initialStats === 'object' ? initialStats : {};
  }

  /**
   * Ключ дня для локальной даты, например "2026-12-17".
   * @param {Date} [date] — по умолчанию текущая дата
   */
  static todayKey(date) {
    const d = date || new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  /** Пустая запись дня. */
  static emptyDay() {
    return { sessions: 0, focusMinutes: 0 };
  }

  /**
   * Учитывает завершённую рабочую сессию.
   * @param {number} focusMinutes — длительность сессии в минутах
   * @param {string} [key] — день (для тестов можно передать явно)
   * @returns {object} запись дня после обновления
   */
  addSession(focusMinutes, key) {
    const k = key || StatsTracker.todayKey();
    if (!this.stats[k]) this.stats[k] = StatsTracker.emptyDay();
    this.stats[k].sessions += 1;
    this.stats[k].focusMinutes += Math.max(0, focusMinutes || 0);
    return this.stats[k];
  }

  /** Запись конкретного дня (или пустая, если дня ещё нет). */
  getDay(key) {
    const k = key || StatsTracker.todayKey();
    return this.stats[k] ? Object.assign({}, this.stats[k]) : StatsTracker.emptyDay();
  }

  /** Суммарная статистика по всем дням. */
  getTotals() {
    const totals = StatsTracker.emptyDay();
    Object.keys(this.stats).forEach((k) => {
      totals.sessions += this.stats[k].sessions || 0;
      totals.focusMinutes += this.stats[k].focusMinutes || 0;
    });
    return totals;
  }

  /** Полная очистка статистики. */
  clear() {
    this.stats = {};
  }

  /** Сериализация для сохранения в хранилище. */
  toJSON() {
    return this.stats;
  }
}
