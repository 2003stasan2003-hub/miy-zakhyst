// === СТАН ДОДАТКА ===
const state = {
  isRecording: false,
  scenario: 'street',
  tier: localStorage.getItem('mz_tier') || 'guest',
  emergencyPhone: localStorage.getItem('mz_phone') || '',
  wakeWordEnabled: localStorage.getItem('mz_wake') === 'true',
  mediaRecorder: null,
  mediaStream: null,
  recordedChunks: [],
  audioInterval: null,
  wakeRecognition: null,
  timerInterval: null,
  secondsElapsed: 0,
  transcriptHistory: [],
  adviceLog: [],
  pendingSpeechBuffer: '',
  userScrolledManually: false,
  lastAiCall: 0,
  deferredPrompt: null
};

const SCENARIOS = {
  street: 'Перевірка на вулиці (документи, поверхнева перевірка, ТЦК/Поліція)',
  auto: 'Зупинка авто (причина зупинки, огляд багажника, драгер, ст. 35 ЗУ Про Нацполіцію)',
  border: 'Перетин кордону (ДПСУ, підстави виїзду, відмова у перетині)',
  customs: 'Митний контроль (декларування, огляд речей, митні правила)',
  property: 'Майнові спори (недоторканність житла, обшук, виселення, ст. 30 КУ)',
  utility: 'Аварійні / ЖКГ (фіксація аварій, доступ до комунікацій, складання актів)'
};

// === ІНІЦІАЛІЗАЦІЯ ===
document.addEventListener('DOMContentLoaded', () => {
  initUI();
  initNavigation();
  initScenarios();
  initPWAInstall();
  initPermissionsWizard();
  renderArchive();
});

function initUI() {
  const phoneInput = document.getElementById('emergency-phone');
  if (phoneInput) {
    phoneInput.value = state.emergencyPhone;
    phoneInput.addEventListener('change', (e) => {
      state.emergencyPhone = e.target.value.trim();
      localStorage.setItem('mz_phone', state.emergencyPhone);
    });
  }

  const wakeCheck = document.getElementById('wake-word-toggle');
  if (wakeCheck) {
    wakeCheck.checked = state.wakeWordEnabled;
    wakeCheck.addEventListener('change', (e) => {
      state.wakeWordEnabled = e.target.checked;
      localStorage.setItem('mz_wake', state.wakeWordEnabled);
      if (state.wakeWordEnabled && !state.isRecording) {
        initWakeWord();
      } else if (state.wakeRecognition) {
        try { state.wakeRecognition.stop(); } catch (_) {}
      }
    });
  }

  const shieldBtn = document.getElementById('shield-btn');
  if (shieldBtn) shieldBtn.addEventListener('click', toggleDefense);

  const sosKidsBtn = document.getElementById('sos-kids-btn');
  if (sosKidsBtn) sosKidsBtn.addEventListener('click', triggerSosKids);

  const sosGpsBtn = document.getElementById('sos-gps-btn');
  if (sosGpsBtn) sosGpsBtn.addEventListener('click', sendEmergencyGPS);

  const openPermsBtn = document.getElementById('open-perms-btn');
  if (openPermsBtn) {
    openPermsBtn.addEventListener('click', () => showPermissionsModal(true));
  }

  const refreshCacheBtn = document.getElementById('refresh-cache-btn');
  if (refreshCacheBtn) {
    refreshCacheBtn.addEventListener('click', forceRefreshCache);
  }

  const resetAllBtn = document.getElementById('reset-all-data-btn');
  if (resetAllBtn) {
    resetAllBtn.addEventListener('click', resetAllAppData);
  }

  const adviceEl = document.getElementById('ai-advice-text');
  if (adviceEl) {
    adviceEl.addEventListener('touchstart', () => {
      state.userScrolledManually = true;
    }, { passive: true });

    adviceEl.addEventListener('scroll', () => {
      const nearBottom = adviceEl.scrollHeight - adviceEl.scrollTop - adviceEl.clientHeight < 35;
      if (nearBottom) {
        state.userScrolledManually = false;
      }
    });
  }
}

// === ДОДАВАННЯ ПОВІДОМЛЕННЯ У СТРІЧКУ ШІ-АДВОКАТА ===
function appendAdviceEntry({ question = '', advice = '', isError = false }) {
  const adviceEl = document.getElementById('ai-advice-text');
  if (!adviceEl) return;

  const timeStr = new Date().toLocaleTimeString('uk-UA', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });

  state.adviceLog.push({ time: timeStr, question, advice, isError });

  if (state.adviceLog.length === 1) {
    adviceEl.innerHTML = '';
  }

  const entryDiv = document.createElement('div');
  entryDiv.className = 'ai-log-entry';

  let html = `<div class="ai-log-time">⏱ ${escapeHtml(timeStr)}</div>`;
  if (question) {
    html += `<div class="ai-log-question">🗣️ «${escapeHtml(question)}»</div>`;
  }
  if (isError) {
    html += `<div class="ai-log-error">⚠️ ${escapeHtml(advice)}</div>`;
  } else {
    html += `<div class="ai-log-answer">${escapeHtml(advice)}</div>`;
  }

  entryDiv.innerHTML = html;
  adviceEl.appendChild(entryDiv);

  if (!state.userScrolledManually) {
    adviceEl.scrollTop = adviceEl.scrollHeight;
  }
}

// === МАЙСТЕР НАДАННЯ ВСІХ ДОЗВОЛІВ ===
function initPermissionsWizard() {
  const grantAllBtn = document.getElementById('grant-all-perms-btn');
  const closeModalBtn = document.getElementById('close-perms-modal-btn');

  if (grantAllBtn) {
    grantAllBtn.addEventListener('click', requestAllPermissions);
  }
  if (closeModalBtn) {
    closeModalBtn.addEventListener('click', () => {
      localStorage.setItem('mz_perms_prompted', 'true');
      const modal = document.getElementById('permissions-modal');
      if (modal) modal.style.display = 'none';
      if (state.wakeWordEnabled) initWakeWord();
    });
  }

  const alreadyPrompted = localStorage.getItem('mz_perms_prompted');
  if (!alreadyPrompted) {
    showPermissionsModal(false);
  } else if (state.wakeWordEnabled) {
    initWakeWord();
  }
}

async function showPermissionsModal(checkCurrent) {
  const modal = document.getElementById('permissions-modal');
  if (!modal) return;
  modal.style.display = 'flex';

  if (checkCurrent && navigator.permissions) {
    updatePermBadge('perm-cam-status', await queryPermState('camera'));
    updatePermBadge('perm-mic-status', await queryPermState('microphone'));
    updatePermBadge('perm-geo-status', await queryPermState('geolocation'));
  }
}

async function queryPermState(name) {
  try {
    const res = await navigator.permissions.query({ name });
    return res.state;
  } catch (_) {
    return 'prompt';
  }
}

function updatePermBadge(elId, stateStr) {
  const el = document.getElementById(elId);
  if (!el) return;
  if (stateStr === 'granted') {
    el.textContent = '✅ Дозволено';
    el.style.color = '#34d399';
  } else if (stateStr === 'denied') {
    el.textContent = '❌ Заблоковано в Chrome';
    el.style.color = '#f87171';
  } else {
    el.textContent = '⏳ Очікує';
    el.style.color = '#fbbf24';
  }
}

async function requestAllPermissions() {
  const grantBtn = document.getElementById('grant-all-perms-btn');
  if (grantBtn) grantBtn.textContent = '⏳ Запит системних дозволів...';

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    stream.getTracks().forEach((t) => t.stop());
    updatePermBadge('perm-cam-status', 'granted');
    updatePermBadge('perm-mic-status', 'granted');
  } catch (err) {
    try {
      const vStream = await navigator.mediaDevices.getUserMedia({ video: true });
      vStream.getTracks().forEach((t) => t.stop());
      updatePermBadge('perm-cam-status', 'granted');
    } catch (_) {
      updatePermBadge('perm-cam-status', 'denied');
    }

    try {
      const aStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      aStream.getTracks().forEach((t) => t.stop());
      updatePermBadge('perm-mic-status', 'granted');
    } catch (_) {
      updatePermBadge('perm-mic-status', 'denied');
    }
  }

  await new Promise((resolve) => {
    if (!navigator.geolocation) {
      updatePermBadge('perm-geo-status', 'denied');
      resolve();
      return;
    }
    navigator.geolocation.getCurrentPosition(
      () => {
        updatePermBadge('perm-geo-status', 'granted');
        resolve();
      },
      () => {
        updatePermBadge('perm-geo-status', 'denied');
        resolve();
      },
      { timeout: 8000 }
    );
  });

  if ('Notification' in window && Notification.permission === 'default') {
    try { await Notification.requestPermission(); } catch (_) {}
  }

  localStorage.setItem('mz_perms_prompted', 'true');
  if (grantBtn) grantBtn.textContent = '✅ Готово! Закрити';

  setTimeout(() => {
    const modal = document.getElementById('permissions-modal');
    if (modal) modal.style.display = 'none';
    if (grantBtn) grantBtn.textContent = '✅ Надати всі дозволи зараз';
    if (state.wakeWordEnabled && !state.isRecording) initWakeWord();
  }, 1100);
}

// === ОНОВЛЕННЯ КЕШУ ТА СКИДАННЯ ВСІХ ДАНИХ ===
async function forceRefreshCache() {
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update()));
    }
    alert('Кеш додатка успішно оновлено! Зараз сторінка перезавантажиться.');
    window.location.reload(true);
  } catch (err) {
    window.location.reload();
  }
}

async function resetAllAppData() {
  const confirmed = confirm(
    'УВАГА! Це видалить усі зашифровані відеозаписи з архіву, ключі шифрування, налаштування та очистить кеш додатка. Продовжити?'
  );
  if (!confirmed) return;

  try {
    if (state.isRecording) await stopDefense();
    localStorage.clear();
    sessionStorage.clear();

    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase('MiyZakhystDB');
      req.onsuccess = resolve;
      req.onerror = resolve;
      req.onblocked = resolve;
    });

    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }

    alert('Усі дані та кеш повністю скинуто. Додаток перезапускається.');
    window.location.href = '/';
  } catch (err) {
    window.location.reload();
  }
}

// === НАВІГАЦІЯ ===
function initNavigation() {
  const navItems = document.querySelectorAll('[data-view]');
  navItems.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-view');
      switchView(target);
    });
  });

  const menuBtn = document.getElementById('menu-btn');
  if (menuBtn) {
    menuBtn.addEventListener('click', () => switchView('settings'));
  }
}

function switchView(viewName) {
  document.querySelectorAll('.view-section').forEach((sec) => {
    sec.classList.remove('active');
  });
  const targetSec = document.getElementById(`view-${viewName}`);
  if (targetSec) targetSec.classList.add('active');

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-view') === viewName);
  });

  if (viewName === 'archive') renderArchive();
  if (viewName === 'qr') generateShareQR();
}

// === СЦЕНАРІЇ ===
function initScenarios() {
  const cards = document.querySelectorAll('.scenario-card');
  cards.forEach((card) => {
    card.addEventListener('click', () => {
      cards.forEach((c) => c.classList.remove('active'));
      card.classList.add('active');
      state.scenario = card.getAttribute('data-scenario') || 'street';
      if (state.isRecording) {
        requestLegalAdvice(`Користувач змінив сценарій на: ${SCENARIOS[state.scenario]}`, '');
      }
    });
  });
}

// === ГОЛОВНИЙ ЗАХИСТ (БЕЗЗВУЧНИЙ ЗАПИС ВІДЕО + ЗВУК + WHISPER ШІ) ===
async function toggleDefense() {
  if (state.isRecording) {
    await stopDefense();
  } else {
    await startDefense();
  }
}

async function startDefense() {
  if (state.wakeRecognition) {
    try { state.wakeRecognition.stop(); } catch (_) {}
    state.wakeRecognition = null;
  }

  const micBadge = document.getElementById('mic-live-badge');
  const adviceEl = document.getElementById('ai-advice-text');

  state.isRecording = true;
  state.secondsElapsed = 0;
  state.transcriptHistory = [];
  state.adviceLog = [];
  state.pendingSpeechBuffer = '';
  state.userScrolledManually = false;

  if (adviceEl) {
    adviceEl.innerHTML = '<div style="opacity:0.75;font-size:0.88em;">⏳ Підключення ШІ-адвоката...</div>';
  }

  try {
    state.mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });

    const preview = document.getElementById('camera-preview');
    if (preview) {
      preview.srcObject = state.mediaStream;
      preview.play().catch(() => {});
    }

    state.recordedChunks = [];
    const videoMime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
      ? 'video/webm;codecs=vp8,opus'
      : 'video/webm';

    state.mediaRecorder = new MediaRecorder(state.mediaStream, { mimeType: videoMime });
    state.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) state.recordedChunks.push(e.data);
    };
    state.mediaRecorder.start(1000);

    if (micBadge) {
      micBadge.textContent = '🎙️ Тихий запис активний';
      micBadge.style.color = '#34d399';
    }

    startSilentWhisperLoop(state.mediaStream);
  } catch (err) {
    console.warn('Помилка доступу до камери/мікрофона:', err);
    if (micBadge) {
      micBadge.textContent = '⚠️ Немає доступу до мікрофона';
      micBadge.style.color = '#f87171';
    }
  }

  updateDefenseUI(true);
  startTimer();
  requestLegalAdvice(
    `Почато фіксацію. Активний сценарій: ${SCENARIOS[state.scenario]}. Дай першу коротку пораду з чого почати розмову.`,
    ''
  );
}

function startSilentWhisperLoop(stream) {
  const audioTracks = stream.getAudioTracks();
  if (!audioTracks.length) return;

  const audioOnlyStream = new MediaStream(audioTracks);
  const audioMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
    ? 'audio/webm;codecs=opus'
    : 'audio/webm';

  const recordSlice = () => {
    if (!state.isRecording || !state.mediaStream) return;

    let sliceChunks = [];
    let sliceRecorder;
    try {
      sliceRecorder = new MediaRecorder(audioOnlyStream, { mimeType: audioMime });
    } catch (_) {
      return;
    }

    sliceRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) sliceChunks.push(e.data);
    };

    sliceRecorder.onstop = async () => {
      if (!sliceChunks.length || !state.isRecording) return;
      const audioBlob = new Blob(sliceChunks, { type: audioMime });
      await sendAudioToWhisper(audioBlob, audioMime);
    };

    sliceRecorder.start();
    // Пишемо 8.5 секунд, щоб встигали записатися цілі речення, а не обривки по 2 слова
    setTimeout(() => {
      if (sliceRecorder.state !== 'inactive') {
        try { sliceRecorder.stop(); } catch (_) {}
      }
    }, 8500);
  };

  recordSlice();
  state.audioInterval = setInterval(recordSlice, 9000);
}

async function sendAudioToWhisper(blob, mimeType) {
  const micBadge = document.getElementById('mic-live-badge');

  try {
    const buffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const audioBase64 = btoa(binary);

    const res = await fetch('/api/transcribe-audio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64, mimeType })
    });

    const data = await res.json();
    if (data.text && data.text.length > 2) {
      const part = data.text.trim();
      state.pendingSpeechBuffer = state.pendingSpeechBuffer
        ? `${state.pendingSpeechBuffer} ${part}`
        : part;

      // Якщо фраза занадто коротка (менше 15 символів), чекаємо наступний фрагмент для цілісності
      if (state.pendingSpeechBuffer.length < 15) {
        if (micBadge) {
          micBadge.textContent = '🎙️ Слухаю продовження...';
          micBadge.style.color = '#fbbf24';
        }
        return;
      }

      const fullPhrase = state.pendingSpeechBuffer.trim();
      state.pendingSpeechBuffer = '';

      state.transcriptHistory.push({
        time: new Date().toLocaleTimeString('uk-UA'),
        text: fullPhrase
      });

      if (micBadge) {
        micBadge.textContent = '🎙️ Мовлення розпізнано';
        micBadge.style.color = '#38bdf8';
      }

      await requestLegalAdvice(fullPhrase, fullPhrase);
    }
  } catch (err) {
    console.warn('Помилка відправки аудіо:', err);
  }
}

async function stopDefense() {
  state.isRecording = false;
  clearInterval(state.timerInterval);
  clearInterval(state.audioInterval);

  if (state.mediaRecorder && state.mediaRecorder.state !== 'inactive') {
    await new Promise((resolve) => {
      state.mediaRecorder.onstop = resolve;
      state.mediaRecorder.stop();
    });
  }

  if (state.mediaStream) {
    state.mediaStream.getTracks().forEach((t) => t.stop());
    state.mediaStream = null;
  }

  if (state.recordedChunks.length > 0 || state.transcriptHistory.length > 0) {
    const blob = new Blob(state.recordedChunks, { type: 'video/webm' });
    await saveEncryptedEvidence(blob, state.transcriptHistory, state.scenario);
  }

  updateDefenseUI(false);
  if (state.wakeWordEnabled) initWakeWord();
}

function updateDefenseUI(active) {
  const shieldBtn = document.getElementById('shield-btn');
  const shieldTitle = document.getElementById('shield-title');
  const shieldSub = document.getElementById('shield-sub');
  const activeBox = document.getElementById('active-defense-box');

  if (shieldBtn) shieldBtn.classList.toggle('recording', active);
  if (shieldTitle) shieldTitle.textContent = active ? 'ЗУПИНИТИ ТА ЗБЕРЕГТИ' : 'АКТИВНИЙ ЗАХИСТ';
  if (shieldSub) shieldSub.textContent = active ? 'Шифрування AES-256 активне' : 'Натисніть для відеофіксації та ШІ';
  if (activeBox) activeBox.classList.toggle('visible', active);
}

function startTimer() {
  const timerEl = document.getElementById('record-timer');
  clearInterval(state.timerInterval);
  state.timerInterval = setInterval(() => {
    state.secondsElapsed++;
    const mins = String(Math.floor(state.secondsElapsed / 60)).padStart(2, '0');
    const secs = String(state.secondsElapsed % 60).padStart(2, '0');
    if (timerEl) timerEl.textContent = `${mins}:${secs}`;
  }, 1000);
}

// === ЗАПИТ ДО ШІ-АДВОКАТА (GROQ) ===
async function requestLegalAdvice(promptText, spokenPhrase = '') {
  const now = Date.now();
  if (now - state.lastAiCall < 1500) return;
  state.lastAiCall = now;

  try {
    const response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: promptText,
        scenario: SCENARIOS[state.scenario] || state.scenario,
        history: state.transcriptHistory.slice(-6)
      })
    });

    const data = await response.json();
    if (data.error) {
      appendAdviceEntry({ question: spokenPhrase, advice: data.error, isError: true });
    } else if (data.advice) {
      appendAdviceEntry({ question: spokenPhrase, advice: data.advice, isError: false });
    }
  } catch (err) {
    appendAdviceEntry({
      question: spokenPhrase,
      advice: 'Немає зв’язку із сервером ШІ-адвоката. Перевірте інтернет-з’єднання.',
      isError: true
    });
  }
}

// === ГОЛОСОВА АКТИВАЦІЯ «МІЙ ЗАХИСТ» ===
function initWakeWord() {
  if (!state.wakeWordEnabled || state.isRecording) return;
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) return;

  const wake = new SpeechRecognition();
  wake.lang = 'uk-UA';
  wake.continuous = true;
  wake.interimResults = true;

  wake.onresult = (event) => {
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const phrase = event.results[i][0].transcript.toLowerCase();
      if (phrase.includes('мій захист') || phrase.includes('мой защит')) {
        try { wake.stop(); } catch (_) {}
        if (!state.isRecording) startDefense();
        break;
      }
    }
  };

  wake.onend = () => {
    if (state.wakeWordEnabled && !state.isRecording) {
      setTimeout(() => initWakeWord(), 1500);
    }
  };

  state.wakeRecognition = wake;
  try { wake.start(); } catch (_) {}
}

// === SOS ТА GPS ===
function sendEmergencyGPS() {
  if (!navigator.geolocation) {
    alert('Геолокація не підтримується вашим пристроєм.');
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude, longitude } = pos.coords;
      const mapsUrl = `https://maps.google.com/?q=${latitude},${longitude}`;
      const msg = encodeURIComponent(`🚨 МІЙ ЗАХИСТ! Потрібна допомога. Мої координати: ${mapsUrl}`);
      if (state.emergencyPhone) {
        window.open(`sms:${state.emergencyPhone}?body=${msg}`, '_blank');
      } else {
        window.open(`https://t.me/share/url?url=${encodeURIComponent(mapsUrl)}&text=${msg}`, '_blank');
      }
    },
    () => alert('Не вдалося визначити GPS. Увімкніть геолокацію на смартфоні.')
  );
}

function triggerSosKids() {
  state.scenario = 'street';
  if (!state.isRecording) startDefense();
  sendEmergencyGPS();
}

// === ШИФРУВАННЯ AES-256 ТА INDEXEDDB ===
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('MiyZakhystDB', 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('evidence')) {
        db.createObjectStore('evidence', { keyPath: 'id', autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getOrCreateCryptoKey() {
  let rawKey = localStorage.getItem('mz_aes_key');
  if (!rawKey) {
    const keyBytes = crypto.getRandomValues(new Uint8Array(32));
    rawKey = btoa(String.fromCharCode(...keyBytes));
    localStorage.setItem('mz_aes_key', rawKey);
  }
  const bytes = Uint8Array.from(atob(rawKey), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function saveEncryptedEvidence(blob, transcript, scenario) {
  try {
    const key = await getOrCreateCryptoKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const buffer = await blob.arrayBuffer();
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, buffer);

    const db = await openDB();
    const tx = db.transaction('evidence', 'readwrite');
    tx.objectStore('evidence').add({
      createdAt: new Date().toLocaleString('uk-UA'),
      scenario: SCENARIOS[scenario] || scenario,
      transcript,
      iv: Array.from(iv),
      encryptedData: encrypted
    });
  } catch (err) {
    console.error('Помилка шифрування доказу:', err);
  }
}

async function renderArchive() {
  const listEl = document.getElementById('archive-list');
  if (!listEl) return;

  try {
    const db = await openDB();
    const tx = db.transaction('evidence', 'readonly');
    const req = tx.objectStore('evidence').getAll();
    req.onsuccess = () => {
      const items = req.result.reverse();
      if (!items.length) {
        listEl.innerHTML = '<p style="opacity:0.7;text-align:center;">Зашифрований архів порожній.</p>';
        return;
      }
      listEl.innerHTML = items.map((item) => `
        <div class="archive-item" style="background:rgba(255,255,255,0.05);padding:12px;border-radius:12px;margin-bottom:10px;">
          <div style="font-weight:600;color:#10b981;">🔒 ${escapeHtml(item.createdAt)}</div>
          <div style="font-size:0.85em;opacity:0.8;margin:4px 0;">${escapeHtml(item.scenario)}</div>
          <div style="font-size:0.85em;margin-top:6px;">Реплік у діалозі: ${item.transcript ? item.transcript.length : 0}</div>
        </div>
      `).join('');
    };
  } catch (_) {}
}

// === QR-КОД ТА PWA ===
function generateShareQR() {
  const qrContainer = document.getElementById('qr-code-container');
  if (!qrContainer) return;
  const appUrl = window.location.origin;
  qrContainer.innerHTML = `
    <img src="https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(appUrl)}"
         alt="QR-код Мій захист" style="border-radius:12px;border:6px solid #fff;" />
    <p style="margin-top:10px;font-size:0.9em;word-break:break-all;">${escapeHtml(appUrl)}</p>
  `;
}

function initPWAInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredPrompt = e;
    const banner = document.getElementById('install-banner');
    if (banner) banner.style.display = 'flex';
  });

  const installBtn = document.getElementById('install-btn');
  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      if (!state.deferredPrompt) return;
      state.deferredPrompt.prompt();
      await state.deferredPrompt.userChoice;
      state.deferredPrompt = null;
      const banner = document.getElementById('install-banner');
      if (banner) banner.style.display = 'none';
      showPermissionsModal(true);
    });
  }

  window.addEventListener('appinstalled', () => {
    showPermissionsModal(true);
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
