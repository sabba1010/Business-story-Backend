import mongoose from 'mongoose';

const couponSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, index: true },
    title: { type: String, required: true, trim: true },
    subtitle: { type: String, default: '', trim: true },
    type: { type: String, enum: ['percent', 'flat', 'shipping'], default: 'flat' },
    value: { type: Number, required: true, min: 0 },
    maxDiscount: { type: Number, default: 0 },
    minOrder: { type: Number, default: 0 },
    validUntil: { type: String, default: '31 Dec 2026' },
    badge: { type: String, default: 'DEAL' },
    accent: { type: String, default: 'from-orange-500 to-rose-600' },
    ctaLink: { type: String, default: '/products' },
    ctaText: { type: String, default: 'Shop Now' },
    active: { type: Boolean, default: true },
    usageCount: { type: Number, default: 0 },
    usageLimit: { type: Number, default: 0 }, // 0 = unlimited
  },
  { timestamps: true }
);

export default mongoose.model('Coupon', couponSchema);

