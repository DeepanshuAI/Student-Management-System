require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const path = require('path');

const connectDB = require('./config/db');
const { notFound, errorHandler } = require('./middleware/errorHandler');
const { getDemoModeStatus } = require('./utils/schoolConfig');
const { ensureDemoDataReady } = require('./scripts/seedDemoData');

// Route imports
const authRoutes = require('./routes/auth');
const studentRoutes = require('./routes/students');
const attendanceRoutes = require('./routes/attendance');
const gradesRoutes = require('./routes/grades');
const feeRoutes = require('./routes/fees');
const schoolRoutes = require('./routes/school');
const razorpayController = require('./controllers/razorpayController');

// ── App Setup ─────────────────────────────────────────────────────────────────
const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 5000;
const isDev = process.env.NODE_ENV !== 'production';

// ── Connect MongoDB (skip automatic connection when imported in tests) ────────
if (require.main === module) {
  connectDB().then(async () => {
    try {
      if (getDemoModeStatus(process.env).enabled) {
        await ensureDemoDataReady({ quiet: false });
      }
    } catch (err) {
      console.error('⚠️ Demo startup initialization warning:', err.message);
    }
  });
}

// ── Security Headers (Helmet) ─────────────────────────────────────────────────
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

// ── CORS ──────────────────────────────────────────────────────────────────────
// Allow all origins — security is handled via JWT authentication
app.use(
  cors({
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

// Handle preflight OPTIONS requests explicitly
app.options('*', cors());

// ── Request Logger ────────────────────────────────────────────────────────────
app.use(morgan(isDev ? 'dev' : 'combined'));

// ── Rate Limiting ─────────────────────────────────────────────────────────────
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: isDev ? 1000 : 500,  // Sufficient headroom for hosted SPA views
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests. Please try again later.' },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20, // Strict limit on login attempts
  message: { success: false, message: 'Too many login attempts. Try again in 15 minutes.' },
});

app.use('/api', limiter);
app.use('/api/auth/login', authLimiter);

// ── Razorpay Raw-Body Webhook Route (MUST come before express.json) ───────────
app.post(
  '/api/fees/razorpay/webhook',
  express.raw({ type: 'application/json', limit: '2mb' }),
  razorpayController.handleWebhook
);

// ── Body Parsers ──────────────────────────────────────────────────────────────
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ── Static Files ──────────────────────────────────────────────────────────────
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// ── API Routes ────────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/students', studentRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/grades', gradesRoutes);
app.use('/api/fees', feeRoutes);
app.use('/api/school', schoolRoutes);

// ── Health Check ──────────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    status: 'OK',
    message: 'Student Management API is running',
    environment: process.env.NODE_ENV || 'development',
    timestamp: new Date().toISOString(),
    uptime: `${Math.floor(process.uptime())}s`,
  });
});

// ── Root ──────────────────────────────────────────────────────────────────────
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'Student Management System API v2.0',
    docs: '/api/health',
  });
});

// ── Error Handlers (must be last) ─────────────────────────────────────────────
app.use(notFound);
app.use(errorHandler);

// ── Graceful Shutdown ─────────────────────────────────────────────────────────
const mongoose = require('mongoose');
process.on('SIGTERM', async () => {
  console.log('⏳ SIGTERM received. Closing server gracefully...');
  await mongoose.connection.close();
  console.log('✅ MongoDB connection closed');
  process.exit(0);
});

process.on('unhandledRejection', (err) => {
  console.error('💥 Unhandled Promise Rejection:', err.message);
  process.exit(1);
});

// ── Start Server ──────────────────────────────────────────────────────────────
if (require.main === module) {
  app.listen(PORT, () => {
    console.log('');
    console.log('╔═══════════════════════════════════════════╗');
    console.log(`║  🚀 Server running on port ${PORT}          ║`);
    console.log(`║  🌍 Environment: ${(process.env.NODE_ENV || 'development').padEnd(24)}║`);
    console.log(`║  📚 API Base: http://localhost:${PORT}/api  ║`);
    console.log('╚═══════════════════════════════════════════╝');
    console.log('');
  });
}

module.exports = app;
