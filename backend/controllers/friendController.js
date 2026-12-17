const User = require('../models/User');
const Task = require('../models/Task');
const AuditLog = require('../models/AuditLog');
const { getLevelInfo } = require('../utils/gamification');

const PUBLIC_FIELDS = 'username avatarUrl xp winStreak settings';

const friendCard = (u) => ({
  id: u._id,
  username: u.username,
  avatarUrl: u.avatarUrl,
  level: getLevelInfo(u.xp || 0).level,
  winStreak: u.winStreak || 0,
  // The task form greys out friends who turned task sharing off
  allowTaskSharing: !(u.settings && u.settings.allowTaskSharing === false),
});

const has = (list, id) => (list || []).some((x) => String(x) === String(id));

// GET /api/friends -> my friends + requests waiting for me + requests I sent
exports.listFriends = async (req, res) => {
  try {
    const me = await User.findById(req.user._id)
      .populate('friends', PUBLIC_FIELDS)
      .populate('incomingRequests', PUBLIC_FIELDS)
      .populate('outgoingRequests', PUBLIC_FIELDS);
    res.json({
      friends: (me.friends || []).filter(Boolean).map(friendCard),
      incoming: (me.incomingRequests || []).filter(Boolean).map(friendCard),
      outgoing: (me.outgoingRequests || []).filter(Boolean).map(friendCard),
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not load friends', error: err.message });
  }
};

// Both people become friends, and the request disappears from both sides
const makeFriends = async (aId, bId) => {
  await User.updateOne(
    { _id: aId },
    { $addToSet: { friends: bId }, $pull: { incomingRequests: bId, outgoingRequests: bId } }
  );
  await User.updateOne(
    { _id: bId },
    { $addToSet: { friends: aId }, $pull: { incomingRequests: aId, outgoingRequests: aId } }
  );
};

// POST /api/friends  { email }  -> sends a friend request to that Gmail
exports.sendRequest = async (req, res) => {
  try {
    const email = String(req.body.email || req.body.username || '').trim().toLowerCase();
    if (!email || !email.includes('@')) return res.status(400).json({ message: "Type your friend's Gmail address" });

    const other = await User.findOne({ email }).select(PUBLIC_FIELDS + ' email');
    // Same answer when the account doesn't exist OR has "find me by email" turned off (privacy)
    if (!other || !other.getSettings().searchableByEmail) {
      return res.status(404).json({ message: 'No DueDiss account can be found with that Gmail.' });
    }
    const me = req.user;
    if (other._id.equals(me._id)) return res.status(400).json({ message: "You can't add yourself" });
    if (has(me.friends, other._id)) return res.status(409).json({ message: `${other.username} is already your friend` });
    if (has(me.outgoingRequests, other._id)) {
      return res.status(409).json({ message: `You already sent ${other.username} a request` });
    }

    // They already asked me? Then this counts as accepting.
    if (has(me.incomingRequests, other._id)) {
      await makeFriends(me._id, other._id);
      await AuditLog.create({ user: me._id, action: 'FRIEND_ACCEPTED', details: other.username });
      return res.status(201).json({ status: 'friends', friend: friendCard(other) });
    }

    await User.updateOne({ _id: me._id }, { $addToSet: { outgoingRequests: other._id } });
    await User.updateOne({ _id: other._id }, { $addToSet: { incomingRequests: me._id } });
    await AuditLog.create({ user: me._id, action: 'FRIEND_REQUEST_SENT', details: other.username });
    res.status(201).json({ status: 'requested', friend: friendCard(other) });
  } catch (err) {
    res.status(500).json({ message: 'Could not send friend request', error: err.message });
  }
};

// POST /api/friends/requests/:id/accept
exports.acceptRequest = async (req, res) => {
  try {
    const otherId = req.params.id;
    if (!has(req.user.incomingRequests, otherId)) return res.status(404).json({ message: 'That request is gone' });
    await makeFriends(req.user._id, otherId);
    await AuditLog.create({ user: req.user._id, action: 'FRIEND_ACCEPTED', details: String(otherId) });
    res.json({ message: 'Friend request accepted' });
  } catch (err) {
    res.status(500).json({ message: 'Could not accept request', error: err.message });
  }
};

// POST /api/friends/requests/:id/decline  (also used to cancel a request I sent)
exports.declineRequest = async (req, res) => {
  try {
    const otherId = req.params.id;
    await User.updateOne({ _id: req.user._id }, { $pull: { incomingRequests: otherId, outgoingRequests: otherId } });
    await User.updateOne({ _id: otherId }, { $pull: { incomingRequests: req.user._id, outgoingRequests: req.user._id } });
    await AuditLog.create({ user: req.user._id, action: 'FRIEND_REQUEST_DECLINED', details: String(otherId) });
    res.json({ message: 'Request removed' });
  } catch (err) {
    res.status(500).json({ message: 'Could not remove request', error: err.message });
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
