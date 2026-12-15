const express = require('express');
const path = require('path');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const { initDB } = require('./config/db');
const authRoutes = require('./routes/authRoutes');
const platformRoutes = require('./routes/platformRoutes');
const communityRoutes = require('./routes/communityRoutes');
const { startScheduler } = require('./services/scheduler');
const { seedMovementHistory } = require('./services/forecast');
const { securityHeaders, apiLimiter, checkSecrets } = require('./middleware/security');

const app = express();
const PORT = process.env.PORT || 3000;

app.disable('x-powered-by');
app.set('trust proxy', 1); // correct client IP behind free hosts (Render, Railway, Fly)
app.use(securityHeaders);
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '50kb' }));
app.use(express.urlencoded({ extended: true, limit: '50kb' }));
app.use('/api', apiLimiter);
app.use(cookieParser());

app.use(express.static(path.join(__dirname, '../public'), {
  setHeaders: (res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  }
}));

app.use('/api/auth', authRoutes);
app.use('/api/platform', platformRoutes);
app.use('/api/community', communityRoutes);

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'BloodLink Auth & Landing',
    timestamp: new Date().toISOString()
  });
});

app.use((req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  if (path.extname(req.path)) return next();
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Malformed JSON / oversized body / unexpected errors: always answer in JSON, never leak a stack trace.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error('[error]', err);
  res.status(status).json({
    success: false,
    message: status === 413 ? 'Request too large.' : status < 500 ? 'Invalid request.' : 'Server error. Please try again.'
  });
});

async function startServer() {
  try {
    checkSecrets();
    await initDB();
    await seedMovementHistory();
    startScheduler();
    app.listen(PORT, () => {
      console.log(`BloodLink server running at http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

if (require.main === module) {
  startServer();
}

module.exports = app;
