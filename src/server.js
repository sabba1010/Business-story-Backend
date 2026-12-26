import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import dotenv from 'dotenv';
import { connectDB, disconnectDB } from './config/db.js';
import User from './models/User.js';
import Coupon from './models/Coupon.js';
import Branch from './models/Branch.js';
import { seedStoreMeta } from './seed/seedData.js';

import productRoutes from './routes/productRoutes.js';
import authRoutes from './routes/authRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import pcBuildRoutes from './routes/pcBuildRoutes.js';
import storeRoutes from './routes/storeRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import seoRoutes from './routes/seoRoutes.js';
import chatRoutes from './routes/chatRoutes.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;
let initializationPromise;

app.use(
  cors({
    origin: true,
    credentials: true,
  })
);
app.use(express.json({ limit: '8mb' }));
app.use(morgan('dev'));

async function initialize() {
  if (!initializationPromise) {
    initializationPromise = initializeStore();
  }

  try {
    await initializationPromise;
  } catch (err) {
    initializationPromise = undefined;
    throw err;
  }
}

async function initializeStore() {
  await connectDB();

  const [adminExists, couponCount, branchCount] = await Promise.all([
    User.findOne({ email: 'admin@businessstorybd.com' }).select('_id'),
    Coupon.countDocuments(),
    Branch.countDocuments(),
  ]);

  if (!adminExists) {
    console.log('ℹ️  Ensuring default Business Story BD Admin account exists...');
    await User.create({
      name: 'Business Story BD Admin',
      email: 'admin@businessstorybd.com',
      phone: '01700-000001',
      password: 'admin123',
      role: 'admin',
      address: 'Multiplan Center, Elephant Road',
      city: 'Dhaka',
    });
  }

  if (couponCount === 0 && branchCount === 0) {
    console.log('ℹ️  Initializing default coupons & store branches...');
    await seedStoreMeta();
  }
}

app.use(async (req, res, next) => {
  try {
    await initialize();
    next();
  } catch (err) {
    next(err);
  }
});

app.get('/', (req, res) => {
  res.json({
    service: 'Business Story BD API',
    domain: process.env.SITE_URL || 'https://businessstorybd.com',
    status: 'running',
    health: '/api/health',
    endpoints: [
      '/api/products',
      '/api/auth',
      '/api/orders',
      '/api/pc-builds',
      '/api/store',
      '/api/admin',
      '/sitemap.xml',
      '/robots.txt',
    ],
  });
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Business Story BD API',
    domain: process.env.SITE_URL || 'https://businessstorybd.com',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/products', productRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/pc-builds', pcBuildRoutes);
app.use('/api/store', storeRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/chat', chatRoutes);
app.use('/', seoRoutes);

app.use((req, res) => {
  res.status(404).json({ message: `Route ${req.originalUrl} not found` });
});

app.use((err, req, res, _next) => {
  console.error(err.stack);
  res.status(500).json({ message: 'Internal server error', error: err.message });
});

async function start() {
  try {
    await initialize();

    const server = app.listen(PORT, () => {
      console.log(`🚀 Business Story BD Backend running on http://localhost:${PORT} (SEO Domain: ${process.env.SITE_URL || 'https://businessstorybd.com'})`);
    });

    const shutdown = async () => {
      console.log('Shutting down gracefully...');
      server.close(async () => {
        await disconnectDB();
        process.exit(0);
      });
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (err) {
    console.error('❌ Failed to start server:', err);
    process.exit(1);
  }
}

export { app };
export default app;

if (!process.env.VERCEL) {
  start();
}
