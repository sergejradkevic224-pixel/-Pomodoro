# Архитектура программного модуля «Таймер Pomodoro»

**День 3. Проектирование и разработка программного модуля**
Модуль: ядро таймера Pomodoro с бизнес-логикой (слой UI / данные отделены).

---

## 1. Слои приложения

| Слой | Файлы | Ответственность |
|------|-------|-----------------|
| **UI (представление)** | `index.html` | Разметка и стили — что видит пользователь |
| **UI (контроллер)** | `src/ui/app.js` | DOM-события, тик интервала (setInterval), звук, уведомления |
| **Бизнес-логика (ядро)** | `src/core/pomodoroCore.js` | Машина состояний таймера: режимы, интервалы, цикл помодор |
| **Бизнес-логика** | `src/core/stats.js` | Учёт статистики сессий (сегодня / всего) |
| **Бизнес-логика** | `src/core/validation.js` | Валидация и приведение настроек к допустимым значениям |
| **Данные** | `src/data/storage.js` | Сохранение/чтение данных (localStorage + память) |

**Ключевое правило:** ядро (`src/core/`) не знает про DOM, браузерные API и таймеры —
время передаётся в него снаружи параметром `now`. Поэтому ядро запускается и
тестируется в Node.js без браузера (`tests/core_check.js`).

```
┌─────────────────────────── UI-слой ───────────────────────────┐
│  index.html        разметка + стили (представление)           │
│  src/ui/app.js     контроллер: DOM, setInterval,              │
│                    звук (Web Audio), уведомления              │
└──────────┬──────────────────────────────┬─────────────────────┘
           │ управляет (start/tick/…)      │ читает и пишет
┌──────────▼─────────────────────┐  ┌──────▼─────────────────────┐
│  Ядро (src/core/)              │  │  Данные (src/data/)        │
│  ┌───────────────────────────┐ │  │  ┌───────────────────────┐ │
│  │ PomodoroCore              │ │  │  │ PersistentStorage     │ │
│  │  режимы, интервалы,       │ │  │  │  localStorage         │ │
│  │  цикл помодор, tick()     │ │  │  │  + кэш в памяти       │ │
│  ├───────────────────────────┤ │  │  └───────────────────────┘ │
│  │ StatsTracker              │ │  └────────────────────────────┘
│  │  сессии, минуты, итоги    │ │
│  ├───────────────────────────┤ │
│  │ validateSettings()        │ │
│  │  диапазоны и дефолты      │ │
│  └───────────────────────────┘ │
└────────────────────────────────┘
```

---

## 2. Диаграмма классов

```mermaid
classDiagram
    class PomodoroCore {
        -object settings
        -string mode
        -number remaining
        -boolean running
        -number completed
        +start(now) boolean
        +pause(now) boolean
        +reset()
        +switchMode(mode)
        +tick(now) object
        +complete() object
        +updateSettings(raw) object
        +snapshot() object
        +durationMs(mode) number
    }
    class StatsTracker {
        -object stats
        +addSession(focusMinutes, key) object
        +getDay(key) object
        +getTotals() object
        +clear()
        +toJSON() object
        +todayKey(date) string$
    }
    class PersistentStorage {
        -string namespace
        -object memory
        +get(key, fallback) any
        +set(key, value)
    }
    class validateSettings {
        <<function>>
        +validateSettings(raw) object
    }
    class AppUI {
        <<controller>>
        -render()
        -tick()
        -handleIntervalEnd()
        -readSettingsFromForm()
    }

    PomodoroCore ..> validateSettings : использует
    AppUI --> PomodoroCore : управляет состоянием
    AppUI --> StatsTracker : учитывает сессии
    AppUI --> PersistentStorage : сохраняет настройки и статистику
    StatsTracker ..> PersistentStorage : сериализация toJSON
```

Текстовое описание (если диаграмма не отображается):

```
PomodoroCore (ядро)
 ├── settings      — валидированные настройки (через validateSettings)
 ├── mode          — 'work' | 'short' | 'long'
 ├── remaining     — остаток интервала, мс
 ├── running       — идёт ли отсчёт
 ├── completed     — завершённых помодор в цикле
 ├── start/pause/reset/switchMode/tick — управление
 └── complete()    — переход: работа→перерыв, после N→длинный перерыв

StatsTracker
 ├── stats         — { 'ГГГГ-ММ-ДД': { sessions, focusMinutes } }
 └── addSession / getDay / getTotals / clear / toJSON

PersistentStorage
 ├── namespace     — префикс ключей ('pomodoro')
 ├── get/set       — localStorage, при отказе — кэш в памяти
 └── memory        — запасной вариант (приватный режим, тесты)

AppUI (app.js) — связывает всё вместе, не содержит бизнес-правил
```

---

## 3. Диаграммы последовательности (ключевые сценарии)

### Сценарий 1. Рабочая сессия до завершения

```mermaid
sequenceDiagram
    participant U as Пользователь
    participant UI as app.js
    participant C as PomodoroCore
    participant S as StatsTracker
    participant D as PersistentStorage
    U->>UI: нажимает «Старт»
    UI->>C: start(Date.now())
    C-->>UI: true (отсчёт запущен)
    loop каждые 250 мс
        UI->>C: tick(Date.now())
        C-->>UI: {status: running, remaining}
        UI->>UI: обновить дисплей и кольцо
    end
    C-->>UI: {status: done, completedInterval}
    UI->>S: addSession(25)
    UI->>D: set("stats", stats.toJSON())
    UI->>UI: звук + уведомление + render()
    Note over UI,C: автостарт выкл. — ждём нажатия «Старт»
```

### Сценарий 2. Переключение режима пользователем

```mermaid
sequenceDiagram
    participant U as Пользователь
    participant UI as app.js
    participant C as PomodoroCore
    U->>UI: клик по «Перерыв»
    UI->>UI: stopTicker() — остановить setInterval
    UI->>C: switchMode("short")
    C-->>UI: mode=short, remaining=5 мин, running=false
    UI->>UI: render() — обновить кнопки и дисплей
```

### Сценарий 3. Изменение настроек с валидацией

```mermaid
sequenceDiagram
    participant U as Пользователь
    participant UI as app.js
    participant C as PomodoroCore
    participant D as PersistentStorage
    U->>UI: вводит «Работа, мин» = 9999, blur
    UI->>C: updateSettings(сырые значения)
    C->>C: validateSettings() → work = 180 (предел)
    C-->>UI: валидированные настройки
    UI->>D: set("settings", ...)
    UI->>UI: перезаполнить форму (180) + render()
```

---

## 4. Как ядро обрабатывает состояние (машина состояний)

```
                 start(now)
      ┌──────────────────────────┐
      │                          ▼
 ┌────┴────┐  switchMode   ┌──────────┐
 │  reset  │◄──────────────│          │
 │(пауза)  │               │  running │
 └────┬────┘               │  (отсчёт)│
      │ start              └────┬─────┘
      │        tick(now): остаток > 0
      │◄────────────────────────┤
      │                         │ остаток ≤ 0 → complete()
      │                         ▼
      │               ┌─────────────────────┐
      │               │ работа → перерыв    │
      │               │ перерыв → работа    │
      │               │ после N помодор →   │
      │               │ длинный перерыв     │
      │               │ длинный → сброс счётчика
      │               └─────────────────────┘
      └──────────────────────────────────────
```

## 5. Принципы проектирования

- **Единственная ответственность:** каждый модуль — одна причина изменения (логика / хранение / UI).
- **Отсутствие зависимостей вниз:** ядро не импортирует DOM и браузерные API → тестируемо в Node.
- **Инъекция зависимостей:** `StatsTracker` и `PomodoroCore` получают данные через конструктор — тесты передают свои.
- **Валидация в одной точке:** все настройки проходят через `validateSettings()` — и из формы, и из хранилища.
- **Читаемость:** осмысленные имена (`completedInterval`, `focusMinutes`), JSDoc-комментарии к публичным методам.

## 6. Точки расширения (на будущее)

- Новый режим (например, «длинная работа») → добавить ключ в `MODES` и лимит в `SETTINGS_LIMITS`.
- Экспорт статистики → метод `toJSON()` у `StatsTracker` уже готов.
- Плагины сигналов (вибрация, мессенджер) → обработчик в `handleIntervalEnd()` UI-слоя.
