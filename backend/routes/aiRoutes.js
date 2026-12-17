const router = require('express').Router();
const c = require('../controllers/aiController');
const protect = require('../middleware/authMiddleware');
const { rateLimit } = require('../middleware/security');

// Planning calls the AI: 20 plans per 10 minutes per person is plenty
const planLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  message: 'Too many plans in a row.',
  keyFn: (req) => String(req.user?._id || req.ip),
});

router.use(protect);
router.post('/plan', planLimiter, c.planSchedule); // AI Calendar Organizer
router.get('/status', c.status); // which AI providers are configured

module.exports = router;
