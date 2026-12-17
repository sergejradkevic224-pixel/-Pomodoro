# Интеграция: слой данных и системные механизмы (День 4–5)

**Цель дня:** реализовать слой данных/системную интеграцию — файлы, БД, сеть, потоки.
**Выбранные механизмы:** 📁 **файловое хранение JSON** (экспорт/импорт файлов) и
⚡ **асинхронность/потоки** (Promise + async/await с таймаутами).

---

## 1. Почему выбраны эти механизмы

| Механизм из задания | Решение | Обоснование |
|---------------------|---------|-------------|
| **Файловое хранение (CSV/JSON)** | ✅ Выбран | Данные проекта (настройки, статистика) — небольшие структуры JSON. Реализованы экспорт в файл (Blob + URL API) и импорт из файла (File + FileReader) плюс постоянное хранение в localStorage |
| **Потоки/асинхронность** | ✅ Выбран | Весь интерфейс слоя данных асинхронный (`async/await`, Promise), операции обёрнуты в **таймаут** — как защита от «зависших» носителей |
| Локальная БД SQLite | ❌ Не выбрана | Требует wasm-модуль из сети — нарушает ограничение ТЗ «офлайн, без внешних зависимостей»; объём данных не оправдывает БД |
| HTTP/API, сеть | ❌ Не выбран | Противоречит ТЗ: приложение полностью локальное, сетевых операций нет |

## 2. Интерфейс слоя данных (спроектирован по заданию)

Класс `JsonStore` — `src/data/jsonStore.js`:

| Метод | Назначение |
|-------|-----------|
| `save(key, data)` | сериализация JSON и запись в хранилище |
| `load(key, fallback)` | чтение и разбор JSON (нет ключа → fallback) |
| `search(key, predicate)` | загрузка коллекции и фильтрация по условию |
| `delete(key)` | удаление данных по ключу |
| `saveFile(filename, data)` | выгрузка данных в файл и скачивание его браузером |
| `readFile(file)` | чтение JSON-файла с проверкой формата |

Класс `TimerRepository` — `src/data/timerRepository.js` — репозиторий ядра:
`loadSettings / saveSettings / loadStats / saveStats / searchDays /
exportBackup / importBackup / clearAll`.

## 3. Системные механизмы, которые использованы

| Системный механизм | Где применяется |
|--------------------|-----------------|
| `localStorage` | постоянное хранение настроек и статистики в браузере |
| `Blob` + `URL.createObjectURL` | формирование JSON-файла и скачивание (экспорт) |
| `File` + `FileReader` | асинхронное чтение файла пользователя (импорт) |
| `Promise`, `async/await` | асинхронный интерфейс всех операций слоя данных |
| `setTimeout` | реализация таймаута операций (`withTimeout`) |
| `console.warn` | логирование ошибок слоя данных (`[JsonStore] …`, `lastError`) |

Корректность ресурсов: ключи хранения имеют пространство имён (`pomodoro:…`);
файловые дескрипторы (FileReader) закрываются автоматически по завершении чтения;
временные object URL освобождаются через `revokeObjectURL`.

## 4. Схема интеграции с ядром (день 2)

```
index.html (UI)
     │  события: старт, настройки, импорт/экспорт
     ▼
src/ui/app.js ──── PomodoroCore / StatsTracker   ← ядро (бизнес-логика)
     │  TimerRepository (async)                    не знает о хранилище
     ▼
src/data/timerRepository.js
     ▼
src/data/jsonStore.js  (save/load/search/delete + файлы + таймаут)
     ▼
драйвер: LocalStorageDriver  |  MemoryDriver (тесты/приватный режим)
```

- **Загрузка при старте:** `repo.loadSettings()` → `validateSettings()` → конструктор `PomodoroCore`; `repo.loadStats()` → `new StatsTracker(…)`.
- **Сохранение:** ядро возвращает событие → UI добавляет сессию в `StatsTracker` → `repo.saveStats()` (асинхронно, без блокировки отсчёта).
- **Импорт/экспорт:** кнопки в настройках; ошибки выводятся в toast-сообщение.

## 5. Диаграммы последовательности

### Сохранение статистики после завершения помодоро

```mermaid
sequenceDiagram
    participant C as PomodoroCore (ядро)
    participant UI as app.js
    participant R as TimerRepository
    participant S as JsonStore
    participant LS as localStorage
    C->>UI: tick() -> completedInterval (sessionAdded)
    UI->>UI: stats.addSession(25)
    UI->>R: saveStats(stats) [async]
    R->>S: save("stats", json) [async, withTimeout]
    S->>LS: driver.set("pomodoro:stats", raw)
    S-->>R: true
    R-->>UI: ok
    Note over UI,S: при ошибке: console.warn + toast, отсчёт не прерывается
```

### Импорт резервной копии из файла

```mermaid
sequenceDiagram
    participant U as Пользователь
    participant UI as app.js
    participant R as TimerRepository
    participant S as JsonStore
    U->>UI: «Импорт данных» -> выбор .json
    UI->>R: importBackup(file) [async]
    R->>S: readFile(file)
    S->>S: FileReader.readAsText -> JSON.parse
    alt файл битый
        S-->>UI: DataError(INVALID_FORMAT) -> toast «ошибка формата»
    else формат верный
        S-->>R: parsed payload
        R->>R: проверка type=pomodoro-backup, validateSettings()
        R->>S: save("settings"), save("stats")
        UI->>UI: core.updateSettings(), render()
        UI->>U: toast «Данные импортированы»
    end
```

## 6. Проверка сценариев (по заданию)

| Сценарий | Как проверен | Результат |
|----------|--------------|-----------|
| Сохранение → перезапуск → загрузка | `node tests/core_check.js` [6–7]: общий драйвер, второй экземпляр хранилища | ✅ PASS: данные не изменились, сессия ядра пережила перезапуск |
| Ошибка формата (битый JSON) | запись битого значения в драйвер → `load` | ✅ PASS: `DataError(INVALID_FORMAT)` |
| Пустые данные | отсутствие ключа, пустая коллекция, пустой файл | ✅ PASS: fallback / пустой массив / `EMPTY_DATA` — без падения |
| Нет файла при импорте | `importBackup(null)` | ✅ PASS: `DataError(NO_FILE)` |
| «Зависшая» операция | хранилище с задержкой 80 мс при таймауте 10 мс | ✅ PASS: `DataError(TIMEOUT)` |
| Импорт в UI: битый файл | jsdom: `File('{oops')` → change | ✅ PASS: toast «не является корректным JSON» |
| Импорт в UI: корректная копия | jsdom: валидный `pomodoro-backup.json` | ✅ PASS: настройки 40/9/12/3 и статистика применены |

**Итог прогона `npm test`:**
- `node tests/core_check.js` — **53 PASS / 0 FAIL**
- `node tests/ui_smoke.js` — **28 PASS / 0 FAIL**

## 7. Артефакты дня

- Код слоя данных: `src/data/jsonStore.js`, `src/data/timerRepository.js`
- Интеграция UI: `src/ui/app.js`, кнопки экспорта/импорта в `index.html`
- `docs/day3/integration.md` (этот файл), `docs/day3/error_handling.md`
- Коммит `feat(data): …` и тег **`day3`**
