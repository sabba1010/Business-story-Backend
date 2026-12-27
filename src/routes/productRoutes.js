import express from 'express';
import Product from '../models/Product.js';
import Order from '../models/Order.js';
import { protect, adminOnly, optionalAuth } from '../middleware/auth.js';

const router = express.Router();

const escapeRegex = (str = '') => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const slugify = (text = '') =>
  String(text)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

const truncateAtWord = (text, limit) => {
  if (text.length <= limit) return text;
  const prefix = text.slice(0, limit - 3);
  const lastSpace = prefix.lastIndexOf(' ');
  return `${(lastSpace > 0 ? prefix.slice(0, lastSpace) : prefix).trimEnd()}...`;
};

// Build smart default SEO data for https://businessstorybd.com/ when Admin leaves optional SEO fields blank
const getSiteUrl = () => (process.env.SITE_URL || process.env.CLIENT_URL || 'https://businessstorybd.com').replace(/\/+$/, '');

function buildAutoSeo(body, slug, sku) {
  const incoming = body.seo || {};
  const siteUrl = getSiteUrl();
  const priceLabel = Number(body.price) > 0 ? `৳${Number(body.price).toLocaleString('en-IN')}` : '';
  const priceTitleSuffix = ' Price in Bangladesh | Business Story BD';
  const brandTitleSuffix = ' | Business Story BD';
  const titleSuffix = body.name.length + priceTitleSuffix.length <= 68 ? priceTitleSuffix : brandTitleSuffix;
  const maxTitleNameLength = 68 - titleSuffix.length;
  const titlePrefix = body.name.slice(0, maxTitleNameLength - 3);
  const titlePrefixEnd = titlePrefix.lastIndexOf(' ');
  const titleName = body.name.length > maxTitleNameLength
    ? `${(titlePrefixEnd > 0 ? titlePrefix.slice(0, titlePrefixEnd) : titlePrefix).trimEnd()}...`
    : body.name;
  const defaultTitle = `${titleName}${titleSuffix}`;
  const featureSnippet = Array.isArray(body.keyFeatures) && body.keyFeatures.length
    ? body.keyFeatures.slice(0, 2).join('. ')
    : '';
  const specificationSnippet = (body.specifications || [])
    .flatMap((group) => (group.items || []).map((item) => `${item.label || ''}: ${item.value || ''}`))
    .filter((item) => !item.startsWith(': ') && !item.endsWith(': '))
    .slice(0, 2)
    .join('. ');
  const categoryLabel = [body.category, body.subCategory].filter(Boolean).join(' / ');
  const descriptionDetail = featureSnippet || specificationSnippet || String(body.description || '').replace(/<[^>]*>/g, ' ');
  const fullDescription = `Buy ${body.brand ? `${body.brand} ` : ''}${body.name}${priceLabel ? ` at ${priceLabel}` : ''} (${categoryLabel || 'tech product'}) in Bangladesh. ${descriptionDetail} ${body.warranty || 'Official warranty'} and nationwide delivery from Business Story BD.`
    .replace(/\s+/g, ' ')
    .trim();
  const defaultDesc = truncateAtWord(fullDescription, 158);
  const defaultImage = `${siteUrl}/og-business-story-bd.png`;
  const productImage = (Array.isArray(body.images) ? body.images : []).find(
    (image) => typeof image === 'string' && /^https?:\/\//i.test(image)
  );
  const incomingImage = (incoming.ogImage || '').trim();

  const defaultKeywords = [
    body.name,
    `${body.name} price in bd`,
    `${body.name} price in bangladesh`,
    body.brand,
    body.subCategory,
    body.category,
    `${body.brand} ${body.subCategory || body.category} Bangladesh`,
    'Business Story BD',
    'businessstorybd.com',
  ].filter(Boolean);

  return {
    metaTitle: (incoming.metaTitle || '').trim() || defaultTitle,
    metaDescription: (incoming.metaDescription || '').trim() || defaultDesc,
    metaKeywords: Array.isArray(incoming.metaKeywords) && incoming.metaKeywords.length > 0
      ? incoming.metaKeywords.map((k) => String(k).trim()).filter(Boolean)
      : defaultKeywords,
    canonicalUrl: (incoming.canonicalUrl || '').trim() || `${siteUrl}/product/${slug}`,
    ogImage: incomingImage && incomingImage !== defaultImage ? incomingImage : productImage || defaultImage,
    imageAlt: (incoming.imageAlt || '').trim() || `${body.name} ${categoryLabel} product image - Business Story BD`,
    robots: (incoming.robots || '').trim() || 'index, follow, max-image-preview:large',
    gtin: (incoming.gtin || '').trim(),
    mpn: (incoming.mpn || '').trim() || sku,
  };
}

// GET /api/products/search/suggest?q=rtx
router.get('/search/suggest', async (req, res) => {
  try {
    const q = (req.query.q || '').trim();
    if (!q) return res.json({ suggestions: [] });

    const regex = new RegExp(escapeRegex(q), 'i');
    const suggestions = await Product.find({
      $or: [
        { name: regex },
        { brand: regex },
        { category: regex },
        { subCategory: regex },
        { sku: regex },
        { 'seo.metaKeywords': regex },
      ],
    })
      .select('name slug price regularPrice status category brand images')
      .limit(8)
      .lean();

    res.json({ suggestions });
  } catch (err) {
    res.status(500).json({ message: 'Search suggestion failed', error: err.message });
  }
});

// GET /api/products/filters
router.get('/filters', async (req, res) => {
  try {
    const match = {};
    if (req.query.category) match.category = new RegExp(`^${escapeRegex(req.query.category)}$`, 'i');
    if (req.query.subCategory) match.subCategory = new RegExp(`^${escapeRegex(req.query.subCategory)}$`, 'i');

    const [brands, categories, priceBounds] = await Promise.all([
      Product.aggregate([
        { $match: match },
        { $group: { _id: '$brand', count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } },
      ]),
      Product.aggregate([
        { $group: { _id: '$category', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
      Product.aggregate([
        { $match: match },
        { $group: { _id: null, minPrice: { $min: '$price' }, maxPrice: { $max: '$price' } } },
      ]),
    ]);

    res.json({
      brands: brands.map((b) => ({ name: b._id, count: b.count })),
      categories: categories.map((c) => ({ name: c._id, count: c.count })),
      priceRange: priceBounds[0] || { minPrice: 0, maxPrice: 0 },
    });
  } catch (err) {
    res.status(500).json({ message: 'Failed to load filters', error: err.message });
  }
});

// GET /api/products
router.get('/', async (req, res) => {
  try {
    const {
      search,
      category,
      subCategory,
      brand,
      pcBuilderSlot,
      status,
      minPrice,
      maxPrice,
      featured,
      flashDeal,
      socket,
      memoryType,
      sort = 'featured',
      page = 1,
      limit = 20,
    } = req.query;

    const filter = {};

    if (search && search.trim()) {
      const regex = new RegExp(escapeRegex(search.trim()), 'i');
      filter.$or = [
        { name: regex },
        { brand: regex },
        { category: regex },
        { subCategory: regex },
        { keyFeatures: regex },
        { sku: regex },
        { 'seo.metaKeywords': regex },
      ];
    }

    if (category) filter.category = new RegExp(`^${escapeRegex(category)}$`, 'i');
    if (subCategory) filter.subCategory = new RegExp(`^${escapeRegex(subCategory)}$`, 'i');
    if (brand) {
      const brandList = brand.split(',').map((b) => b.trim()).filter(Boolean);
      if (brandList.length) filter.brand = { $in: brandList.map((b) => new RegExp(`^${escapeRegex(b)}$`, 'i')) };
    }
    if (pcBuilderSlot) filter.pcBuilderSlot = pcBuilderSlot;
    if (req.query.inStock === 'true') {
      filter.status = 'In Stock';
      filter.stock = { $gt: 0 };
    } else if (status) {
      const statusList = status.split(',').map((s) => s.trim()).filter(Boolean);
      if (statusList.length) filter.status = { $in: statusList };
    }
    if (minPrice || maxPrice) {
      filter.price = {};
      if (minPrice) filter.price.$gte = Number(minPrice);
      if (maxPrice) filter.price.$lte = Number(maxPrice);
    }
    if (featured === 'true') filter.featured = true;
    if (flashDeal === 'true') filter.flashDeal = true;
    if (socket) filter['compatibility.socket'] = socket;
    if (memoryType) filter['compatibility.memoryType'] = memoryType;

    let sortObj = { featured: -1, createdAt: -1 };
    if (sort === 'price_asc') sortObj = { price: 1 };
    else if (sort === 'price_desc') sortObj = { price: -1 };
    else if (sort === 'rating') sortObj = { rating: -1, reviewCount: -1 };
    else if (sort === 'newest') sortObj = { createdAt: -1 };

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
    const skip = (pageNum - 1) * limitNum;

    const [products, total] = await Promise.all([
      Product.find(filter).sort(sortObj).skip(skip).limit(limitNum),
      Product.countDocuments(filter),
    ]);

    res.json({
      products,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        pages: Math.ceil(total / limitNum),
      },
    });
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch products', error: err.message });
  }
});

// GET /api/products/pc-builder/stock-counts — Live count of in-stock products per PC Builder slot
router.get('/pc-builder/stock-counts', async (req, res) => {
  try {
    const counts = await Product.aggregate([
      {
        $match: {
          pcBuilderSlot: { $ne: null },
          status: 'In Stock',
          stock: { $gt: 0 },
        },
      },
      {
        $group: {
          _id: '$pcBuilderSlot',
          productCount: { $sum: 1 },
          totalUnits: { $sum: '$stock' },
        },
      },
    ]);

    const map = {};
    for (const row of counts) {
      map[row._id] = { productCount: row.productCount, totalUnits: row.totalUnits };
    }
    res.json({ counts: map });
  } catch (err) {
    res.status(500).json({ message: 'Failed to load PC Builder stock counts', error: err.message });
  }
});

// GET /api/products/:slug
router.get('/:slug', async (req, res) => {
  try {
    const product = await Product.findOne({ slug: req.params.slug.toLowerCase() });
    if (!product) {
      return res.status(404).json({ message: 'Product not found' });
    }

    const relatedOr = [{ category: product.category }];
    if (product.subCategory && product.subCategory.trim()) {
      relatedOr.unshift({ subCategory: product.subCategory });
    }

    const related = await Product.find({
      _id: { $ne: product._id },
      $or: relatedOr,
    })
      .sort({ featured: -1, createdAt: -1 })
      .limit(4)
      .lean();

    res.json({ product, related });
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch product', error: err.message });
  }
});

// Helper: check if a logged-in user has a non-cancelled order containing this product
async function findEligibleOrderForReview(user, product) {
  if (!user || !product) return null;

  const userMatch = [{ user: user._id }];
  if (user.email) {
    userMatch.push({ 'customer.email': new RegExp(`^${escapeRegex(user.email.trim())}$`, 'i') });
  }

  return Order.findOne({
    status: { $ne: 'Cancelled' },
    $and: [
      { $or: userMatch },
      {
        $or: [
          { 'items.product': product._id },
          { 'items.slug': product.slug },
        ],
      },
    ],
  })
    .sort({ createdAt: -1 })
    .select('orderNumber status createdAt')
    .lean();
}

// GET /api/products/:slug/review-eligibility
router.get('/:slug/review-eligibility', optionalAuth, async (req, res) => {
  try {
    const product = await Product.findOne({ slug: req.params.slug.toLowerCase() }).select('_id slug reviews').lean();
    if (!product) return res.status(404).json({ message: 'Product not found' });

    if (!req.user) {
      return res.json({ canReview: false, reason: 'not_logged_in' });
    }

    const alreadyReviewed = (product.reviews || []).some(
      (r) => r.user && String(r.user) === String(req.user._id)
    );
    if (alreadyReviewed) {
      return res.json({ canReview: false, reason: 'already_reviewed' });
    }

    const order = await findEligibleOrderForReview(req.user, product);
    if (!order) {
      return res.json({ canReview: false, reason: 'not_purchased' });
    }

    return res.json({
      canReview: true,
      reason: 'eligible',
      orderNumber: order.orderNumber,
      orderStatus: order.status,
    });
  } catch (err) {
    res.status(500).json({ message: 'Failed to check review eligibility', error: err.message });
  }
});

// POST /api/products/:slug/reviews — Only verified buyers can submit a review
router.post('/:slug/reviews', protect, async (req, res) => {
  try {
    const { rating, comment } = req.body;
    const product = await Product.findOne({ slug: req.params.slug.toLowerCase() });
    if (!product) return res.status(404).json({ message: 'Product not found' });

    if (!comment?.trim() || !rating) {
      return res.status(400).json({ message: 'Rating and review comment are required' });
    }

    const alreadyReviewed = product.reviews.some(
      (r) => r.user && String(r.user) === String(req.user._id)
    );
    if (alreadyReviewed) {
      return res.status(400).json({ message: 'You have already reviewed this product.' });
    }

    const order = await findEligibleOrderForReview(req.user, product);
    if (!order) {
      return res.status(403).json({
        message: 'Only customers who have purchased this product can write a review.',
      });
    }

    product.reviews.unshift({
      user: req.user._id,
      userName: req.user.name,
      rating: Math.min(5, Math.max(1, Number(rating))),
      comment: comment.trim(),
      verified: true,
    });

    product.reviewCount = product.reviews.length;
    const sum = product.reviews.reduce((acc, r) => acc + r.rating, 0);
    product.rating = Number((sum / product.reviews.length).toFixed(1));

    await product.save();
    res.status(201).json({ product });
  } catch (err) {
    res.status(500).json({ message: 'Failed to submit review', error: err.message });
  }
});

// POST /api/products/:slug/questions
router.post('/:slug/questions', optionalAuth, async (req, res) => {
  try {
    const { userName, question } = req.body;
    const product = await Product.findOne({ slug: req.params.slug.toLowerCase() });
    if (!product) return res.status(404).json({ message: 'Product not found' });

    const finalName = req.user?.name || (userName || '').trim() || 'Guest Customer';
    if (!question?.trim()) {
      return res.status(400).json({ message: 'Question is required' });
    }

    product.questions.unshift({
      userName: finalName,
      question: question.trim(),
      answer: '',
    });

    await product.save();
    res.status(201).json({ product });
  } catch (err) {
    res.status(500).json({ message: 'Failed to submit question', error: err.message });
  }
});

// Admin: POST /api/products
router.post('/', protect, adminOnly, async (req, res) => {
  try {
    const body = { ...req.body };
    const sku = (body.sku || '').trim() || `TP-${Math.floor(10000 + Math.random() * 90000)}`;

    let baseSlug = slugify(body.slug || body.name);
    if (!baseSlug) baseSlug = slugify(sku) || `product-${Date.now()}`;

    let slug = baseSlug;
    let suffix = 2;
    while (await Product.exists({ slug })) {
      slug = `${baseSlug}-${suffix++}`;
    }

    const stock = Math.max(0, Number(body.stock ?? 0));
    const status = stock === 0 && (!body.status || body.status === 'In Stock') ? 'Out of Stock' : body.status || 'In Stock';

    const product = await Product.create({
      ...body,
      slug,
      sku,
      stock,
      status,
      price: Number(body.price) || 0,
      regularPrice: Number(body.regularPrice) || Number(body.price) || 0,
      seo: buildAutoSeo(body, slug, sku),
    });
    res.status(201).json({ product });
  } catch (err) {
    res.status(400).json({ message: 'Failed to create product', error: err.message });
  }
});

// Admin: PUT /api/products/:id
router.put('/:id', protect, adminOnly, async (req, res) => {
  try {
    const existing = await Product.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: 'Product not found' });

    const body = { ...req.body };
    if (body.slug !== undefined) {
      let desiredSlug = slugify(body.slug || body.name || existing.name);
      if (!desiredSlug) desiredSlug = existing.slug;
      let uniqueSlug = desiredSlug;
      let suffix = 2;
      while (await Product.exists({ slug: uniqueSlug, _id: { $ne: existing._id } })) {
        uniqueSlug = `${desiredSlug}-${suffix++}`;
      }
      body.slug = uniqueSlug;
    }

    if (body.stock !== undefined) {
      body.stock = Math.max(0, Number(body.stock));
      if (body.stock === 0 && (body.status === 'In Stock' || (!body.status && existing.status === 'In Stock'))) {
        body.status = 'Out of Stock';
      } else if (body.stock > 0 && !body.status && existing.status === 'Out of Stock') {
        body.status = 'In Stock';
      }
    }

    if (body.seo) {
      const mergedForSeo = {
        name: body.name ?? existing.name,
        brand: body.brand ?? existing.brand,
        category: body.category ?? existing.category,
        subCategory: body.subCategory ?? existing.subCategory,
        price: body.price ?? existing.price,
        warranty: body.warranty ?? existing.warranty,
        description: body.description ?? existing.description,
        keyFeatures: body.keyFeatures ?? existing.keyFeatures,
        images: body.images ?? existing.images,
        seo: { ...(existing.seo?.toObject?.() || existing.seo || {}), ...body.seo },
      };
      body.seo = buildAutoSeo(mergedForSeo, body.slug || existing.slug, body.sku || existing.sku);
    }

    const product = await Product.findByIdAndUpdate(req.params.id, body, {
      new: true,
      runValidators: true,
    });
    res.json({ product });
  } catch (err) {
    res.status(400).json({ message: 'Failed to update product', error: err.message });
  }
});

// Admin: DELETE /api/products/:id
router.delete('/:id', protect, adminOnly, async (req, res) => {
  try {
    const product = await Product.findByIdAndDelete(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found' });
    res.json({ message: 'Product deleted', id: product._id });
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete product', error: err.message });
  }
});

export default router;
