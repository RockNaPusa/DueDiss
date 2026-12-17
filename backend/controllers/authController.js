const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Task = require('../models/Task');
const AuditLog = require('../models/AuditLog');
const { userSummary } = require('../utils/gamification');
const { verifyGoogleCredential, isAllowedEmail, allowedDomains } = require('../services/google');

const signToken = (id) => jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: '7d' });

// The React app uploads the picture straight to Cloudinary and sends us the hosted URL.
// We only accept Cloudinary URLs so nobody can store arbitrary links.
const CLOUDINARY = /^https:\/\/res\.cloudinary\.com\//;
// Fallback when Cloudinary keys are not set: the app resizes the photo to 256px and sends it inline
const DATA_IMAGE = /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_INLINE_AVATAR = 400 * 1024; // ~400 KB
const CLOUDINARY_URL = {
  test: (url) => CLOUDINARY.test(url) || (DATA_IMAGE.test(url) && url.length <= MAX_INLINE_AVATAR),
};

const USERNAME_RULE = /^[a-zA-Z0-9_.]{3,20}$/;
const USERNAME_HELP = 'Username: 3 to 20 letters, numbers, dots or underscores.';
const googleEnabled = () => Boolean(process.env.GOOGLE_CLIENT_ID);

// Make a free username from the person's Google name or Gmail, e.g. "cary.ramos" -> "cary.ramos2"
const freeUsername = async (seed) => {
  let base = String(seed || 'user').toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 16);
  if (base.length < 3) base = `user${base}`;
  for (let i = 0; i < 50; i += 1) {
    const candidate = i === 0 ? base : `${base}${i + 1}`;
    if (!(await User.exists({ username: candidate }))) return candidate;
  }
  return `${base}${Date.now().toString().slice(-5)}`;
};

// GET /api/auth/config -> tells the login page if the Google button should show
exports.getConfig = (req, res) =>
  res.json({
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
    googleOnlySignup: googleEnabled(),
    allowedDomains: allowedDomains(),
  });

// POST /api/auth/register
// When Google sign-in is set up, new accounts MUST come through Google (so the Gmail is real).
// Without it (e.g. on your laptop) we still require a Gmail address.
exports.register = async (req, res) => {
  try {
    if (googleEnabled()) {
      return res.status(403).json({ message: 'Sign up with the Google button so we know your Gmail is real.' });
    }
    const { username, email, password, avatarUrl } = req.body;
    if (!username || !email || !password) {
      return res.status(400).json({ message: 'username, email and password are required' });
    }
    if (typeof username !== 'string' || !USERNAME_RULE.test(username)) return res.status(400).json({ message: USERNAME_HELP });
    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }
    if (!isAllowedEmail(email)) {
      return res.status(400).json({ message: `Use a ${allowedDomains().map((d) => '@' + d).join(' or ')} address.` });
    }
    if (avatarUrl && !CLOUDINARY_URL.test(avatarUrl)) {
      return res.status(400).json({ message: 'avatarUrl must be a Cloudinary URL or a small image' });
    }
    const exists = await User.findOne({ $or: [{ email: String(email).toLowerCase() }, { username }] });
    if (exists) return res.status(409).json({ message: 'Username or email already in use' });

    const user = await User.create({ username, email, password, avatarUrl: avatarUrl || '' });
    res.status(201).json({ token: signToken(user._id), user: userSummary(user) });
  } catch (err) {
    res.status(500).json({ message: 'Registration failed', error: err.message });
  }
};

// POST /api/auth/google  { credential, username?, password? }
// Log in with Google. If this Gmail has no account yet, we create one.
// On the Sign up page the person also picks a username and password.
exports.googleAuth = async (req, res) => {
  try {
    let google;
    try {
      google = await verifyGoogleCredential(req.body.credential);
    } catch (err) {
      return res.status(401).json({ message: err.message });
    }

    let user = await User.findOne({ $or: [{ googleId: google.googleId }, { email: google.email }] });

    if (user) {
      // Existing account: link Google to it (first time only) and log in
      if (!user.googleId) user.googleId = google.googleId;
      user.emailVerified = true;
      if (!user.avatarUrl && google.picture) user.avatarUrl = google.picture;
      await user.save();
      await AuditLog.create({ user: user._id, action: 'LOGIN_GOOGLE' });
      return res.json({ token: signToken(user._id), user: userSummary(user), created: false });
    }

    // New account
    const { username, password } = req.body;
    if (username !== undefined && username !== '') {
      if (typeof username !== 'string' || !USERNAME_RULE.test(username)) return res.status(400).json({ message: USERNAME_HELP });
      if (await User.exists({ username })) return res.status(409).json({ message: 'That username is taken. Pick another one.' });
    }
    if (password !== undefined && password !== '') {
      if (typeof password !== 'string' || password.length < 6) {
        return res.status(400).json({ message: 'Password must be at least 6 characters' });
      }
    }

    const finalName = username || (await freeUsername(google.email.split('@')[0]));
    user = new User({
      username: finalName,
      email: google.email,
      googleId: google.googleId,
      emailVerified: true,
      avatarUrl: google.picture,
    });
    if (password) user.password = password;
    else user.passwordSet = false;
    await user.save();
    await AuditLog.create({ user: user._id, action: 'SIGNUP_GOOGLE' });
    res.status(201).json({ token: signToken(user._id), user: userSummary(user), created: true });
  } catch (err) {
    res.status(500).json({ message: 'Google sign-in failed', error: err.message });
  }
};

// POST /api/auth/login
exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
      return res.status(400).json({ message: 'email and password are required' });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+password');
    if (user && user.passwordSet === false) {
      return res.status(401).json({
        message: 'This account uses Google. Press "Continue with Google", or set a password in Settings.',
      });
    }
    if (!user || !(await user.matchPassword(password))) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }
    res.json({ token: signToken(user._id), user: userSummary(user) });
  } catch (err) {
    res.status(500).json({ message: 'Login failed', error: err.message });
  }
};

// GET /api/auth/me  (includes the saved theme, so it persists across devices)
exports.getMe = (req, res) => res.json({ user: userSummary(req.user) });

// PUT /api/auth/profile  { theme?, avatarUrl?, username? }
exports.updateProfile = async (req, res) => {
  try {
    const user = req.user;
    const { theme, avatarUrl, username } = req.body;

    if (theme !== undefined) {
      if (!['dark', 'light'].includes(theme)) return res.status(400).json({ message: 'theme must be "dark" or "light"' });
      user.theme = theme;
    }
    if (avatarUrl !== undefined) {
      if (avatarUrl !== '' && !CLOUDINARY_URL.test(avatarUrl)) {
        return res.status(400).json({ message: 'avatarUrl must be a Cloudinary URL or a small image' });
      }
      user.avatarUrl = avatarUrl;
    }
    if (username && username !== user.username) {
      if (typeof username !== 'string' || !USERNAME_RULE.test(username)) return res.status(400).json({ message: USERNAME_HELP });
      if (await User.findOne({ username })) return res.status(409).json({ message: 'Username already taken' });
      user.username = username;
    }
    await user.save();
    res.json({ user: userSummary(user) });
  } catch (err) {
    res.status(500).json({ message: 'Could not update profile', error: err.message });
  }
};

// PUT /api/auth/settings  { leaderboardVisibility?, searchableByEmail?, allowTaskSharing? }
exports.updateSettings = async (req, res) => {
  try {
    const user = req.user;
    const next = user.getSettings();
    const { leaderboardVisibility, searchableByEmail, allowTaskSharing } = req.body;

    if (leaderboardVisibility !== undefined) {
      if (!['public', 'friends', 'private'].includes(leaderboardVisibility)) {
        return res.status(400).json({ message: 'Leaderboard visibility must be public, friends or private' });
      }
      next.leaderboardVisibility = leaderboardVisibility;
    }
    if (searchableByEmail !== undefined) {
      if (typeof searchableByEmail !== 'boolean') return res.status(400).json({ message: 'searchableByEmail must be true or false' });
      next.searchableByEmail = searchableByEmail;
    }
    if (allowTaskSharing !== undefined) {
      if (typeof allowTaskSharing !== 'boolean') return res.status(400).json({ message: 'allowTaskSharing must be true or false' });
      next.allowTaskSharing = allowTaskSharing;
    }

    const turnedSharingOff = user.getSettings().allowTaskSharing && !next.allowTaskSharing;
    user.settings = next;
    await user.save();

    // Sharing turned off: take me out of every friend's task right away
    if (turnedSharingOff) await Task.updateMany({ sharedWith: user._id }, { $pull: { sharedWith: user._id } });

    await AuditLog.create({ user: user._id, action: 'SETTINGS_UPDATED', details: JSON.stringify(next) });
    res.json({ user: userSummary(user) });
  } catch (err) {
    res.status(500).json({ message: 'Could not save settings', error: err.message });
  }
};

// PUT /api/auth/password  { currentPassword?, newPassword }
// Google-only accounts can set a first password without a current one.
exports.changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters' });
    }
    const user = await User.findById(req.user._id).select('+password');
    if (user.passwordSet !== false) {
      if (typeof currentPassword !== 'string' || !(await user.matchPassword(currentPassword))) {
        return res.status(401).json({ message: 'Current password is wrong' });
      }
    }
    user.password = newPassword;
    await user.save();
    await AuditLog.create({ user: user._id, action: 'PASSWORD_CHANGED' });
    res.json({ message: 'Password saved', user: userSummary(user) });
  } catch (err) {
    res.status(500).json({ message: 'Could not change password', error: err.message });
  }
};
