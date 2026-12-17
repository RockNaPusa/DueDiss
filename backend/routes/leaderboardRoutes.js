const router = require('express').Router();
const c = require('../controllers/leaderboardController');
const protect = require('../middleware/authMiddleware');

router.get('/', protect, c.getLeaderboard);

module.exports = router;
