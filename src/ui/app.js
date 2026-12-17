'use strict';

/* ==========================================================
   Слой: UI (контроллер)
   Связывает DOM (index.html) с ядром PomodoroCore и слоем данных.
   Здесь живут только: DOM, таймер-тик, звук и уведомления.
   Вся бизнес-логика — в src/core/, сохранение — в src/data/.
   ========================================================== */

(function () {
  /* ---------- Слой данных ---------- */
  const storage = new PersistentStorage('pomodoro');

  /* ---------- Ядро и статистика ---------- */
  const core = new PomodoroCore(storage.get('settings', DEFAULTS));
  const stats = new StatsTracker(storage.get('stats', {}));

  let timerId = null; // id setInterval для тиков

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
    resetSettingsBtn: document.getElementById('resetSettingsBtn')
  };

  const RING_RADIUS = 115;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

  /* ---------- Вспомогательные ---------- */
  function fmt(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const m = String(Math.floor(total / 60)).padStart(2, '0');
    const s = String(total % 60).padStart(2, '0');
    return m + ':' + s;
  }

  function saveSettings() {
    storage.set('settings', core.settings);
  }

  function saveStats() {
    storage.set('stats', stats.toJSON());
  }

  /* ---------- Отрисовка ---------- */
  function render() {
    const snap = core.snapshot();
    const total = core.durationMs(snap.mode);

    // Акцентный цвет текущего режима
    document.documentElement.style.setProperty(
      '--accent',
      snap.mode === 'work' ? '#e8503a' : snap.mode === 'short' ? '#2fbf71' : '#3d8bfd'
    );

    el.time.textContent = fmt(snap.remaining);
    el.modeLabel.textContent = snap.modeLabel;
    document.title = fmt(snap.remaining) + ' — ' + snap.modeLabel;

    // Круговой индикатор: полное кольцо в начале интервала, пустое в конце
    const progress = total > 0 ? snap.remaining / total : 0;
    el.ring.style.strokeDasharray = RING_CIRCUMFERENCE;
    el.ring.style.strokeDashoffset = RING_CIRCUMFERENCE * (1 - progress);

    // Кнопка старт/пауза
    el.startPauseBtn.textContent = snap.running
      ? 'Пауза'
      : snap.remaining >= total ? 'Старт' : 'Продолжить';

    // Активный режим в навигации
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

  /* ---------- Обработка завершения интервала ---------- */
  function handleIntervalEnd(interval) {
    if (interval.sessionAdded) {
      stats.addSession(interval.focusMinutes);
      saveStats();
    }

    playBeep();
    showNotification(interval.finishedMode);

    if (core.settings.autoStart) start();
  }

  /* ---------- Звуковой сигнал (Web Audio API, без внешних файлов) ---------- */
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
    // Валидация — внутри ядра (validateSettings)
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
    fillSettingsForm(); // подтягиваем значения, приведённые к валидным
    render();
  }

  /* ---------- Обработчики событий ---------- */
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

  /* Горячие клавиши: Space — старт/пауза, R — сброс */
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea, select')) return;
    if (e.code === 'Space') {
      e.preventDefault();
      core.running ? pause() : start();
    } else if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') {
      reset();
    }
  });

  /* Точность после ухода вкладки в фон: пересчитываем остаток при возврате */
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && core.running) tick();
  });

  /* ---------- Инициализация ---------- */
  fillSettingsForm();
  render();
})();
