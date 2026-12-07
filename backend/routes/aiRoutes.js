const router = require('express').Router();
const c = require('../controllers/aiController');
const protect = require('../middleware/authMiddleware');

router.use(protect);
router.post('/plan', c.planSchedule); // AI Calendar Organizer

module.exports = router;
