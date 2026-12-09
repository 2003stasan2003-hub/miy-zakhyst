const express = require('express');
const path = require('path');
const app = express();

const PORT = process.env.PORT || 10000;
const GROQ_API_KEY = (process.env.GROQ_API_KEY || '').trim();

app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.join(__dirname, 'public')));

let cachedChatModel = null;
let cachedWhisperModel = null;

// Автоматичний вибір доступної моделі у вашому акаунті Groq
async function getAvailableModels() {
  if (cachedChatModel && cachedWhisperModel) {
    return { chatModel: cachedChatModel, whisperModel: cachedWhisperModel };
  }

  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${GROQ_API_KEY}` }
    });
    const data = await res.json();
    const ids = Array.isArray(data.data) ? data.data.map((m) => m.id) : [];

    // Вибір моделі для розпізнавання голосу (Whisper)
    const whisperPriority = [
      'whisper-large-v3-turbo',
      'whisper-large-v3',
      'distil-whisper-large-v3-en'
    ];
    cachedWhisperModel =
      whisperPriority.find((id) => ids.includes(id)) ||
      ids.find((id) => id.includes('whisper')) ||
      'whisper-large-v3-turbo';

    // Вибір текстової моделі для юридичного аналізу
    const chatPriority = [
      'llama-3.3-70b-versatile',
      'llama-3.1-8b-instant',
      'meta-llama/llama-4-scout-17b-16e-instruct',
      'meta-llama/llama-4-maverick-17b-128e-instruct',
      'qwen/qwen3-32b',
      'qwen-qwq-32b',
      'gemma2-9b-it'
    ];
    cachedChatModel =
      chatPriority.find((id) => ids.includes(id)) ||
      ids.find((id) => !id.includes('whisper') && !id.includes('guard') && !id.includes('tts')) ||
      'llama-3.1-8b-instant';

    console.log(`Обрані моделі Groq -> Чат: ${cachedChatModel}, Аудіо: ${cachedWhisperModel}`);
  } catch (err) {
    console.error('Не вдалося отримати список моделей Groq:', err);
    cachedChatModel = 'llama-3.1-8b-instant';
    cachedWhisperModel = 'whisper-large-v3-turbo';
  }

  return { chatModel: cachedChatModel, whisperModel: cachedWhisperModel };
}

// Беззвучне розпізнавання мовлення через Groq Whisper
app.post('/api/transcribe-audio', async (req, res) => {
  try {
    if (!GROQ_API_KEY) {
      return res.status(400).json({ error: 'Не задано GROQ_API_KEY у налаштуваннях Render' });
    }

    const { audioBase64, mimeType } = req.body || {};
    if (!audioBase64) {
      return res.json({ text: '' });
    }

    const audioBuffer = Buffer.from(audioBase64, 'base64');
    if (audioBuffer.length < 2500) {
      return res.json({ text: '' });
    }

    const { whisperModel } = await getAvailableModels();
    const ext = (mimeType && mimeType.includes('mp4')) ? 'mp4' : 'webm';
    const formData = new FormData();
    const blob = new Blob([audioBuffer], { type: mimeType || 'audio/webm' });
    formData.append('file', blob, `speech.${ext}`);
    formData.append('model', whisperModel);
    formData.append('language', 'uk');
    formData.append('response_format', 'json');

    const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${GROQ_API_KEY}`
      },
      body: formData
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error('Groq Whisper error:', errText);
      cachedWhisperModel = null;
      return res.json({ text: '' });
    }

    const data = await response.json();
    const cleanText = (data.text || '').trim();

    const ignorePhrases = [
      'дякую за перегляд',
      'субтитри створив',
      'продовження слідує',
      'підписуйтесь на канал'
    ];
    if (ignorePhrases.some((p) => cleanText.toLowerCase().includes(p))) {
      return res.json({ text: '' });
    }

    res.json({ text: cleanText });
  } catch (err) {
    console.error('Transcribe error:', err);
    res.json({ text: '' });
  }
});

// Юридичний аналіз діалогу
app.post('/api/analyze', async (req, res) => {
  try {
    if (!GROQ_API_KEY) {
      return res.json({
        advice: '⚠️ Ключ GROQ_API_KEY не підключено на сервері. Зберігайте спокій та посилайтеся на ст. 63 Конституції України.'
      });
    }

    const { chatModel } = await getAvailableModels();
    const { text, scenario, history } = req.body || {};
    const historyContext = Array.isArray(history) && history.length
      ? history.map((h) => `[${h.time}] ${h.text}`).join('\n')
      : text;

    const systemPrompt = `Ти — оперативний український адвокат у мобільному додатку "Мій захист".
Сценарій користувача: ${scenario || 'Загальна перевірка'}.
Твоє завдання:
1. Проаналізувати почуте в діалозі (може говорити як користувач, так і поліцейський/посадовець).
2. Дати конкретну, чітку інструкцію дій (2–4 речення) українською мовою.
3. Обов'язково вказувати точні статті законів України (Конституція України, ЗУ "Про Національну поліцію", КУпАП, КПК тощо) та готову коротку фразу, яку користувач має сказати вголос прямо зараз.`;

    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${GROQ_API_KEY}`
      },
      body: JSON.stringify({
        model: chatModel,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `Поточна ситуація / остання репліка:\n${historyContext}\n\nНовий фрагмент: ${text}` }
        ],
        temperature: 0.3,
        max_tokens: 320
      })
    });

    const data = await response.json();
    if (!response.ok) {
      cachedChatModel = null;
      const msg = data.error?.message || 'Помилка запиту до Groq';
      return res.json({ error: msg });
    }

    const advice = data.choices?.[0]?.message?.content?.trim() ||
      'Зберігайте спокій, ведіть відеофіксацію та вимагайте назвати законну підставу звернення (ст. 18, 32 ЗУ «Про Національну поліцію»).';

    res.json({ advice });
  } catch (err) {
    console.error('Analyze error:', err);
    res.status(500).json({ error: 'Внутрішня помилка сервера аналізу' });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Сервер "Мій захист" запущено на порту ${PORT}`);
});
