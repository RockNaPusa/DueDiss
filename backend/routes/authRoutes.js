const router = require('express').Router();
const c = require('../controllers/authController');
const protect = require('../middleware/authMiddleware');
const { loginLimiter, registerLimiter, rateLimit } = require('../middleware/security');

// Google sign-in: 200 tries per 15 minutes per IP (a whole class may sign in from one wifi)
const googleLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 200, message: 'Too many Google sign-in attempts.' });
// Password change: 10 tries per 15 minutes per account
const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many password attempts.',
  keyFn: (req) => `${req.ip}|${req.headers.authorization || ''}`,
});

router.get('/config', c.getConfig);
router.post('/register', registerLimiter, c.register);
router.post('/login', loginLimiter, c.login);
router.post('/google', googleLimiter, c.googleAuth);
router.get('/me', protect, c.getMe);
router.put('/profile', protect, c.updateProfile);
router.put('/settings', protect, c.updateSettings);
router.put('/password', protect, passwordLimiter, c.changePassword);

module.exports = router;
