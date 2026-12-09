const notFound = (req, res) => res.status(404).json({ message: 'Route not found' });

const errorHandler = (error, req, res, next) => {
  console.error(error);
  if (error.name === 'CastError') return res.status(400).json({ message: 'Invalid record identifier' });
  if (error.code === 11000) return res.status(409).json({ message: 'A record with that value already exists' });
  if (error.name === 'ValidationError') return res.status(400).json({ message: 'Invalid request data' });
  return res.status(error.statusCode || 500).json({ message: 'Something went wrong. Please try again.' });
};

module.exports = { notFound, errorHandler };
