// === СТАН ДОДАТКА ===
const state = {
  isRecording: false,
  scenario: 'street',
  tier: localStorage.getItem('mz_tier') || 'guest',
  emergencyPhone: localStorage.getItem('mz_phone') || '',
  wakeWordEnabled: localStorage.getItem('mz_wake') !== 'false',
  mediaRecorder: null,
  videoStream: null,
  recordedChunks: [],
  recognition: null,
  wakeRecognition: null,
  timerInterval: null,
  secondsElapsed: 0,
  transcriptHistory: [],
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

  // Кнопки дозволів, оновлення кешу та скидання всіх даних у Налаштуваннях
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

  // Показуємо вікно дозволів автоматично при першому запуску або після встановлення PWA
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

  // 1. Запит Камери та Мікрофона одним системним діалогом
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    stream.getTracks().forEach((t) => t.stop());
    updatePermBadge('perm-cam-status', 'granted');
    updatePermBadge('perm-mic-status', 'granted');
  } catch (err) {
    // Якщо заблоковано одне з двох — перевіряємо окремо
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

  // 2. Запит Геолокації (GPS)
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

  // 3. Запит сповіщень (якщо підтримується)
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
    // 1. Зупиняємо запис, якщо активний
    if (state.isRecording) await stopDefense();

    // 2. Очищаємо localStorage та sessionStorage
    localStorage.clear();
    sessionStorage.clear();

    // 3. Видаляємо базу IndexedDB з архівом
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase('MiyZakhystDB');
      req.onsuccess = resolve;
      req.onerror = resolve;
      req.onblocked = resolve;
    });

    // 4. Видаляємо весь кеш та реєстрації Service Worker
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
        requestLegalAdvice(`Користувач змінив сценарій на: ${SCENARIOS[state.scenario]}`);
      }
    });
  });
}

// === ГОЛОВНИЙ ЗАХИСТ (ВІДЕО + РОЗПІЗНАВАННЯ МОВИ) ===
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
  }

  try {
    // audio: false звільняє мікрофон для SpeechRecognition на Android Chrome
    state.videoStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
      audio: false
    });

    const preview = document.getElementById('camera-preview');
    if (preview) {
      preview.srcObject = state.videoStream;
      preview.play().catch(() => {});
    }

    state.recordedChunks = [];
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
      ? 'video/webm;codecs=vp8'
      : 'video/webm';

    state.mediaRecorder = new MediaRecorder(state.videoStream, { mimeType });
    state.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) state.recordedChunks.push(e.data);
    };
    state.mediaRecorder.start(1000);
  } catch (err) {
    console.warn('Камера недоступна, запуск у режимі аудіо-адвоката:', err);
  }

  state.isRecording = true;
  state.secondsElapsed = 0;
  state.transcriptHistory = [];

  updateDefenseUI(true);
  startTimer();
  startSpeechRecognition();
  requestLegalAdvice(`Почато фіксацію. Активний сценарій: ${SCENARIOS[state.scenario]}. Дай першу коротку пораду з чого почати розмову.`);
}

async function stopDefense() {
  state.isRecording = false;
  clearInterval(state.timerInterval);

  if (state.recognition) {
    try { state.recognition.stop(); } catch (_) {}
    state.recognition = null;
  }

  if (state.mediaRecorder && state.mediaRecorder.state !== 'inactive') {
    await new Promise((resolve) => {
      state.mediaRecorder.onstop = resolve;
      state.mediaRecorder.stop();
    });
  }

  if (state.videoStream) {
    state.videoStream.getTracks().forEach((t) => t.stop());
    state.videoStream = null;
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

// === РОЗПІЗНАВАННЯ МОВЛЕННЯ (uk-UA) ===
function startSpeechRecognition() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const adviceEl = document.getElementById('ai-advice-text');
  const micBadge = document.getElementById('mic-live-badge');

  if (!SpeechRecognition) {
    if (adviceEl) adviceEl.textContent = 'Ваш браузер не підтримує голосове розпізнавання. Використовуйте Google Chrome.';
    return;
  }

  const recognition = new SpeechRecognition();
  recognition.lang = 'uk-UA';
  recognition.continuous = true;
  recognition.interimResults = true;

  recognition.onstart = () => {
    if (micBadge) {
      micBadge.textContent = '🎙️ Мікрофон активний';
      micBadge.style.color = '#34d399';
    }
  };

  recognition.onresult = (event) => {
    let interimText = '';
    let finalText = '';

    for (let i = event.resultIndex; i < event.results.length; i++) {
      const transcript = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        finalText += transcript + ' ';
      } else {
        interimText += transcript;
      }
    }

    if (interimText && adviceEl) {
      adviceEl.innerHTML = `<span style="opacity:0.75;">🎙️ Чую: «${escapeHtml(interimText)}»...</span>`;
    }

    if (finalText.trim()) {
      const cleanPhrase = finalText.trim();
      state.transcriptHistory.push({
        time: new Date().toLocaleTimeString('uk-UA'),
        text: cleanPhrase
      });
      if (adviceEl) {
        adviceEl.innerHTML = `<span style="color:#38bdf8;">🗣️ Запит: «${escapeHtml(cleanPhrase)}»</span><br>⏳ Аналіз ШІ-адвоката...`;
      }
      requestLegalAdvice(cleanPhrase);
    }
  };

  recognition.onerror = (event) => {
    if (micBadge) {
      micBadge.textContent = `⚠️ Помилка: ${event.error}`;
      micBadge.style.color = '#f87171';
    }
    if (event.error === 'not-allowed' && adviceEl) {
      adviceEl.textContent = '⚠️ Немає доступу до мікрофона. Відкрийте Меню → Перевірити та надати всі дозволи.';
    }
  };

  recognition.onend = () => {
    if (state.isRecording) {
      setTimeout(() => {
        if (state.isRecording) {
          try { recognition.start(); } catch (_) {}
        }
      }, 300);
    }
  };

  state.recognition = recognition;
  try {
    recognition.start();
  } catch (e) {
    console.warn('Не вдалося запустити розпізнавання мовлення:', e);
  }
}

// === ЗАПИТ ДО ШІ-АДВОКАТА (GROQ) ===
async function requestLegalAdvice(spokenText) {
  const adviceEl = document.getElementById('ai-advice-text');
  const now = Date.now();
  if (now - state.lastAiCall < 1500) return;
  state.lastAiCall = now;

  try {
    const response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: spokenText,
        scenario: SCENARIOS[state.scenario] || state.scenario,
        history: state.transcriptHistory.slice(-6)
      })
    });

    const data = await response.json();
    if (adviceEl) {
      if (data.error) {
        adviceEl.innerHTML = `⚠️ <strong>Помилка сервера:</strong> ${escapeHtml(data.error)}`;
      } else if (data.advice) {
        const lastPhrase = state.transcriptHistory.length
          ? `<div style="font-size:0.85em;opacity:0.8;margin-bottom:6px;">🗣️ «${escapeHtml(state.transcriptHistory[state.transcriptHistory.length - 1].text)}»</div>`
          : '';
        adviceEl.innerHTML = `${lastPhrase}<div>${escapeHtml(data.advice)}</div>`;
      }
    }
  } catch (err) {
    if (adviceEl) {
      adviceEl.textContent = '⚠️ Немає зв’язку із сервером ШІ-адвоката. Перевірте інтернет-з’єднання.';
    }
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
      setTimeout(() => initWakeWord(), 1000);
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
      // Після встановлення PWA одразу пропонуємо надати всі дозволи
      showPermissionsModal(true);
    });
  }

  // Якщо додаток щойно відкрили вже як встановлену програму (standalone) — перевіряємо дозволи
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
