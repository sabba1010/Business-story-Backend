import express from 'express';
import mongoose from 'mongoose';
import StoredImage from '../models/StoredImage.js';
import { protect, adminOnly } from '../middleware/auth.js';

const router = express.Router();
const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024;
const JPEG_DATA_URL = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/;
const getPublicApiUrl = () =>
  (process.env.PUBLIC_API_URL || 'https://business-story-backend-indol.vercel.app').replace(/\/+$/, '');

router.get('/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: 'Invalid image ID' });
  }

  try {
    const image = await StoredImage.findById(req.params.id).select('data contentType').lean();
    if (!image) return res.status(404).json({ message: 'Image not found' });

    res.set({
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Length': image.data.length,
      'Content-Type': image.contentType,
      'X-Content-Type-Options': 'nosniff',
    });
    return res.send(image.data);
  } catch (error) {
    return res.status(500).json({ message: 'Failed to load image', error: error.message });
  }
});

router.post('/', protect, adminOnly, async (req, res) => {
  const match = JPEG_DATA_URL.exec(req.body?.dataUrl || '');
  if (!match) {
    return res.status(400).json({ message: 'Upload a valid compressed JPEG image.' });
  }

  const data = Buffer.from(match[1], 'base64');
  if (
    data.length === 0
    || data.length > MAX_IMAGE_BYTES
    || data.toString('base64') !== match[1]
    || data[0] !== 0xff
    || data[1] !== 0xd8
    || data[data.length - 2] !== 0xff
    || data[data.length - 1] !== 0xd9
  ) {
    return res.status(400).json({ message: 'The image is invalid or exceeds the 1.5 MB limit.' });
  }

  try {
    const image = await StoredImage.create({ data, contentType: 'image/jpeg' });
    return res.status(201).json({ url: `${getPublicApiUrl()}/api/images/${image._id}` });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to save image', error: error.message });
  }
});

export default router;
