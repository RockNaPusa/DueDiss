// AI Calendar Organizer: Gemini plans WHEN to work on each pending task.
// If Gemini is missing/slow/broken, a simple local planner does the same job.
const Task = require('../models/Task');
const AuditLog = require('../models/AuditLog');
const { refreshOverdue } = require('../services/taskService');

const MINUTES = { High: 90, Medium: 60, Low: 30 };
const LEAD_DAYS = { High: 2, Medium: 1, Low: 0 }; // start bigger tasks earlier
const SLOTS = ['09:00', '13:00', '16:00', '19:00', '21:00'];
const DAY_MS = 24 * 60 * 60 * 1000;

// tzOffset = the browser's new Date().getTimezoneOffset() (Manila = -480)
const toLocalDate = (date, tzOffset) => new Date(date.getTime() - tzOffset * 60000).toISOString().slice(0, 10);
const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

const localPlan = (tasks, tzOffset) => {
  const nowLocal = new Date(Date.now() - tzOffset * 60000);
  const today = nowLocal.toISOString().slice(0, 10);
  // Today we can only use slots that are still in the future (starting at the next full hour)
  const nextHour = nowLocal.getUTCHours() + 1;
  const todaySlots = [
    ...(nextHour <= 21 ? [`${String(nextHour).padStart(2, '0')}:00`] : []),
    ...SLOTS.filter((s) => Number(s.slice(0, 2)) > nextHour),
  ];
  const slotsFor = (day) => (day === today ? todaySlots : SLOTS);

  const used = {}; // date -> slots taken
  const order = [...tasks].sort(
    (a, b) => Number(b.isOverdue) - Number(a.isOverdue) || a.deadline - b.deadline
  );

  return order.map((t) => {
    const dueDay = toLocalDate(t.deadline, tzOffset);
    let day = t.isOverdue ? today : addDays(dueDay, -LEAD_DAYS[t.priority]);
    if (day < today) day = today;
    // Find the first free slot on that day (or the next day if the day is full)
    while ((used[day] || 0) >= slotsFor(day).length) day = addDays(day, 1);
    const slot = slotsFor(day)[used[day] || 0];
    used[day] = (used[day] || 0) + 1;

    return {
      taskId: String(t._id),
      title: t.title,
      date: day,
      start: slot,
      minutes: MINUTES[t.priority],
      tip: t.isOverdue
        ? 'Already overdue. Do this first and get it out of the Hall of Shame.'
        : t.priority === 'High'
        ? 'Big one. Start early so you are not cramming.'
        : t.priority === 'Medium'
        ? 'One focused session and it is done.'
        : 'Quick win. Knock it out and keep the streak.',
    };
  });
};

const geminiPlan = async (tasks, tzOffset) => {
  if (!process.env.GEMINI_API_KEY) throw new Error('No GEMINI_API_KEY');
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const today = toLocalDate(new Date(), tzOffset);

  const list = tasks.map((t) => ({
    taskId: String(t._id),
    title: t.title,
    priority: t.priority,
    overdue: t.isOverdue,
    dueLocal: new Date(t.deadline.getTime() - tzOffset * 60000).toISOString().slice(0, 16),
  }));

  const prompt = `You are the scheduling assistant of DueDiss, a student productivity app.
Today is ${today} (user's local date). Plan ONE work session for each task below.
Rules: never schedule after the task's dueLocal; overdue tasks go today; High priority gets 90 min and starts earlier,
Medium 60 min, Low 30 min; at most 4 sessions per day; times between 08:00 and 22:00; no overlapping sessions.
Tasks: ${JSON.stringify(list)}
Return ONLY a JSON array: [{"taskId":"...","date":"YYYY-MM-DD","start":"HH:MM","minutes":60,"tip":"one short motivating sentence"}]`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.4, responseMimeType: 'application/json' },
        }),
      }
    );
    if (!res.ok) throw new Error(`Gemini status ${res.status}`);
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
    const raw = JSON.parse(text.replace(/```json|```/g, '').trim());

    const byId = new Map(tasks.map((t) => [String(t._id), t]));
    const sessions = (Array.isArray(raw) ? raw : [])
      .filter((s) => byId.has(String(s.taskId)) && /^\d{4}-\d{2}-\d{2}$/.test(s.date) && /^\d{2}:\d{2}$/.test(s.start))
      .map((s) => ({
        taskId: String(s.taskId),
        title: byId.get(String(s.taskId)).title,
        date: s.date,
        start: s.start,
        minutes: Number(s.minutes) || MINUTES[byId.get(String(s.taskId)).priority],
        tip: String(s.tip || '').slice(0, 160),
      }));
    if (sessions.length === 0) throw new Error('Gemini returned no usable sessions');
    return sessions;
  } finally {
    clearTimeout(timer);
  }
};

// POST /api/ai/plan  { tzOffset }
exports.planSchedule = async (req, res) => {
  try {
    await refreshOverdue(req.user);
    const tzOffset = Number.isFinite(Number(req.body?.tzOffset)) ? Number(req.body.tzOffset) : 0;
    const tasks = await Task.find({ user: req.user._id, status: 'pending' }).sort({ deadline: 1 }).limit(30);
    if (tasks.length === 0) return res.json({ source: 'none', sessions: [] });

    let sessions, source;
    try {
      sessions = await geminiPlan(tasks, tzOffset);
      source = 'gemini';
    } catch (err) {
      console.warn('Gemini planner failed, using local planner:', err.message);
      sessions = localPlan(tasks, tzOffset);
      source = 'local';
    }
    sessions.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
    await AuditLog.create({ user: req.user._id, action: 'AI_SCHEDULE_PLANNED', details: `${sessions.length} sessions (${source})` });
    res.json({ source, sessions });
  } catch (err) {
    res.status(500).json({ message: 'Could not plan your schedule', error: err.message });
  }
};
