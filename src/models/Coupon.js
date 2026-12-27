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

const dhakaDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Dhaka',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function getDhakaDateKey(date) {
  const parts = dhakaDateFormatter.formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function isCouponExpired(validUntil, now = new Date()) {
  const value = String(validUntil || '').trim();
  if (!value || value.toLowerCase() === 'ongoing') return false;

  const expiryDate = new Date(value);
  if (Number.isNaN(expiryDate.getTime())) return true;
  return getDhakaDateKey(expiryDate) < getDhakaDateKey(now);
}

export default mongoose.model('Coupon', couponSchema);

