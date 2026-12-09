const express = require('express');
const Student = require('../models/Student');
const { protect, adminOnly, facultyOrAdmin } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validate');

const router = express.Router();
router.use(protect);

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

router.get('/', facultyOrAdmin, validate(schemas.studentList), async (req, res, next) => {
  try {
    const { search, department, year, page, limit } = req.query;
    const filter = {};
    if (search) {
      const safeSearch = escapeRegex(search);
      filter.$or = [{ name: { $regex: safeSearch, $options: 'i' } }, { rollNumber: { $regex: safeSearch, $options: 'i' } }];
    }
    if (department) filter.department = department;
    if (year) filter.year = year;
    const [total, students] = await Promise.all([
      Student.countDocuments(filter),
      Student.find(filter).sort({ rollNumber: 1 }).skip((page - 1) * limit).limit(limit),
    ]);
    return res.json({ students, total, page, pages: Math.ceil(total / limit) });
  } catch (error) {
    return next(error);
  }
});

router.get('/all', facultyOrAdmin, async (req, res, next) => {
  try {
    return res.json(await Student.find().sort({ rollNumber: 1 }));
  } catch (error) {
    return next(error);
  }
});

router.get('/:id', facultyOrAdmin, validate(schemas.id), async (req, res, next) => {
  try {
    const student = await Student.findById(req.params.id);
    if (!student) return res.status(404).json({ message: 'Student not found' });
    return res.json(student);
  } catch (error) {
    return next(error);
  }
});

router.post('/', adminOnly, validate(schemas.createStudent), async (req, res, next) => {
  try {
    const existing = await Student.findOne({ rollNumber: req.body.rollNumber });
    if (existing) return res.status(409).json({ message: 'Roll number already exists' });
    return res.status(201).json(await Student.create(req.body));
  } catch (error) {
    return next(error);
  }
});

router.put('/:id', adminOnly, validate(schemas.updateStudent), async (req, res, next) => {
  try {
    const student = await Student.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
    if (!student) return res.status(404).json({ message: 'Student not found' });
    return res.json(student);
  } catch (error) {
    return next(error);
  }
});

router.delete('/:id', adminOnly, validate(schemas.id), async (req, res, next) => {
  try {
    const student = await Student.findByIdAndDelete(req.params.id);
    if (!student) return res.status(404).json({ message: 'Student not found' });
    return res.json({ message: 'Student deleted successfully' });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
