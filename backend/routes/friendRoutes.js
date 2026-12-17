const router = require('express').Router();
const c = require('../controllers/friendController');
const protect = require('../middleware/authMiddleware');
const mongoose = require('mongoose');

router.use(protect);

// Reject ids that are not real MongoDB ids before they reach the database
router.param('id', (req, res, next, id) =>
  mongoose.isValidObjectId(id) ? next() : res.status(400).json({ message: 'Invalid id' })
);

router.get('/', c.listFriends);
router.post('/', c.sendRequest);
router.post('/requests/:id/accept', c.acceptRequest);
router.post('/requests/:id/decline', c.declineRequest);
router.delete('/:id', c.removeFriend);

module.exports = router;
