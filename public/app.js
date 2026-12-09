// === 1. РЕЄСТРАЦІЯ SERVICE WORKER ТА PWA АВТОУСТАНОВКА ===
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(console.error);
  });
}

let deferredPrompt = null;
const installBanner = document.getElementById('install-banner');
const btnInstallPwa = document.getElementById('btn-install-pwa');

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  installBanner.classList.remove('hidden');
});

btnInstallPwa.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBanner.classList.add('hidden');
});

// === 2. НАВІГАЦІЯ МІЖ ЕКРАНАМИ ===
function switchScreen(targetId) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  document.getElementById(targetId).classList.add('active');

  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.target === targetId);
  });

  if (targetId === 'screen-archive') loadArchiveList();
  if (targetId === 'screen-share') generateShareQR();
}

document.querySelectorAll('[data-target]').forEach((el) => {
  el.addEventListener('click', () => switchScreen(el.dataset.target));
});

document.getElementById('btn-burger').addEventListener('click', () => {
  switchScreen('screen-settings');
});

// === 3. ЛОКАЛЬНЕ ШИФРУВАННЯ AES-256-GCM (Web Crypto API) ===
async function getOrCreateEncryptionKey() {
  const storedKey = localStorage.getItem('mz_aes_key');
  if (storedKey) {
    const raw = Uint8Array.from(atob(storedKey), (c) => c.charCodeAt(0));
    return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
  }
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const exported = await crypto.subtle.exportKey('raw', key);
  const base64 = btoa(String.fromCharCode(...new Uint8Array(exported)));
  localStorage.setItem('mz_aes_key', base64);
  return key;
}

async function encryptBlob(blob) {
  const key = await getOrCreateEncryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const arrayBuffer = await blob.arrayBuffer();
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, arrayBuffer);
  return { encrypted, iv: Array.from(iv) };
}

async function decryptToBlob(encryptedBuffer, ivArray, mimeType) {
  const key = await getOrCreateEncryptionKey();
  const iv = new Uint8Array(ivArray);
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, encryptedBuffer);
  return new Blob([decrypted], { type: mimeType || 'video/mp4' });
}

// === 4. ЛОКАЛЬНА БАЗА ДАНИХ (IndexedDB) ДЛЯ АРХІВУ ===
function openArchiveDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('MiyZakhystArchive', 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('records')) {
        db.createObjectStore('records', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveRecordToArchive(record) {
  const db = await openArchiveDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('records', 'readwrite');
    tx.objectStore('records').put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getAllRecords() {
  const db = await openArchiveDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('records', 'readonly');
    const req = tx.objectStore('records').getAll();
    req.onsuccess = () => resolve(req.result.sort((a, b) => b.id - a.id));
    req.onerror = () => reject(req.error);
  });
}

// === 5. ЗАПИС ВІДЕО/АУДІО, РОЗПІЗНАВАННЯ МОВИ ТА ШІ-АДВОКАТ ===
let isRecording = false;
let mediaRecorder = null;
let recordedChunks = [];
let mediaStream = null;
let timerInterval = null;
let secondsElapsed = 0;
let currentScenario = 'pedestrian';
let sessionTranscript = '';
let structuredDialogue = [];
let speechRecognition = null;
let analysisTimeout = null;

const btnShield = document.getElementById('btn-main-shield');
const btnToggle = document.getElementById('btn-toggle-protection');
const statusBadge = document.getElementById('status-badge');
const sessionPanel = document.getElementById('active-session-panel');
const cameraPreview = document.getElementById('camera-preview');
const recTimer = document.getElementById('rec-timer');
const aiAdviceText = document.getElementById('ai-advice-text');
const liveDialogue = document.getElementById('live-dialogue');

// Вибір сценарію
document.querySelectorAll('.scenario-card').forEach((card) => {
  card.addEventListener('click', () => {
    document.querySelectorAll('.scenario-card').forEach((c) => c.classList.remove('active'));
    card.classList.add('active');
    currentScenario = card.dataset.scenario;
  });
});

// Активація SOS Kids
document.getElementById('btn-sos-kids').addEventListener('click', () => {
  currentScenario = 'sos_kids';
  alert('Активовано дитячий режим SOS KIDS! Починається фіксація та надсилання геоданих.');
  if (!isRecording) startProtection();
  sendEmergencyGPS();
});

btnShield.addEventListener('click', () => (isRecording ? stopProtection() : startProtection()));
btnToggle.addEventListener('click', () => (isRecording ? stopProtection() : startProtection()));

async function startProtection() {
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
      audio: true
    });

    cameraPreview.srcObject = mediaStream;
    recordedChunks = [];
    sessionTranscript = '';
    structuredDialogue = [];
    liveDialogue.innerHTML = '';

    const mimeType = MediaRecorder.isTypeSupported('video/mp4') ? 'video/mp4' : 'video/webm';
    mediaRecorder = new MediaRecorder(mediaStream, { mimeType });

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) recordedChunks.push(e.data);
    };

    mediaRecorder.onstop = finalizeAndEncryptSession;
    mediaRecorder.start(1000);

    isRecording = true;
    btnShield.classList.add('recording');
    btnToggle.textContent = 'ЗУПИНИТИ ТА ЗБЕРЕГТИ';
    btnToggle.classList.add('stop-mode');
    statusBadge.textContent = 'АКТИВНИЙ ЗАХИСТ';
    sessionPanel.classList.remove('hidden');

    secondsElapsed = 0;
    timerInterval = setInterval(() => {
      secondsElapsed++;
      const mins = String(Math.floor(secondsElapsed / 60)).padStart(2, '0');
      const secs = String(secondsElapsed % 60).padStart(2, '0');
      recTimer.textContent = `${mins}:${secs}`;
    }, 1000);

    startLiveTranscription();
  } catch (err) {
    alert('Надайте доступ до камери та мікрофона для роботи захисту.');
    console.error(err);
  }
}

async function stopProtection() {
  if (!isRecording) return;
  isRecording = false;
  clearInterval(timerInterval);
  if (speechRecognition) speechRecognition.stop();

  btnShield.classList.remove('recording');
  btnToggle.textContent = 'УВІМКНУТИ ЗАХИСТ';
  btnToggle.classList.remove('stop-mode');
  statusBadge.textContent = 'ШИФРУВАННЯ ТА ЗБЕРЕЖЕННЯ...';

  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop();
  }
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
  }
}

async function finalizeAndEncryptSession() {
  const mimeType = mediaRecorder.mimeType || 'video/mp4';
  const rawBlob = new Blob(recordedChunks, { type: mimeType });
  const { encrypted, iv } = await encryptBlob(rawBlob);

  const now = new Date();
  const formattedDate = now.toLocaleString('uk-UA', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });

  const record = {
    id: Date.now(),
    dateStr: formattedDate,
    scenario: currentScenario,
    sizeMB: (rawBlob.size / (1024 * 1024)).toFixed(2),
    mimeType,
    iv,
    encryptedData: encrypted,
    dialogue: structuredDialogue.length ? structuredDialogue : [{ speaker: 'Система', text: sessionTranscript || 'Аудіо без розпізнаного тексту' }]
  };

  await saveRecordToArchive(record);
  sessionPanel.classList.add('hidden');
  statusBadge.textContent = 'ЗБЕРЕЖЕНО В АРХІВ (AES-256)';
  setTimeout(() => {
    if (!isRecording) statusBadge.textContent = 'ГОТОВИЙ ДО ЗАХИСТУ';
  }, 3000);
}

// === 6. РОЗПІЗНАВАННЯ МОВИ (УКРАЇНСЬКА) + ГОЛОСОВИЙ ТРИГЕР ===
function startLiveTranscription() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) return;

  speechRecognition = new SpeechRecognition();
  speechRecognition.lang = 'uk-UA';
  speechRecognition.continuous = true;
  speechRecognition.interimResults = false;

  speechRecognition.onresult = (event) => {
    const last = event.results[event.results.length - 1];
    if (last.isFinal) {
      const text = last[0].transcript.trim();
      sessionTranscript += text + '\n';
      scheduleAIAnalysis();
    }
  };

  speechRecognition.onend = () => {
    if (isRecording) speechRecognition.start();
  };

  speechRecognition.start();
}

function scheduleAIAnalysis() {
  clearTimeout(analysisTimeout);
  analysisTimeout = setTimeout(async () => {
    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: sessionTranscript, scenario: currentScenario })
      });
      const data = await res.json();
      if (data.advice) aiAdviceText.textContent = data.advice;
      if (Array.isArray(data.dialogue)) {
        structuredDialogue = data.dialogue;
        liveDialogue.innerHTML = data.dialogue
          .map((d) => `<div class="${d.speaker === 'Ви' ? 'msg-you' : 'msg-other'}"><strong>${d.speaker}:</strong> ${d.text}</div>`)
          .join('');
      }
    } catch (e) {
      console.error(e);
    }
  }, 1500);
}

// Фонове прослуховування фрази «Мій захист»
function initWakeWordListener() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const triggerEnabled = localStorage.getItem('mz_voice_trigger') !== 'false';
  if (!SpeechRecognition || !triggerEnabled) return;

  const wakeRec = new SpeechRecognition();
  wakeRec.lang = 'uk-UA';
  wakeRec.continuous = true;

  wakeRec.onresult = (event) => {
    if (isRecording) return;
    const text = event.results[event.results.length - 1][0].transcript.toLowerCase();
    if (text.includes('мій захист')) {
      wakeRec.stop();
      startProtection();
    }
  };

  wakeRec.onend = () => {
    if (!isRecording && localStorage.getItem('mz_voice_trigger') !== 'false') {
      try { wakeRec.start(); } catch (_) {}
    }
  };

  try { wakeRec.start(); } catch (_) {}
}

// === 7. ПЕРЕДАЧА GPS-КООРДИНАТ ===
document.getElementById('btn-panic-gps').addEventListener('click', sendEmergencyGPS);

function sendEmergencyGPS() {
  if (!navigator.geolocation) {
    alert('Геолокація не підтримується вашим пристроєм.');
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude, longitude } = pos.coords;
      const mapLink = `https://maps.google.com/?q=${latitude},${longitude}`;
      const msg = `ТРИВОГА! Потрібна правова допомога ("Мій захист"). Мої координати: ${mapLink}`;
      if (navigator.share) {
        navigator.share({ title: 'SOS — Мій захист', text: msg, url: mapLink }).catch(() => {});
      } else {
        alert(msg);
      }
    },
    () => alert('Не вдалося отримати координати. Увімкніть GPS.')
  );
}

// === 8. АРХІВ, РОЗШИФРОВКА ТА ЕКСПОРТ ===
let currentBlobUrl = null;
let currentRecordObj = null;

async function loadArchiveList() {
  const listEl = document.getElementById('archive-list');
  const records = await getAllRecords();
  if (!records.length) {
    listEl.innerHTML = '<p style="color:#94a3b8;text-align:center;">Архів порожній. Натисніть щит на головному екрані для запису.</p>';
    return;
  }

  listEl.innerHTML = records
    .map(
      (r) => `
    <div class="archive-item">
      <div class="archive-meta">
        <h4>📅 ${r.dateStr}</h4>
        <small>Сценарій: ${r.scenario} • ${r.sizeMB} МБ</small>
      </div>
      <button class="btn-outline-green open-rec-btn" data-id="${r.id}">Розшифрувати</button>
    </div>`
    )
    .join('');

  document.querySelectorAll('.open-rec-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const rec = records.find((x) => x.id === Number(btn.dataset.id));
      if (!rec) return;
      currentRecordObj = rec;
      const blob = await decryptToBlob(rec.encryptedData, rec.iv, rec.mimeType);
      if (currentBlobUrl) URL.revokeObjectURL(currentBlobUrl);
      currentBlobUrl = URL.createObjectURL(blob);

      document.getElementById('modal-title').textContent = `Запис від ${rec.dateStr}`;
      document.getElementById('archive-video-player').src = currentBlobUrl;
      document.getElementById('modal-dialogue-content').innerHTML = rec.dialogue
        .map((d) => `<p style="margin-bottom:6px;"><strong>${d.speaker}:</strong> ${d.text}</p>`)
        .join('');
      document.getElementById('player-modal').classList.remove('hidden');
    });
  });
}

document.getElementById('btn-close-modal').addEventListener('click', () => {
  document.getElementById('player-modal').classList.add('hidden');
  document.getElementById('archive-video-player').pause();
});

document.getElementById('btn-download-video').addEventListener('click', () => {
  if (!currentBlobUrl || !currentRecordObj) return;
  const a = document.createElement('a');
  a.href = currentBlobUrl;
  a.download = `MiyZakhyst_${currentRecordObj.id}.mp4`;
  a.click();
});

document.getElementById('btn-export-log').addEventListener('click', () => {
  if (!currentRecordObj) return;
  const text = `МІЙ ЗАХИСТ — Протокол розмови\nДата: ${currentRecordObj.dateStr}\n\n` +
    currentRecordObj.dialogue.map((d) => `[${d.speaker}]: ${d.text}`).join('\n');
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Dialog_${currentRecordObj.id}.txt`;
  a.click();
});

// === 9. QR-КОД, ПРОФІЛЬ ТА НАЛАШТУВАННЯ ===
function generateShareQR() {
  const container = document.getElementById('qrcode-container');
  const url = window.location.origin;
  document.getElementById('share-url-display').textContent = url;
  container.innerHTML = '';
  if (window.QRCode) {
    new QRCode(container, { text: url, width: 190, height: 190, colorDark: '#09131e', colorLight: '#ffffff' });
  }
}

document.getElementById('btn-native-share').addEventListener('click', () => {
  const url = window.location.origin;
  if (navigator.share) {
    navigator.share({ title: 'Мій захист', text: 'Встанови мобільний юридичний захист:', url }).catch(() => {});
  } else {
    navigator.clipboard.writeText(url);
    alert('Посилання скопійовано в буфер обміну!');
  }
});

document.getElementById('btn-save-settings').addEventListener('click', () => {
  localStorage.setItem('mz_emergency_phone', document.getElementById('emergency-phone').value);
  localStorage.setItem('mz_voice_trigger', document.getElementById('voice-trigger-toggle').checked);
  alert('Налаштування збережено!');
});

document.getElementById('btn-save-profile').addEventListener('click', () => {
  localStorage.setItem('mz_user_name', document.getElementById('user-name').value);
  localStorage.setItem('mz_user_email', document.getElementById('user-email').value);
  alert('Профіль оновлено!');
});

document.querySelectorAll('.select-tier-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tier = btn.dataset.tier;
    localStorage.setItem('mz_tier', tier);
    document.getElementById('current-tier-label').textContent = `${tier} (Активний)`;
    alert(`Тариф «${tier}» активовано для бета-тесту!`);
  });
});

// Ініціалізація збережених даних при старті
window.addEventListener('DOMContentLoaded', () => {
  document.getElementById('emergency-phone').value = localStorage.getItem('mz_emergency_phone') || '';
  document.getElementById('user-name').value = localStorage.getItem('mz_user_name') || '';
  document.getElementById('user-email').value = localStorage.getItem('mz_user_email') || '';
  const savedTier = localStorage.getItem('mz_tier');
  if (savedTier) document.getElementById('current-tier-label').textContent = `${savedTier} (Активний)`;
  initWakeWordListener();
});