'use strict';

/* ==========================================================
   Слой: данные
   Репозиторий таймера — мост между ядром (бизнес-логикой)
   и асинхронным хранилищем JsonStore.
   Ядро (PomodoroCore, StatsTracker) не знает о хранилище:
   все чтения/записи проходят через этот репозиторий.
   ========================================================== */

class TimerRepository {
  /**
   * @param {JsonStore} [store] — хранилище (по умолчанию: pomodoro-localStorage)
   */
  constructor(store) {
    this.store = store || new JsonStore({ namespace: 'pomodoro' });
  }

  /* ----- Настройки ----- */

  /** Загрузка настроек ядра (с валидацией и дефолтами). */
  async loadSettings(defaults) {
    const raw = await this.store.load('settings', defaults);
    return validateSettings(raw);
  }

  /** Сохранение настроек ядра. */
  async saveSettings(settings) {
    return this.store.save('settings', settings);
  }

  /* ----- Статистика ----- */

  /** Загрузка статистики → объект StatsTracker. */
  async loadStats() {
    const raw = await this.store.load('stats', {});
    return new StatsTracker(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {});
  }

  /** Сохранение статистики (принимает StatsTracker или plain-объект). */
  async saveStats(stats) {
    const data = stats && typeof stats.toJSON === 'function' ? stats.toJSON() : stats;
    return this.store.save('stats', data);
  }

  /**
   * Поиск дней статистики по условию.
   * @param {Function} predicate — (dayValue, dayKey) => boolean
   * @returns {Promise<Array<{key, value}>>}
   */
  async searchDays(predicate) {
    return this.store.search('stats', predicate);
  }

  /* ----- Пресеты (режимы интервалов) ----- */

  /** Загрузка списка пресетов; повреждённые данные отбрасываются. */
  async loadPresets() {
    const raw = await this.store.load('presets', []);
    if (!Array.isArray(raw)) return [];
    return raw.filter((p) =>
      p && typeof p === 'object' &&
      typeof p.name === 'string' &&
      typeof p.id === 'string'
    );
  }

  /** Сохранение списка пресетов. */
  async savePresets(list) {
    return this.store.save('presets', Array.isArray(list) ? list : []);
  }

  /* ----- Файлы: резервная копия (экспорт/импорт) ----- */

  /** Скачивание объединённой резервной копии (настройки + статистика). */
  async exportBackup(filename) {
    const settings = await this.store.load('settings', null);
    const stats = await this.store.load('stats', null);
    if (!settings && !stats) {
      throw new DataError(DataErrorCodes.EMPTY_DATA, 'Нет данных для экспорта');
    }
    const payload = {
      type: 'pomodoro-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: settings,
      stats: stats
    };
    return this.store.saveFile(filename || 'pomodoro-backup.json', payload);
  }

  /**
   * Импорт резервной копии из файла: чтение → проверка формата → сохранение.
   * @returns {Promise<{settings, stats}>} применённые данные
   */
  async importBackup(file) {
    const data = await this.store.readFile(file);
    if (!data || data.type !== 'pomodoro-backup') {
      throw new DataError(
        DataErrorCodes.INVALID_FORMAT,
        'Файл не является резервной копией Pomodoro (нет пометки type: pomodoro-backup)'
      );
    }
    const settings = data.settings ? validateSettings(data.settings) : await this.loadSettings(DEFAULTS);
    const stats = data.stats && typeof data.stats === 'object' ? data.stats : {};
    await this.store.save('settings', settings);
    await this.store.save('stats', stats);
    return { settings: settings, stats: stats };
  }

  /* ----- Диагностика ----- */

  /** Удаление всех данных проекта из хранилища. */
  async clearAll() {
    await this.store.delete('settings');
    await this.store.delete('stats');
    return true;
  }
}
