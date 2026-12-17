'use strict';

/* ==========================================================
   Слой: данные
   Адаптер хранилища: localStorage с запасным вариантом в памяти.
   Нужен, чтобы приложение не падало в приватном режиме
   или в окружении без localStorage (например, в Node-тестах).
   ========================================================== */

class PersistentStorage {
  /**
   * @param {string} [namespace] — префикс ключей, например "pomodoro"
   */
  constructor(namespace) {
    this.namespace = namespace || 'app';
    this.memory = {}; // резервный кэш в оперативной памяти
  }

  _key(key) {
    return this.namespace + ':' + key;
  }

  /**
   * Чтение значения.
   * @param {string} key
   * @param {*} fallback — значение по умолчанию
   */
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(this._key(key));
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      // localStorage недоступен или данные битые — берём кэш/значение по умолчанию
      return Object.prototype.hasOwnProperty.call(this.memory, key)
        ? this.memory[key]
        : fallback;
    }
  }

  /** Запись значения (в localStorage и одновременно в память). */
  set(key, value) {
    this.memory[key] = value;
    try {
      localStorage.setItem(this._key(key), JSON.stringify(value));
    } catch (e) {
      // молча продолжаем работать из памяти
    }
  }
}
