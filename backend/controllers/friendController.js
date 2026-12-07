const User = require('../models/User');
const Task = require('../models/Task');
const AuditLog = require('../models/AuditLog');
const { getLevelInfo } = require('../utils/gamification');

const friendCard = (u) => ({
  id: u._id,
  username: u.username,
  avatarUrl: u.avatarUrl,
  level: getLevelInfo(u.xp).level,
  winStreak: u.winStreak,
});

// GET /api/friends
exports.listFriends = async (req, res) => {
  try {
    const me = await User.findById(req.user._id).populate('friends', 'username avatarUrl xp winStreak');
    res.json({ friends: (me.friends || []).map(friendCard) });
  } catch (err) {
    res.status(500).json({ message: 'Could not load friends', error: err.message });
  }
};

// POST /api/friends  { username }   (or an email) -> both users become friends
exports.addFriend = async (req, res) => {
  try {
    const query = String(req.body.username || '').trim();
    if (!query) return res.status(400).json({ message: 'Type a username or email' });

    const friend = await User.findOne({ $or: [{ username: query }, { email: query.toLowerCase() }] });
    if (!friend) return res.status(404).json({ message: `No user called "${query}"` });
    if (friend._id.equals(req.user._id)) return res.status(400).json({ message: "You can't add yourself" });
    if (req.user.friends.some((id) => id.equals(friend._id))) {
      return res.status(409).json({ message: `${friend.username} is already your friend` });
    }

    await User.updateOne({ _id: req.user._id }, { $addToSet: { friends: friend._id } });
    await User.updateOne({ _id: friend._id }, { $addToSet: { friends: req.user._id } });
    await AuditLog.create({ user: req.user._id, action: 'FRIEND_ADDED', details: friend.username });
    res.status(201).json({ friend: friendCard(friend) });
  } catch (err) {
    res.status(500).json({ message: 'Could not add friend', error: err.message });
  }
};

// DELETE /api/friends/:id -> unfriend both ways and stop sharing tasks with each other
exports.removeFriend = async (req, res) => {
  try {
    const other = req.params.id;
    await User.updateOne({ _id: req.user._id }, { $pull: { friends: other } });
    await User.updateOne({ _id: other }, { $pull: { friends: req.user._id } });
    await Task.updateMany({ user: req.user._id }, { $pull: { sharedWith: other } });
    await Task.updateMany({ user: other }, { $pull: { sharedWith: req.user._id } });
    res.json({ message: 'Friend removed' });
  } catch (err) {
    res.status(500).json({ message: 'Could not remove friend', error: err.message });
  }
};
