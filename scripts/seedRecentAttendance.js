const mongoose = require('mongoose');
const dotenv = require('dotenv');
const Student = require('../models/Student');
const Attendance = require('../models/Attendance');

dotenv.config();

async function seedRecentAttendance() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);

    const students = await Student.find().select('_id').lean();
    if (!students.length) {
      throw new Error('No students found. Add students before seeding attendance.');
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const operations = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const date = new Date(today);
      date.setDate(date.getDate() - offset);

      students.forEach((student, index) => {
        const status = (index * 7 + offset * 3) % 10 < 8 ? 'Present' : 'Absent';
        operations.push({
          updateOne: {
            filter: { studentId: student._id, date },
            update: {
              $setOnInsert: { studentId: student._id, date, status },
            },
            upsert: true,
          },
        });
      });
    }

    const result = await Attendance.bulkWrite(operations, { ordered: false });
    console.log(`Added ${result.upsertedCount} attendance records across the last 7 days.`);
    console.log(`${operations.length - result.upsertedCount} existing records were preserved.`);
  } finally {
    await mongoose.disconnect();
  }
}

seedRecentAttendance().catch((error) => {
  console.error('Unable to seed recent attendance:', error.message);
  process.exit(1);
});
