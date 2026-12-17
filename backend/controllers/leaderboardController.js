const User = require('../models/User');
const { getLevelInfo } = require('../utils/gamification');

// What each sort button ranks by (highest first). Ties go to whoever has more XP.
const SORTS = {
  xp: { field: 'xp', label: 'XP' },
  streak: { field: 'winStreak', label: 'Win streak' },
  ontime: { field: 'tasksOnTime', label: 'On-time tasks' },
  badges: { field: 'badgeCount', label: 'Badges' },
};

const visibilityOf = (u) => (u.settings && u.settings.leaderboardVisibility) || 'public';

// Can "viewer" see "u" on the board?
//   public  -> everyone
//   friends -> only their accepted friends
//   private -> nobody (but you always see yourself)
const canSee = (u, viewerId, friendIds) => {
  if (String(u._id) === String(viewerId)) return true;
  const vis = visibilityOf(u);
  if (vis === 'public') return true;
  if (vis === 'friends') return friendIds.has(String(u._id));
  return false;
};

const row = (u, viewerId, friendIds) => ({
  id: u._id,
  username: u.username,
  avatarUrl: u.avatarUrl,
  level: getLevelInfo(u.xp || 0).level,
  xp: u.xp || 0,
  winStreak: u.winStreak || 0,
  tasksOnTime: u.tasksOnTime || 0,
  badgeCount: (u.badges || []).length,
  isMe: String(u._id) === String(viewerId),
  isFriend: friendIds.has(String(u._id)),
});

// GET /api/leaderboard?scope=global|friends&sort=xp|streak|ontime|badges
exports.getLeaderboard = async (req, res) => {
  try {
    const scope = req.query.scope === 'friends' ? 'friends' : 'global';
    const sortKey = SORTS[req.query.sort] ? req.query.sort : 'xp';
    const me = req.user;
    const friendIds = new Set((me.friends || []).map(String));

    const filter =
      scope === 'friends'
        ? { _id: { $in: [me._id, ...(me.friends || [])] } }
        : { $or: [{ _id: me._id }, { 'settings.leaderboardVisibility': { $ne: 'private' } }] };

    const users = await User.find(filter)
      .select('username avatarUrl xp winStreak tasksOnTime badges settings')
      .limit(1000)
      .lean();

    const field = SORTS[sortKey].field;
    const rows = users
      .filter((u) => canSee(u, me._id, friendIds))
      .map((u) => row(u, me._id, friendIds))
      .sort((a, b) => b[field] - a[field] || b.xp - a.xp || a.username.localeCompare(b.username))
      .map((r, i) => ({ ...r, rank: i + 1 }));

    res.json({
      scope,
      sort: sortKey,
      sortLabel: SORTS[sortKey].label,
      myVisibility: me.getSettings().leaderboardVisibility,
      me: rows.find((r) => r.isMe) || null,
      entries: rows.slice(0, 50),
      total: rows.length,
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not load the leaderboard', error: err.message });
  }
};

module.exports.canSee = canSee; // exported for tests
