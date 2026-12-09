const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Юридична база підказок для 6 сценаріїв (Законодавство України)
const SCENARIOS_CONTEXT = {
  pedestrian: 'Перевірка документів на вулиці: ст. 32 ЗУ "Про Національну поліцію" (виключний перелік підстав для перевірки), ст. 34 (поверхнева перевірка), ст. 63 Конституції України.',
  vehicle: 'Зупинка авто: ст. 35 ЗУ "Про Національну поліцію" (10 законних підстав для зупинки), ст. 16 ЗУ "Про дорожній рух", вимога предʼявити докази порушення (ст. 251 КУпАП).',
  border: 'Перетин кордону: Правила перетинання державного кордону (Постанова КМУ №57), право на отримання письмового рішення про відмову у перетині кордону з обґрунтуванням.',
  customs: 'Митний контроль: Митний кодекс України, права громадянина під час огляду речей, обовʼязковість складання акту огляду та залучення понятих.',
  property: 'Майнові та земельні спори: ст. 30 Конституції України (недоторканність житла), ст. 319, 321 ЦК України, заборона проникнення без ухвали суду.',
  utility: 'Аварійні ситуації та ЖКГ: ЗУ "Про житлово-комунальні послуги", Постанова КМУ №151 (порядок фіксації неналежного надання послуг та складання акту-претензії).',
  sos_kids: 'Дитячий режим (SOS Kids): Конвенція ООН про права дитини, ст. 224 КУпАП / КПК України (опитування неповнолітніх виключно у присутності батьків або законних представників).'
};

// Маршрут для юридичного аналізу та діаризації через Groq API
app.post('/api/analyze', async (req, res) => {
  const { transcript, scenario } = req.body;
  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      error: 'Ключ GROQ_API_KEY не налаштовано на сервері Render.'
    });
  }

  if (!transcript || !transcript.trim()) {
    return res.json({
      dialogue: [],
      advice: 'Очікування мовлення для юридичного аналізу...'
    });
  }

  const legalContext = SCENARIOS_CONTEXT[scenario] || SCENARIOS_CONTEXT.pedestrian;

  const systemPrompt = `Ти — професійний український адвокат у реальному часі в додатку "Мій захист".
Контекст поточної ситуації: ${legalContext}

Твоє завдання:
1. Розділити надану розшифровку розмови на репліки з ролями "Ви" (користувач, який захищає свої права) та "Співрозмовник" (представник влади, поліції чи інша сторона).
2. Надати коротку, чітку, спокійну юридичну пораду українською мовою (до 2-3 речень): що саме зараз варто сказати користувачу та на яку статтю закону посилатися.

Відповідай СТРОГО у форматі JSON без маркдауну:
{
  "dialogue": [
    {"speaker": "Співрозмовник", "text": "..."},
    {"speaker": "Ви", "text": "..."}
  ],
  "advice": "..."
}`;

  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `Розшифровка розмови:\n${transcript}` }
        ],
        temperature: 0.2,
        response_format: { type: 'json_object' }
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Groq API error: ${response.status} ${errText}`);
    }

    const data = await response.json();
    const content = JSON.parse(data.choices[0].message.content);
    res.json(content);
  } catch (error) {
    console.error('Помилка аналізу:', error);
    res.status(500).json({
      error: 'Помилка звʼязку з ШІ-асистентом.',
      advice: 'Зберігайте спокій, ведіть фіксацію та посилайтеся на ст. 63 Конституції України.'
    });
  }
});

// Віддача головної сторінки для всіх інших маршрутів
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Сервер "Мій захист" запущено на порту ${PORT}`);
});