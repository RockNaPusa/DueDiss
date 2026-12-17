// One place that talks to AI text models, with several backups in a row ("fallback cascade").
//
//   1. Gemini   - tries every key in GEMINI_API_KEYS (or GEMINI_API_KEY) and every model in GEMINI_MODELS
//   2. Groq     - free, fast Llama models        (GROQ_API_KEY)
//   3. OpenRouter - free models from many labs   (OPENROUTER_API_KEY)
//   -> if all of them fail, the caller uses its own offline backup (CSV roasts / local planner)
//
// A provider that just failed with "too many requests" or a server error is skipped for
// 60 seconds ("circuit breaker"), so one broken service does not slow every request down.
// All keys are optional. With no keys at all, everything still works offline.

const COOLDOWN_MS = 60 * 1000;
const cooldownUntil = new Map(); // "gemini:key2:model" -> time it can be tried again

const list = (value, fallback) =>
  String(value || fallback || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const isCooling = (id) => (cooldownUntil.get(id) || 0) > Date.now();
const coolDown = (id) => cooldownUntil.set(id, Date.now() + COOLDOWN_MS);

const fetchWithTimeout = async (url, options, ms) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

class ProviderError extends Error {
  constructor(message, retryLater) {
    super(message);
    this.retryLater = retryLater; // true = 429/5xx/timeout -> cool this provider down
  }
}

const checkStatus = (res, name) => {
  if (res.ok) return;
  const busy = res.status === 429 || res.status >= 500;
  throw new ProviderError(`${name} status ${res.status}`, busy);
};

// ---------- Providers ----------
const callGemini = async ({ key, model, prompt, json, temperature, maxTokens, timeoutMs }) => {
  const res = await fetchWithTimeout(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature,
          maxOutputTokens: maxTokens,
          ...(json ? { responseMimeType: 'application/json' } : {}),
        },
      }),
    },
    timeoutMs
  );
  checkStatus(res, 'Gemini');
  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
};

// Groq and OpenRouter both use the same "OpenAI-style" chat format
const callOpenAIStyle = async ({ url, key, model, prompt, json, temperature, maxTokens, timeoutMs, name, extraHeaders }) => {
  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, ...(extraHeaders || {}) },
      body: JSON.stringify({
        model,
        messages: [
          ...(json ? [{ role: 'system', content: 'Reply with valid JSON only. No explanations, no markdown.' }] : []),
          { role: 'user', content: prompt },
        ],
        temperature,
        max_tokens: maxTokens,
      }),
    },
    timeoutMs
  );
  checkStatus(res, name);
  const data = await res.json();
  return data?.choices?.[0]?.message?.content?.trim();
};

// Every (provider, key, model) combination we are allowed to try, in order
const attempts = () => {
  const out = [];
  const geminiKeys = list(process.env.GEMINI_API_KEYS, process.env.GEMINI_API_KEY);
  const geminiModels = list(process.env.GEMINI_MODELS, process.env.GEMINI_MODEL || 'gemini-2.5-flash,gemini-2.0-flash');
  geminiKeys.forEach((key, k) =>
    geminiModels.forEach((model) =>
      out.push({ id: `gemini:${k}:${model}`, provider: 'gemini', label: `Gemini (${model})`, run: (o) => callGemini({ ...o, key, model }) })
    )
  );

  if (process.env.GROQ_API_KEY) {
    const model = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
    out.push({
      id: `groq:${model}`,
      provider: 'groq',
      label: `Groq (${model})`,
      run: (o) =>
        callOpenAIStyle({ ...o, name: 'Groq', url: 'https://api.groq.com/openai/v1/chat/completions', key: process.env.GROQ_API_KEY, model }),
    });
  }

  if (process.env.OPENROUTER_API_KEY) {
    const model = process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free';
    out.push({
      id: `openrouter:${model}`,
      provider: 'openrouter',
      label: `OpenRouter (${model})`,
      run: (o) =>
        callOpenAIStyle({
          ...o,
          name: 'OpenRouter',
          url: 'https://openrouter.ai/api/v1/chat/completions',
          key: process.env.OPENROUTER_API_KEY,
          model,
          extraHeaders: { 'X-Title': 'DueDiss' },
        }),
    });
  }
  return out;
};

// Ask the AI. Returns { text, provider, label } or throws if every provider failed.
// options: { json, temperature, maxTokens, timeoutMs (per try), totalMs (whole cascade), validate(text) }
const generate = async (prompt, options = {}) => {
  const opts = { json: false, temperature: 0.9, maxTokens: 400, timeoutMs: 4000, totalMs: 10000, ...options };
  const started = Date.now();
  const errors = [];

  for (const attempt of attempts()) {
    if (isCooling(attempt.id)) {
      errors.push(`${attempt.label}: cooling down`);
      continue;
    }
    const left = opts.totalMs - (Date.now() - started);
    if (left < 800) {
      errors.push('out of time');
      break;
    }
    try {
      const text = await attempt.run({ ...opts, prompt, timeoutMs: Math.min(opts.timeoutMs, left) });
      if (!text) throw new ProviderError(`${attempt.label} returned nothing`, false);
      const result = opts.validate ? opts.validate(text) : text; // may throw = treat as a failed try
      return { text, result, provider: attempt.provider, label: attempt.label };
    } catch (err) {
      const timedOut = err.name === 'AbortError';
      if (timedOut || err.retryLater) coolDown(attempt.id);
      errors.push(`${attempt.label}: ${timedOut ? 'timed out' : err.message}`);
    }
  }

  const e = new Error(errors.length ? errors.join(' | ') : 'No AI keys set');
  e.noKeys = errors.length === 0;
  throw e;
};

// Which providers have keys (shown in /api/ai/status, handy for the defense)
const configuredProviders = () => [...new Set(attempts().map((a) => a.provider))];

module.exports = { generate, configuredProviders, fetchWithTimeout, _cooldownUntil: cooldownUntil };
