// AI Calendar Organizer: plans WHEN to work on each pending task.
//
// This is NOT the ML model. Chani's Decision Tree (ml/app.py) only predicts the roast
// risk level (Mild / Medium / Savage). This file is the scheduling helper for the Calendar.
//
// Fallback cascade for "Plan my week":
//   1. Cache          - nothing changed since the last AI plan? reuse it (saves free AI quota)
//   2. AI             - Gemini (every key + model) -> Groq -> OpenRouter   (services/llm.js)
//   3. Check + repair - AI sessions that break a rule (after the deadline, overlapping,
//                       at 3 AM...) are thrown out and those tasks are re-planned offline
//   4. Offline planner - simple rules, always works, no internet needed
const Task = require('../models/Task');
const AuditLog = require('../models/AuditLog');
const { refreshOverdue } = require('../services/taskService');
const { generate, configuredProviders } = require('../services/llm');

const SLOTS = ['09:00', '13:00', '16:00', '19:00', '21:00']; // offline planner start times
const SESSIONS = { High: [60, 60], Medium: [60], Low: [30] }; // High work is split into 2 sessions
const LEAD_DAYS = { High: 2, Medium: 1, Low: 0 }; // start bigger tasks earlier
const MAX_PER_DAY = 4;
const DAY_START = 7 * 60; // AI sessions must be between 07:00
const DAY_END = 23 * 60; //                              and 23:00
const MIN = 60 * 1000;
const CACHE_MS = 30 * 60 * 1000;

const planCache = new Map(); // userId -> { signature, at, payload }

// ---- time helpers: we work in the user's local time, stored as a fake-UTC Date ----
// tzOffset = the browser's new Date().getTimezoneOffset() (Manila = -480)
const toLocal = (date, tz) => new Date(new Date(date).getTime() - tz * MIN);
const ymd = (local) => local.toISOString().slice(0, 10);
const hm = (local) => local.toISOString().slice(11, 16);
const atLocal = (day, time) => new Date(`${day}T${time}:00Z`);
const addDays = (day, n) => ymd(new Date(Date.parse(`${day}T00:00:00Z`) + n * 24 * 60 * MIN));
const minutesOf = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

// A calendar of taken time, so sessions never overlap
const makeBook = (taken = []) => {
  const byDay = {};
  const add = (date, start, minutes) => {
    (byDay[date] = byDay[date] || []).push([minutesOf(start), minutesOf(start) + minutes]);
  };
  taken.forEach((s) => add(s.date, s.start, s.minutes));
  const free = (date, start, minutes) => {
    const a = minutesOf(start);
    const b = a + minutes;
    const day = byDay[date] || [];
    return day.length < MAX_PER_DAY && day.every(([x, y]) => b <= x || a >= y);
  };
  return { add, free };
};

const tipFor = (t, index, total) => {
  if (t.isOverdue) return 'Already overdue. Do this first and get it out of the Hall of Shame.';
  if (total > 1) return index === 0 ? 'Part 1: plan it out and do the hardest bit.' : 'Part 2: finish and double-check.';
  if (t.priority === 'Medium') return 'One focused session and it is done.';
  return 'Quick win. Knock it out and keep the streak.';
};

// ---- 4. Offline planner ----
const localPlan = (tasks, tz, taken = []) => {
  const nowLocal = toLocal(Date.now(), tz);
  const today = ymd(nowLocal);
  const book = makeBook(taken);
  const out = [];

  const order = [...tasks].sort(
    (a, b) => Number(b.isOverdue) - Number(a.isOverdue) || new Date(a.deadline) - new Date(b.deadline)
  );

  order.forEach((t) => {
    const dueLocal = toLocal(t.deadline, tz);
    const parts = SESSIONS[t.priority] || [60];
    let earliestDay = t.isOverdue ? today : addDays(ymd(dueLocal), -(LEAD_DAYS[t.priority] || 0));
    if (earliestDay < today) earliestDay = today;

    // Start times from "fromDay" for the next 14 days that are still in the future.
    // grid = false: the 5 usual times. grid = true: every half hour 07:00-22:30 (for tight deadlines).
    const GRID = Array.from({ length: 32 }, (_, k) => `${String(7 + Math.floor(k / 2)).padStart(2, '0')}:${k % 2 ? '30' : '00'}`);
    const candidates = (fromDay, grid = false) => {
      const list = [];
      for (let d = 0; d < 14; d += 1) {
        const day = addDays(fromDay, d);
        const times = new Set(grid ? GRID : SLOTS);
        if (day === today && !grid) times.add(`${String(Math.min(22, nowLocal.getUTCHours() + 1)).padStart(2, '0')}:00`);
        [...times].sort().forEach((time) => {
          const start = atLocal(day, time);
          if (start > nowLocal) list.push({ day, time, start });
        });
      }
      return list;
    };

    let lastDay = null;
    parts.forEach((minutes, i) => {
      const beforeDue = (c) => t.isOverdue || c.start.getTime() + minutes * MIN <= dueLocal.getTime();
      const open = (c) => book.free(c.day, c.time, minutes);
      const laterDay = (c) => i === 0 || c.day > lastDay; // part 2 on another day if possible
      const notBefore = (c) => i === 0 || c.day >= lastDay;
      // Try in order: preferred day + deadline + new day, then any day before the deadline,
      // then the same day before the deadline, then simply the next free slot
      const pick =
        candidates(earliestDay).find((c) => open(c) && beforeDue(c) && laterDay(c)) ||
        candidates(today).find((c) => open(c) && beforeDue(c) && laterDay(c)) ||
        candidates(today).find((c) => open(c) && beforeDue(c) && notBefore(c)) ||
        candidates(today, true).find((c) => open(c) && beforeDue(c) && notBefore(c)) ||
        candidates(today, true).find((c) => open(c) && notBefore(c));
      if (!pick) return;
      book.add(pick.day, pick.time, minutes);
      lastDay = pick.day;
      const tooLate = !t.isOverdue && pick.start.getTime() + minutes * MIN > dueLocal.getTime();
      out.push({
        taskId: String(t._id),
        title: t.title,
        date: pick.day,
        start: pick.time,
        minutes,
        part: parts.length > 1 ? i + 1 : undefined,
        tip: tooLate ? 'Deadline is very close. Start right now.' : tipFor(t, i, parts.length),
      });
    });
  });
  return out;
};

// ---- 3. Check the AI's plan; keep only sessions that follow the rules ----
const checkAiSessions = (raw, tasks, tz) => {
  const byId = new Map(tasks.map((t) => [String(t._id), t]));
  const nowLocal = toLocal(Date.now(), tz);
  const book = makeBook();
  const kept = [];
  (Array.isArray(raw) ? raw : []).forEach((s) => {
    const t = byId.get(String(s?.taskId));
    if (!t || !/^\d{4}-\d{2}-\d{2}$/.test(s.date) || !/^\d{2}:\d{2}$/.test(s.start)) return;
    const minutes = Math.min(180, Math.max(15, Number(s.minutes) || 60));
    const start = atLocal(s.date, s.start);
    if (Number.isNaN(start.getTime()) || start <= nowLocal) return; // in the past
    const m = minutesOf(s.start);
    if (m < DAY_START || m + minutes > DAY_END) return; // middle of the night
    if (!t.isOverdue && start.getTime() + minutes * MIN > toLocal(t.deadline, tz).getTime()) return; // after deadline
    if (!book.free(s.date, s.start, minutes)) return; // overlaps another session
    book.add(s.date, s.start, minutes);
    kept.push({
      taskId: String(t._id),
      title: t.title,
      date: s.date,
      start: s.start,
      minutes,
      tip: String(s.tip || '').slice(0, 160),
    });
  });
  return kept;
};

const aiPlan = async (tasks, tz) => {
  const nowLocal = toLocal(Date.now(), tz);
  const list = tasks.map((t) => ({
    taskId: String(t._id),
    title: String(t.title).slice(0, 80),
    priority: t.priority,
    overdue: t.isOverdue,
    dueLocal: toLocal(t.deadline, tz).toISOString().slice(0, 16),
  }));

  const prompt = `You are the scheduling assistant of DueDiss, a student productivity app.
Right now it is ${ymd(nowLocal)} ${hm(nowLocal)} (user's local time). Plan work sessions for the tasks below.
Rules: every session must start after right now and END before that task's dueLocal; overdue tasks go as soon as possible;
High priority = two 60-minute sessions on different days if there is time, Medium = one 60-minute session, Low = one 30-minute session;
at most ${MAX_PER_DAY} sessions per day; times between 07:00 and 23:00; sessions must not overlap.
Tasks: ${JSON.stringify(list)}
Return ONLY this JSON object:
{"sessions":[{"taskId":"...","date":"YYYY-MM-DD","start":"HH:MM","minutes":60,"tip":"one short motivating sentence"}],
 "suggestions":["2 or 3 short, specific tips about this week's workload"]}`;

  const answer = await generate(prompt, {
    json: true,
    temperature: 0.4,
    maxTokens: 1500,
    timeoutMs: 9000,
    totalMs: 15000,
    validate: (text) => {
      const parsed = JSON.parse(text.replace(/```json|```/g, '').trim());
      const sessions = checkAiSessions(Array.isArray(parsed) ? parsed : parsed.sessions, tasks, tz);
      if (sessions.length === 0) throw new Error('AI plan had no usable sessions');
      const suggestions = (Array.isArray(parsed.suggestions) ? parsed.suggestions : [])
        .map((x) => String(x).slice(0, 180))
        .filter(Boolean)
        .slice(0, 3);
      return { sessions, suggestions };
    },
  });
  return { ...answer.result, provider: answer.provider, label: answer.label };
};

// Short advice for the plan (used when the AI gave none, or for the offline planner)
const ruleSuggestions = (tasks, sessions, tz) => {
  const out = [];
  const overdue = tasks.filter((t) => t.isOverdue);
  if (overdue.length) out.push(`Start with "${overdue[0].title}". It is overdue, so it goes first.`);
  const byDay = sessions.reduce((m, s) => ({ ...m, [s.date]: (m[s.date] || 0) + s.minutes }), {});
  const busiest = Object.entries(byDay).sort((a, b) => b[1] - a[1])[0];
  if (busiest && busiest[1] >= 120) {
    const label = new Date(`${busiest[0]}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    out.push(`${label} is your heaviest day (${Math.round(busiest[1] / 60 * 10) / 10} h). Sleep early the night before.`);
  }
  const soon = tasks.filter((t) => !t.isOverdue && new Date(t.deadline) - Date.now() < 24 * 60 * MIN);
  if (soon.length) out.push(`${soon.length} task${soon.length > 1 ? 's are' : ' is'} due within 24 hours.`);
  if (out.length === 0) out.push('You are ahead of your deadlines. Keep the win streak going.');
  return out.slice(0, 3);
};

// Changes whenever a task is added, edited, finished or deleted (or the day changes)
const signatureOf = (tasks, tz) =>
  [tz, ymd(toLocal(Date.now(), tz)), ...tasks.map((t) => `${t._id}:${t.priority}:${new Date(t.deadline).getTime()}:${t.isOverdue}`)].join('|');

// POST /api/ai/plan  { tzOffset }
exports.planSchedule = async (req, res) => {
  try {
    await refreshOverdue(req.user);
    const tzRaw = Number(req.body?.tzOffset);
    const tz = Number.isFinite(tzRaw) && Math.abs(tzRaw) <= 14 * 60 ? tzRaw : 0;
    const tasks = await Task.find({ user: req.user._id, status: 'pending' }).sort({ deadline: 1 }).limit(30);
    if (tasks.length === 0) return res.json({ source: 'none', sessions: [], suggestions: [] });

    const key = String(req.user._id);
    const signature = signatureOf(tasks, tz);

    // 1. Cache
    const cached = planCache.get(key);
    if (cached && cached.signature === signature && Date.now() - cached.at < CACHE_MS) {
      return res.json({ ...cached.payload, cached: true });
    }

    let payload;
    try {
      // 2 + 3. AI, checked and repaired
      const ai = await aiPlan(tasks, tz);
      const covered = new Set(ai.sessions.map((s) => s.taskId));
      const missing = tasks.filter((t) => !covered.has(String(t._id)));
      const repaired = localPlan(missing, tz, ai.sessions);
      const sessions = [...ai.sessions, ...repaired];
      payload = {
        source: ai.provider,
        label: ai.label,
        sessions,
        repaired: repaired.length,
        suggestions: ai.suggestions.length ? ai.suggestions : ruleSuggestions(tasks, sessions, tz),
      };
      planCache.set(key, { signature, at: Date.now(), payload });
    } catch (err) {
      // 4. Offline planner
      console.warn('AI planner failed, using offline planner:', err.message);
      const sessions = localPlan(tasks, tz);
      payload = {
        source: 'local',
        label: 'DueDiss offline planner',
        reason: err.noKeys ? 'no-keys' : 'ai-unavailable',
        sessions,
        suggestions: ruleSuggestions(tasks, sessions, tz),
      };
    }

    payload.sessions.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
    await AuditLog.create({
      user: req.user._id,
      action: 'AI_SCHEDULE_PLANNED',
      details: `${payload.sessions.length} sessions (${payload.source})`,
    });
    res.json(payload);
  } catch (err) {
    res.status(500).json({ message: 'Could not plan your schedule', error: err.message });
  }
};

// GET /api/ai/status -> which AI providers have keys (no keys are ever sent)
exports.status = (req, res) => res.json({ providers: configuredProviders(), offlineBackup: true });

exports._test = { localPlan, checkAiSessions, ruleSuggestions };
