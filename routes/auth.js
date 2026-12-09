const express = require('express');
const jwt = require('jsonwebtoken');
const { rateLimit } = require('express-rate-limit');
const User = require('../models/User');
const Student = require('../models/Student');
const { protect } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validate');

const router = express.Router();
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many sign-in attempts. Please try again in 15 minutes.' },
});
const registrationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many registration attempts. Please try again later.' },
});

const generateToken = (user) => jwt.sign(
  { id: user._id, tokenVersion: user.tokenVersion || 0 },
  process.env.JWT_SECRET,
  {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    issuer: process.env.JWT_ISSUER || 'smart-attendance-api',
    audience: process.env.JWT_AUDIENCE || 'smart-attendance-client',
  },
);

// Public sign-up creates only pending student or faculty accounts.
router.post('/register', registrationLimiter, validate(schemas.register), async (req, res, next) => {
  try {
    const { name, email, password, role, rollNumber, department, year } = req.body;
    const existingUser = await User.findOne({ email });
    if (existingUser) return res.status(409).json({ message: 'Registration could not be completed with the supplied details.' });

    let studentExists = null;
    if (role === 'student') {
      studentExists = await Student.findOne({ rollNumber });
      if (studentExists?.userId) return res.status(409).json({ message: 'Registration could not be completed with the supplied details.' });
    }

    const user = await User.create({
      name,
      email,
      password,
      role,
      status: 'PENDING',
      department: role === 'faculty' ? department : undefined,
    });

    if (role === 'student') {
      if (studentExists) {
        await Student.findByIdAndUpdate(studentExists._id, { userId: user._id, department, year }, { new: true, runValidators: true });
      } else {
        await Student.create({ name, rollNumber, department, year, userId: user._id });
      }
    }

    return res.status(201).json({
      message: 'Registration successful. Your account is pending administrator approval.',
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/login', loginLimiter, validate(schemas.login), async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email }).select('+tokenVersion +loginAttempts +lockUntil');
    if (!user) return res.status(401).json({ message: 'Invalid email or password' });

    if (user.lockUntil && user.lockUntil > new Date()) {
      return res.status(429).json({ message: 'Too many unsuccessful attempts. Please try again later.' });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      const attempts = (user.loginAttempts || 0) + 1;
      user.loginAttempts = attempts >= 5 ? 0 : attempts;
      user.lockUntil = attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : undefined;
      await user.save({ validateBeforeSave: false });
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    if (user.status !== 'APPROVED') {
      const messages = {
        PENDING: 'Your account is waiting for administrator approval.',
        REJECTED: 'Your account request was rejected.',
        BLOCKED: 'Your account has been blocked by an administrator.',
      };
      return res.status(403).json({ message: messages[user.status] || 'Your account cannot sign in.' });
    }

    if (user.loginAttempts || user.lockUntil) {
      user.loginAttempts = 0;
      user.lockUntil = undefined;
      await user.save({ validateBeforeSave: false });
    }

    const studentInfo = user.role === 'student' ? await Student.findOne({ userId: user._id }) : null;
    return res.json({
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      studentInfo,
      token: generateToken(user),
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/me', protect, async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('-password');
    const studentInfo = user.role === 'student' ? await Student.findOne({ userId: user._id }) : null;
    return res.json({ ...user.toObject(), studentInfo });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
