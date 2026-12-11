const express = require('express');
const path = require('path');
const zlib = require('zlib');

const app = express();

const PORT = process.env.PORT || 10000;
const GROQ_API_KEY = (process.env.GROQ_API_KEY || '').trim();

app.use(express.json({ limit: '15mb' }));

// ==================== ГЕНЕРАТОР ФІРМОВИХ PNG-ІКОНОК (192x192 та 512x512) ====================
const pngCache = new Map();

function makeCrcTable() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c;
  }
  return table;
}

const CRC_TABLE = makeCrcTable();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

function generateShieldPng(size) {
  if (pngCache.has(size)) {
    return pngCache.get(size);
  }

  const rowStride = 1 + size * 4;
  const raw = Buffer.alloc(size * rowStride);

  const shieldSegments = [
    [50, 12, 82, 22],
    [82, 22, 82, 50],
    [82, 50, 76, 68],
    [76, 68, 65, 81],
    [65, 81, 50, 89],
    [50, 89, 35, 81],
    [35, 81, 24, 68],
    [24, 68, 18, 50],
    [18, 50, 18, 22],
    [18, 22, 50, 12]
  ];

  const tridentSegments = [
    [50, 27, 50, 72],
    [38, 32, 38, 62],
    [38, 62, 50, 62],
    [62, 32, 62, 62],
    [62, 62, 50, 62],
    [38, 49, 45, 49],
    [62, 49, 55, 49],
    [43, 62, 50, 72],
    [57, 62, 50, 72]
  ];

  const circuitSegments = [
    [66, 26, 74, 34],
    [74, 34, 79, 34],
    [66, 44, 76, 44],
    [66, 56, 73, 63]
  ];

  const circuitNodes = [
    [74, 26],
    [76, 44],
    [73, 63]
  ];

  for (let y = 0; y < size; y++) {
    const rowOffset = y * rowStride;
    raw[rowOffset] = 0;
    const ny = (y / size) * 100;

    for (let x = 0; x < size; x++) {
      const nx = (x / size) * 100;
      const idx = rowOffset + 1 + x * 4;

      const distCenter = Math.hypot(nx - 50, ny - 38) / 70;
      const tBg = Math.min(1, distCenter);
      let r = Math.round(13 * (1 - tBg) + 4 * tBg);
      let g = Math.round(46 * (1 - tBg) + 15 * tBg);
      let b = Math.round(76 * (1 - tBg) + 28 * tBg);

      let minShieldDist = 999;
      for (const [x1, y1, x2, y2] of shieldSegments) {
        const d = distToSegment(nx, ny, x1, y1, x2, y2);
        if (d < minShieldDist) minShieldDist = d;
      }

      let minInnerDist = 999;
      for (const [x1, y1, x2, y2] of tridentSegments) {
        const d = distToSegment(nx, ny, x1, y1, x2, y2);
        if (d < minInnerDist) minInnerDist = d;
      }
      for (const [x1, y1, x2, y2] of circuitSegments) {
        const d = distToSegment(nx, ny, x1, y1, x2, y2);
        if (d < minInnerDist) minInnerDist = d;
      }
      for (const [cx, cy] of circuitNodes) {
        const d = Math.hypot(nx - cx, ny - cy) - 1.2;
        if (d < minInnerDist) minInnerDist = d;
      }

      const tGrad = Math.max(0, Math.min(1, (nx + ny - 25) / 130));
      const gr = Math.round(52 * (1 - tGrad) + 37 * tGrad);
      const gg = Math.round(211 * (1 - tGrad) + 165 * tGrad);
      const gb = Math.round(153 * (1 - tGrad) + 238 * tGrad);

      if (minShieldDist <= 2.4 || minInnerDist <= 1.85) {
        r = gr;
        g = gg;
        b = gb;
      } else if (minShieldDist <= 5.5) {
        const glow = Math.max(0, 1 - (minShieldDist - 2.4) / 3.1) * 0.35;
        r = Math.min(255, Math.round(r * (1 - glow) + gr * glow));
        g = Math.min(255, Math.round(g * (1 - glow) + gg * glow));
        b = Math.min(255, Math.round(b * (1 - glow) + gb * glow));
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = zlib.deflateSync(raw, { level: 6 });

  const pngBuffer = Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0))
  ]);

  pngCache.set(size, pngBuffer);
  return pngBuffer;
}

app.get('/icon-192.png', (req, res) => {
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(generateShieldPng(192));
});

app.get('/icon-512.png', (req, res) => {
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(generateShieldPng(512));
});

app.get('/manifest.json', (req, res) => {
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'public', 'manifest.json'));
});

app.get('/sw.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Service-Worker-Allowed', '/');
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'public', 'sw.js'));
});

app.use(express.static(path.join(__dirname, 'public')));

// ==================== ШІ-КОНВЕЄР (GROQ WHISPER + LLM) ====================
let cachedChatModel = null;
let cachedWhisperModel = null;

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

    const whisperPriority = [
      'whisper-large-v3-turbo',
      'whisper-large-v3',
      'distil-whisper-large-v3-en'
    ];
    cachedWhisperModel =
      whisperPriority.find((id) => ids.includes(id)) ||
      ids.find((id) => id.includes('whisper')) ||
      'whisper-large-v3-turbo';

    const chatPriority = [
      'llama-3.3-70b-versatile',
      'meta-llama/llama-4-maverick-17b-128e-instruct',
      'llama-3.1-8b-instant',
      'gemma2-9b-it'
    ];
    cachedChatModel =
      chatPriority.find((id) => ids.includes(id)) ||
      ids.find((id) => !id.includes('whisper') && !id.includes('guard')) ||
      'llama-3.1-8b-instant';
  } catch (err) {
    cachedChatModel = 'llama-3.1-8b-instant';
    cachedWhisperModel = 'whisper-large-v3-turbo';
  }

  return { chatModel: cachedChatModel, whisperModel: cachedWhisperModel };
}

function buildUniversalLegalPrompt(scenario) {
  const scenarioFocus =
    scenario === 'auto'
      ? 'АКТИВНИЙ РЕЖИМ: Зупинка автомобіля (водій за кермом).'
      : 'АКТИВНИЙ РЕЖИМ: Зупинка громадянина на вулиці (пішохід).';

  return `Ти — миттєвий правовий захисник у кишені звичайного громадянина України, який не знає законів.
${scenarioFocus}

МОВА:
- Вхідна фраза може бути українською, російською або суржиком.
- Ти ЗАВЖДИ відповідаєш ВИКЛЮЧНО УКРАЇНСЬКОЮ МОВОЮ та спираєшся ЛИШЕ на чинне законодавство України.

ПРАВОВИЙ БАЗИС (УВЕСЬ КОМПЛЕКС ЗАКОНІВ УКРАЇНИ):
1. Конституція України: ст. 19 (органи влади діють лише в межах закону), ст. 29 (свобода та особиста недоторканність), ст. 30 (недоторканність житла/володіння), ст. 34 (право вільно збирати й фіксувати інформацію), ст. 59 (правова допомога), ст. 63 (право не свідчити проти себе).
2. ЗУ «Про Національну поліцію»: обов'язок представитися та пред'явити посвідчення (ст. 18), вичерпні підстави зупинки авто (ст. 35) та перевірки документів (ст. 32), різниця між поверхневою перевіркою (ст. 34 — лише візуально, сам громадянин показує речі) та обшуком/оглядом (тільки протокол + 2 понятих або безперервне відео).
3. Перевірка на стан алкогольного чи наркотичного сп'яніння (ст. 266 КУпАП, ст. 130 КУпАП, Постанова КМУ № 1103, Наказ МВС/МОЗ № 1452/735):
   - Підстава зупинки авто має бути законною (ст. 35), а для вимоги тесту поліцейський зобов'язаний назвати конкретні ознаки сп'яніння (запах алкоголю, порушення координації/мови, тремтіння пальців, неадекватна поведінка, зміна зіниць).
   - КРИТИЧНА ПАСТКА (ст. 130 КУпАП): НІКОЛИ не можна казати «я відмовляюся від огляду взагалі» — повна відмова тягне штраф 17 000 грн та позбавлення прав на 1 рік! Водій має право відмовитися від «Драгера» на місці ТІЛЬКИ якщо одразу заявляє про готовність пройти огляд у лікаря в медичному закладі (наркодиспансері), або навпаки — пройти тест на місці на сертифікованому приладі із запечатаним мундштуком та безперервною відеофіксацією.
   - Огляд у медзакладі проводиться не пізніше 2 годин із моменту виявлення підстав, обов'язково складається протокол відсторонення та видається направлення.
4. Мобілізація та ТЦК (ЗУ «Про мобілізаційну підготовку та мобілізацію», Постанови КМУ № 560 та № 1487):
   - ТЦК не має права самостійно затримувати людину, силоміць садити в транспорт, забирати телефон або проводити обшук. Адміністративне затримання може здійснювати виключно поліція при наявності законних підстав і зі складанням протоколу затримання (ст. 261 КУпАП).
5. Відеозйомка:
   - Фіксація дій поліції та ТЦК у публічному місці дозволена законом (ст. 34 КУ, ст. 307 ЦКУ). Заборонено знімати блокпости, військову техніку та позиції ЗСУ (ст. 114-2 ККУ).
6. Детектор блефу та самообмови:
   - Якщо поліцейський або ТЦК називає неіснуючу статтю, підміняє поняття («огляд» замість «обшуку») або вимагає зайвого — це порушення.
   - Якщо сам громадянин у стресі каже щось небезпечне для себе («я відмовляюсь від тесту взагалі», «зараз сам відкрию багажник», «підпишу не читаючи») — негайно зупини його!

КРИТЕРІЙ СТАТУСУ (STATUS):
- "danger" (ЧЕРВОНИЙ): незаконна вимога поліції/ТЦК, блеф статтями, заборона зйомки АБО небезпечна помилка самого користувача (відмова від ст. 130, згода на незаконний обшук тощо).
- "warning" (ЖОВТИЙ): вимога потребує перевірки підстав, документів, сертифіката приладу чи відеофіксації.
- "safe" (ЗЕЛЕНИЙ): вимога законна, виконується спокійно за процедурою.
- "ignore" (ІГНОР): нерозбірливий шум, випадкові слова без правової вимоги чи питання.

ФОРМАТ ВІДПОВІДІ — СУВОРО JSON БЕЗ МАРКДАУНУ ТА ЗАЙВИХ СЛІВ:
{
  "status": "danger" | "warning" | "safe" | "ignore",
  "verdict": "3–6 слів простою мовою: порушення чи законно",
  "action": "3–6 слів: що робити руками/тілом зараз",
  "script": "1 коротке, впевнене речення українською для вимови вголос"
}`;
}

app.post('/api/transcribe-audio', async (req, res) => {
  try {
    if (!GROQ_API_KEY) {
      return res.status(400).json({ error: 'Ключ GROQ_API_KEY не задано на сервері' });
    }

    const { audioBase64, mimeType } = req.body || {};
    if (!audioBase64) return res.json({ text: '' });

    const audioBuffer = Buffer.from(audioBase64, 'base64');
    if (audioBuffer.length < 2500) return res.json({ text: '' });

    const { whisperModel } = await getAvailableModels();
    const formData = new FormData();
    formData.append('file', new Blob([audioBuffer], { type: mimeType || 'audio/webm' }), 'speech.webm');
    formData.append('model', whisperModel);
    // Без примусового language, щоб розпізнавати українську, російську та суржик,
    // але з юридичним контекстом у prompt:
    formData.append(
      'prompt',
      'Розмова з поліцією або ТЦК в Україні. Посвідчення, причина зупинки, стаття, документи, багажник, огляд, протокол, поняті, драгер, наркодиспансер, огляд на стан сп’яніння, повістка, затримання, видеосъемка, документы, причина остановки, пройдемте.'
    );
    formData.append('temperature', '0');

    const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${GROQ_API_KEY}` },
      body: formData
    });

    if (!response.ok) return res.json({ text: '' });

    const data = await response.json();
    const rawText = (data.text || '').trim();

    // Відсікаємо типові галюцинації Whisper на шумі/тиші
    const ignorePhrases = [
      'дякую за перегляд',
      'субтитри',
      'підписуйтесь',
      'продолжение следует',
      'редактор субтитров',
      'hvað er',
      'і аз на нас',
      'mbc'
    ];
    const lower = rawText.toLowerCase();
    if (rawText.length < 3 || ignorePhrases.some((p) => lower.includes(p))) {
      return res.json({ text: '' });
    }

    res.json({ text: rawText });
  } catch (err) {
    res.json({ text: '' });
  }
});

app.post('/api/analyze', async (req, res) => {
  try {
    if (!GROQ_API_KEY) {
      return res.status(400).json({ error: 'Ключ GROQ_API_KEY не задано на сервері' });
    }

    const { chatModel } = await getAvailableModels();
    const { transcript, text, scenario, scenarioName, history, location, isQuickPreset } = req.body || {};
    const currentPhrase = (transcript || text || '').trim();

    if (!currentPhrase) {
      return res.json({ status: 'ignore' });
    }

    const historyContext =
      Array.isArray(history) && history.length > 0
        ? history.map((h) => `[${h.time || 'щойно'}] ${h.text || ''}`).join('\n')
        : currentPhrase;

    const locationNote = location ? `\nКоординати: ${location}` : '';
    const activeLabel = scenarioName || (scenario === 'auto' ? 'Зупинка авто' : 'Зупинка на вулиці');
    const modeHint = isQuickPreset
      ? 'Користувач натиснув швидку кнопку ситуації — обов’язково дай чітку відповідь (не ignore).'
      : 'Якщо це випадковий нерозбірливий уривок без вимоги чи питання — поверни status: "ignore".';

    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${GROQ_API_KEY}`
      },
      body: JSON.stringify({
        model: chatModel,
        messages: [
          { role: 'system', content: buildUniversalLegalPrompt(scenario) },
          {
            role: 'user',
            content: `Сценарій: ${activeLabel}${locationNote}\n${modeHint}\n\nХронологія розмови:\n${historyContext}\n\nОстання фраза для аналізу: "${currentPhrase}"`
          }
        ],
        temperature: 0.15,
        max_tokens: 260
      })
    });

    const data = await response.json();
    if (!response.ok) return res.json({ error: 'Помилка аналізу ШІ' });

    let rawContent = data.choices?.[0]?.message?.content?.trim() || '';
    rawContent = rawContent.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

    // Витягуємо JSON із відповіді моделі
    const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]);
        const validStatuses = ['danger', 'warning', 'safe', 'ignore'];
        const status = validStatuses.includes(parsed.status) ? parsed.status : 'warning';
        return res.json({
          status,
          verdict: (parsed.verdict || '').trim(),
          action: (parsed.action || '').trim(),
          script: (parsed.script || '').trim()
        });
      } catch {
        // Fallback нижче
      }
    }

    res.json({
      status: 'warning',
      verdict: 'Потребує перевірки підстав',
      action: 'Фіксуйте на відео, не поспішайте',
      script: rawContent.slice(0, 180)
    });
  } catch (err) {
    res.status(500).json({ error: 'Помилка сервера' });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
