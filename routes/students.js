const express = require('express');
const Student = require('../models/Student');
const { protect, adminOnly } = require('../middleware/auth');

const router = express.Router();

// GET /api/students — Get all students (with search & filter)
router.get('/', protect, async (req, res) => {
  try {
    const { search, department, year, page = 1, limit = 10 } = req.query;

    // Build query filter
    const filter = {};
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { rollNumber: { $regex: search, $options: 'i' } },
      ];
    }
    if (department) filter.department = department;
    if (year) filter.year = Number(year);

    const total = await Student.countDocuments(filter);
    const students = await Student.find(filter)
      .sort({ rollNumber: 1 })
      .skip((page - 1) * limit)
      .limit(Number(limit));

    res.json({
      students,
      total,
      page: Number(page),
      pages: Math.ceil(total / limit),
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/students/all — Get all students without pagination
router.get('/all', protect, async (req, res) => {
  try {
    const students = await Student.find().sort({ rollNumber: 1 });
    res.json(students);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/students/:id — Get single student
router.get('/:id', protect, async (req, res) => {
  try {
    const student = await Student.findById(req.params.id);
    if (!student) {
      return res.status(404).json({ message: 'Student not found' });
    }
    res.json(student);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/students — Create student (admin only)
router.post('/', protect, adminOnly, async (req, res) => {
  try {
    const { rollNumber, name, department, year } = req.body;

    // Check if roll number already exists
    const existing = await Student.findOne({ rollNumber });
    if (existing) {
      return res.status(400).json({ message: 'Roll number already exists' });
    }

    const student = await Student.create({ rollNumber, name, department, year });
    res.status(201).json(student);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// PUT /api/students/:id — Update student (admin only)
router.put('/:id', protect, adminOnly, async (req, res) => {
  try {
    const student = await Student.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });
    if (!student) {
      return res.status(404).json({ message: 'Student not found' });
    }
    res.json(student);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// DELETE /api/students/:id — Delete student (admin only)
router.delete('/:id', protect, adminOnly, async (req, res) => {
  try {
    const student = await Student.findByIdAndDelete(req.params.id);
    if (!student) {
      return res.status(404).json({ message: 'Student not found' });
    }
    res.json({ message: 'Student deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
