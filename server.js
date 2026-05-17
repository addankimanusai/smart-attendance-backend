const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const dotenv = require('dotenv');

// Load environment variables
dotenv.config();

const app = express();

// Middleware
app.use(cors());
app.use(express.json());

// Connect to MongoDB
mongoose
  .connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 30000,
    socketTimeoutMS: 75000,
    maxIdleTimeMS: 10000,
  })
  .then(async () => {
    console.log('✅ Connected to MongoDB');
    // Auto-approve Master Admin so the user doesn't need to run seed.js
    const User = require('./models/User');
    await User.findOneAndUpdate(
      { email: 'Manasai@msu.com' },
      { $set: { status: 'APPROVED', role: 'admin' } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  })
  .catch((err) => console.error('❌ MongoDB connection error:', err));

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/students', require('./routes/students'));
app.use('/api/attendance', require('./routes/attendance'));

// Health check
app.get('/', (req, res) => {
  res.json({ message: 'Smart Attendance API is running 🚀' });
});

// Start server
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});
