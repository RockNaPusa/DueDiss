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

// POST /api/auth/google  { credential, mode: 'login' | 'signup', username?, password? }
//   Log in tab : the Google account must already have a DueDiss account
//   Sign up tab: makes a NEW account with the username + password the person picked
exports.googleAuth = async (req, res) => {
  try {
    let google;
    try {
      google = await verifyGoogleCredential(req.body.credential);
    } catch (err) {
      return res.status(401).json({ message: err.message });
    }

    const mode = req.body.mode === 'signup' ? 'signup' : 'login';
    let user = await User.findOne({ $or: [{ googleId: google.googleId }, { email: google.email }] });

    // ---- Log in ----
    if (mode === 'login') {
      if (!user) {
        return res.status(404).json({
          code: 'NO_ACCOUNT',
          email: google.email,
          message: `There is no DueDiss account for ${google.email} yet. Go to Sign up to make one.`,
        });
      }
      if (!user.googleId) user.googleId = google.googleId; // first Google log in on an old account: link it
      user.emailVerified = true;
      if (!user.avatarUrl && google.picture) user.avatarUrl = google.picture;
      await user.save();
      await AuditLog.create({ user: user._id, action: 'LOGIN_GOOGLE' });
      return res.json({ token: signToken(user._id), user: userSummary(user), created: false });
    }

    // ---- Sign up ----
    if (user) {
      return res.status(409).json({
        code: 'ACCOUNT_EXISTS',
        email: google.email,
        message: `${google.email} already has a DueDiss account. Go to Log in and press "Log in with Google".`,
      });
    }
    const { username, password } = req.body;
    if (typeof username !== 'string' || !username.trim()) {
      return res.status(400).json({ message: 'Please fill in a username.' });
    }
    if (!USERNAME_RULE.test(username.trim())) return res.status(400).json({ message: USERNAME_HELP });
    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ message: 'Please fill in a password with at least 6 characters.' });
    }
    if (await User.exists({ username: username.trim() })) {
      return res.status(409).json({ message: 'That username is taken. Pick another one.' });
    }

    user = await User.create({
      username: username.trim(),
      email: google.email,
      password,
      googleId: google.googleId,
      emailVerified: true,
      avatarUrl: google.picture,
    });
    await AuditLog.create({ user: user._id, action: 'SIGNUP_GOOGLE' });
    res.status(201).json({ token: signToken(user._id), user: userSummary(user), created: true });
  } catch (err) {
    console.error('Google sign-in failed:', err);
    res.status(500).json({ message: 'Google sign-in failed on the server. Try again in a moment.', error: err.message });
  }
};

// POST /api/auth/login
exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
      return res.status(400).json({ message: 'Please fill in your email and password.' });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+password');
    if (user && user.passwordSet === false) {
      return res.status(401).json({
        message: 'This account was made with Google. Press "Log in with Google" above.',
      });
    }
    if (!user || !(await user.matchPassword(password))) {
      // Same message whether the email exists or not, so nobody can test which emails have accounts
      return res.status(401).json({ message: 'Wrong email or password. No account yet? Go to Sign up.' });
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
