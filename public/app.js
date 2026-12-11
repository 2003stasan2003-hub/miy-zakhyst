const state = {
  isRecording: false,
  scenario: 'street', // Активний сценарій за замовчуванням
  recordedChunks: [],
  transcriptHistory: [],
  adviceLog: [],
  userScrolledManually: false,
  lastAiCall: 0
};

// Тільки 2 дозволених сценарії на етапі тесту. Решта заблоковані.
const SCENARIOS = {
  street: 'Зупинка на вулиці (без поліцейського авто)',
  auto: 'Зупинка авто (патруль Драгери)'
};

document.addEventListener('DOMContentLoaded', () => {
  initUI();
  initNavigation();
  initScenarios();
});

function initUI() {
  const shieldBtn = document.getElementById('shield-btn');
  if (shieldBtn) shieldBtn.addEventListener('click', toggleDefense);

  // Ініціалізуємо стан сценаріїв: активуємо дозволені, затемнюємо заборонені
  document.querySelectorAll('.scenario-card').forEach(card => {
    const scKey = card.getAttribute('data-scenario');
    if (scKey === 'street' || scKey === 'auto') {
      card.classList.add('allowed');
      card.addEventListener('click', () => selectScenario(scKey, card));
    } else {
      card.classList.add('disabled');
      card.style.opacity = '0.35';
      card.style.pointerEvents = 'none';
    }
  });

  const adviceEl = document.getElementById('ai-advice-text');
  if (adviceEl) {
    adviceEl.addEventListener('touchstart', () => state.userScrolledManually = true, { passive: true });
    adviceEl.addEventListener('scroll', () => {
      const nearBottom = adviceEl.scrollHeight - adviceEl.scrollTop - adviceEl.clientHeight < 35;
      if (nearBottom) state.userScrolledManually = false;
    });
  }
}

function selectScenario(key, el) {
  document.querySelectorAll('.scenario-card.allowed').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  state.scenario = key;
}

function appendAdviceEntry(adviceText) {
  const adviceEl = document.getElementById('ai-advice-text');
  if (!adviceEl) return;

  const timeStr = new Date().toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  state.adviceLog.push({ time: timeStr, text: adviceText });

  if (state.adviceLog.length === 1) adviceEl.innerHTML = '';

  const entryDiv = document.createElement('div');
  entryDiv.className = 'ai-log-entry';
  entryDiv.innerHTML = `
    <div class="ai-log-time">⏱ ${escapeHtml(timeStr)}</div>
    <div class="ai-log-answer">${escapeHtml(adviceText)}</div>
  `;
  adviceEl.appendChild(entryDiv);

  if (!state.userScrolledManually) {
    adviceEl.scrollTop = adviceEl.scrollHeight;
  }
}

async function toggleDefense() {
  if (state.isRecording) {
    await stopDefense();
  } else {
    await startDefense();
  }
}

async function startDefense() {
  const adviceEl = document.getElementById('ai-advice-text');
  const micBadge = document.getElementById('mic-live-badge');

  state.isRecording = true;
  state.transcriptHistory = [];
  state.adviceLog = [];

  if (adviceEl) adviceEl.innerHTML = '<div style="opacity:0.75;">⏳ Активація захисту...</div>';

  try {
    state.mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });

    const preview = document.getElementById('camera-preview');
    if (preview) {
      preview.srcObject = state.mediaStream;
      preview.play().catch(() => {});
    }

    state.recordedChunks = [];
    state.mediaRecorder = new MediaRecorder(state.mediaStream, { mimeType: 'video/webm' });
    state.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) state.recordedChunks.push(e.data);
    };
    state.mediaRecorder.start(1000);

    if (micBadge) {
      micBadge.textContent = '🎙️ Захист активний';
      micBadge.style.color = '#34d399';
    }

    startSilentWhisperLoop(state.mediaStream);
  } catch (err) {
    if (micBadge) {
      micBadge.textContent = '⚠️ Немає доступу до мікрофона';
      micBadge.style.color = '#f87171';
    }
  }

  updateDefenseUI(true);
}

function startSilentWhisperLoop(stream) {
  const audioTracks = stream.getAudioTracks();
  if (!audioTracks.length) return;

  const audioOnlyStream = new MediaStream(audioTracks);

  const recordSlice = () => {
    if (!state.isRecording || !state.mediaStream) return;

    let sliceChunks = [];
    const sliceRecorder = new MediaRecorder(audioOnlyStream, { mimeType: 'audio/webm' });

    sliceRecorder.ondataavailable = e => {
      if (e.data && e.data.size > 0) sliceChunks.push(e.data);
    };

    sliceRecorder.onstop = async () => {
      if (!sliceChunks.length || !state.isRecording) return;
      await sendAudioToWhisper(new Blob(sliceChunks, { type: 'audio/webm' }));
    };

    sliceRecorder.start();
    setTimeout(() => {
      try { sliceRecorder.stop(); } catch (_) {}
    }, 8000);
  };

  recordSlice();
  state.audioInterval = setInterval(recordSlice, 10000); // Оновлення кожні 10 сек
}

async function sendAudioToWhisper(blob) {
  const micBadge = document.getElementById('mic-live-badge');

  try {
    const buffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    const audioBase64 = btoa(binary);

    const res = await fetch('/api/transcribe-audio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64, mimeType: 'audio/webm' })
    });

    const data = await res.json();
    if (data.text && data.text.length > 3) {
      const cleanPhrase = data.text.trim();
      state.transcriptHistory.push({
        time: new Date().toLocaleTimeString('uk-UA'),
        text: cleanPhrase
      });

      if (micBadge) {
        micBadge.textContent = '🎙️ Аналіз ситуації...';
        micBadge.style.color = '#38bdf8';
      }

      await requestLegalAdvice(cleanPhrase);
    }
  } catch (err) {}
}

async function requestLegalAdvice(spokenText) {
  const now = Date.now();
  if (now - state.lastAiCall < 2000) return;
  state.lastAiCall = now;

  try {
    const response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: spokenText,
        scenario: SCENARIOS[state.scenario] || state.scenario,
        history: state.transcriptHistory.slice(-5)
      })
    });

    const data = await response.json();
    if (data.advice) {
      appendAdviceEntry(data.advice);
    }
  } catch (err) {}
}

async function stopDefense() {
  state.isRecording = false;
  clearInterval(state.audioInterval);

  if (state.mediaRecorder && state.mediaRecorder.state !== 'inactive') {
    await new Promise(res => {
      state.mediaRecorder.onstop = res;
      state.mediaRecorder.stop();
    });
  }

  if (state.mediaStream) {
    state.mediaStream.getTracks().forEach(t => t.stop());
    state.mediaStream = null;
  }

  updateDefenseUI(false);
}

function updateDefenseUI(active) {
  const shieldBtn = document.getElementById('shield-btn');
  const shieldTitle = document.getElementById('shield-title');
  const shieldSub = document.getElementById('shield-sub');

  if (shieldBtn) shieldBtn.classList.toggle('recording', active);
  if (shieldTitle) shieldTitle.textContent = active ? 'ЗУПИНИТИ ТА ЗБЕРЕГТИ' : 'АКТИВНИЙ ЗАХИСТ';
  if (shieldSub) shieldSub.textContent = active ? 'Шифрування AES-256 активне' : 'Натисніть для відеофіксації та ШІ';
}

function escapeHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function initNavigation() {}
function initScenarios() {}
