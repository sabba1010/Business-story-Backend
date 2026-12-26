import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let memoryServer = null;

export async function connectDB() {
  if (process.env.VERCEL && !process.env.MONGO_URI) {
    throw new Error('MONGO_URI must be configured in Vercel project environment variables.');
  }

  const mongoUri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/techpulse_bd';
  const allowEmbedded = !process.env.VERCEL && process.env.AUTO_EMBEDDED_MONGO !== 'false';

  const isAtlas = mongoUri.startsWith('mongodb+srv://') || mongoUri.includes('.mongodb.net');

  try {
    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: isAtlas ? 10000 : 2500,
    });
    console.log(`✅ Connected to MongoDB${isAtlas ? ' Atlas' : ''}: ${mongoUri.replace(/:[^:@/]+@/, ':***@')}`);
    return { mode: isAtlas ? 'atlas' : 'external', uri: mongoUri };
  } catch (err) {
    if (!allowEmbedded) {
      console.error('❌ MongoDB connection failed:', err.message);
      throw err;
    }

    console.log('ℹ️  Local MongoDB not detected. Booting embedded MongoDB server (mongodb-memory-server)...');
    const dbPath = path.resolve(__dirname, '../../.mongo-data');
    if (!fs.existsSync(dbPath)) {
      fs.mkdirSync(dbPath, { recursive: true });
    }

    // Clean stale lock file left behind by an abrupt restart
    const lockFile = path.join(dbPath, 'mongod.lock');
    try {
      if (fs.existsSync(lockFile)) {
        fs.unlinkSync(lockFile);
      }
    } catch {
      // Ignore if lock cannot be deleted
    }

    try {
      memoryServer = await MongoMemoryServer.create({
        instance: {
          dbName: 'techpulse_bd',
          dbPath,
          storageEngine: 'wiredTiger',
        },
      });
    } catch (persistErr) {
      console.warn('⚠️  Persisted .mongo-data recovery failed, falling back to fresh embedded MongoDB:', persistErr.message);
      memoryServer = await MongoMemoryServer.create({
        instance: {
          dbName: 'techpulse_bd',
          storageEngine: 'wiredTiger',
        },
      });
    }

    const memUri = memoryServer.getUri();
    await mongoose.connect(memUri);
    console.log(`✅ Connected to Embedded MongoDB: ${memUri}`);
    return { mode: 'embedded', uri: memUri };
  }
}

export async function disconnectDB() {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
  }
}
