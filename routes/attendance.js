const express = require('express');
const Attendance = require('../models/Attendance');
const Student = require('../models/Student');
const { protect, adminOnly, facultyOrAdmin } = require('../middleware/auth');

const router = express.Router();

// POST /api/attendance/mark — Bulk mark attendance (admin/faculty only)
router.post('/mark', protect, facultyOrAdmin, async (req, res) => {
  try {
    const { date, records } = req.body;
    // records = [{ studentId, status }]

    if (!date || !records || records.length === 0) {
      return res.status(400).json({ message: 'Date and records are required' });
    }

    const attendanceDate = new Date(date);
    attendanceDate.setHours(0, 0, 0, 0);

    // Upsert each attendance record
    const operations = records.map((record) => ({
      updateOne: {
        filter: { studentId: record.studentId, date: attendanceDate },
        update: { $set: { status: record.status, date: attendanceDate } },
        upsert: true,
      },
    }));

    await Attendance.bulkWrite(operations);
    res.json({ message: `Attendance marked for ${records.length} students` });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/attendance/date/:date — Get attendance for a specific date
router.get('/date/:date', protect, async (req, res) => {
  try {
    const date = new Date(req.params.date);
    date.setHours(0, 0, 0, 0);

    const nextDay = new Date(date);
    nextDay.setDate(nextDay.getDate() + 1);

    const records = await Attendance.find({
      date: { $gte: date, $lt: nextDay },
    }).populate('studentId', 'rollNumber name department year');

    res.json(records);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/attendance/student/:studentId — Get attendance for a student
router.get('/student/:studentId', protect, async (req, res) => {
  try {
    const { month, year } = req.query;
    const filter = { studentId: req.params.studentId };

    // Optional month/year filter
    if (month && year) {
      const startDate = new Date(year, month - 1, 1);
      const endDate = new Date(year, month, 0, 23, 59, 59);
      filter.date = { $gte: startDate, $lte: endDate };
    }

    const records = await Attendance.find(filter).sort({ date: -1 });

    // Calculate stats
    const total = records.length;
    const present = records.filter((r) => r.status === 'Present').length;
    const absent = total - present;
    const percentage = total > 0 ? ((present / total) * 100).toFixed(1) : 0;

    res.json({ records, stats: { total, present, absent, percentage } });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/attendance/stats — Get overall attendance statistics (admin)
router.get('/stats', protect, async (req, res) => {
  try {
    const totalStudents = await Student.countDocuments();
    const allRecords = await Attendance.find();

    const totalRecords = allRecords.length;
    const presentCount = allRecords.filter((r) => r.status === 'Present').length;
    const absentCount = totalRecords - presentCount;

    const presentPercentage = totalRecords > 0 ? ((presentCount / totalRecords) * 100).toFixed(1) : 0;
    const absentPercentage = totalRecords > 0 ? ((absentCount / totalRecords) * 100).toFixed(1) : 0;

    // Get last 7 days trend
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    sevenDaysAgo.setHours(0, 0, 0, 0);

    const recentRecords = await Attendance.find({
      date: { $gte: sevenDaysAgo, $lte: today },
    });

    // Group by date
    const dailyTrend = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      d.setHours(0, 0, 0, 0);
      const nextD = new Date(d);
      nextD.setDate(nextD.getDate() + 1);

      const dayRecords = recentRecords.filter((r) => {
        const rd = new Date(r.date);
        return rd >= d && rd < nextD;
      });

      const dayPresent = dayRecords.filter((r) => r.status === 'Present').length;
      const dayTotal = dayRecords.length;

      dailyTrend.push({
        date: d.toISOString().split('T')[0],
        present: dayPresent,
        absent: dayTotal - dayPresent,
        total: dayTotal,
      });
    }

    // Department-wise stats
    const students = await Student.find();
    const departments = [...new Set(students.map((s) => s.department))];
    const deptStats = [];

    for (const dept of departments) {
      const deptStudents = students.filter((s) => s.department === dept);
      const deptStudentIds = deptStudents.map((s) => s._id);
      const deptRecords = allRecords.filter((r) =>
        deptStudentIds.some((id) => id.toString() === r.studentId.toString())
      );
      const deptPresent = deptRecords.filter((r) => r.status === 'Present').length;
      deptStats.push({
        department: dept,
        total: deptRecords.length,
        present: deptPresent,
        absent: deptRecords.length - deptPresent,
        percentage: deptRecords.length > 0 ? ((deptPresent / deptRecords.length) * 100).toFixed(1) : 0,
      });
    }

    res.json({
      totalStudents,
      totalRecords,
      presentCount,
      absentCount,
      presentPercentage,
      absentPercentage,
      dailyTrend,
      deptStats,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/attendance/export/csv — Export attendance as CSV
router.get('/export/csv', protect, facultyOrAdmin, async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const filter = {};

    if (startDate && endDate) {
      filter.date = {
        $gte: new Date(startDate),
        $lte: new Date(endDate),
      };
    }

    const records = await Attendance.find(filter)
      .populate('studentId', 'rollNumber name department year')
      .sort({ date: -1 });

    // Build CSV string
    let csv = 'Roll Number,Name,Department,Year,Date,Status\n';
    records.forEach((r) => {
      if (r.studentId) {
        const date = new Date(r.date).toLocaleDateString();
        csv += `${r.studentId.rollNumber},${r.studentId.name},${r.studentId.department},${r.studentId.year},${date},${r.status}\n`;
      }
    });

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=attendance_report.csv');
    res.send(csv);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/attendance/export/pdf — Export attendance as PDF
router.get('/export/pdf', protect, facultyOrAdmin, async (req, res) => {
  try {
    const PDFDocument = require('pdfkit');
    const { startDate, endDate } = req.query;
    const filter = {};

    if (startDate && endDate) {
      filter.date = {
        $gte: new Date(startDate),
        $lte: new Date(endDate),
      };
    }

    const records = await Attendance.find(filter)
      .populate('studentId', 'rollNumber name department year')
      .sort({ date: -1 });

    const doc = new PDFDocument({ margin: 50 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename=attendance_report.pdf');
    doc.pipe(res);

    // Title
    doc.fontSize(20).text('Attendance Report', { align: 'center' });
    doc.moveDown();

    if (startDate && endDate) {
      doc.fontSize(12).text(`Period: ${startDate} to ${endDate}`, { align: 'center' });
      doc.moveDown();
    }

    // Table header
    doc.fontSize(10).font('Helvetica-Bold');
    doc.text('Roll No', 50, doc.y, { continued: true, width: 80 });
    doc.text('Name', 130, doc.y, { continued: true, width: 120 });
    doc.text('Dept', 250, doc.y, { continued: true, width: 80 });
    doc.text('Date', 330, doc.y, { continued: true, width: 100 });
    doc.text('Status', 430, doc.y, { width: 80 });
    doc.moveDown(0.5);
    doc.moveTo(50, doc.y).lineTo(550, doc.y).stroke();
    doc.moveDown(0.5);

    // Table rows
    doc.font('Helvetica').fontSize(9);
    records.forEach((r) => {
      if (r.studentId && doc.y < 700) {
        const date = new Date(r.date).toLocaleDateString();
        doc.text(r.studentId.rollNumber, 50, doc.y, { continued: true, width: 80 });
        doc.text(r.studentId.name, 130, doc.y, { continued: true, width: 120 });
        doc.text(r.studentId.department, 250, doc.y, { continued: true, width: 80 });
        doc.text(date, 330, doc.y, { continued: true, width: 100 });
        doc.text(r.status, 430, doc.y, { width: 80 });
        doc.moveDown(0.3);
      }
    });

    doc.end();
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
