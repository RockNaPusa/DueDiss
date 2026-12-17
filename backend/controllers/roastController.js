const Task = require('../models/Task');
const Roast = require('../models/Roast');
const AuditLog = require('../models/AuditLog');
const { RISK_LEVELS, getRiskLevel, getAiRoast } = require('../services/externalApis');
const { loadRoastsFromCsv } = require('../utils/seedRoasts');
const { refreshOverdue, getUserStats } = require('../services/taskService');
const { userSummary } = require('../utils/gamification');

const LAST_RESORT = 'Even my backup roasts are procrastinating. Go finish something.';

let csvCache = null; // the CSV, read once and kept in memory
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const storedRoast = async (level) => {
  try {
    const [stored] = await Roast.aggregate([{ $match: { level } }, { $sample: { size: 1 } }]);
    if (stored) return { roast: stored.text, source: 'database' };
  } catch (err) {
    console.warn('Roast collection unavailable:', err.message);
  }
  try {
    if (!csvCache) csvCache = loadRoastsFromCsv();
    const sameLevel = csvCache.filter((r) => r.level === level);
    if (sameLevel.length) return { roast: pick(sameLevel).text, source: 'csv' };
  } catch (err) {
    console.warn('Roast CSV unavailable:', err.message);
  }
  return { roast: LAST_RESORT, source: 'built-in' };
};

// GET /api/roasts            -> roast for the user's current risk level
// GET /api/roasts/random?level=Savage  -> "Roast Me Again" (fresh roast, no page reload)
exports.getRoast = async (req, res) => {
  const user = req.user;
  try {
    if (user.roasterMuted) {
      return res.json({ muted: true, roast: null, message: 'The roaster is muted. Enjoy the silence.' });
    }

    await refreshOverdue(user);
    const actual = await getRiskLevel(await getUserStats(user));
    if (actual !== user.riskLevel) user.riskLevel = actual;

    // Use ?level= when valid (e.g. the level shown on screen), otherwise the real one
    const asked = RISK_LEVELS.find((r) => r.toLowerCase() === String(req.query.level || '').toLowerCase());
    const level = asked || actual;

    const overdueTask = await Task.findOne({ user: user._id, status: 'pending', isOverdue: true }).sort({ deadline: 1 });
    const taskTitle = overdueTask ? overdueTask.title : null;
    const examples = await Roast.aggregate([{ $match: { level } }, { $sample: { size: 3 } }]);

    // Fallback cascade:
    //   1. AI (Gemini keys/models -> Groq -> OpenRouter)
    //   2. a stored roast from MongoDB (Chani's CSV, seeded at startup)
    //   3. the CSV file read straight from disk (if the collection is empty)
    //   4. one line written in the code, so the panel is never blank
    let roast, source;
    try {
      const ai = await getAiRoast({ riskLevel: level, taskTitle, examples: examples.map((e) => e.text) });
      roast = ai.text;
      source = ai.provider;
    } catch (err) {
      console.warn('AI roast failed, using stored roast:', err.message);
      ({ roast, source } = await storedRoast(level));
    }

    user.roastsReceived += 1;
    await user.save();
    res.json({ muted: false, roast, source, riskLevel: level, overdueTask: taskTitle });
  } catch (err) {
    // Never show an error screen during the live defense (e.g. database hiccup)
    const level = user.riskLevel || 'Mild';
    const { roast, source } = await storedRoast(level).catch(() => ({ roast: LAST_RESORT, source: 'built-in' }));
    res.json({ muted: false, roast, source, riskLevel: level });
  }
};

// PUT /api/roasts/mute  -> "Mute the Roaster" panic button: silences roasts AND resets the Win Streak to 0
exports.muteRoaster = async (req, res) => {
  try {
    const user = req.user;
    user.roasterMuted = true;
    user.winStreak = 0;
    await user.save();
    await AuditLog.create({ user: user._id, action: 'ROASTER_MUTED', details: 'Win streak reset to 0' });
    res.json({ message: 'Roaster muted. Your win streak paid the price.', user: userSummary(user) });
  } catch (err) {
    res.status(500).json({ message: 'Could not mute roaster', error: err.message });
  }
};

// PUT /api/roasts/unmute
exports.unmuteRoaster = async (req, res) => {
  try {
    req.user.roasterMuted = false;
    await req.user.save();
    await AuditLog.create({ user: req.user._id, action: 'ROASTER_UNMUTED' });
    res.json({ message: 'The roaster is back.', user: userSummary(req.user) });
  } catch (err) {
    res.status(500).json({ message: 'Could not unmute roaster', error: err.message });
  }
};
