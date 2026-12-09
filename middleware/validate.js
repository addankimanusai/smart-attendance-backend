const { z } = require('zod');

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid record identifier');
const trimmedText = (label, min = 2, max = 80) => z.string()
  .trim()
  .min(min, `${label} is required`)
  .max(max, `${label} must be ${max} characters or fewer`);

const name = trimmedText('Name', 2, 80).regex(/^[\p{L}][\p{L}\s.'-]*$/u, 'Name contains unsupported characters');
const email = z.string().trim().email('Enter a valid email address').max(254).transform((value) => value.toLowerCase());
const password = z.string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password must be 72 characters or fewer')
  .regex(/[a-z]/, 'Password must contain a lowercase letter')
  .regex(/[A-Z]/, 'Password must contain an uppercase letter')
  .regex(/\d/, 'Password must contain a number')
  .regex(/[^A-Za-z0-9]/, 'Password must contain a special character');
const department = trimmedText('Department', 2, 80).regex(/^[\p{L}][\p{L}\s&-]*$/u, 'Department contains unsupported characters');
const rollNumber = z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,30}$/, 'Roll number must use 3-30 letters, numbers, or hyphens');
const academicYear = z.coerce.number().int().min(1).max(4);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date in YYYY-MM-DD format').refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)), 'Use a valid date');

const validate = (schema) => (req, res, next) => {
  // GET and DELETE requests commonly have no body. Treat an omitted body,
  // params, or query object as an empty object before applying strict schemas.
  const result = schema.safeParse({
    body: req.body ?? {},
    params: req.params ?? {},
    query: req.query ?? {},
  });
  if (!result.success) {
    return res.status(400).json({
      message: 'Please correct the highlighted information.',
      errors: result.error.issues.map((issue) => ({
        field: issue.path.slice(1).join('.') || 'request',
        message: issue.message,
      })),
    });
  }

  req.body = result.data.body;
  req.params = result.data.params;
  req.query = result.data.query;
  return next();
};

const empty = z.object({}).strict();

const schemas = {
  register: z.object({
    body: z.object({
      name,
      email,
      password,
      role: z.enum(['student', 'faculty']).default('student'),
      rollNumber: rollNumber.optional(),
      department,
      year: academicYear.optional(),
    }).strict().superRefine((data, context) => {
      if (data.role === 'student' && !data.rollNumber) context.addIssue({ code: z.ZodIssueCode.custom, path: ['rollNumber'], message: 'Roll number is required for students' });
      if (data.role === 'student' && !data.year) context.addIssue({ code: z.ZodIssueCode.custom, path: ['year'], message: 'Year is required for students' });
    }),
    params: empty,
    query: empty,
  }),
  login: z.object({
    body: z.object({
      email: z.string().trim().email('Enter a valid email address').max(254).transform((value) => value.toLowerCase()),
      password: z.string().min(1, 'Password is required').max(72, 'Password is too long'),
    }).strict(),
    params: empty,
    query: empty,
  }),
  id: z.object({ body: empty, params: z.object({ id: objectId }).strict(), query: empty }),
  userStatus: z.object({ body: z.object({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'BLOCKED']) }).strict(), params: z.object({ id: objectId }).strict(), query: empty }),
  userRole: z.object({ body: z.object({ role: z.enum(['admin', 'faculty', 'student']) }).strict(), params: z.object({ id: objectId }).strict(), query: empty }),
  createStudent: z.object({ body: z.object({ rollNumber, name, department, year: academicYear }).strict(), params: empty, query: empty }),
  updateStudent: z.object({ body: z.object({ rollNumber: rollNumber.optional(), name: name.optional(), department: department.optional(), year: academicYear.optional() }).strict().refine((value) => Object.keys(value).length > 0, 'At least one field must be supplied'), params: z.object({ id: objectId }).strict(), query: empty }),
  studentList: z.object({ body: empty, params: empty, query: z.object({ search: z.string().trim().max(80).optional(), department: z.string().trim().max(80).optional(), year: z.coerce.number().int().min(1).max(4).optional(), page: z.coerce.number().int().min(1).max(100000).default(1), limit: z.coerce.number().int().min(1).max(100).default(10) }).strict() }),
  markAttendance: z.object({ body: z.object({ date: isoDate, records: z.array(z.object({ studentId: objectId, status: z.enum(['Present', 'Absent']) }).strict()).min(1).max(500) }).strict().superRefine((data, context) => { const ids = new Set(); data.records.forEach((record, index) => { if (ids.has(record.studentId)) context.addIssue({ code: z.ZodIssueCode.custom, path: ['records', index, 'studentId'], message: 'A student may only appear once' }); ids.add(record.studentId); }); }), params: empty, query: empty }),
  attendanceDate: z.object({ body: empty, params: z.object({ date: isoDate }).strict(), query: empty }),
  studentAttendance: z.object({ body: empty, params: z.object({ studentId: objectId }).strict(), query: z.object({ month: z.coerce.number().int().min(1).max(12).optional(), year: z.coerce.number().int().min(2020).max(2100).optional() }).strict().refine((value) => Boolean(value.month) === Boolean(value.year), 'Month and year must be supplied together') }),
  exportReport: z.object({ body: empty, params: empty, query: z.object({ startDate: isoDate.optional(), endDate: isoDate.optional() }).strict().refine((value) => !value.startDate || !value.endDate || value.startDate <= value.endDate, 'Start date must be before end date') }),
};

module.exports = { validate, schemas, objectId };
