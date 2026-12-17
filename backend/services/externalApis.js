// Outside-world calls: Chani's ML API, Giphy, AI roasts. Every one fails safely.
const { generate } = require('./llm');

const RISK_LEVELS = ['Mild', 'Medium', 'Savage'];

const fetchWithTimeout = async (url, options = {}, ms = 3000) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

// Same labelling rule as the training data: 0 overdue = Mild, 1-2 = Medium, 3+ = Savage
const localRisk = (stats) => {
  const n = stats.overdue_tasks_count;
  if (n === 0) return 'Mild';
  if (n <= 2) return 'Medium';
  return 'Savage';
};

// ---- Python scikit-learn service (port 5001) ----
// ASSUMED contract (confirm with Chani):
//   POST {ML_API_URL}/predict  body = the 4 features  ->  { "risk_level": "Mild|Medium|Savage" }
const getRiskLevel = async (stats) => {
  try {
    const res = await fetchWithTimeout(
      `${process.env.ML_API_URL || 'http://localhost:5001'}/predict`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(stats) },
      2000
    );
    if (!res.ok) throw new Error(`ML API status ${res.status}`);
    const data = await res.json();
    const raw = String(data.risk || data.risk_level || data.riskLevel || '').toLowerCase();
    const match = RISK_LEVELS.find((r) => r.toLowerCase() === raw);
    if (!match) throw new Error('ML API returned an unknown risk level');
    return match;
  } catch (err) {
    console.warn('ML API unavailable, using local risk rule:', err.message);
    return localRisk(stats);
  }
};

// ---- Giphy: victory meme (clapping black cat for High priority / streak bonus) ----
const getVictoryGif = async (bonus) => {
  try {
    if (bonus && process.env.CLAPPING_CAT_GIF_URL) return process.env.CLAPPING_CAT_GIF_URL;
    if (!process.env.GIPHY_API_KEY) return null;
    const q = bonus ? 'black cat clapping' : 'victory celebration';
    const url = `https://api.giphy.com/v1/gifs/search?api_key=${process.env.GIPHY_API_KEY}&q=${encodeURIComponent(q)}&limit=25&rating=pg`;
    const res = await fetchWithTimeout(url, {}, 2500);
    if (!res.ok) throw new Error(`Giphy status ${res.status}`);
    const { data } = await res.json();
    if (!data || data.length === 0) return null;
    return data[Math.floor(Math.random() * data.length)].images.original.url;
  } catch (err) {
    console.warn('Giphy unavailable:', err.message);
    return null;
  }
};

// ---- AI roast: few-shot prompt sent through the fallback cascade in services/llm.js ----
// Gemini (all keys/models) -> Groq -> OpenRouter. The caller handles "everything failed".
const TONE = {
  Mild: 'a slightly annoyed, passive-aggressive observer, because the user is actually doing well',
  Medium: 'sarcastic and warning, because the user has a couple of overdue tasks',
  Savage: 'aggressive with heavy insults about their procrastination, because the user has 3+ overdue tasks',
};

const getAiRoast = async ({ riskLevel, taskTitle, examples }) => {
  const prompt = [
    `You are roaster.ai, a sarcastic productivity-app roaster. Risk level: ${riskLevel}. Tone: ${TONE[riskLevel]}.`,
    taskTitle
      ? `The user's overdue task is titled: "${String(taskTitle).slice(0, 120)}".`
      : 'The user has no overdue tasks right now.',
    examples.length ? `Examples of the style for this level:\n- ${examples.join('\n- ')}` : '',
    'Write exactly ONE new sentence in that style. Roast the procrastination only: no profanity, nothing about identity, appearance or family. Return only the sentence.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const { text, provider } = await generate(prompt, {
    temperature: 1,
    maxTokens: 300,
    timeoutMs: 3000, // each try
    totalMs: 6000, // whole cascade: the roast panel should never hang
    validate: (t) => {
      const clean = t.replace(/^["'\s]+|["'\s]+$/g, '');
      if (clean.length < 8 || clean.length > 400) throw new Error('roast too short or too long');
      return clean;
    },
  });
  return { text: text.replace(/^["'\s]+|["'\s]+$/g, ''), provider };
};

module.exports = { RISK_LEVELS, localRisk, getRiskLevel, getVictoryGif, getAiRoast };
