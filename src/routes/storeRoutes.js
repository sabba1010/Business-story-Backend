import express from 'express';
import Branch from '../models/Branch.js';
import Coupon, { isCouponExpired } from '../models/Coupon.js';
import Announcement from '../models/Announcement.js';
import Category from '../models/Category.js';

const router = express.Router();

export const CATEGORY_TREE = [
  {
    name: 'Desktop',
    slug: 'Desktop',
    subCategories: ['Gaming PC', 'Brand PC', 'Custom PC', 'All-in-One PC', 'Mini PC', 'Workstation'],
  },
  {
    name: 'Laptop',
    slug: 'Laptop',
    subCategories: ['Gaming Laptop', 'MacBook', 'Ultrabook', 'Business Laptop', 'Budget Laptop', 'Laptop Accessories'],
  },
  {
    name: 'Component',
    slug: 'Component',
    subCategories: [
      'Processor',
      'Motherboard',
      'Graphics Card',
      'RAM',
      'SSD',
      'HDD',
      'Power Supply',
      'Casing',
      'CPU Cooler',
      'Case Fan',
      'Thermal Paste',
      'Capture Card',
    ],
  },
  {
    name: 'Monitor',
    slug: 'Monitor',
    subCategories: ['Gaming Monitor', '4K & Creator Monitor', 'Curved Monitor', 'OLED Monitor', 'Office Monitor', 'Portable Monitor', 'Monitor Arm'],
  },
  {
    name: 'UPS',
    slug: 'UPS',
    subCategories: ['Offline UPS', 'Online UPS', 'Mini UPS', 'IPS', 'Voltage Stabilizer', 'Power Strip'],
  },
  {
    name: 'Phone',
    slug: 'Phone',
    subCategories: ['iPhone', 'Android Phone', 'Gaming Phone', 'Feature Phone', 'Phone Accessories'],
  },
  {
    name: 'Tablet',
    slug: 'Tablet',
    subCategories: ['iPad', 'Android Tablet', 'Graphics Tablet', 'Tablet Accessories'],
  },
  {
    name: 'Office Equipment',
    slug: 'Office Equipment',
    subCategories: ['Printer', 'Scanner', 'Photocopier', 'Projector', 'Barcode Scanner', 'Cash Drawer', 'Toner & Cartridge'],
  },
  {
    name: 'Camera',
    slug: 'Camera',
    subCategories: ['DSLR', 'Mirrorless', 'Action Camera', 'Webcam', 'Lens', 'Gimbal & Tripod', 'Camera Accessories'],
  },
  {
    name: 'Security',
    slug: 'Security',
    subCategories: ['CC Camera', 'IP Camera', 'DVR / NVR', 'Smart Lock', 'Access Control', 'Attendance Machine'],
  },
  {
    name: 'Networking',
    slug: 'Networking',
    subCategories: ['Wi-Fi 6 Router', 'Wi-Fi 7 Router', 'Mesh Wi-Fi', 'Switch', 'Access Point', 'ONU', 'LAN Card', 'Network Cable'],
  },
  {
    name: 'Software',
    slug: 'Software',
    subCategories: ['Windows OS', 'Microsoft Office', 'Antivirus', 'Adobe & Creative', 'Cloud & Backup'],
  },
  {
    name: 'Server & Storage',
    slug: 'Server & Storage',
    subCategories: ['Server', 'NAS', 'External SSD', 'External HDD', 'Pen Drive', 'Memory Card'],
  },
  {
    name: 'Accessories',
    slug: 'Accessories',
    subCategories: [
      'Mechanical Keyboard',
      'Wireless Keyboard',
      'Gaming Mouse',
      'Wireless Mouse',
      'Mouse Pad',
      'Headset',
      'Earbuds',
      'Microphone',
      'Speaker',
      'USB Hub & Dock',
      'Cables & Adapters',
    ],
  },
  {
    name: 'Gaming',
    slug: 'Gaming',
    subCategories: ['Gaming Console', 'Controller', 'VR Headset', 'Racing Wheel', 'Gaming Chair', 'Streaming Gear'],
  },
  {
    name: 'Gadget',
    slug: 'Gadget',
    subCategories: ['Smart Watch', 'Power Bank', 'Smart Home', 'Drone', 'TV Box', 'Smart TV', 'Audio Gadget'],
  },
];

router.get('/branches', async (req, res) => {
  try {
    const branches = await Branch.find({ active: true }).sort({ createdAt: 1 }).lean();
    res.json({
      branches: branches.map((b) => ({ ...b, id: b.code || b._id })),
    });
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch branches', error: err.message });
  }
});

router.get('/offers', async (req, res) => {
  try {
    const coupons = await Coupon.find({ active: true }).sort({ createdAt: 1 }).lean();
    res.json({
      offers: coupons.filter((coupon) => !isCouponExpired(coupon.validUntil)).map((c) => ({
        id: c._id,
        title: c.title,
        subtitle: c.subtitle,
        couponCode: c.code,
        validUntil: c.validUntil,
        badge: c.badge,
        accent: c.accent,
        ctaLink: c.ctaLink,
        ctaText: c.ctaText,
      })),
    });
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch offers', error: err.message });
  }
});

router.get('/announcements', async (req, res) => {
  try {
    const now = new Date();
    const announcements = await Announcement.find({
      active: true,
      $and: [
        { $or: [{ startsAt: null }, { startsAt: { $lte: now } }] },
        { $or: [{ endsAt: null }, { endsAt: { $gte: now } }] },
      ],
    })
      .sort({ priority: -1, createdAt: -1 })
      .lean();

    res.json({ announcements });
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch announcements', error: err.message });
  }
});

router.get('/categories', async (req, res) => {
  try {
    const customCategories = await Category.find({ active: true })
      .select('name slug subCategories')
      .sort({ name: 1 })
      .lean();
    const categoriesByName = new Map(
      customCategories.map((category) => [category.name.toLowerCase(), category])
    );
    const builtInNames = new Set(CATEGORY_TREE.map((category) => category.name.toLowerCase()));
    res.json({
      categories: [
        ...CATEGORY_TREE.map((category) => {
          const override = categoriesByName.get(category.name.toLowerCase());
          return override ? { ...category, subCategories: override.subCategories } : category;
        }),
        ...customCategories.filter((category) => !builtInNames.has(category.name.toLowerCase()))
          .map(({ name, slug, subCategories }) => ({
            name,
            slug,
            subCategories,
          })),
      ],
    });
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch categories', error: err.message });
  }
});

export default router;
