require('dotenv').config();
require('./utils/dnsFix');
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const { seedRoasts } = require('./utils/seedRoasts');
const { securityHeaders, apiLimiter, cleanBody, hideServerErrors } = require('./middleware/security');

const app = express();
app.set('trust proxy', 1); // we run behind Render's proxy once deployed
app.disable('x-powered-by'); // don't tell attackers we run Express
app.use(securityHeaders);
app.use(hideServerErrors);

// ---------- CORS ----------
// CLIENT_URL can hold several addresses separated by commas, e.g.
//   CLIENT_URL=https://duediss.vercel.app,http://localhost:5173
const allowed = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim().replace(/\/$/, ''))
  .filter(Boolean);

const isAllowedOrigin = (origin) => {
  const clean = origin.replace(/\/$/, '');
  if (allowed.includes(clean)) return true;
  // any port on this machine, for local development
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(clean)) return true;
  // Vercel builds a new preview address for every push; allow our own project's previews
  if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(clean)) return true;
  return false;
};

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || isAllowedOrigin(origin)) return cb(null, true);
      return cb(new Error(`CORS blocked: ${origin}`));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' })); // room for a resized profile picture
app.use(cleanBody); // remove MongoDB tricks like {"$gt": ""}
app.use('/api', apiLimiter);

// ---------- Routes ----------
// Render pings "/" to see if the service is awake
app.get('/', (req, res) => res.json({ service: 'DueDiss API', status: 'ok' }));

app.get('/api/health', (req, res) =>
  res.json({
    status: 'ok',
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
  })
);

app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/tasks', require('./routes/taskRoutes'));
app.use('/api/roasts', require('./routes/roastRoutes'));
app.use('/api/friends', require('./routes/friendRoutes'));
app.use('/api/ai', require('./routes/aiRoutes'));
app.use('/api/leaderboard', require('./routes/leaderboardRoutes'));

// 404 + catch-all error handler
app.use((req, res) => res.status(404).json({ message: 'Route not found' }));
app.use((err, req, res, next) => {
  console.error(err);
  // Never leak the stack trace to the browser in production
  const detail = process.env.NODE_ENV === 'production' ? undefined : err.message;
  res.status(500).json({ message: 'Server error', error: detail });
});

const PORT = process.env.PORT || 5000;

if (!process.env.JWT_SECRET || !process.env.MONGO_URI) {
  console.error('Missing MONGO_URI or JWT_SECRET. Set them in backend/.env (or in Render > Environment).');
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
    app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
  })
  .catch((err) => {
    console.error('MongoDB connection failed:', err.message);
    console.error('-> Check MONGO_URI and that your IP is allowed in Atlas > Network Access.');
    process.exit(1);
  });
