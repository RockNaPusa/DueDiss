const router = require('express').Router();
const { register, login, getMe, updateProfile } = require('../controllers/authController');
const protect = require('../middleware/authMiddleware');
const { loginLimiter, registerLimiter } = require('../middleware/security');

router.post('/register', registerLimiter, register);
router.post('/login', loginLimiter, login);
router.get('/me', protect, getMe);
router.put('/profile', protect, updateProfile);

module.exports = router;
