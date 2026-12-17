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
    toast: document.getElementById('toast')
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
        saveSettings();
        saveStats();
        fillSettingsForm();
        render();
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

    document.addEventListener('keydown', (e) => {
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
    fillSettingsForm();
    render();
    bindEvents();
  }

  init().catch(showError);
})();
