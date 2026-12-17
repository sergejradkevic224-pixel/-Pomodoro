# Руководство программиста — Таймер Pomodoro

Версия: v1.0 · Стек: чистые HTML5 / CSS3 / JavaScript (ES6), без фреймворков и сборки.

---

## 1. Структура проекта

```
Pomodoro/
├── index.html                 # единственная страница: разметка + стили
├── package.json               # скрипты запуска и тестов, dev-зависимости
├── README.md                  # обзор проекта
├── src/
│   ├── core/                  # ядро бизнес-логики (БЕЗ DOM и браузерных API)
│   │   ├── pomodoroCore.js    #   машина состояний: режимы, интервалы, цикл, tick(now)
│   │   ├── stats.js           #   StatsTracker: сессии, минуты, агрегаты, todayKey()
│   │   ├── validation.js      #   validateSettings(): дефолты, диапазоны, приведение типов
│   │   └── presets.js         #   модель пресетов: validatePreset(), createPreset(), presetToSettings()
│   ├── data/                  # слой данных (localStorage + файлы)
│   │   ├── jsonStore.js       #   JsonStore: асинхронный JSON, драйверы, таймауты, DataError
│   │   └── timerRepository.js #   TimerRepository: настройки/статистика/пресеты, buildBackup()/applyBackup()
│   └── ui/
│       └── app.js             # контроллер: навигация, тик setInterval, звук, уведомления, формы, hotkeys
├── tests/                     # автотесты (Node, без браузера и сети)
│   ├── unit_tests.js          #   unit-тесты 5 ключевых функций (42 проверки)
│   ├── core_check.js          #   интеграционные проверки ядра и данных (80 проверок)
│   └── ui_smoke.js            #   смоук-тесты UI в jsdom (65 проверок)
├── scripts/
│   ├── make_screenshots.js    # генерация скриншотов экранов (Playwright)
│   └── repro_bug001.js        # браузерная проверка фикса BUG-001 (день 7)
└── docs/                      # документация (см. раздел 6)
```

**Правило слоёв:** `src/core/` не знает про DOM, localStorage, таймеры браузера —
текущее время приходит параметром `now`. Поэтому ядро запускается и тестируется
в чистом Node.js. `src/data/` асинхронен и принимает драйвер хранилища
(латентность можно подменить — тестируются таймауты). `src/ui/app.js` — единственный
файл, который трогает DOM.

Порядок подключения скриптов в `index.html` (глобальные `window`-объекты):
`validation → stats → presets → pomodoroCore → jsonStore → timerRepository → app`.

---

## 2. Зависимости

**Рантайм:** ни одной — приложение работает «как есть», без `npm install`.

**Dev-зависимости** (только для тестов и скриншотов):

| Пакет | Зачем |
|-------|-------|
| `jsdom` | DOM-окружение для `tests/ui_smoke.js` |
| `playwright` (+ Chromium) | браузерные проверки и скриншоты |

Установка окружения:
```bash
npm install
npx playwright install chromium   # один раз, для скриншотов/браузерных тестов
```

---

## 3. Сборка и запуск

Сборки нет принципиально: ES6-модули не используются, скрипты подключены
тегами `<script src>` в фиксированном порядке — результат и есть релиз.

```bash
npm start          # python3 -m http.server 8000 → http://localhost:8000
# либо любой статический сервер: npx serve ., php -S localhost:8000 …
# либо открыть index.html напрямую (file://) — работает, кроме个别 ограничений
#     браузеров на уведомления
```

Кодировка — UTF-8, внешних CDN/шрифтов нет, интернет не требуется.

---

## 4. Тесты

```bash
npm test           # полный прогон: unit + ядро + UI  → 187 проверок
npm run test:unit  # только unit-тесты (5 ключевых функций, <1 с)
```

| Набор | Файл | Покрытие | Результат |
|-------|------|----------|-----------|
| Unit | `tests/unit_tests.js` | `validateSettings`, `validatePreset`, `PomodoroCore.tick`, `StatsTracker`, `JsonStore` — независимые, без DOM/сети | 42 PASS / 0 FAIL |
| Интеграция | `tests/core_check.js` | репозиторий, валидация, полный цикл таймера, статистика, файлы/ошибки, резервная копия (секции [1]–[10]) | 80 PASS / 0 FAIL |
| Смоук UI | `tests/ui_smoke.js` | навигация, таймер, формы, пресеты, экспорт/импорт, hotkeys (сценарии S1–S15b) | 65 PASS / 0 FAIL |

Как тестировать UI без браузера: `ui_smoke.js` склеивает `src/**` в один
`window.eval` поверх jsdom и прогоняет сценарии по DOM-событиям; FileReader и
`URL.createObjectURL` эмулируются подменами. Сценарии: S1–S15 + S14b. Браузерные проверки — через
Playwright при поднятом `npm start` (`scripts/*.js`).

Правила тестов: независимость (каждый тест создаёт своё хранилище `MemoryDriver`),
быстрота (без сети и sleep), отсутствие ложной зависимости от порядка.

---

## 5. Ключевые конвенции и точки расширения

- **Формат резервной копии:** `{ type: "pomodoro-backup", version: 1, exportedAt, settings, stats, presets }`.
  Присвоение `type` — обязательная проверка при импорте (`applyBackup()`).
  Старые копии без `presets` поддерживаются (пресеты не трогаются).
- **Хранение:** ключи `pomodoro:settings|stats|presets` в localStorage (через `JsonStore` c namespace `pomodoro`).
- **Ошибки:** единый класс `DataError` с кодами `NO_FILE`, `INVALID_FORMAT`, `EMPTY_DATA`, `ENV_UNSUPPORTED`, `TIMEOUT`, `READ_ERROR`/`WRITE_ERROR`; UI показывает их текст в toast.
- **Валидация:** всё, что приходит «снаружи» (формы, файлы, localStorage), проходит `validateSettings` / `validatePreset` — диапазоны зажимаются, мусор заменяется дефолтами.
- **Новая функция:** логику — в `src/core/` (чистая, покрывается unit-тестами), привязку к DOM — в `src/ui/app.js`, проверку — в `tests/`.

Типовой цикл правок:
1. реализация в `src/`;
2. unit/integration-проверка в `tests/`;
3. `npm test` — 0 FAIL;
4. Conventional Commits по-русски (`feat:`, `fix:`, `docs:`, `test:`), теги `dayN`/`vX.Y`.

---

## 6. Документация проекта

| Файл | Содержание |
|------|------------|
| `README.md` | обзор, запуск, структура |
| `docs/user_guide.md` | руководство пользователя (день 8) |
| `docs/programmer_guide.md` | этот файл (день 8) |
| `docs/day1/ТЗ_v1.md`, `user_stories.md`, `WBS_и_план.xlsx`, `risks.md` | аналитика |
| `docs/day2/architecture.md`, `manual_check.md` | архитектура, протокол проверки |
| `docs/day3/integration.md`, `error_handling.md` | слой данных, обработка ошибок |
| `docs/day6/ui_description.md`, `wireframes/`, `screens/` | интерфейс |
| `docs/day7/test_plan.md`, `test_cases.md`, `bug_reports.md`, `screens/` | тестирование |
| `docs/why-html.md` | обоснование выбора стека |

Источник правды по требованиям — `docs/day1/ТЗ_v1.md`. Итоговый отчёт по
практике и презентация к защите готовятся отдельно (вне репозитория — отчёт;
презентация `docs/presentation.pptx` — в репозитории).
