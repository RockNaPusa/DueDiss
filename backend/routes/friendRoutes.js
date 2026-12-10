const router = require('express').Router();
const c = require('../controllers/friendController');
const protect = require('../middleware/authMiddleware');

router.use(protect);
router.get('/', c.listFriends);
router.post('/', c.addFriend);
router.delete('/:id', c.removeFriend);

module.exports = router;
