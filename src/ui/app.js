'use strict';

/* ==========================================================
   Слой: UI (контроллер)
   Связывает DOM (index.html) с ядром PomodoroCore и слоем данных
   (TimerRepository → JsonStore). Здесь живут только: DOM, таймер-тик,
   звук, уведомления и вывод сообщений об ошибках.
   ========================================================== */

(function () {
  /* ---------- Слой данных (асинхронный) ---------- */
  const repo = new TimerRepository();

  /* ---------- Состояние (создаётся в init после загрузки) ---------- */
  let core = null;
  let stats = null;
  let presets = [];          // пользовательские пресеты (режимы)
  let editingPresetId = null; // id редактируемого пресета (null — создание)
  let timerId = null;

  /* ---------- DOM ---------- */
  const el = {
    time: document.getElementById('time'),
    modeLabel: document.getElementById('modeLabel'),
    ring: document.getElementById('ring'),
    startPauseBtn: document.getElementById('startPauseBtn'),
    resetBtn: document.getElementById('resetBtn'),
    dots: document.getElementById('dots'),
    modesNav: document.querySelector('.modes'),
    todaySessions: document.getElementById('todaySessions'),
    todayMinutes: document.getElementById('todayMinutes'),
    totalSessions: document.getElementById('totalSessions'),
    totalMinutes: document.getElementById('totalMinutes'),
    clearStatsBtn: document.getElementById('clearStatsBtn'),
    setWork: document.getElementById('setWork'),
    setShort: document.getElementById('setShort'),
    setLong: document.getElementById('setLong'),
    setCycles: document.getElementById('setCycles'),
    setAutoStart: document.getElementById('setAutoStart'),
    setSound: document.getElementById('setSound'),
    setNotify: document.getElementById('setNotify'),
    resetSettingsBtn: document.getElementById('resetSettingsBtn'),
    exportBtn: document.getElementById('exportBtn'),
    importBtn: document.getElementById('importBtn'),
    importFile: document.getElementById('importFile'),
    toast: document.getElementById('toast'),
    tabs: document.querySelector('.tabs'),
    screenTimer: document.getElementById('screen-timer'),
    screenPresets: document.getElementById('screen-presets'),
    screenSettings: document.getElementById('screen-settings'),
    presetsList: document.getElementById('presetsList'),
    presetsEmpty: document.getElementById('presetsEmpty'),
    addPresetBtn: document.getElementById('addPresetBtn'),
    addPresetBtn2: document.getElementById('addPresetBtn2'),
    presetModal: document.getElementById('presetModal'),
    presetForm: document.getElementById('presetForm'),
    presetModalTitle: document.getElementById('presetModalTitle'),
    presetCancelBtn: document.getElementById('presetCancelBtn'),
    pName: document.getElementById('pName'),
    pWork: document.getElementById('pWork'),
    pShort: document.getElementById('pShort'),
    pLong: document.getElementById('pLong'),
    pCycles: document.getElementById('pCycles'),
    errName: document.getElementById('errName'),
    errWork: document.getElementById('errWork'),
    errShort: document.getElementById('errShort'),
    errLong: document.getElementById('errLong'),
    errCycles: document.getElementById('errCycles')
  };

  const RING_RADIUS = 115;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
  let toastTimer = null;

  /* ---------- Сообщения об ошибках (логирование + toast) ---------- */
  function toast(message, kind) {
    if (!el.toast) return;
    el.toast.textContent = message;
    el.toast.classList.toggle('error', kind === 'error');
    el.toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.toast.hidden = true; }, 5000);
  }

  function showError(e) {
    const msg = e && e.message ? e.message : String(e);
    console.warn('[Pomodoro] ' + msg);
    toast('Ошибка данных: ' + msg, 'error');
  }

  /* ---------- Вспомогательные ---------- */
  function fmt(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const m = String(Math.floor(total / 60)).padStart(2, '0');
    const s = String(total % 60).padStart(2, '0');
    return m + ':' + s;
  }

  function saveSettings() {
    repo.saveSettings(core.settings).catch(showError);
  }

  function saveStats() {
    repo.saveStats(stats).catch(showError);
  }

  /* ---------- Отрисовка ---------- */
  function render() {
    const snap = core.snapshot();
    const total = core.durationMs(snap.mode);

    document.documentElement.style.setProperty(
      '--accent',
      snap.mode === 'work' ? '#e8503a' : snap.mode === 'short' ? '#2fbf71' : '#3d8bfd'
    );

    el.time.textContent = fmt(snap.remaining);
    el.modeLabel.textContent = snap.modeLabel;
    document.title = fmt(snap.remaining) + ' — ' + snap.modeLabel;

    const progress = total > 0 ? snap.remaining / total : 0;
    el.ring.style.strokeDasharray = RING_CIRCUMFERENCE;
    el.ring.style.strokeDashoffset = RING_CIRCUMFERENCE * (1 - progress);

    el.startPauseBtn.textContent = snap.running
      ? 'Пауза'
      : snap.remaining >= total ? 'Старт' : 'Продолжить';

    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === snap.mode);
    });

    renderDots(snap.completed);
    renderStats();
  }

  function renderDots(completed) {
    const n = core.settings.pomodorosBeforeLong;
    if (el.dots.children.length !== n) {
      el.dots.innerHTML = '';
      for (let i = 0; i < n; i++) {
        const dot = document.createElement('span');
        dot.className = 'dot';
        el.dots.appendChild(dot);
      }
    }
    Array.prototype.forEach.call(el.dots.children, (dot, i) => {
      dot.classList.toggle('filled', i < completed);
    });
  }

  function renderStats() {
    const today = stats.getDay();
    const totals = stats.getTotals();
    el.todaySessions.textContent = today.sessions;
    el.todayMinutes.textContent = today.focusMinutes;
    el.totalSessions.textContent = totals.sessions;
    el.totalMinutes.textContent = totals.focusMinutes;
  }

  /* ---------- Управление таймером ---------- */
  function stopTicker() {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function start() {
    requestNotificationPermission();
    if (!core.start(Date.now())) return;
    stopTicker();
    timerId = setInterval(tick, 250);
    render();
  }

  function pause() {
    if (!core.pause(Date.now())) return;
    stopTicker();
    render();
  }

  function reset() {
    stopTicker();
    core.reset();
    render();
  }

  function tick() {
    const event = core.tick(Date.now());
    if (event.status === 'done') {
      stopTicker();
      handleIntervalEnd(event.completedInterval);
    }
    render();
  }

  function handleIntervalEnd(interval) {
    if (interval.sessionAdded) {
      stats.addSession(interval.focusMinutes);
      saveStats();
    }
    playBeep();
    showNotification(interval.finishedMode);
    if (core.settings.autoStart) start();
  }

  /* ---------- Звук (Web Audio API) ---------- */
  function playBeep() {
    if (!core.settings.sound) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const startAt = ctx.currentTime;
      [0, 0.35, 0.7].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.0001, startAt + offset);
        gain.gain.exponentialRampToValueAtTime(0.25, startAt + offset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, startAt + offset + 0.3);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(startAt + offset);
        osc.stop(startAt + offset + 0.32);
      });
      setTimeout(() => ctx.close(), 1600);
    } catch (e) { /* звук недоступен — не критично */ }
  }

  /* ---------- Фоновые уведомления ---------- */
  function requestNotificationPermission() {
    if (!core.settings.notifications) return;
    try {
      if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
      }
    } catch (e) { /* API недоступен */ }
  }

  function showNotification(finishedMode) {
    if (!core.settings.notifications) return;
    try {
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      const title = finishedMode === 'work' ? '🍅 Помодоро завершён' : '▶ Перерыв завершён';
      const body = finishedMode === 'work' ? 'Пора сделать перерыв!' : 'Пора вернуться к работе.';
      new Notification(title, { body: body, tag: 'pomodoro' });
    } catch (e) { /* API недоступен */ }
  }

  /* ---------- Настройки ---------- */
  function fillSettingsForm() {
    const s = core.settings;
    el.setWork.value = s.work;
    el.setShort.value = s.short;
    el.setLong.value = s.long;
    el.setCycles.value = s.pomodorosBeforeLong;
    el.setAutoStart.checked = s.autoStart;
    el.setSound.checked = s.sound;
    el.setNotify.checked = s.notifications;
  }

  function readSettingsFromForm() {
    core.updateSettings({
      work: el.setWork.value,
      short: el.setShort.value,
      long: el.setLong.value,
      pomodorosBeforeLong: el.setCycles.value,
      autoStart: el.setAutoStart.checked,
      sound: el.setSound.checked,
      notifications: el.setNotify.checked
    });
    saveSettings();
    fillSettingsForm();
    render();
  }

  /* ---------- Навигация между экранами ---------- */
  function showScreen(name) {
    el.screenTimer.hidden = name !== 'timer';
    el.screenPresets.hidden = name !== 'presets';
    el.screenSettings.hidden = name !== 'settings';
    document.querySelectorAll('.tab').forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.screen === name);
    });
    if (name === 'presets') renderPresets();
  }

  /* ---------- Экран «Режимы»: список, форма, валидация ---------- */

  /** Отрисовка списка пресетов и пустого состояния. */
  function renderPresets() {
    el.presetsList.innerHTML = '';
    const isEmpty = presets.length === 0;
    el.presetsEmpty.hidden = !isEmpty;
    el.presetsList.hidden = isEmpty;

    presets.forEach((preset) => {
      const card = document.createElement('div');
      card.className = 'preset-card';
      card.dataset.id = preset.id;

      const info = document.createElement('div');
      info.className = 'preset-info';
      const title = document.createElement('b');
      title.textContent = preset.name;
      const desc = document.createElement('span');
      desc.textContent = formatPreset(preset);
      info.appendChild(title);
      info.appendChild(desc);

      const actions = document.createElement('div');
      actions.className = 'preset-actions';

      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'apply';
      applyBtn.textContent = 'Применить';
      applyBtn.addEventListener('click', () => applyPreset(preset));

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.textContent = '✏️';
      editBtn.title = 'Редактировать';
      editBtn.addEventListener('click', () => openPresetModal(preset));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'danger';
      delBtn.textContent = '🗑';
      delBtn.title = 'Удалить';
      delBtn.addEventListener('click', () => deletePreset(preset));

      actions.appendChild(applyBtn);
      actions.appendChild(editBtn);
      actions.appendChild(delBtn);
      card.appendChild(info);
      card.appendChild(actions);
      el.presetsList.appendChild(card);
    });
  }

  /** Применение пресета → настройки ядра (связка UI с логикой и данными). */
  function applyPreset(preset) {
    core.updateSettings(presetToSettings(preset));
    saveSettings();
    fillSettingsForm();
    render();
    showScreen('timer');
    toast('✅ Режим «' + preset.name + '» применён');
  }

  /** Удаление пресета с подтверждением. */
  function deletePreset(preset) {
    if (!confirm('Удалить режим «' + preset.name + '»?')) return;
    presets = presets.filter((p) => p.id !== preset.id);
    repo.savePresets(presets).catch(showError);
    renderPresets();
    toast('Режим «' + preset.name + '» удалён');
  }

  /* ----- Форма пресета: валидация ввода ----- */
  const PRESET_FIELDS = [
    { input: 'pName', error: 'errName', name: 'name' },
    { input: 'pWork', error: 'errWork', name: 'work' },
    { input: 'pShort', error: 'errShort', name: 'short' },
    { input: 'pLong', error: 'errLong', name: 'long' },
    { input: 'pCycles', error: 'errCycles', name: 'cycles' }
  ];

  function clearPresetErrors() {
    PRESET_FIELDS.forEach((f) => {
      el[f.error].textContent = '';
      el[f.input].classList.remove('invalid');
    });
  }

  function showPresetErrors(errors) {
    clearPresetErrors();
    PRESET_FIELDS.forEach((f) => {
      if (errors[f.name]) {
        el[f.error].textContent = errors[f.name];
        el[f.input].classList.add('invalid');
      }
    });
  }

  function openPresetModal(preset) {
    editingPresetId = preset ? preset.id : null;
    el.presetModalTitle.textContent = preset ? 'Редактирование режима' : 'Новый режим';
    el.pName.value = preset ? preset.name : '';
    el.pWork.value = preset ? preset.work : 25;
    el.pShort.value = preset ? preset.short : 5;
    el.pLong.value = preset ? preset.long : 15;
    el.pCycles.value = preset ? preset.cycles : 4;
    clearPresetErrors();
    el.presetModal.hidden = false;
    el.pName.focus();
  }

  function closePresetModal() {
    el.presetModal.hidden = true;
    editingPresetId = null;
  }

  function submitPresetForm(e) {
    e.preventDefault();
    const raw = {
      name: el.pName.value,
      work: el.pWork.value,
      short: el.pShort.value,
      long: el.pLong.value,
      cycles: el.pCycles.value
    };

    const result = validatePreset(raw);
    if (!result.valid) {
      showPresetErrors(result.errors); // ошибки под каждым полем
      return;
    }

    try {
      if (editingPresetId) {
        const existing = presets.find((p) => p.id === editingPresetId);
        const updated = updatePreset(existing, raw);
        presets = presets.map((p) => (p.id === editingPresetId ? updated : p));
        toast('✅ Режим «' + updated.name + '» обновлён');
      } else {
        const created = createPreset(raw);
        presets = presets.concat([created]);
        toast('✅ Режим «' + created.name + '» создан');
      }
    } catch (err) {
      showError(err);
      return;
    }

    repo.savePresets(presets).catch(showError);
    closePresetModal();
    renderPresets();
  }

  /* ---------- Импорт / экспорт данных ---------- */
  function bindDataButtons() {
    el.exportBtn.addEventListener('click', async () => {
      try {
        const name = await repo.exportBackup();
        toast('✅ Экспорт: файл ' + name + ' скачан');
      } catch (e) {
        showError(e);
      }
    });

    el.importBtn.addEventListener('click', () => el.importFile.click());

    el.importFile.addEventListener('change', async () => {
      const file = el.importFile.files && el.importFile.files[0];
      try {
        const result = await repo.importBackup(file);
        core.updateSettings(result.settings);
        stats = new StatsTracker(result.stats);
        presets = result.presets || [];
        saveSettings();
        saveStats();
        fillSettingsForm();
        render();
        renderPresets();
        toast('✅ Данные импортированы из файла');
      } catch (e) {
        showError(e);
      }
      el.importFile.value = '';
    });
  }

  /* ---------- Обработчики событий ---------- */
  function bindEvents() {
    el.startPauseBtn.addEventListener('click', () => {
      core.running ? pause() : start();
    });

    el.resetBtn.addEventListener('click', reset);

    el.modesNav.addEventListener('click', (e) => {
      const btn = e.target.closest('.mode-btn');
      if (!btn) return;
      stopTicker();
      core.switchMode(btn.dataset.mode);
      render();
    });

    [el.setWork, el.setShort, el.setLong, el.setCycles,
     el.setAutoStart, el.setSound, el.setNotify].forEach((input) => {
      input.addEventListener('change', readSettingsFromForm);
    });

    el.resetSettingsBtn.addEventListener('click', () => {
      core.updateSettings(DEFAULTS);
      saveSettings();
      fillSettingsForm();
      render();
    });

    el.clearStatsBtn.addEventListener('click', () => {
      if (!confirm('Сбросить всю статистику?')) return;
      stats.clear();
      saveStats();
      renderStats();
    });

    bindDataButtons();

    /* Навигация между экранами */
    el.tabs.addEventListener('click', (e) => {
      const tab = e.target.closest('.tab');
      if (!tab) return;
      showScreen(tab.dataset.screen);
    });

    /* Пресеты: открытие формы, отправка, закрытие */
    el.addPresetBtn.addEventListener('click', () => openPresetModal(null));
    el.addPresetBtn2.addEventListener('click', () => openPresetModal(null));
    el.presetCancelBtn.addEventListener('click', closePresetModal);
    el.presetForm.addEventListener('submit', submitPresetForm);
    el.presetModal.addEventListener('click', (e) => {
      if (e.target === el.presetModal) closePresetModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !el.presetModal.hidden) closePresetModal();
    });
    /* Очистка ошибки поля, как только пользователь начал исправлять */
    PRESET_FIELDS.forEach((f) => {
      el[f.input].addEventListener('input', () => {
        el[f.error].textContent = '';
        el[f.input].classList.remove('invalid');
      });
    });

    document.addEventListener('keydown', (e) => {
      // BUG-002: при открытой форме пресета горячие клавиши таймера неактивны
      if (!el.presetModal.hidden) return;
      if (e.target.matches('input, textarea, select')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        core.running ? pause() : start();
      } else if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') {
        reset();
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && core.running) tick();
    });
  }

  /* ---------- Диагностика запуска (см. index.html, окно «не удалось запустить») ---------- */
  function noteBootError(e) {
    try {
      const msg = e && e.message ? e.message : String(e);
      if (window.__pomodoroBoot) window.__pomodoroBoot.errors.push(msg);
      console.error('[Pomodoro boot]', msg);
    } catch (ignore) { /* диагностика не должна ломать запуск */ }
  }

  /* ---------- Инициализация: загрузка данных → ядро → UI ---------- */
  async function init() {
    try {
      const settings = await repo.loadSettings(DEFAULTS);
      stats = await repo.loadStats();
      core = new PomodoroCore(settings);
    } catch (e) {
      // Данные не читаются — работаем на дефолтах, но сообщаем об ошибке
      showError(e);
      core = new PomodoroCore(DEFAULTS);
      stats = new StatsTracker({});
    }
    try {
      presets = await repo.loadPresets();
    } catch (e) {
      showError(e);
      presets = [];
    }
    try {
      fillSettingsForm();
      render();
      renderPresets();
      bindEvents();
      window.__pomodoroBooted = true;   // приложение готово — баннер не показывается
    } catch (e) {
      // Сбой на этапе интерфейса: показываем причину пользователю
      noteBootError(e);
      showError(e);
    }
  }

  init().catch((e) => { noteBootError(e); showError(e); });
})();
