const express = require('express');
const User = require('../models/User');
const Student = require('../models/Student');
const { protect, adminOnly } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validate');

const router = express.Router();
router.use(protect, adminOnly);

router.get('/', async (req, res, next) => {
  try {
    const { status, role } = req.query;
    const filter = {};
    if (status && ['PENDING', 'APPROVED', 'REJECTED', 'BLOCKED'].includes(status)) filter.status = status;
    if (role && ['admin', 'faculty', 'student'].includes(role)) filter.role = role;
    const users = await User.find(filter).select('-password -tokenVersion -loginAttempts -lockUntil').sort({ createdAt: -1 });
    return res.json(users);
  } catch (error) {
    return next(error);
  }
});

router.put('/:id/status', validate(schemas.userStatus), async (req, res, next) => {
  try {
    const { status } = req.body;
    if (req.params.id === req.user._id.toString() && status !== 'APPROVED') {
      return res.status(400).json({ message: 'You cannot change your own account status.' });
    }
    const user = await User.findById(req.params.id).select('+tokenVersion');
    if (!user) return res.status(404).json({ message: 'User not found' });
    if (user.status !== status) user.tokenVersion += 1;
    user.status = status;
    await user.save();
    return res.json({ message: 'User status updated', user: user.toObject({ transform: (_, result) => { delete result.password; delete result.tokenVersion; return result; } }) });
  } catch (error) {
    return next(error);
  }
});

router.put('/:id/role', validate(schemas.userRole), async (req, res, next) => {
  try {
    if (req.params.id === req.user._id.toString()) return res.status(400).json({ message: 'You cannot change your own role.' });
    const user = await User.findById(req.params.id).select('+tokenVersion');
    if (!user) return res.status(404).json({ message: 'User not found' });
    if (user.role !== req.body.role) user.tokenVersion += 1;
    user.role = req.body.role;
    await user.save();
    return res.json({ message: 'User role updated', user: user.toObject({ transform: (_, result) => { delete result.password; delete result.tokenVersion; return result; } }) });
  } catch (error) {
    return next(error);
  }
});

router.delete('/:id', validate(schemas.id), async (req, res, next) => {
  try {
    if (req.params.id === req.user._id.toString()) return res.status(400).json({ message: 'You cannot delete your own account.' });
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    await User.findByIdAndDelete(user._id);
    if (user.role === 'student') await Student.findOneAndUpdate({ userId: user._id }, { userId: null });
    return res.json({ message: 'User deleted successfully' });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
