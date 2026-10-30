const express = require('express');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Student = require('../models/Student');
const { protect } = require('../middleware/auth');

const router = express.Router();

// Generate JWT token
const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: '7d' });
};

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const { name, email, password, role, rollNumber, department, year } = req.body;

    // Force role to student if admin or invalid role is passed
    const userRole = (role === 'faculty' || role === 'student') ? role : 'student';

    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ message: 'User already exists with this email' });
    }

    // If student, check if roll number is already used by another user
    let studentExists = null;
    if (userRole === 'student' && rollNumber) {
      studentExists = await Student.findOne({ 
        rollNumber: { $regex: new RegExp(`^${rollNumber.trim()}$`, 'i') } 
      });
      if (studentExists && studentExists.userId) {
        return res.status(400).json({ message: 'This roll number is already linked to another account' });
      }
    }

    // Create user (always PENDING from public signup)
    const user = await User.create({ 
      name, 
      email, 
      password, 
      role: userRole,
      status: 'PENDING',
      department: userRole === 'faculty' ? department : undefined
    });

    // Handle student record
    let studentInfo = null;
    if (userRole === 'student') {
      if (studentExists) {
        // Link to existing unlinked student record
        studentInfo = await Student.findByIdAndUpdate(
          studentExists._id,
          { 
            userId: user._id,
            department: department || studentExists.department,
            year: year || studentExists.year
          },
          { new: true }
        );
      } else if (rollNumber && department && year) {
        // Create new student record if all info provided
        studentInfo = await Student.create({
          name,
          rollNumber: rollNumber.trim(),
          department,
          year,
          userId: user._id
        });
      }
    }

    // Do NOT generate token for pending users
    res.status(201).json({
      message: 'Registration successful! Your account is pending admin approval.',
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const normalizedEmail = String(email || '').trim().toLowerCase();

    if (!normalizedEmail || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    // Find user by email
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    // Check password
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    // Check account status
    if (user.status === 'PENDING') {
      return res.status(403).json({ message: 'Your account is waiting for admin approval.' });
    }
    if (user.status === 'REJECTED') {
      return res.status(403).json({ message: 'Your account request was rejected.' });
    }
    if (user.status === 'BLOCKED') {
      return res.status(403).json({ message: 'Your account has been blocked by admin.' });
    }

    const token = generateToken(user._id);

    // If student, also return student info
    let studentInfo = null;
    if (user.role === 'student') {
      studentInfo = await Student.findOne({ userId: user._id });
    }

    res.json({
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      studentInfo,
      token,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/auth/me — Get current user
router.get('/me', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('-password');
    let studentInfo = null;
    if (user.role === 'student') {
      studentInfo = await Student.findOne({ userId: user._id });
    }
    res.json({ ...user.toObject(), studentInfo });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
