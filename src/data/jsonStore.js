'use strict';

/* ==========================================================
   Слой: данные
   Асинхронное файловое хранение JSON (механизм интеграции дня 4–5).

   Системные механизмы браузера:
   - localStorage — постоянное хранение (с драйвером-запасным в памяти);
   - Blob + URL.createObjectURL — выгрузка данных в файл (экспорт);
   - File + FileReader — чтение файла пользователя (импорт);
   - Promise/async + setTimeout — асинхронный интерфейс и таймауты.

   Все ошибки — типизированные DataError с кодом, без «голых» исключений.
   ========================================================== */

/** Коды ошибок слоя данных. */
const DataErrorCodes = {
  TIMEOUT: 'TIMEOUT',                 // операция не уложилась в таймаут
  INVALID_FORMAT: 'INVALID_FORMAT',   // неверный формат JSON / структуры
  EMPTY_DATA: 'EMPTY_DATA',           // пустые данные там, где нужны непустые
  NO_FILE: 'NO_FILE',                 // файл не выбран / отсутствует
  FILE_READ_ERROR: 'FILE_READ_ERROR', // файл нельзя прочитать
  QUOTA_EXCEEDED: 'QUOTA_EXCEEDED',   // хранилище браузера переполнено
  WRITE_ERROR: 'WRITE_ERROR',         // ошибка записи (права, сбой)
  ENV_UNSUPPORTED: 'ENV_UNSUPPORTED'  // операция недоступна в этом окружении
};

/** Типизированная ошибка слоя данных. */
class DataError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.name = 'DataError';
    this.code = code;
    if (cause) this.cause = cause;
  }
}

/* ---------- Драйверы хранения (подменяемы — инъекция зависимостей) ---------- */

/** Драйвер поверх localStorage браузера. */
class LocalStorageDriver {
  get(key) { return localStorage.getItem(key); }
  set(key, value) { localStorage.setItem(key, value); } // может бросить QuotaExceededError
  remove(key) { localStorage.removeItem(key); }
}

/** Драйвер в оперативной памяти (тесты, приватный режим). */
class MemoryDriver {
  constructor() { this.map = {}; }
  get(key) { return Object.prototype.hasOwnProperty.call(this.map, key) ? this.map[key] : null; }
  set(key, value) { this.map[key] = value; }
  remove(key) { delete this.map[key]; }
}

/** Выбор драйвера: localStorage, если доступен, иначе память. */
function createDefaultDriver() {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('__probe', '1');
      localStorage.removeItem('__probe');
      return new LocalStorageDriver();
    }
  } catch (e) { /* приватный режим и т.п. */ }
  return new MemoryDriver();
}

/* ---------- Вспомогательные ---------- */

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Оборачивает промис таймаутом: по истечении ms — DataError(TIMEOUT). */
function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new DataError(
        DataErrorCodes.TIMEOUT,
        'Операция «' + label + '» превысила таймаут ' + ms + ' мс'
      ));
    }, ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

/** Чтение файла (File/FileReader) в текст. */
function readFileText(file) {
  return new Promise((resolve, reject) => {
    if (typeof FileReader === 'undefined') {
      reject(new DataError(DataErrorCodes.ENV_UNSUPPORTED, 'Чтение файлов не поддерживается в этом окружении'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new DataError(
      DataErrorCodes.FILE_READ_ERROR,
      'Не удалось прочитать файл «' + (file && file.name ? file.name : '?') + '»',
      reader.error
    ));
    reader.readAsText(file);
  });
}

/* ---------- Хранилище ---------- */

class JsonStore {
  /**
   * @param {object} [options]
   * @param {string} [options.namespace] — префикс ключей
   * @param {number} [options.timeoutMs] — таймаут операций (по умолчанию 3000)
   * @param {number} [options.latencyMs] — искусственная задержка (для проверки таймаутов)
   * @param {object} [options.driver] — драйвер хранения (инъекция для тестов)
   */
  constructor(options) {
    const o = options || {};
    this.namespace = o.namespace || 'app';
    this.timeoutMs = o.timeoutMs || 3000;
    this.latencyMs = o.latencyMs || 0;
    this.driver = o.driver || createDefaultDriver();
    this.lastError = null; // последняя ошибка (для логирования/диагностики)
  }

  _key(key) { return this.namespace + ':' + key; }

  /** Единая обёртка: таймаут + логирование + сохранение lastError. */
  async _protect(label, fn) {
    try {
      const result = await withTimeout(fn(), this.timeoutMs, label);
      this.lastError = null;
      return result;
    } catch (e) {
      this.lastError = e;
      console.warn('[JsonStore] ' + label + ': ' + (e && e.message ? e.message : e));
      throw e;
    }
  }

  /* ----- Интерфейс: save / load / search / delete ----- */

  /** Сохранение данных (сериализация JSON). */
  async save(key, data) {
    return this._protect('save', async () => {
      if (data === undefined) {
        throw new DataError(DataErrorCodes.EMPTY_DATA, 'Нечего сохранять: данные не определены');
      }
      let raw;
      try {
        raw = JSON.stringify(data);
      } catch (e) {
        throw new DataError(DataErrorCodes.INVALID_FORMAT, 'Не удалось сериализовать данные «' + key + '»', e);
      }
      if (this.latencyMs) await delay(this.latencyMs); // имитация медленного носителя
      try {
        this.driver.set(this._key(key), raw);
      } catch (e) {
        const quota = e && (e.name === 'QuotaExceededError' || /quota/i.test(String(e.message)));
        throw new DataError(
          quota ? DataErrorCodes.QUOTA_EXCEEDED : DataErrorCodes.WRITE_ERROR,
          quota ? 'Хранилище браузера переполнено — данные не сохранены'
                : 'Ошибка записи «' + key + '»: ' + (e && e.message ? e.message : e),
          e
        );
      }
      return true;
    });
  }

  /**
   * Загрузка данных.
   * Ключа нет → fallback (нормальный пустой случай).
   * Ключ есть, но JSON битый → DataError(INVALID_FORMAT).
   */
  async load(key, fallback) {
    return this._protect('load', async () => {
      if (this.latencyMs) await delay(this.latencyMs);
      const raw = this.driver.get(this._key(key));
      if (raw === null || raw === undefined) return fallback;
      try {
        return JSON.parse(raw);
      } catch (e) {
        throw new DataError(
          DataErrorCodes.INVALID_FORMAT,
          'Неверный формат данных в «' + key + '»: ожидался корректный JSON',
          e
        );
      }
    });
  }

  /**
   * Поиск по коллекции: загружает объект по ключу и фильтрует predicate.
   * @param {string} key — ключ коллекции (объект)
   * @param {Function} predicate — (value, key) => boolean
   * @returns {Array<{key: string, value: *}>}
   */
  async search(key, predicate) {
    return this._protect('search', async () => {
      const data = await this.load(key, {});
      if (data === null || typeof data !== 'object' || Array.isArray(data)) {
        throw new DataError(DataErrorCodes.INVALID_FORMAT, 'Ожидалась коллекция (объект) по ключу «' + key + '»');
      }
      return Object.keys(data)
        .map((k) => ({ key: k, value: data[k] }))
        .filter((entry) => predicate(entry.value, entry.key));
    });
  }

  /** Удаление данных по ключу. */
  async delete(key) {
    return this._protect('delete', async () => {
      if (this.latencyMs) await delay(this.latencyMs);
      try {
        this.driver.remove(this._key(key));
      } catch (e) {
        throw new DataError(DataErrorCodes.WRITE_ERROR, 'Ошибка удаления «' + key + '»', e);
      }
      return true;
    });
  }

  /* ----- Работа с файлами (механизм «файловое хранение») ----- */

  /** Запись данных в файл и скачивание его браузером (Blob + URL API). */
  async saveFile(filename, data) {
    return this._protect('export', async () => {
      if (data === null || data === undefined) {
        throw new DataError(DataErrorCodes.EMPTY_DATA, 'Нет данных для экспорта');
      }
      if (typeof document === 'undefined' || typeof Blob === 'undefined' ||
          typeof URL === 'undefined' || !URL.createObjectURL) {
        throw new DataError(DataErrorCodes.ENV_UNSUPPORTED, 'Экспорт файлов не поддерживается в этом окружении');
      }
      const text = JSON.stringify(data, null, 2);
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return filename;
    });
  }

  /** Чтение и разбор JSON-файла с проверкой формата. */
  async readFile(file) {
    return this._protect('import', async () => {
      if (!file) {
        throw new DataError(DataErrorCodes.NO_FILE, 'Файл не выбран');
      }
      const text = await readFileText(file);
      if (!text || !String(text).trim()) {
        throw new DataError(DataErrorCodes.EMPTY_DATA, 'Файл пуст');
      }
      try {
        return JSON.parse(text);
      } catch (e) {
        throw new DataError(
          DataErrorCodes.INVALID_FORMAT,
          'Файл «' + file.name + '» не является корректным JSON',
          e
        );
      }
    });
  }
}
