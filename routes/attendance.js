const express = require('express');
const Attendance = require('../models/Attendance');
const Student = require('../models/Student');
const { protect, adminOnly, facultyOrAdmin } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validate');

const router = express.Router();

// POST /api/attendance/mark — Bulk mark attendance (admin/faculty only)
router.post('/mark', protect, facultyOrAdmin, validate(schemas.markAttendance), async (req, res, next) => {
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
    next(error);
  }
});

// GET /api/attendance/date/:date — Get attendance for a specific date
router.get('/date/:date', protect, facultyOrAdmin, validate(schemas.attendanceDate), async (req, res, next) => {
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
    next(error);
  }
});

// GET /api/attendance/student/:studentId — Get attendance for a student
router.get('/student/:studentId', protect, validate(schemas.studentAttendance), async (req, res, next) => {
  try {
    if (req.user.role === 'student') {
      const ownStudent = await Student.findOne({ userId: req.user._id }).select('_id');
      if (!ownStudent || ownStudent._id.toString() !== req.params.studentId) {
        return res.status(403).json({ message: 'You may only view your own attendance.' });
      }
    } else if (!['admin', 'faculty'].includes(req.user.role)) {
      return res.status(403).json({ message: 'Access denied.' });
    }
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
    next(error);
  }
});

// GET /api/attendance/stats — Get overall attendance statistics (admin)
router.get('/stats', protect, facultyOrAdmin, async (req, res, next) => {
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
    next(error);
  }
});

// GET /api/attendance/export/csv — Export attendance as CSV
router.get('/export/csv', protect, facultyOrAdmin, validate(schemas.exportReport), async (req, res, next) => {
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
    next(error);
  }
});

// GET /api/attendance/export/pdf — Export attendance as PDF
router.get('/export/pdf', protect, facultyOrAdmin, validate(schemas.exportReport), async (req, res, next) => {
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

    const presentCount = records.filter((record) => record.status === 'Present').length;
    const absentCount = records.length - presentCount;
    const attendanceRate = records.length ? Math.round((presentCount / records.length) * 100) : 0;

    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 48, right: 48, bottom: 52, left: 48 },
      bufferPages: true,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename=attendance_report.pdf');
    doc.pipe(res);

    const pageWidth = doc.page.width;
    const pageHeight = doc.page.height;
    const contentWidth = pageWidth - 96;
    const left = 48;
    const colors = {
      navy: '#172554',
      blue: '#3B82F6',
      indigo: '#4F46E5',
      slate: '#475569',
      muted: '#94A3B8',
      border: '#E2E8F0',
      surface: '#F8FAFC',
      green: '#059669',
      greenSurface: '#ECFDF5',
      red: '#DC2626',
      redSurface: '#FEF2F2',
    };

    const periodLabel = startDate && endDate
      ? `${new Date(startDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })} - ${new Date(endDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`
      : 'All recorded attendance';

    const drawHeader = () => {
      doc.save();
      doc.rect(0, 0, pageWidth, 112).fill(colors.navy);
      doc.rect(0, 108, pageWidth, 4).fill(colors.blue);
      // Match the sidebar brand: a white academic-cap mark on a blue rounded square.
      const logoX = left;
      const logoY = 24;
      const logoCenterX = logoX + 18;
      const logoCenterY = logoY + 18;
      doc.roundedRect(logoX, logoY, 36, 36, 8).fill(colors.blue);
      doc.fillColor('#FFFFFF')
        .moveTo(logoCenterX - 12, logoCenterY - 4)
        .lineTo(logoCenterX, logoCenterY - 10)
        .lineTo(logoCenterX + 12, logoCenterY - 4)
        .lineTo(logoCenterX, logoCenterY + 2)
        .closePath()
        .fill();
      doc.fillColor('#FFFFFF')
        .moveTo(logoCenterX - 8, logoCenterY - 1)
        .lineTo(logoCenterX, logoCenterY + 3)
        .lineTo(logoCenterX + 8, logoCenterY - 1)
        .lineTo(logoCenterX + 8, logoCenterY + 5)
        .lineTo(logoCenterX, logoCenterY + 9)
        .lineTo(logoCenterX - 8, logoCenterY + 5)
        .closePath()
        .fill();
      doc.strokeColor('#FFFFFF').lineWidth(1.2)
        .moveTo(logoCenterX + 10, logoCenterY - 4)
        .lineTo(logoCenterX + 10, logoCenterY + 7)
        .stroke();
      doc.circle(logoCenterX + 10, logoCenterY + 8.5, 1.5).fill('#FFFFFF');
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(18).text('Smart Attendance', left + 48, 29);
      doc.fillColor('#C7D2FE').font('Helvetica').fontSize(9).text('Attendance Management System', left + 48, 53);
      doc.roundedRect(pageWidth - left - 112, 29, 112, 26, 13).fill('#263969');
      doc.fillColor('#DBEAFE').font('Helvetica-Bold').fontSize(7.5).text('OFFICIAL REPORT', pageWidth - left - 112, 39, { width: 112, align: 'center', lineBreak: false });
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(24).text('Attendance Report', left, 132);
      doc.fillColor(colors.slate).font('Helvetica').fontSize(10).text(`Reporting period: ${periodLabel}`, left, 165);
      doc.restore();
    };

    const drawMetric = (x, label, value, accent, surface) => {
      const width = (contentWidth - 24) / 3;
      doc.roundedRect(x, 200, width, 68, 10).fill(surface).strokeColor(colors.border).lineWidth(0.5).stroke();
      doc.roundedRect(x + 14, 215, 5, 34, 2).fill(accent);
      doc.fillColor(colors.muted).font('Helvetica-Bold').fontSize(8).text(label.toUpperCase(), x + 31, 215);
      doc.fillColor(colors.navy).font('Helvetica-Bold').fontSize(18).text(String(value), x + 31, 231);
    };

    const drawTableHeader = (y) => {
      doc.roundedRect(left, y, contentWidth, 28, 6).fill(colors.navy);
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8);
      doc.text('ROLL NUMBER', left + 12, y + 10, { width: 84 });
      doc.text('STUDENT NAME', left + 104, y + 10, { width: 128 });
      doc.text('DEPARTMENT', left + 240, y + 10, { width: 95 });
      doc.text('DATE', left + 344, y + 10, { width: 74 });
      doc.text('STATUS', left + 429, y + 10, { width: 56, align: 'center' });
      return y + 36;
    };

    drawHeader();
    drawMetric(left, 'Total records', records.length, colors.indigo, '#EEF2FF');
    drawMetric(left + (contentWidth - 24) / 3 + 12, 'Present', presentCount, colors.green, colors.greenSurface);
    drawMetric(left + ((contentWidth - 24) / 3 + 12) * 2, 'Attendance rate', `${attendanceRate}%`, colors.blue, '#EFF6FF');

    doc.fillColor(colors.slate).font('Helvetica').fontSize(9).text(
      `${presentCount} present and ${absentCount} absent entries`,
      left,
      284,
    );
    let y = drawTableHeader(304);

    records.filter((record) => record.studentId).forEach((record, index) => {
      const rowHeight = 31;
      if (y + rowHeight > pageHeight - 54) {
        doc.addPage();
        y = drawTableHeader(48);
      }

      if (index % 2 === 0) {
        doc.rect(left, y - 4, contentWidth, rowHeight).fill(colors.surface);
      }
      doc.strokeColor(colors.border).lineWidth(0.5).moveTo(left, y + rowHeight - 4).lineTo(left + contentWidth, y + rowHeight - 4).stroke();

      doc.fillColor(colors.navy).font('Helvetica').fontSize(8.5);
      doc.text(record.studentId.rollNumber, left + 12, y + 7, { width: 84, ellipsis: true });
      doc.text(record.studentId.name, left + 104, y + 7, { width: 128, ellipsis: true });
      doc.fillColor(colors.slate).text(record.studentId.department, left + 240, y + 7, { width: 95, ellipsis: true });
      doc.text(new Date(record.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }), left + 344, y + 7, { width: 74 });

      const isPresent = record.status === 'Present';
      const badgeColor = isPresent ? colors.green : colors.red;
      const badgeSurface = isPresent ? colors.greenSurface : colors.redSurface;
      doc.roundedRect(left + 426, y + 4, 62, 18, 9).fill(badgeSurface);
      doc.fillColor(badgeColor).font('Helvetica-Bold').fontSize(7.5).text(record.status.toUpperCase(), left + 426, y + 10, { width: 62, align: 'center' });
      y += rowHeight;
    });

    const pages = doc.bufferedPageRange();
    for (let pageIndex = 0; pageIndex < pages.count; pageIndex += 1) {
      doc.switchToPage(pageIndex);
      // Draw the footer inside the printable region. PDFKit otherwise creates
      // additional blank pages when text flows below the page margin.
      doc.page.margins.bottom = 0;
      doc.strokeColor(colors.border).lineWidth(0.5).moveTo(left, pageHeight - 38).lineTo(left + contentWidth, pageHeight - 38).stroke();
      doc.fillColor(colors.muted).font('Helvetica').fontSize(7.5).text('Smart Attendance Management System', left, pageHeight - 29, { width: 220, lineBreak: false });
      doc.text(`Page ${pageIndex + 1} of ${pages.count}`, pageWidth - left - 72, pageHeight - 29, { width: 72, align: 'right', lineBreak: false });
    }

    doc.end();
  } catch (error) {
    next(error);
  }
});

module.exports = router;
