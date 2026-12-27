import express from 'express';
import Product from '../models/Product.js';
import Order from '../models/Order.js';
import User from '../models/User.js';
import PcBuild from '../models/PcBuild.js';
import Coupon from '../models/Coupon.js';
import Branch from '../models/Branch.js';
import Announcement from '../models/Announcement.js';
import Category from '../models/Category.js';
import { CATEGORY_TREE } from './storeRoutes.js';
import { protect, adminOnly } from '../middleware/auth.js';

const router = express.Router();
const slugify = (text = '') =>
  String(text).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

// All routes in /api/admin require authenticated Admin
router.use(protect, adminOnly);

// GET /api/admin/analytics — Comprehensive store-wide metrics so zero data is missed
router.get('/analytics', async (req, res) => {
  try {
    const [products, orders, usersCount, buildsCount, activeCouponsCount, branchesCount] = await Promise.all([
      Product.find().select('name slug sku brand category subCategory price regularPrice stock status featured flashDeal questions reviews').lean(),
      Order.find().sort({ createdAt: -1 }).lean(),
      User.countDocuments(),
      PcBuild.countDocuments(),
      Coupon.countDocuments({ active: true }),
      Branch.countDocuments({ active: true }),
    ]);

    const nonCancelledOrders = orders.filter((o) => o.status !== 'Cancelled');
    const totalRevenue = nonCancelledOrders.reduce((s, o) => s + (o.total || 0), 0);
    const paidRevenue = nonCancelledOrders
      .filter((o) => o.paymentStatus === 'Paid')
      .reduce((s, o) => s + (o.total || 0), 0);
    const pendingRevenue = totalRevenue - paidRevenue;
    const avgOrderValue = nonCancelledOrders.length > 0 ? Math.round(totalRevenue / nonCancelledOrders.length) : 0;

    const statusBreakdown = orders.reduce((acc, o) => {
      acc[o.status] = (acc[o.status] || 0) + 1;
      return acc;
    }, {});

    const paymentBreakdown = orders.reduce((acc, o) => {
      const m = o.paymentMethod || 'COD';
      if (!acc[m]) acc[m] = { count: 0, amount: 0 };
      acc[m].count += 1;
      if (o.status !== 'Cancelled') acc[m].amount += o.total || 0;
      return acc;
    }, {});

    const categoryMap = {};
    let lowStockList = [];
    let outOfStockCount = 0;
    let totalQuestions = 0;
    let unansweredQuestions = 0;
    let totalReviews = 0;

    for (const p of products) {
      if (!categoryMap[p.category]) {
        categoryMap[p.category] = { category: p.category, count: 0, stockUnits: 0, stockValue: 0 };
      }
      categoryMap[p.category].count += 1;
      categoryMap[p.category].stockUnits += Math.max(0, p.stock || 0);
      categoryMap[p.category].stockValue += Math.max(0, p.stock || 0) * (p.price || 0);

      if ((p.stock || 0) <= 0 || p.status === 'Out of Stock') {
        outOfStockCount += 1;
        lowStockList.push({ _id: p._id, name: p.name, sku: p.sku, stock: p.stock, status: p.status, price: p.price });
      } else if ((p.stock || 0) <= 8) {
        lowStockList.push({ _id: p._id, name: p.name, sku: p.sku, stock: p.stock, status: p.status, price: p.price });
      }

      const qs = p.questions || [];
      totalQuestions += qs.length;
      unansweredQuestions += qs.filter((q) => !q.answer || !q.answer.trim()).length;
      totalReviews += (p.reviews || []).length;
    }

    lowStockList.sort((a, b) => a.stock - b.stock);

    res.json({
      summary: {
        totalRevenue,
        paidRevenue,
        pendingRevenue,
        avgOrderValue,
        totalOrders: orders.length,
        totalProducts: products.length,
        totalUsers: usersCount,
        totalBuilds: buildsCount,
        activeCoupons: activeCouponsCount,
        activeBranches: branchesCount,
        outOfStockCount,
        lowStockCount: lowStockList.length,
        totalQuestions,
        unansweredQuestions,
        totalReviews,
      },
      statusBreakdown,
      paymentBreakdown,
      categoryBreakdown: Object.values(categoryMap).sort((a, b) => b.stockValue - a.stockValue),
      lowStockList: lowStockList.slice(0, 12),
      recentOrders: orders.slice(0, 6),
    });
  } catch (err) {
    res.status(500).json({ message: 'Failed to load analytics', error: err.message });
  }
});

// ==================== PRODUCT Q&A & REVIEWS MODERATION ====================
router.get('/feedback', async (req, res) => {
  try {
    const products = await Product.find({
      $or: [{ 'questions.0': { $exists: true } }, { 'reviews.0': { $exists: true } }],
    })
      .select('name slug sku brand images questions reviews')
      .lean();

    const questions = [];
    const reviews = [];

    for (const p of products) {
      for (const q of p.questions || []) {
        questions.push({
          ...q,
          productId: p._id,
          productName: p.name,
          productSlug: p.slug,
          productSku: p.sku,
        });
      }
      for (const r of p.reviews || []) {
        reviews.push({
          ...r,
          productId: p._id,
          productName: p.name,
          productSlug: p.slug,
        });
      }
    }

    questions.sort((a, b) => {
      const aUnans = !a.answer?.trim() ? 0 : 1;
      const bUnans = !b.answer?.trim() ? 0 : 1;
      if (aUnans !== bUnans) return aUnans - bUnans;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });
    reviews.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    res.json({ questions, reviews });
  } catch (err) {
    res.status(500).json({ message: 'Failed to load Q&A and reviews', error: err.message });
  }
});

// Answer a customer question
router.put('/products/:productId/questions/:questionId', async (req, res) => {
  try {
    const { answer, answeredBy } = req.body;
    const product = await Product.findById(req.params.productId);
    if (!product) return res.status(404).json({ message: 'Product not found' });

    const q = product.questions.id(req.params.questionId);
    if (!q) return res.status(404).json({ message: 'Question not found' });

    q.answer = (answer || '').trim();
    q.answeredBy = answeredBy || req.user.name || 'Business Story BD Specialist';
    await product.save();

    res.json({ message: 'Answer saved', question: q });
  } catch (err) {
    res.status(500).json({ message: 'Failed to answer question', error: err.message });
  }
});

// Delete a question
router.delete('/products/:productId/questions/:questionId', async (req, res) => {
  try {
    const product = await Product.findById(req.params.productId);
    if (!product) return res.status(404).json({ message: 'Product not found' });
    product.questions.pull(req.params.questionId);
    await product.save();
    res.json({ message: 'Question deleted' });
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete question', error: err.message });
  }
});

// Delete a review & recompute product rating
router.delete('/products/:productId/reviews/:reviewId', async (req, res) => {
  try {
    const product = await Product.findById(req.params.productId);
    if (!product) return res.status(404).json({ message: 'Product not found' });
    product.reviews.pull(req.params.reviewId);
    product.reviewCount = product.reviews.length;
    if (product.reviews.length > 0) {
      const sum = product.reviews.reduce((s, r) => s + r.rating, 0);
      product.rating = Number((sum / product.reviews.length).toFixed(1));
    } else {
      product.rating = 0;
    }
    await product.save();
    res.json({ message: 'Review deleted' });
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete review', error: err.message });
  }
});

// ==================== USERS / CUSTOMERS MANAGEMENT ====================
router.get('/users', async (req, res) => {
  try {
    const [users, orderStats] = await Promise.all([
      User.find().select('-password').sort({ createdAt: -1 }).lean(),
      Order.aggregate([
        { $match: { user: { $ne: null } } },
        {
          $group: {
            _id: '$user',
            orderCount: { $sum: 1 },
            totalSpent: { $sum: '$total' },
          },
        },
      ]),
    ]);

    const statsMap = new Map(orderStats.map((s) => [String(s._id), s]));
    const enriched = users.map((u) => {
      const st = statsMap.get(String(u._id)) || { orderCount: 0, totalSpent: 0 };
      return { ...u, orderCount: st.orderCount, totalSpent: st.totalSpent };
    });

    res.json({ users: enriched });
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch users', error: err.message });
  }
});

router.put('/users/:id', async (req, res) => {
  try {
    const { role, name, phone, city, address } = req.body;
    const user = await User.findById(req.params.id).select('-password');
    if (!user) return res.status(404).json({ message: 'User not found' });

    if (role && ['customer', 'admin'].includes(role)) user.role = role;
    if (name !== undefined) user.name = name;
    if (phone !== undefined) user.phone = phone;
    if (city !== undefined) user.city = city;
    if (address !== undefined) user.address = address;

    await user.save();
    res.json({ user });
  } catch (err) {
    res.status(500).json({ message: 'Failed to update user', error: err.message });
  }
});

// ==================== COUPONS & OFFERS CRUD ====================
router.get('/coupons', async (req, res) => {
  try {
    const coupons = await Coupon.find().sort({ createdAt: -1 });
    res.json({ coupons });
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch coupons', error: err.message });
  }
});

router.post('/coupons', async (req, res) => {
  try {
    const coupon = await Coupon.create({
      ...req.body,
      code: (req.body.code || '').trim().toUpperCase(),
    });
    res.status(201).json({ coupon });
  } catch (err) {
    res.status(400).json({ message: 'Failed to create coupon', error: err.message });
  }
});

router.put('/coupons/:id', async (req, res) => {
  try {
    const payload = { ...req.body };
    if (payload.code) payload.code = payload.code.trim().toUpperCase();
    const coupon = await Coupon.findByIdAndUpdate(req.params.id, payload, { new: true, runValidators: true });
    if (!coupon) return res.status(404).json({ message: 'Coupon not found' });
    res.json({ coupon });
  } catch (err) {
    res.status(400).json({ message: 'Failed to update coupon', error: err.message });
  }
});

router.delete('/coupons/:id', async (req, res) => {
  try {
    const coupon = await Coupon.findByIdAndDelete(req.params.id);
    if (!coupon) return res.status(404).json({ message: 'Coupon not found' });
    res.json({ message: 'Coupon deleted' });
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete coupon', error: err.message });
  }
});

// ==================== BRANCHES CRUD ====================
router.get('/branches', async (req, res) => {
  try {
    const branches = await Branch.find().sort({ createdAt: 1 });
    res.json({ branches });
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch branches', error: err.message });
  }
});

router.post('/branches', async (req, res) => {
  try {
    const code =
      req.body.code ||
      (req.body.name || 'branch')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
    const branch = await Branch.create({ ...req.body, code });
    res.status(201).json({ branch });
  } catch (err) {
    res.status(400).json({ message: 'Failed to create branch', error: err.message });
  }
});

router.put('/branches/:id', async (req, res) => {
  try {
    const branch = await Branch.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
    if (!branch) return res.status(404).json({ message: 'Branch not found' });
    res.json({ branch });
  } catch (err) {
    res.status(400).json({ message: 'Failed to update branch', error: err.message });
  }
});

router.delete('/branches/:id', async (req, res) => {
  try {
    const branch = await Branch.findByIdAndDelete(req.params.id);
    if (!branch) return res.status(404).json({ message: 'Branch not found' });
    res.json({ message: 'Branch deleted' });
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete branch', error: err.message });
  }
});

// ==================== ANNOUNCEMENTS / NAVBAR NOTICE CRUD ====================
router.get('/announcements', async (req, res) => {
  try {
    const announcements = await Announcement.find().sort({ priority: -1, createdAt: -1 });
    res.json({ announcements });
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch announcements', error: err.message });
  }
});

router.post('/announcements', async (req, res) => {
  try {
    const announcement = await Announcement.create({
      text: req.body.text,
      link: (req.body.link || '').trim(),
      active: req.body.active !== false,
      priority: Number(req.body.priority) || 0,
      startsAt: req.body.startsAt || null,
      endsAt: req.body.endsAt || null,
    });
    res.status(201).json({ announcement });
  } catch (err) {
    res.status(400).json({ message: 'Failed to create announcement', error: err.message });
  }
});

router.put('/announcements/:id', async (req, res) => {
  try {
    const payload = { ...req.body };
    if (payload.priority !== undefined) payload.priority = Number(payload.priority) || 0;
    if (payload.link !== undefined) payload.link = String(payload.link).trim();
    if (payload.startsAt === '') payload.startsAt = null;
    if (payload.endsAt === '') payload.endsAt = null;

    const announcement = await Announcement.findByIdAndUpdate(
      req.params.id,
      payload,
      { new: true, runValidators: true }
    );
    if (!announcement) return res.status(404).json({ message: 'Announcement not found' });
    res.json({ announcement });
  } catch (err) {
    res.status(400).json({ message: 'Failed to update announcement', error: err.message });
  }
});

router.delete('/announcements/:id', async (req, res) => {
  try {
    const announcement = await Announcement.findByIdAndDelete(req.params.id);
    if (!announcement) return res.status(404).json({ message: 'Announcement not found' });
    res.json({ message: 'Announcement deleted' });
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete announcement', error: err.message });
  }
});

// ==================== PRODUCT CATEGORIES CRUD ====================
router.get('/categories', async (req, res) => {
  try {
    const categories = await Category.find().sort({ createdAt: -1 });
    res.json({ categories });
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch categories', error: err.message });
  }
});

router.post('/categories', async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ message: 'A valid category name is required' });
    const slug = slugify(name) || `category-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const isBuiltIn = CATEGORY_TREE.some((category) => category.name.toLowerCase() === name.toLowerCase());
    if (isBuiltIn) return res.status(409).json({ message: 'This category already exists' });
    if (await Category.exists({ slug })) return res.status(409).json({ message: 'This category already exists' });

    const subCategories = [...new Set(
      (Array.isArray(req.body.subCategories) ? req.body.subCategories : [])
        .map((value) => String(value).trim())
        .filter(Boolean)
    )];
    const category = await Category.create({ name, slug, subCategories });
    res.status(201).json({ category });
  } catch (err) {
    res.status(400).json({ message: 'Failed to create category', error: err.message });
  }
});

router.put('/categories/by-name', async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ message: 'A valid category name is required' });
    if (!Array.isArray(req.body.subCategories)) {
      return res.status(400).json({ message: 'Subcategories must be a list' });
    }

    const subCategories = [...new Set(
      req.body.subCategories
        .map((value) => String(value).trim())
        .filter(Boolean)
    )];
    const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    let category = await Category.findOne({ name: new RegExp(`^${escapedName}$`, 'i') });

    if (category) {
      category.subCategories = subCategories;
      await category.save();
    } else {
      const builtIn = CATEGORY_TREE.find((item) => item.name.toLowerCase() === name.toLowerCase());
      if (!builtIn) return res.status(404).json({ message: 'Category not found' });
      category = await Category.create({
        name: builtIn.name,
        slug: slugify(builtIn.name),
        subCategories,
      });
    }

    res.json({ category });
  } catch (err) {
    res.status(400).json({ message: 'Failed to update category subcategories', error: err.message });
  }
});

router.put('/categories/:id', async (req, res) => {
  try {
    const updates = {};
    if (Object.prototype.hasOwnProperty.call(req.body, 'active')) {
      updates.active = Boolean(req.body.active);
    }
    if (Object.prototype.hasOwnProperty.call(req.body, 'subCategories')) {
      if (!Array.isArray(req.body.subCategories)) {
        return res.status(400).json({ message: 'Subcategories must be a list' });
      }
      updates.subCategories = [...new Set(
        req.body.subCategories
          .map((value) => String(value).trim())
          .filter(Boolean)
      )];
    }

    const category = await Category.findByIdAndUpdate(
      req.params.id,
      updates,
      { new: true, runValidators: true }
    );
    if (!category) return res.status(404).json({ message: 'Category not found' });
    res.json({ category });
  } catch (err) {
    res.status(400).json({ message: 'Failed to update category', error: err.message });
  }
});

router.delete('/categories/:id', async (req, res) => {
  try {
    const category = await Category.findById(req.params.id);
    if (!category) return res.status(404).json({ message: 'Category not found' });

    const productCount = await Product.countDocuments({
      category: new RegExp(`^${category.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    });
    if (productCount > 0) {
      return res.status(409).json({ message: 'Cannot delete a category that contains products. Pause it instead.' });
    }

    await category.deleteOne();
    res.json({ message: 'Category deleted' });
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete category', error: err.message });
  }
});

// ==================== SAVED PC BUILDS ====================
router.get('/pc-builds', async (req, res) => {
  try {
    const builds = await PcBuild.find().populate('user', 'name email').sort({ createdAt: -1 }).limit(100);
    res.json({ builds });
  } catch (err) {
    res.status(500).json({ message: 'Failed to load PC builds', error: err.message });
  }
});

router.delete('/pc-builds/:id', async (req, res) => {
  try {
    await PcBuild.findByIdAndDelete(req.params.id);
    res.json({ message: 'PC build deleted' });
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete PC build', error: err.message });
  }
});

export default router;

