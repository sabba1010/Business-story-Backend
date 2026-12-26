import express from 'express';
import PcBuild from '../models/PcBuild.js';
import { optionalAuth, protect } from '../middleware/auth.js';

const router = express.Router();

// POST /api/pc-builds
router.post('/', optionalAuth, async (req, res) => {
  try {
    const { name, components, totalPrice, estimatedWattage, notes } = req.body;
    const randomPart = Math.random().toString(36).substring(2, 7).toUpperCase();
    const shareCode = `TPB-${randomPart}`;

    const build = await PcBuild.create({
      shareCode,
      name: name || 'My Custom PC Build',
      user: req.user?._id || null,
      components: components || {},
      totalPrice: Number(totalPrice) || 0,
      estimatedWattage: Number(estimatedWattage) || 0,
      notes: notes || '',
    });

    res.status(201).json({ build });
  } catch (err) {
    res.status(500).json({ message: 'Failed to save PC build', error: err.message });
  }
});

// GET /api/pc-builds/my/list
router.get('/my/list', protect, async (req, res) => {
  try {
    const builds = await PcBuild.find({ user: req.user._id }).sort({ createdAt: -1 });
    res.json({ builds });
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch saved builds', error: err.message });
  }
});

// GET /api/pc-builds/:shareCode
router.get('/:shareCode', async (req, res) => {
  try {
    const build = await PcBuild.findOne({ shareCode: req.params.shareCode.toUpperCase() });
    if (!build) {
      return res.status(404).json({ message: 'Saved PC build not found' });
    }
    res.json({ build });
  } catch (err) {
    res.status(500).json({ message: 'Failed to load PC build', error: err.message });
  }
});

export default router;
