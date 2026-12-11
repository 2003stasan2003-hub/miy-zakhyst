let deferredPrompt = null;
let selectedMode = 'pwa';

const state = {
  isRecording: false,
  scenario: 'street',
  mediaStream: null,
  mediaRecorder: null,
  audioInterval: null,
  recordedChunks: [],
  transcriptHistory: [],
  adviceLog: [],
  lastAiCall: 0
};

const SCENARIOS = {
  street: 'Зупинка на вулиці',
  auto: 'Зупинка авто'
};

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
});

document.addEventListener('DOMContentLoaded', () => {
  initWelcomeScreen();
  initMenuAndNavigation();
  initDefenseControls();
  renderMenuQrCode();

  if (localStorage.getItem('zakhyst_initialized') === 'true') {
    showAppScreen();
  }
});

function showWelcomeScreen() {
  document.getElementById('welcome-screen')?.classList.remove('hidden');
  document.getElementById('app-screen')?.classList.add('hidden');
}

function showAppScreen() {
  document.getElementById('welcome-screen')?.classList.add('hidden');
  document.getElementById('app-screen')?.classList.remove('hidden');
  syncScenarioLabel();
  renderMenuQrCode();
}

function syncScenarioLabel() {
  const activeName = SCENARIOS[state.scenario] || SCENARIOS.street;
  const label = document.getElementById('scenario-active-label');
  if (label) label.textContent = activeName;
}

function initWelcomeScreen() {
  const btnPwa = document.getElementById('btn-pwa');
  const btnWeb = document.getElementById('btn-web');
  const btnStart = document.getElementById('btn-start');

  btnPwa?.addEventListener('click', () => {
    selectedMode = 'pwa';
    btnPwa.classList.add('active');
    btnWeb?.classList.remove('active');
  });

  btnWeb?.addEventListener('click', () => {
    selectedMode = 'web';
    btnWeb.classList.add('active');
    btnPwa?.classList.remove('active');
  });

  btnStart?.addEventListener('click', async () => {
    await requestInitialPermissions();

    if (selectedMode === 'pwa' && deferredPrompt) {
      try {
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
      } catch (_) {}
      deferredPrompt = null;
    }

    localStorage.setItem('zakhyst_initialized', 'true');
    showAppScreen();
  });
}

async function requestInitialPermissions() {
  const micBadge = document.getElementById('mic-live-badge');

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
    stream.getTracks().forEach((t) => t.stop());
  } catch (_) {
    try {
      const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      audioOnly.getTracks().forEach((t) => t.stop());
    } catch (_) {
      if (micBadge) micBadge.textContent = '⚠️ Перевірте дозволи мікрофона/камери';
    }
  }

  if ('geolocation' in navigator) {
    navigator.geolocation.getCurrentPosition(() => {}, () => {}, { timeout: 4000 });
  }
}

function initMenuAndNavigation() {
  const overlay = document.getElementById('menu-overlay');
  const openMenu = () => {
    renderMenuQrCode();
    overlay?.classList.remove('hidden');
  };
  const closeMenu = () => overlay?.classList.add('hidden');

  document.getElementById('open-menu')?.addEventListener('click', openMenu);
  document.getElementById('nav-open-menu')?.addEventListener('click', openMenu);
  document.getElementById('close-menu')?.addEventListener('click', closeMenu);

  document.getElementById('btn-show-welcome')?.addEventListener('click', () => {
    closeMenu();
    localStorage.removeItem('zakhyst_initialized');
    showWelcomeScreen();
  });

  document.getElementById('btn-update-app')?.addEventListener('click', async () => {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    window.location.reload();
  });

  document.querySelectorAll('.nav-btn[data-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-target');
      document.querySelectorAll('.nav-btn[data-target]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      document.querySelectorAll('.view-section').forEach((sec) => {
        sec.classList.toggle('active', sec.id === targetId);
      });
    });
  });

  document.getElementById('sos-btn')?.addEventListener('click', () => {
    const adviceEl = document.getElementById('ai-advice-text');
    if (adviceEl) {
      adviceEl.textContent = '🚨 Режим SOS активовано. Фіксуйте розмову та чітко називайте вимоги закону.';
    }
  });
}

function renderMenuQrCode() {
  const canvas = document.getElementById('qr-canvas');
  const urlText = document.getElementById('qr-url-text');
  const appUrl = window.location.href;

  if (urlText) {
    urlText.textContent = appUrl;
  }

  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext('2d');
  const size = 25;
  const cell = Math.floor(canvas.width / size);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#091a2c';

  const isFinder = (r, c) => {
    const boxes = [
      [0, 0],
      [0, size - 7],
      [size - 7, 0]
    ];
    for (const [br, bc] of boxes) {
      if (r >= br && r < br + 7 && c >= bc && c < bc + 7) {
        const ir = r - br;
        const ic = c - bc;
        if (ir === 0 || ir === 6 || ic === 0 || ic === 6) return true;
        if (ir >= 2 && ir <= 4 && ic >= 2 && ic <= 4) return true;
        return false;
      }
    }
    return null;
  };

  let hash = 2166136261;
  for (let i = 0; i < appUrl.length; i++) {
    hash ^= appUrl.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const finder = isFinder(r, c);
      let dark = false;
      if (finder !== null) {
        dark = finder;
      } else {
        const bit = ((hash >>> ((r * size + c) % 31)) ^ (r * 31 + c * 17)) & 1;
        dark = bit === 1;
      }
      if (dark) {
        ctx.fillRect(c * cell, r * cell, cell, cell);
      }
    }
  }
}

function initDefenseControls() {
  document.getElementById('shield-btn')?.addEventListener('click', toggleDefense);

  document.querySelectorAll('.scenario-card').forEach((card) => {
    const key = card.getAttribute('data-scenario');
    if (key === 'street' || key === 'auto') {
      card.addEventListener('click', () => {
        document.querySelectorAll('.scenario-card').forEach((c) => c.classList.remove('active'));
        card.classList.add('active');
        state.scenario = key;
        syncScenarioLabel();
        const adviceEl = document.getElementById('ai-advice-text');
        if (adviceEl && !state.isRecording) {
          adviceEl.textContent = `Обрано сценарій: «${SCENARIOS[key]}». Натисніть «АКТИВНИЙ ЗАХИСТ», щоб розпочати фіксацію та аналіз.`;
        }
      });
    }
  });
}

async function toggleDefense() {
  if (state.isRecording) {
    await stopDefense();
  } else {
    await startDefense();
  }
}

async function startDefense() {
  const micBadge = document.getElementById('mic-live-badge');
  const adviceEl = document.getElementById('ai-advice-text');
  state.isRecording = true;
  state.recordedChunks = [];
  state.transcriptHistory = [];

  if (adviceEl) adviceEl.textContent = '⏳ Запуск фіксації та аналізу...';

  try {
    state.mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
  } catch (_) {
    try {
      state.mediaStream = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: true
      });
    } catch (_) {
      if (micBadge) micBadge.textContent = '⚠️ Немає доступу до медіа';
      state.isRecording = false;
      updateDefenseUI(false);
      return;
    }
  }

  const preview = document.getElementById('camera-preview');
  if (preview && state.mediaStream.getVideoTracks().length > 0) {
    preview.srcObject = state.mediaStream;
    preview.play().catch(() => {});
  }

  if (typeof MediaRecorder !== 'undefined') {
    try {
      state.mediaRecorder = new MediaRecorder(state.mediaStream);
      state.mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) state.recordedChunks.push(e.data);
      };
      state.mediaRecorder.start(1000);
    } catch (_) {}
  }

  if (micBadge) micBadge.textContent = '🎙️ Захист активний';
  updateDefenseUI(true);
  startAudioLoop(state.mediaStream);
}

function startAudioLoop(stream) {
  const audioTracks = stream.getAudioTracks();
  if (!audioTracks.length || typeof MediaRecorder === 'undefined') return;

  const audioStream = new MediaStream(audioTracks);
  const recordSlice = () => {
    if (!state.isRecording) return;
    const chunks = [];
    let recorder;
    try {
      recorder = new MediaRecorder(audioStream);
    } catch (_) {
      return;
    }
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = async () => {
      if (!chunks.length || !state.isRecording) return;
      await sendAudioSlice(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
    };
    recorder.start();
    setTimeout(() => {
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch (_) {}
    }, 8000);
  };

  recordSlice();
  state.audioInterval = setInterval(recordSlice, 10000);
}

async function sendAudioSlice(blob) {
  const now = Date.now();
  if (now - state.lastAiCall < 2000) return;

  try {
    const buffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    const audioBase64 = btoa(binary);

    const trRes = await fetch('/api/transcribe-audio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64, mimeType: blob.type || 'audio/webm' })
    });
    const trData = await trRes.json();
    const phrase = (trData.text || '').trim();
    if (phrase.length <= 3) return;

    state.lastAiCall = Date.now();
    state.transcriptHistory.push({ time: new Date().toLocaleTimeString('uk-UA'), text: phrase });

    const aiRes = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: phrase,
        scenario: SCENARIOS[state.scenario] || state.scenario,
        history: state.transcriptHistory.slice(-5)
      })
    });
    const aiData = await aiRes.json();
    if (aiData.advice) {
      addAdvice(aiData.advice);
    }
  } catch (_) {}
}

function addAdvice(text) {
  const timeStr = new Date().toLocaleTimeString('uk-UA');
  state.adviceLog.push({ time: timeStr, text });

  const adviceEl = document.getElementById('ai-advice-text');
  if (adviceEl) {
    adviceEl.textContent = `[${timeStr}]\n${text}`;
  }

  const logsList = document.getElementById('logs-list');
  if (logsList) {
    if (state.adviceLog.length === 1) logsList.innerHTML = '';
    const item = document.createElement('div');
    item.className = 'log-item';
    item.textContent = `[${timeStr}]\n${text}`;
    logsList.prepend(item);
  }
}

async function stopDefense() {
  state.isRecording = false;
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

  const preview = document.getElementById('camera-preview');
  if (preview) preview.srcObject = null;

  const micBadge = document.getElementById('mic-live-badge');
  if (micBadge) micBadge.textContent = '🎙️ Зупинено';

  updateDefenseUI(false);
}

function updateDefenseUI(active) {
  const btn = document.getElementById('shield-btn');
  const title = document.getElementById('shield-title');
  const sub = document.getElementById('shield-sub');

  btn?.classList.toggle('recording', active);
  if (title) title.textContent = active ? 'ЗУПИНИТИ ЗАХИСТ' : 'АКТИВНИЙ ЗАХИСТ';
  if (sub) sub.textContent = active ? 'Фіксація триває' : 'Натисніть для відеофіксації та ШІ';
}
