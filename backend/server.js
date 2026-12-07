require('dotenv').config();
require('./utils/dnsFix');
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const { seedRoasts } = require('./utils/seedRoasts');

const app = express();

// Allow the React app (CLIENT_URL) plus any localhost port Vite picks (5173, 5174, ...)
const allowed = (process.env.CLIENT_URL || 'http://localhost:5173').split(',').map((s) => s.trim());
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowed.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
        return cb(null, true);
      }
      return cb(new Error(`CORS blocked: ${origin}`));
    },
  })
);
app.use(express.json({ limit: '1mb' })); // room for a resized profile picture

app.get('/api/health', (req, res) =>
  res.json({ status: 'ok', database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' })
);
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/tasks', require('./routes/taskRoutes'));
app.use('/api/roasts', require('./routes/roastRoutes'));
app.use('/api/friends', require('./routes/friendRoutes'));
app.use('/api/ai', require('./routes/aiRoutes'));

// 404 + catch-all error handler
app.use((req, res) => res.status(404).json({ message: 'Route not found' }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ message: 'Server error', error: err.message });
});

const PORT = process.env.PORT || 5000;

if (!process.env.JWT_SECRET || !process.env.MONGO_URI) {
  console.error('Missing MONGO_URI or JWT_SECRET in backend/.env');
  process.exit(1);
}

mongoose
  .connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 })
  .then(async () => {
    console.log('MongoDB connected');
    try {
      const n = await seedRoasts();
      if (n) console.log(`Loaded ${n} roasts from ml/DueDiss_Roast_Collection.csv`);
    } catch (err) {
      console.warn('Roast seeding skipped:', err.message);
    }
    app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error('MongoDB connection failed:', err.message);
    console.error('-> Check MONGO_URI in backend/.env and that your IP is allowed in Atlas > Network Access.');
    process.exit(1);
  });
