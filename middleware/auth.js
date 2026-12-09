const jwt = require('jsonwebtoken');
const User = require('../models/User');

// Verify JWT token
const protect = async (req, res, next) => {
  try {
    let token;

    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
      return res.status(401).json({ message: 'Not authorized, no token' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET, {
      issuer: process.env.JWT_ISSUER || 'smart-attendance-api',
      audience: process.env.JWT_AUDIENCE || 'smart-attendance-client',
    });
    req.user = await User.findById(decoded.id).select('-password +tokenVersion');

    if (!req.user) {
      return res.status(401).json({ message: 'User not found' });
    }

    if (decoded.tokenVersion !== req.user.tokenVersion) {
      return res.status(401).json({ message: 'Session is no longer valid. Please sign in again.' });
    }

    // Double check status to prevent suspended users from using tokens
    if (req.user.status !== 'APPROVED') {
      return res.status(403).json({ message: `Account is ${req.user.status}` });
    }

    req.user.tokenVersion = undefined;

    next();
  } catch (error) {
    return res.status(401).json({ message: 'Not authorized, token failed' });
  }
};

// Check if user is admin
const adminOnly = (req, res, next) => {
  if (req.user && req.user.role === 'admin') {
    next();
  } else {
    return res.status(403).json({ message: 'Access denied. Admins only.' });
  }
};

// Check if user is admin or faculty
const facultyOrAdmin = (req, res, next) => {
  if (req.user && (req.user.role === 'admin' || req.user.role === 'faculty')) {
    next();
  } else {
    return res.status(403).json({ message: 'Access denied. Faculty/Admins only.' });
  }
};

module.exports = { protect, adminOnly, facultyOrAdmin };
