(() => {
  'use strict';

  // ==================== ГЕНЕРАЦІЯ ПОСТІЙНОГО ID МАЯЧКА ПРИСТРОЮ ====================
  function getOrCreateTrackId() {
    const key = 'miy_zakhyst_track_id';
    let id = localStorage.getItem(key);
    if (!id) {
      const rand = Math.random().toString(36).substring(2, 8).toUpperCase();
      id = `MZ-${rand}`;
      localStorage.setItem(key, id);
    }
    return id;
  }

  // ==================== СТАН ЗАСТОСУНКУ ====================
  const state = {
    trackId: getOrCreateTrackId(),
    sosActive: false,
    isSpeaking: false,
    gpsWatchId: null,
    beaconInterval: null,
    wakeLockSentinel: null,
    lastCoordsObj: null,
    currentScenario: 'street',
    isRecording: false,
    mediaStream: null,
    audioContext: null,
    fullSessionRecorder: null,
    fullSessionChunks: [],
    audioCycleTimer: null,
    timerInterval: null,
    recordingStartedAt: null,
    conversationHistory: [],
    deferredInstallPrompt: null,
    directoryHandle: null,
    lastLocation: null
  };

  const SCENARIO_LABELS = {
    street: 'Зупинка на вулиці',
    auto: 'Зупинка авто'
  };

  // ==================== DOM ЕЛЕМЕНТИ ====================
  const stealthOverlay = document.getElementById('stealth-overlay');
  const stealthModeBtn = document.getElementById('stealth-mode-btn');
  const sosShareBtn = document.getElementById('sos-share-btn');

  const welcomeScreen = document.getElementById('welcome-screen');
  const mainScreen = document.getElementById('main-screen');
  const startAppBtn = document.getElementById('start-app-btn');
  const welcomeCardTrigger = document.getElementById('welcome-card-trigger');
  const installAndroidBtn = document.getElementById('install-android-btn');
  const iosGuideBtn = document.getElementById('ios-guide-btn');
  const installHintBox = document.getElementById('install-hint-box');

  const activeScenarioBadge = document.getElementById('active-scenario-badge');
  const scenarioChips = document.querySelectorAll('.scenario-chip:not(.disabled)');
  const subTabs = document.querySelectorAll('.sub-tab');
  const tabViews = document.querySelectorAll('.tab-view');

  const shieldBtn = document.getElementById('shield-btn');
  const shieldBtnLabel = document.getElementById('shield-btn-label');
  const statusText = document.getElementById('status-text');
  const cameraPreview = document.getElementById('camera-preview');
  const cameraPlaceholder = document.getElementById('camera-placeholder');
  const cameraLawBanner = document.getElementById('camera-law-banner');
  const recIndicator = document.getElementById('rec-indicator');
  const recTimer = document.getElementById('rec-timer');

  const grantAllPermsBtn = document.getElementById('grant-all-perms-btn');
  const permMicBadge = document.getElementById('perm-mic-badge');
  const permCamBadge = document.getElementById('perm-cam-badge');
  const permGpsBadge = document.getElementById('perm-gps-badge');
  const permBeaconBadge = document.getElementById('perm-beacon-badge');

  const aiLiveCard = document.getElementById('ai-live-card');
  const aiSignalBadge = document.getElementById('ai-signal-badge');
  const aiChunkStatus = document.getElementById('ai-chunk-status');
  const aiTranscriptBox = document.getElementById('ai-transcript-box');
  const aiVerdictText = document.getElementById('ai-verdict-text');
  const aiActionText = document.getElementById('ai-action-text');
  const aiScriptText = document.getElementById('ai-script-text');
  const speakNowBtn = document.getElementById('speak-now-btn');
  const voicePrompterBtn = document.getElementById('voice-prompter-btn');
  const presetBtns = document.querySelectorAll('.preset-btn');

  const logsList = document.getElementById('logs-list');
  const clearLogsBtn = document.getElementById('clear-logs-btn');

  const recordsList = document.getElementById('records-list');
  const recordsCountPill = document.getElementById('records-count-pill');
  const menuRecordsBadge = document.getElementById('menu-records-badge');
  const openRecordsQuickBtn = document.getElementById('open-records-quick-btn');
  const linkDeviceFolderBtn = document.getElementById('link-device-folder-btn');
  const folderLocationLabel = document.getElementById('folder-location-label');

  const menuOverlay = document.getElementById('menu-overlay');
  const menuOpenBtn = document.getElementById('menu-open-btn');
  const menuCloseBtn = document.getElementById('menu-close-btn');
  const menuCopyTrackBtn = document.getElementById('menu-copy-track-btn');
  const menuOpenFolderBtn = document.getElementById('menu-open-folder-btn');
  const menuPickFsBtn = document.getElementById('menu-pick-fs-btn');
  const menuRequestPermsBtn = document.getElementById('menu-request-perms-btn');
  const backToWelcomeBtn = document.getElementById('back-to-welcome-btn');
  const resetCacheBtn = document.getElementById('reset-cache-btn');

  const optVideoEnabled = document.getElementById('opt-video-enabled');
  const optGpsEnabled = document.getElementById('opt-gps-enabled');
  const optAutosaveEnabled = document.getElementById('opt-autosave-enabled');
  const optAiEnabled = document.getElementById('opt-ai-enabled');
  const optTtsEnabled = document.getElementById('opt-tts-enabled');

  // ==================== WAKELOCK + ФОНОВА МЕДІАСЕСІЯ + ЧОРНИЙ ЕКРАН ====================
  async function enableWakeLock() {
    if (!('wakeLock' in navigator)) return;
    try {
      state.wakeLockSentinel = await navigator.wakeLock.request('screen');
    } catch {
      // Ігноруємо, якщо батарея критично розряджена або заборонено ОС
    }
  }

  function releaseWakeLock() {
    if (state.wakeLockSentinel) {
      state.wakeLockSentinel.release().catch(() => {});
      state.wakeLockSentinel = null;
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && (state.isRecording || state.sosActive)) {
      enableWakeLock();
    }
  });

  function setupBackgroundMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: 'Мій Захист — Активна фіксація',
        artist: 'GPS-маячок та аудіоконтроль',
        album: 'Мобільна Безпека'
      });
      navigator.mediaSession.playbackState = 'playing';
    } catch {
      // Ігноруємо на старих браузерах
    }
  }

  stealthModeBtn.addEventListener('click', async () => {
    await enableWakeLock();
    if (!state.isRecording) {
      await startProtection();
    }
    stealthOverlay.classList.remove('hidden');
  });

  let stealthTapCount = 0;
  let stealthTapTimer = null;
  stealthOverlay.addEventListener('click', () => {
    stealthTapCount += 1;
    clearTimeout(stealthTapTimer);
    if (stealthTapCount >= 3) {
      stealthTapCount = 0;
      stealthOverlay.classList.add('hidden');
      return;
    }
    stealthTapTimer = setTimeout(() => {
      stealthTapCount = 0;
    }, 900);
  });

  // ==================== ЖИВИЙ GPS-МАЯЧОК ТА КНОПКА SOS ====================
  function getTrackingUrl() {
    return `${window.location.origin}/track/${state.trackId}`;
  }

  async function sendBeaconUpdate(eventText = '') {
    if (!optGpsEnabled.checked) return;
    try {
      const payload = {
        trackId: state.trackId,
        sosActive: state.sosActive,
        scenarioLabel: SCENARIO_LABELS[state.currentScenario],
        lastEvent: eventText || undefined
      };
      if (state.lastCoordsObj) {
        payload.lat = state.lastCoordsObj.lat;
        payload.lon = state.lastCoordsObj.lon;
        payload.accuracy = state.lastCoordsObj.accuracy;
        payload.speedKmh = state.lastCoordsObj.speedKmh;
      }

      const res = await fetch('/api/track/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        permBeaconBadge.textContent = state.sosActive ? 'Маячок: SOS' : 'Маячок: Активний';
        permBeaconBadge.classList.add('ok');
      }
    } catch {
      permBeaconBadge.textContent = 'Маячок: Офлайн';
    }
  }

  function startLiveGpsBeacon() {
    if (!optGpsEnabled.checked || !('geolocation' in navigator)) return;

    if (state.gpsWatchId === null) {
      state.gpsWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          const speedKmh = pos.coords.speed ? pos.coords.speed * 3.6 : 0;
          state.lastCoordsObj = {
            lat,
            lon,
            accuracy: pos.coords.accuracy,
            speedKmh
          };
          state.lastLocation = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
          setPermBadge(permGpsBadge, 'GPS', 'granted');
        },
        () => {
          setPermBadge(permGpsBadge, 'GPS', 'denied');
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
      );
    }

    sendBeaconUpdate();
    if (!state.beaconInterval) {
      state.beaconInterval = setInterval(() => {
        sendBeaconUpdate();
      }, 10000);
    }
  }

  function stopLiveGpsBeaconIfIdle() {
    if (state.isRecording || state.sosActive) return;
    if (state.gpsWatchId !== null) {
      navigator.geolocation.clearWatch(state.gpsWatchId);
      state.gpsWatchId = null;
    }
    if (state.beaconInterval) {
      clearInterval(state.beaconInterval);
      state.beaconInterval = null;
    }
    permBeaconBadge.textContent = 'Маячок: Пауза';
  }

  sosShareBtn.addEventListener('click', async () => {
    state.sosActive = true;
    sosShareBtn.classList.add('sos-active');
    sosShareBtn.textContent = '🆘 SOS АКТИВНИЙ (Надіслати ще)';
    await enableWakeLock();
    startLiveGpsBeacon();
    await sendBeaconUpdate('🆘 Користувач активував тривожний GPS-маячок SOS!');

    const trackUrl = getTrackingUrl();
    const shareMessage = `🆘 ТРИВОГА! Мене зупинили / везуть. Відстежуй моє місцезнаходження та маршрут у реальному часі тут: ${trackUrl}`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Мій Захист — Екстрений GPS-маячок',
          text: shareMessage,
          url: trackUrl
        });
        statusText.textContent = 'SOS-посилання надіслано. Маячок передає координати кожні 10 сек.';
        return;
      } catch {
        // Якщо користувач закрив вікно поділитися — копіюємо в буфер
      }
    }

    try {
      await navigator.clipboard.writeText(shareMessage);
      statusText.textContent = `Посилання SOS скопійовано! Вставте його у Telegram/Viber/SMS: ${trackUrl}`;
    } catch {
      alert(`Передайте це посилання близькій людині:\n${trackUrl}`);
    }
  });

  menuCopyTrackBtn.addEventListener('click', async () => {
    startLiveGpsBeacon();
    const trackUrl = getTrackingUrl();
    try {
      await navigator.clipboard.writeText(trackUrl);
      statusText.textContent = `Посилання живого GPS-маячка скопійовано: ${trackUrl}`;
    } catch {
      alert(`Ваше посилання живого GPS-маячка:\n${trackUrl}`);
    }
    closeMenu();
  });

  // ==================== ГОЛОСОВИЙ СУФЛЕР (ІЗ ЗАХИСТОМ ВІД САМОПРОСЛУХОВУВАННЯ) ====================
  function speakUkrainianPhrase(textToSpeak) {
    if (!('speechSynthesis' in window) || !textToSpeak) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(textToSpeak);
      utterance.lang = 'uk-UA';
      utterance.rate = 1.05;
      state.isSpeaking = true;
      utterance.onend = () => {
        setTimeout(() => {
          state.isSpeaking = false;
        }, 600);
      };
      utterance.onerror = () => {
        state.isSpeaking = false;
      };
      window.speechSynthesis.speak(utterance);
    } catch {
      state.isSpeaking = false;
    }
  }

  voicePrompterBtn.addEventListener('click', () => {
    optTtsEnabled.checked = !optTtsEnabled.checked;
    voicePrompterBtn.classList.toggle('is-on', optTtsEnabled.checked);
    statusText.textContent = optTtsEnabled.checked
      ? 'Голосовий суфлер увімкнено (озвучення порад).'
      : 'Голосовий суфлер вимкнено.';
  });

  optTtsEnabled.addEventListener('change', () => {
    voicePrompterBtn.classList.toggle('is-on', optTtsEnabled.checked);
  });

  speakNowBtn.addEventListener('click', () => {
    const cleanText = aiScriptText.textContent.replace(/[«»"]/g, '').trim();
    speakUkrainianPhrase(cleanText);
  });

  // ==================== СВІТЛОФОР ЗАКОННОСТІ (ЧЕРВОНИЙ / ЖОВТИЙ / ЗЕЛЕНИЙ) ====================
  function applyLegalSignalUI({ status, verdict, action, script }) {
    aiLiveCard.classList.remove('status-danger', 'status-warning', 'status-safe', 'status-neutral');

    if (status === 'danger') {
      aiLiveCard.classList.add('status-danger');
      aiSignalBadge.textContent = '⚠️ ПОРУШЕННЯ / НЕБЕЗПЕКА';
      if ('vibrate' in navigator) {
        navigator.vibrate([180, 90, 180]);
      }
      if (verdict) {
        sendBeaconUpdate(`⚠️ ПОРУШЕННЯ: ${verdict}`);
      }
    } else if (status === 'safe') {
      aiLiveCard.classList.add('status-safe');
      aiSignalBadge.textContent = '✅ ВИМОГА ЗАКОННА';
    } else {
      aiLiveCard.classList.add('status-warning');
      aiSignalBadge.textContent = '⚡ УВАГА / ПЕРЕВІРКА ПІДСТАВ';
      if ('vibrate' in navigator) {
        navigator.vibrate(100);
      }
    }

    if (verdict) aiVerdictText.textContent = verdict;
    if (action) aiActionText.textContent = action;
    if (script) {
      const formatted = script.startsWith('«') ? script : `«${script}»`;
      aiScriptText.textContent = formatted;
      if (optTtsEnabled.checked) {
        speakUkrainianPhrase(`${action || ''}. Скажи: ${script.replace(/[«»"]/g, '')}`);
      }
    }
  }

  // ==================== ДОЗВОЛИ ПРИСТРОЮ (МІКРОФОН + КАМЕРА + GPS) ====================
  function setPermBadge(el, label, status) {
    el.classList.remove('ok', 'denied');
    if (status === 'granted') {
      el.textContent = `${label}: ОК`;
      el.classList.add('ok');
    } else if (status === 'denied') {
      el.textContent = `${label}: Вимкн.`;
      el.classList.add('denied');
    } else {
      el.textContent = `${label}: Запит`;
    }
  }

  async function refreshPermissionIndicators() {
    if (!navigator.permissions || !navigator.permissions.query) return;
    const checks = [
      { name: 'microphone', el: permMicBadge, label: 'Мікрофон' },
      { name: 'camera', el: permCamBadge, label: 'Камера' },
      { name: 'geolocation', el: permGpsBadge, label: 'GPS' }
    ];
    for (const item of checks) {
      try {
        const res = await navigator.permissions.query({ name: item.name });
        setPermBadge(item.el, item.label, res.state);
      } catch {
        // Ігноруємо
      }
    }
  }

  function requestGeolocationOnce() {
    return new Promise((resolve) => {
      if (!optGpsEnabled.checked || !('geolocation' in navigator)) {
        resolve(null);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          state.lastCoordsObj = {
            lat,
            lon,
            accuracy: pos.coords.accuracy,
            speedKmh: pos.coords.speed ? pos.coords.speed * 3.6 : 0
          };
          const coords = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
          state.lastLocation = coords;
          setPermBadge(permGpsBadge, 'GPS', 'granted');
          sendBeaconUpdate();
          resolve(coords);
        },
        () => {
          setPermBadge(permGpsBadge, 'GPS', 'denied');
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 7000, maximumAge: 30000 }
      );
    });
  }

  async function requestAllDevicePermissions(silent = false) {
    try {
      const tempStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: optVideoEnabled.checked ? { facingMode: { ideal: 'environment' } } : false
      });
      setPermBadge(permMicBadge, 'Мікрофон', 'granted');
      if (tempStream.getVideoTracks().length > 0) {
        setPermBadge(permCamBadge, 'Камера', 'granted');
      }
      tempStream.getTracks().forEach((t) => t.stop());
    } catch {
      await refreshPermissionIndicators();
      if (!silent) {
        statusText.textContent = 'Надайте доступ до мікрофона/камери у налаштуваннях браузера.';
      }
    }

    await requestGeolocationOnce();
    if (!silent) {
      statusText.textContent = state.lastLocation
        ? `Дозволи активні. GPS: ${state.lastLocation}`
        : 'Перевірку дозволів завершено.';
    }
  }

  grantAllPermsBtn.addEventListener('click', () => requestAllDevicePermissions(false));
  menuRequestPermsBtn.addEventListener('click', async () => {
    closeMenu();
    await requestAllDevicePermissions(false);
  });

  // ==================== INDEXEDDB: ПАПКА ЗАПИСІВ ====================
  const DB_NAME = 'MiyZakhystRecordsDB';
  const STORE_NAME = 'recordings';

  function openRecordsDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function saveRecordingToFolder(record) {
    const db = await openRecordsDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).add(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function getAllRecordings() {
    const db = await openRecordsDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result.reverse());
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteRecordingById(id) {
    const db = await openRecordsDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function renderRecordsFolder() {
    try {
      const records = await getAllRecordings();
      const count = records.length;
      recordsCountPill.textContent = String(count);
      menuRecordsBadge.textContent = String(count);

      if (count === 0) {
        recordsList.innerHTML =
          '<p class="empty-note">У папці ще немає збережених записів. Усі відео- та аудіофіксації автоматично зберігаються сюди після зупинки запису.</p>';
        return;
      }

      recordsList.innerHTML = '';
      records.forEach((item) => {
        const url = URL.createObjectURL(item.blob);
        const card = document.createElement('div');
        card.className = 'record-item';

        const isVideo = item.mimeType && item.mimeType.startsWith('video/');
        const mediaEl = isVideo
          ? `<video class="record-media" src="${url}" controls playsinline></video>`
          : `<audio class="record-media" src="${url}" controls></audio>`;

        const gpsLine = item.location ? ` • GPS: ${item.location}` : '';

        card.innerHTML = `
          <div class="record-item-top">
            <span class="record-title">${item.fileName}</span>
            <span class="record-meta">${item.scenarioLabel} • ${item.durationText}</span>
          </div>
          <div class="record-meta">${item.createdAtText}${gpsLine}</div>
          ${mediaEl}
          <div class="record-actions">
            <a class="record-btn" href="${url}" download="${item.fileName}">Зберегти файл на пристрій</a>
            <button type="button" class="record-btn delete" data-del-id="${item.id}">Видалити</button>
          </div>
        `;

        card.querySelector('[data-del-id]').addEventListener('click', async () => {
          await deleteRecordingById(item.id);
          await renderRecordsFolder();
        });

        recordsList.appendChild(card);
      });
    } catch (err) {
      console.error('Помилка читання папки записів:', err);
    }
  }

  async function linkPhysicalFolder() {
    if (!('showDirectoryPicker' in window)) {
      alert(
        'Ваш браузер зберігає всі файли автоматично у внутрішню «Папку записів» додатка. Натисніть «Зберегти файл на пристрій» біля будь-якого запису, щоб вивантажити його в папку «Завантаження» (Downloads) на Android чи ПК.'
      );
      return;
    }
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      state.directoryHandle = handle;
      folderLocationLabel.textContent = `Підключена папка пристрою: ${handle.name}`;
      statusText.textContent = `Папку «${handle.name}» підключено для прямого збереження записів.`;
    } catch (err) {
      if (err.name !== 'AbortError') {
        console.warn('Не вдалося обрати папку:', err);
      }
    }
  }

  async function writeToLinkedDirectoryIfAvailable(fileName, blob) {
    if (!state.directoryHandle) return;
    try {
      const fileHandle = await state.directoryHandle.getFileHandle(fileName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
    } catch (err) {
      console.warn('Не вдалося записати у системну папку:', err);
    }
  }

  // ==================== НАВІГАЦІЯ ЕКРАНІВ ТА ВКЛАДОК ====================
  function showMainScreen(initialTab = 'view-protection') {
    welcomeScreen.classList.remove('active');
    mainScreen.classList.add('active');
    switchTab(initialTab);
    refreshPermissionIndicators();
  }

  function showWelcomeScreen() {
    closeMenu();
    mainScreen.classList.remove('active');
    welcomeScreen.classList.add('active');
  }

  function switchTab(viewId) {
    subTabs.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === viewId);
    });
    tabViews.forEach((view) => {
      view.classList.toggle('active', view.id === viewId);
    });
    if (viewId === 'view-records') {
      renderRecordsFolder();
    }
  }

  startAppBtn.addEventListener('click', async () => {
    showMainScreen('view-protection');
    await requestAllDevicePermissions(true);
  });

  welcomeCardTrigger.addEventListener('click', async () => {
    showMainScreen('view-protection');
    await requestAllDevicePermissions(true);
  });

  openRecordsQuickBtn.addEventListener('click', () => showMainScreen('view-records'));

  subTabs.forEach((tab) => {
    tab.addEventListener('click', () => switchTab(tab.dataset.view));
  });

  // ==================== СЦЕНАРІЇ (ТІЛЬКИ 2 АКТИВНІ) ====================
  scenarioChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const selected = chip.dataset.scenario;
      if (!SCENARIO_LABELS[selected]) return;
      state.currentScenario = selected;
      scenarioChips.forEach((c) => c.classList.toggle('active', c.dataset.scenario === selected));
      activeScenarioBadge.textContent = `Сценарій: ${SCENARIO_LABELS[selected]}`;
      statusText.textContent = `Обрано сценарій «${SCENARIO_LABELS[selected]}».`;
    });
  });

  // ==================== PWA ВСТАНОВЛЕННЯ ТА SERVICE WORKER ====================
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('SW registration error:', err);
      });
    });
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
  });

  installAndroidBtn.addEventListener('click', async () => {
    if (state.deferredInstallPrompt) {
      state.deferredInstallPrompt.prompt();
      const choice = await state.deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        installHintBox.classList.add('hidden');
      }
      state.deferredInstallPrompt = null;
      return;
    }
    installHintBox.innerHTML =
      '<strong>Встановлення на Android (Chrome):</strong> натисніть меню <strong>⋮</strong> у правому верхньому куті браузера та оберіть <strong>«Встановити додаток»</strong> або <strong>«Додати на головний екран»</strong>. Якщо ви відкрили посилання у Telegram/Viber — спочатку оберіть <strong>«Відкрити в Chrome»</strong>.';
    installHintBox.classList.remove('hidden');
  });

  iosGuideBtn.addEventListener('click', () => {
    installHintBox.innerHTML =
      '<strong>Встановлення на iPhone (Safari):</strong> натисніть кнопку <strong>«Поділитися»</strong> унизу екрана та оберіть <strong>«На початковий екран»</strong>.';
    installHintBox.classList.remove('hidden');
  });

  // ==================== ШІ-АНАЛІЗ ТА ЖУРНАЛ ====================
  function formatDuration(ms) {
    const totalSec = Math.max(1, Math.floor(ms / 1000));
    const min = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const sec = String(totalSec % 60).padStart(2, '0');
    return `${min}:${sec}`;
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = reader.result || '';
        const base64 = String(res).split(',')[1] || '';
        resolve(base64);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  function addAdviceLog(transcript, result) {
    const emptyEl = logsList.querySelector('.empty-note');
    if (emptyEl) emptyEl.remove();

    const now = new Date().toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const card = document.createElement('div');
    card.className = `record-item${result.status === 'danger' ? ' log-danger' : ''}`;
    card.innerHTML = `
      <div class="record-item-top">
        <span class="record-title">${SCENARIO_LABELS[state.currentScenario]}</span>
        <span class="record-meta">${now}</span>
      </div>
      <div class="ai-transcript-box">«${transcript}»</div>
      <div><strong>${result.verdict || ''}</strong> — ${result.action || ''}</div>
      <div class="record-meta" style="color:#fff;font-weight:700;">«${result.script || ''}»</div>
    `;
    logsList.prepend(card);
  }

  async function requestLegalGuidance(phrase, isQuickPreset = false) {
    const timeStr = new Date().toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    aiTranscriptBox.textContent = `«${phrase}»`;

    state.conversationHistory.push({ role: 'user', text: phrase, time: timeStr });
    if (state.conversationHistory.length > 6) {
      state.conversationHistory = state.conversationHistory.slice(-6);
    }

    aiChunkStatus.textContent = 'Перевірка по законах України...';

    try {
      const analyzeRes = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scenario: state.currentScenario,
          scenarioName: SCENARIO_LABELS[state.currentScenario],
          transcript: phrase,
          text: phrase,
          location: state.lastLocation,
          isQuickPreset,
          history: state.conversationHistory.slice(-6)
        })
      });

      if (!analyzeRes.ok) {
        aiChunkStatus.textContent = `Помилка сервера (${analyzeRes.status})`;
        return;
      }

      const data = await analyzeRes.json();
      if (data.status === 'ignore') {
        aiChunkStatus.textContent = 'Фоновий шум відсіяно';
        return;
      }

      applyLegalSignalUI(data);
      aiChunkStatus.textContent = 'Підказка оновлена';
      addAdviceLog(phrase, data);
    } catch (err) {
      console.warn('Помилка аналізу ШІ:', err);
      aiChunkStatus.textContent = 'Немає звʼязку з сервером';
    }
  }

  presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const promptText = btn.dataset.prompt;
      if (!promptText) return;
      if (promptText.includes('Тест') || promptText.includes('авто')) {
        state.currentScenario = 'auto';
        scenarioChips.forEach((c) => c.classList.toggle('active', c.dataset.scenario === 'auto'));
        activeScenarioBadge.textContent = 'Сценарій: Зупинка авто';
      }
      requestLegalGuidance(promptText, true);
    });
  });

  async function processAudioChunkBlob(audioBlob, hadVoiceActivity) {
    if (!optAiEnabled.checked || !audioBlob || audioBlob.size < 900) return;

    if (state.isSpeaking) {
      aiChunkStatus.textContent = 'Суфлер говорить...';
      return;
    }

    if (!hadVoiceActivity) {
      if (aiChunkStatus.textContent === 'Очікування мови' || aiChunkStatus.textContent === 'Тиша в ефірі') {
        aiChunkStatus.textContent = 'Тиша в ефірі';
      }
      return;
    }

    try {
      aiChunkStatus.textContent = 'Розпізнавання мови...';
      const audioBase64 = await blobToBase64(audioBlob);

      const transcribeRes = await fetch('/api/transcribe-audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64,
          mimeType: audioBlob.type || 'audio/webm'
        })
      });

      if (!transcribeRes.ok) {
        aiChunkStatus.textContent = 'Пауза розпізнавання';
        return;
      }

      const transcribeData = await transcribeRes.json();
      const transcript = (transcribeData.text || '').trim();

      if (!transcript) {
        aiChunkStatus.textContent = 'Нерозбірливо / шум';
        return;
      }

      await requestLegalGuidance(transcript, false);
    } catch (err) {
      console.warn('Помилка конвеєра ШІ:', err);
      aiChunkStatus.textContent = 'Очікування зв’язку';
    }
  }

  function runVoiceActivityAudioCycle() {
    if (!state.isRecording || !state.mediaStream) return;

    const audioTracks = state.mediaStream.getAudioTracks();
    if (!audioTracks.length) return;

    const audioOnlyStream = new MediaStream(audioTracks);
    let chunkRecorder;
    try {
      chunkRecorder = new MediaRecorder(audioOnlyStream);
    } catch {
      return;
    }

    let maxPeak = 0;
    let meterInterval = null;
    try {
      if (!state.audioContext) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) state.audioContext = new AudioCtx();
      }
      if (state.audioContext) {
        const src = state.audioContext.createMediaStreamSource(audioOnlyStream);
        const analyser = state.audioContext.createAnalyser();
        analyser.fftSize = 512;
        src.connect(analyser);
        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        meterInterval = setInterval(() => {
          analyser.getByteTimeDomainData(dataArray);
          for (let i = 0; i < dataArray.length; i++) {
            const dev = Math.abs(dataArray[i] - 128);
            if (dev > maxPeak) maxPeak = dev;
          }
        }, 120);
      } else {
        maxPeak = 99;
      }
    } catch {
      maxPeak = 99;
    }

    const parts = [];
    chunkRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) parts.push(e.data);
    };

    chunkRecorder.onstop = () => {
      if (meterInterval) clearInterval(meterInterval);
      const hadVoice = maxPeak >= 4;
      const audioBlob = new Blob(parts, { type: chunkRecorder.mimeType || 'audio/webm' });
      processAudioChunkBlob(audioBlob, hadVoice);

      if (state.isRecording) {
        state.audioCycleTimer = setTimeout(runVoiceActivityAudioCycle, 1000);
      }
    };

    chunkRecorder.start();
    setTimeout(() => {
      if (chunkRecorder.state === 'recording') {
        chunkRecorder.stop();
      }
    }, 6000);
  }

  async function startProtection() {
    try {
      await enableWakeLock();
      setupBackgroundMediaSession();
      startLiveGpsBeacon();
      sendBeaconUpdate(`🛡️ Запущено активний захист (${SCENARIO_LABELS[state.currentScenario]})`);

      const wantVideo = optVideoEnabled.checked;
      let stream = null;

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          },
          video: wantVideo
            ? { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : false
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: false
        });
      }

      state.mediaStream = stream;
      state.isRecording = true;
      state.recordingStartedAt = Date.now();
      state.fullSessionChunks = [];

      setPermBadge(permMicBadge, 'Мікрофон', 'granted');

      if (stream.getVideoTracks().length > 0) {
        setPermBadge(permCamBadge, 'Камера', 'granted');
        cameraPreview.srcObject = stream;
        cameraPlaceholder.classList.add('hidden');
        cameraLawBanner.classList.remove('hidden');
      } else {
        setPermBadge(permCamBadge, 'Камера', wantVideo ? 'denied' : 'prompt');
        cameraPlaceholder.classList.remove('hidden');
        cameraPlaceholder.querySelector('span').textContent = 'Аудіозахист активний';
        cameraLawBanner.classList.add('hidden');
      }

      const fullRecorder = new MediaRecorder(stream);
      fullRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          state.fullSessionChunks.push(e.data);
        }
      };

      fullRecorder.onstop = async () => {
        if (optAutosaveEnabled.checked && state.fullSessionChunks.length > 0) {
          const hasVideo = stream.getVideoTracks().length > 0;
          const mimeType = fullRecorder.mimeType || (hasVideo ? 'video/webm' : 'audio/webm');
          const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
          const now = new Date();
          const stamp = now.toISOString().replace(/[:T]/g, '-').slice(0, 19);
          const fileName = `Zakhyst_${state.currentScenario}_${stamp}.${ext}`;
          const blob = new Blob(state.fullSessionChunks, { type: mimeType });
          const durationText = formatDuration(Date.now() - state.recordingStartedAt);

          await saveRecordingToFolder({
            fileName,
            mimeType,
            blob,
            scenario: state.currentScenario,
            scenarioLabel: SCENARIO_LABELS[state.currentScenario],
            durationText,
            location: state.lastLocation,
            createdAtText: now.toLocaleString('uk-UA')
          });

          await writeToLinkedDirectoryIfAvailable(fileName, blob);
          await renderRecordsFolder();
          statusText.textContent = `Запис збережено у «Папку записів» (${fileName}).`;
        }
      };

      fullRecorder.start(1000);
      state.fullSessionRecorder = fullRecorder;

      shieldBtn.classList.add('recording');
      shieldBtn.setAttribute('aria-pressed', 'true');
      shieldBtnLabel.textContent = 'ЗУПИНИТИ ЗАХИСТ';
      recIndicator.classList.remove('hidden');
      statusText.textContent = `Активна фіксація: ${SCENARIO_LABELS[state.currentScenario]}`;

      state.timerInterval = setInterval(() => {
        recTimer.textContent = formatDuration(Date.now() - state.recordingStartedAt);
      }, 1000);

      runVoiceActivityAudioCycle();
    } catch (err) {
      console.error('Помилка доступу до мікрофона:', err);
      setPermBadge(permMicBadge, 'Мікрофон', 'denied');
      statusText.textContent = 'Немає доступу до мікрофона. Натисніть на смужку дозволів вище.';
    }
  }

  function stopProtection() {
    state.isRecording = false;
    clearTimeout(state.audioCycleTimer);
    clearInterval(state.timerInterval);

    if (state.fullSessionRecorder && state.fullSessionRecorder.state !== 'inactive') {
      state.fullSessionRecorder.stop();
    }

    if (state.mediaStream) {
      state.mediaStream.getTracks().forEach((track) => track.stop());
      state.mediaStream = null;
    }

    cameraPreview.srcObject = null;
    cameraPlaceholder.classList.remove('hidden');
    cameraPlaceholder.querySelector('span').textContent = 'Камера очікує';
    cameraLawBanner.classList.add('hidden');
    recIndicator.classList.add('hidden');
    recTimer.textContent = '00:00';

    shieldBtn.classList.remove('recording');
    shieldBtn.setAttribute('aria-pressed', 'false');
    shieldBtnLabel.textContent = 'АКТИВНИЙ ЗАХИСТ';

    if (!state.sosActive) {
      releaseWakeLock();
      stopLiveGpsBeaconIfIdle();
    }
  }

  shieldBtn.addEventListener('click', () => {
    if (state.isRecording) {
      stopProtection();
    } else {
      startProtection();
    }
  });

  clearLogsBtn.addEventListener('click', () => {
    state.conversationHistory = [];
    logsList.innerHTML = '<p class="empty-note">Історія підказок ШІ за поточну сесію порожня.</p>';
  });

  // ==================== МЕНЮ, QR-КОД ТА СКИДАННЯ КЕШУ ====================
  let qrGenerated = false;
  function ensureQrCode() {
    if (qrGenerated) return;
    const targetUrl = `${window.location.origin}/`;
    const qrBox = document.getElementById('qrcode-box');
    const qrUrlText = document.getElementById('qr-url-text');
    qrUrlText.textContent = targetUrl;

    if (typeof QRCode !== 'undefined') {
      qrBox.innerHTML = '';
      new QRCode(qrBox, {
        text: targetUrl,
        width: 156,
        height: 156,
        colorDark: '#071929',
        colorLight: '#ffffff',
        correctLevel: QRCode.CorrectLevel.M
      });
      qrGenerated = true;
    }
  }

  function openMenu() {
    ensureQrCode();
    renderRecordsFolder();
    menuOverlay.classList.remove('hidden');
    menuOverlay.setAttribute('aria-hidden', 'false');
  }

  function closeMenu() {
    menuOverlay.classList.add('hidden');
    menuOverlay.setAttribute('aria-hidden', 'true');
  }

  menuOpenBtn.addEventListener('click', openMenu);
  menuCloseBtn.addEventListener('click', closeMenu);
  menuOverlay.addEventListener('click', (e) => {
    if (e.target === menuOverlay) closeMenu();
  });

  menuOpenFolderBtn.addEventListener('click', () => {
    closeMenu();
    showMainScreen('view-records');
  });

  menuPickFsBtn.addEventListener('click', async () => {
    await linkPhysicalFolder();
  });

  linkDeviceFolderBtn.addEventListener('click', async () => {
    await linkPhysicalFolder();
  });

  backToWelcomeBtn.addEventListener('click', showWelcomeScreen);

  resetCacheBtn.addEventListener('click', async () => {
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((reg) => reg.unregister()));
      }
    } finally {
      window.location.reload(true);
    }
  });

  renderRecordsFolder();
  refreshPermissionIndicators();
})();
