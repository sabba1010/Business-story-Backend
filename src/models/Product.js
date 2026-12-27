import mongoose from 'mongoose';

const reviewSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    userName: { type: String, required: true, trim: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, required: true, trim: true },
    verified: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const questionSchema = new mongoose.Schema(
  {
    userName: { type: String, required: true, trim: true },
    question: { type: String, required: true, trim: true },
    answer: { type: String, trim: true, default: '' },
    answeredBy: { type: String, default: 'Business Story BD Specialist' },
  },
  { timestamps: true }
);

const specGroupSchema = new mongoose.Schema(
  {
    group: { type: String, required: true },
    items: [
      {
        label: { type: String, required: true },
        value: { type: String, required: true },
      },
    ],
  },
  { _id: false }
);

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, index: true },
    sku: { type: String, required: true, unique: true },
    brand: { type: String, required: true, index: true },
    category: { type: String, required: true, index: true },
    subCategory: { type: String, default: '', index: true },
    pcBuilderSlot: {
      type: String,
      enum: [
        'cpu',
        'cooler',
        'motherboard',
        'ram',
        'storage',
        'gpu',
        'psu',
        'casing',
        'monitor',
        'keyboard',
        'mouse',
        'ups',
        null,
      ],
      default: null,
      index: true,
    },
    price: { type: Number, required: true, min: 0 },
    regularPrice: { type: Number, required: true, min: 0 },
    stock: { type: Number, default: 10, min: 0 },
    status: {
      type: String,
      enum: ['In Stock', 'Pre-Order', 'Out of Stock', 'Up Coming'],
      default: 'In Stock',
    },
    images: [{ type: String }],
    keyFeatures: [{ type: String }],
    specifications: [specGroupSchema],
    compatibility: {
      socket: { type: String, default: '' },
      memoryType: { type: String, default: '' },
      formFactor: { type: String, default: '' },
      tdp: { type: Number, default: 0 },
      psuWattage: { type: Number, default: 0 },
    },
    description: { type: String, default: '' },
    warranty: { type: String, default: '3 Years Official Warranty' },
    featured: { type: Boolean, default: false, index: true },
    flashDeal: { type: Boolean, default: false, index: true },
    badge: { type: String, default: '' },
    rating: { type: Number, default: 0 },
    reviewCount: { type: Number, default: 0 },
    reviews: [reviewSchema],
    questions: [questionSchema],
    seo: {
      metaTitle: { type: String, default: '', trim: true },
      metaDescription: { type: String, default: '', trim: true },
      metaKeywords: [{ type: String, trim: true }],
      canonicalUrl: { type: String, default: '', trim: true },
      ogImage: { type: String, default: '', trim: true },
      imageAlt: { type: String, default: '', trim: true },
      robots: { type: String, default: 'index, follow, max-image-preview:large' },
      gtin: { type: String, default: '', trim: true },
      mpn: { type: String, default: '', trim: true },
    },
  },
  { timestamps: true }
);

productSchema.index({
  name: 'text',
  brand: 'text',
  category: 'text',
  subCategory: 'text',
  keyFeatures: 'text',
  'seo.metaKeywords': 'text',
});

productSchema.virtual('discountPercent').get(function () {
  if (!this.regularPrice || this.regularPrice <= this.price) return 0;
  return Math.round(((this.regularPrice - this.price) / this.regularPrice) * 100);
});

productSchema.set('toJSON', { virtuals: true });
productSchema.set('toObject', { virtuals: true });

export default mongoose.model('Product', productSchema);
