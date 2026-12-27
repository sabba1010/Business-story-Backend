import express from 'express';
import Product from '../models/Product.js';
import Category from '../models/Category.js';
import { CATEGORY_TREE } from './storeRoutes.js';

const router = express.Router();

const escapeRegex = (str = '') => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const escapeXml = (str = '') =>
  String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const getSiteUrl = () =>
  (process.env.SITE_URL || process.env.CLIENT_URL || 'https://businessstorybd.com').replace(/\/+$/, '');

function buildProductJsonLd(product, siteUrl) {
  const availability =
    product.status === 'In Stock'
      ? 'https://schema.org/InStock'
      : product.status === 'Pre-Order'
      ? 'https://schema.org/PreOrder'
      : 'https://schema.org/OutOfStock';

  const productUrl = product.seo?.canonicalUrl || `${siteUrl}/product/${product.slug}`;
  const images = (product.images || []).filter(Boolean);
  const ogImg = product.seo?.ogImage || images[0] || `${siteUrl}/og-business-story-bd.png`;

  const schema = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    url: productUrl,
    sku: product.sku,
    mpn: product.seo?.mpn || product.sku,
    ...(product.seo?.gtin ? { gtin: product.seo.gtin } : {}),
    description:
      product.seo?.metaDescription ||
      product.description ||
      (product.keyFeatures || []).join('. '),
    image: images.length > 0 ? images : [ogImg],
    brand: {
      '@type': 'Brand',
      name: product.brand,
    },
    category: [product.category, product.subCategory].filter(Boolean).join(' > '),
    offers: {
      '@type': 'Offer',
      url: productUrl,
      priceCurrency: 'BDT',
      price: Number(product.price) || 0,
      itemCondition: 'https://schema.org/NewCondition',
      availability,
      seller: {
        '@type': 'Organization',
        name: 'Business Story BD',
        url: siteUrl,
      },
    },
  };

  if (product.reviewCount > 0 && product.rating > 0) {
    schema.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: product.rating,
      reviewCount: product.reviewCount,
      bestRating: 5,
      worstRating: 1,
    };
  }

  const breadcrumbItems = [
    { '@type': 'ListItem', position: 1, name: 'Home', item: `${siteUrl}/` },
    {
      '@type': 'ListItem',
      position: 2,
      name: product.category,
      item: `${siteUrl}/products?category=${encodeURIComponent(product.category)}`,
    },
  ];
  if (product.subCategory) {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: 3,
      name: product.subCategory,
      item: `${siteUrl}/products?category=${encodeURIComponent(product.category)}&subCategory=${encodeURIComponent(product.subCategory)}`,
    });
  }
  breadcrumbItems.push({
    '@type': 'ListItem',
    position: breadcrumbItems.length + 1,
    name: product.name,
    item: productUrl,
  });

  return [
    schema,
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: breadcrumbItems,
    },
  ];
}

// GET /sitemap.xml
router.get('/sitemap.xml', async (req, res) => {
  try {
    const siteUrl = getSiteUrl();
    const products = await Product.find({
      'seo.robots': { $not: /noindex/i },
    })
      .select('slug name images seo updatedAt')
      .sort({ updatedAt: -1 })
      .lean();

    const staticPages = [
      { loc: '/', changefreq: 'daily', priority: '1.0' },
      { loc: '/products', changefreq: 'daily', priority: '0.9' },
      { loc: '/pc-builder', changefreq: 'weekly', priority: '0.9' },
      { loc: '/compare', changefreq: 'weekly', priority: '0.7' },
      { loc: '/offers', changefreq: 'daily', priority: '0.8' },
      { loc: '/branches', changefreq: 'monthly', priority: '0.7' },
      { loc: '/track-order', changefreq: 'monthly', priority: '0.5' },
    ];

    const customCategories = await Category.find({ active: true }).select('name subCategories').lean();
    const categoryUrls = [...CATEGORY_TREE, ...customCategories].flatMap((cat) => [
      {
        loc: `/products?category=${encodeURIComponent(cat.name)}`,
        changefreq: 'daily',
        priority: '0.8',
      },
      ...(cat.subCategories || []).map((sub) => ({
        loc: `/products?category=${encodeURIComponent(cat.name)}&subCategory=${encodeURIComponent(sub)}`,
        changefreq: 'daily',
        priority: '0.7',
      })),
    ]);

    const today = new Date().toISOString().split('T')[0];

    const xmlEntries = [
      ...staticPages.map(
        (p) => `  <url>
    <loc>${escapeXml(siteUrl + p.loc)}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${p.changefreq}</changefreq>
    <priority>${p.priority}</priority>
  </url>`
      ),
      ...categoryUrls.map(
        (c) => `  <url>
    <loc>${escapeXml(siteUrl + c.loc)}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${c.changefreq}</changefreq>
    <priority>${c.priority}</priority>
  </url>`
      ),
      ...products.map((prod) => {
        const lastmod = new Date(prod.updatedAt || Date.now()).toISOString().split('T')[0];
        const firstImg = prod.seo?.ogImage || prod.images?.[0];
        const imgTag = firstImg
          ? `\n    <image:image>
      <image:loc>${escapeXml(firstImg)}</image:loc>
      <image:title>${escapeXml(prod.seo?.imageAlt || prod.name)}</image:title>
    </image:image>`
          : '';
        return `  <url>
    <loc>${escapeXml(`${siteUrl}/product/${prod.slug}`)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.9</priority>${imgTag}
  </url>`;
      }),
    ].join('\n');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${xmlEntries}
</urlset>`;

    res.set('Content-Type', 'application/xml; charset=utf-8');
    res.send(xml);
  } catch (err) {
    res.status(500).send(`<!-- Sitemap generation failed: ${err.message} -->`);
  }
});

// GET /robots.txt
router.get('/robots.txt', (req, res) => {
  const siteUrl = getSiteUrl();
  const txt = `User-agent: *
Allow: /
Disallow: /admin
Disallow: /account
Disallow: /checkout
Disallow: /cart
Disallow: /api/admin

Sitemap: ${siteUrl}/sitemap.xml
`;
  res.set('Content-Type', 'text/plain; charset=utf-8');
  res.send(txt);
});

// GET /api/seo/site — Global site SEO metadata for businessstorybd.com
router.get('/api/seo/site', (req, res) => {
  const siteUrl = getSiteUrl();
  res.json({
    brandName: 'Business Story BD',
    domain: siteUrl,
    logoUrl: `${siteUrl}/logo-business-story-bd.png`,
    ogImageUrl: `${siteUrl}/og-business-story-bd.png`,
    sitemapUrl: `${siteUrl}/sitemap.xml`,
    robotsUrl: `${siteUrl}/robots.txt`,
  });
});

// GET /api/seo/product/:slug — JSON metadata + Product & Breadcrumb JSON-LD schema
router.get('/api/seo/product/:slug', async (req, res) => {
  try {
    const product = await Product.findOne({ slug: req.params.slug.toLowerCase() }).lean();
    if (!product) return res.status(404).json({ message: 'Product not found' });

    const siteUrl = getSiteUrl();
    const title = product.seo?.metaTitle || `${product.name} Price in Bangladesh | Business Story BD`;
    const description =
      product.seo?.metaDescription ||
      `Buy ${product.name} at ৳${Number(product.price).toLocaleString('en-IN')} in Bangladesh with ${product.warranty} from Business Story BD.`;
    const canonical = product.seo?.canonicalUrl || `${siteUrl}/product/${product.slug}`;
    const image = product.seo?.ogImage || product.images?.[0] || `${siteUrl}/og-business-story-bd.png`;

    res.json({
      title,
      description,
      keywords: product.seo?.metaKeywords || [],
      canonical,
      image,
      imageAlt: product.seo?.imageAlt || `${product.name} - Business Story BD`,
      robots: product.seo?.robots || 'index, follow',
      jsonLd: buildProductJsonLd(product, siteUrl),
    });
  } catch (err) {
    res.status(500).json({ message: 'Failed to generate product SEO', error: err.message });
  }
});

// GET /api/seo/share/:slug — Crawler-friendly HTML preview page (Open Graph + JSON-LD)
router.get('/api/seo/share/:slug', async (req, res) => {
  try {
    const product = await Product.findOne({ slug: req.params.slug.toLowerCase() }).lean();
    if (!product) return res.status(404).send('<h1>Product not found</h1>');

    const siteUrl = getSiteUrl();
    const title = escapeXml(product.seo?.metaTitle || `${product.name} Price in Bangladesh | Business Story BD`);
    const desc = escapeXml(
      product.seo?.metaDescription ||
        `Buy ${product.name} at ৳${Number(product.price).toLocaleString('en-IN')} in Bangladesh from Business Story BD.`
    );
    const keywords = escapeXml((product.seo?.metaKeywords || []).join(', '));
    const canonical = escapeXml(product.seo?.canonicalUrl || `${siteUrl}/product/${product.slug}`);
    const image = escapeXml(product.seo?.ogImage || product.images?.[0] || `${siteUrl}/og-business-story-bd.png`);
    const robots = escapeXml(product.seo?.robots || 'index, follow');
    const jsonLd = JSON.stringify(buildProductJsonLd(product, siteUrl));

    res.set('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${title}</title>
  <meta name="description" content="${desc}" />
  <meta name="keywords" content="${keywords}" />
  <meta name="robots" content="${robots}" />
  <link rel="canonical" href="${canonical}" />
  <meta property="og:type" content="product" />
  <meta property="og:site_name" content="Business Story BD" />
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${desc}" />
  <meta property="og:url" content="${canonical}" />
  <meta property="og:image" content="${image}" />
  <meta property="product:price:amount" content="${Number(product.price) || 0}" />
  <meta property="product:price:currency" content="BDT" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${title}" />
  <meta name="twitter:description" content="${desc}" />
  <meta name="twitter:image" content="${image}" />
  <script type="application/ld+json">${jsonLd}</script>
  <meta http-equiv="refresh" content="0;url=${canonical}" />
</head>
<body>
  <p>Redirecting to <a href="${canonical}">${title}</a>...</p>
</body>
</html>`);
  } catch {
    res.status(500).send('Internal server error');
  }
});

// Helper: build SEO metadata + JSON-LD for a category or sub-category page
async function buildCategorySeoPayload(categoryName, subCategoryName, siteUrl) {
  let catObj = CATEGORY_TREE.find(
    (c) => c.name.toLowerCase() === String(categoryName || '').toLowerCase()
  );
  if (!catObj && categoryName) {
    catObj = await Category.findOne({
      active: true,
      name: new RegExp(`^${escapeRegex(categoryName)}$`, 'i'),
    }).lean();
  }
  const resolvedCat = catObj?.name || categoryName || '';
  const resolvedSub = subCategoryName || '';

  const filter = {};
  if (resolvedCat) filter.category = new RegExp(`^${escapeRegex(resolvedCat)}$`, 'i');
  if (resolvedSub) filter.subCategory = new RegExp(`^${escapeRegex(resolvedSub)}$`, 'i');

  const [products, total] = await Promise.all([
    Product.find(filter).select('name slug price images').sort({ featured: -1, createdAt: -1 }).limit(12).lean(),
    Product.countDocuments(filter),
  ]);

  const label = resolvedSub ? `${resolvedSub}` : resolvedCat || 'Tech Products';
  const title = `${label} Price in Bangladesh | Business Story BD`.slice(0, 70);
  const subListText = catObj?.subCategories?.slice(0, 5).join(', ');
  const description = resolvedSub
    ? `Buy authentic ${resolvedSub} in Bangladesh at the best cash discount prices from Business Story BD (businessstorybd.com). Official warranty & express delivery.`
    : `Explore ${total} official ${label} products in Bangladesh${subListText ? ` including ${subListText}` : ''}. Best prices, 0% EMI & nationwide delivery at Business Story BD.`;

  const params = new URLSearchParams();
  if (resolvedCat) params.set('category', resolvedCat);
  if (resolvedSub) params.set('subCategory', resolvedSub);
  const qs = params.toString();
  const canonical = `${siteUrl}/products${qs ? `?${qs}` : ''}`;

  const keywords = [
    `${label} price in bd`,
    `${label} price in bangladesh`,
    resolvedCat,
    resolvedSub,
    'Business Story BD',
    'businessstorybd.com',
  ].filter(Boolean);

  const breadcrumbItems = [
    { '@type': 'ListItem', position: 1, name: 'Home', item: `${siteUrl}/` },
    { '@type': 'ListItem', position: 2, name: 'Products', item: `${siteUrl}/products` },
  ];
  if (resolvedCat) {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: 3,
      name: resolvedCat,
      item: `${siteUrl}/products?category=${encodeURIComponent(resolvedCat)}`,
    });
  }
  if (resolvedSub) {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: breadcrumbItems.length + 1,
      name: resolvedSub,
      item: canonical,
    });
  }

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      description,
      url: canonical,
      numberOfItems: total,
      isPartOf: { '@type': 'WebSite', name: 'Business Story BD', url: siteUrl },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: breadcrumbItems,
    },
    ...(products.length > 0
      ? [
          {
            '@context': 'https://schema.org',
            '@type': 'ItemList',
            name: `${label} Price in Bangladesh`,
            numberOfItems: products.length,
            itemListElement: products.map((p, idx) => ({
              '@type': 'ListItem',
              position: idx + 1,
              url: `${siteUrl}/product/${p.slug}`,
              name: p.name,
            })),
          },
        ]
      : []),
  ];

  return {
    title,
    description,
    keywords,
    canonical,
    image: products[0]?.images?.[0] || `${siteUrl}/og-business-story-bd.png`,
    total,
    jsonLd,
  };
}

// GET /api/seo/category/:category?subCategory=...
router.get('/api/seo/category/:category', async (req, res) => {
  try {
    const payload = await buildCategorySeoPayload(
      req.params.category,
      req.query.subCategory || '',
      getSiteUrl()
    );
    res.json(payload);
  } catch (err) {
    res.status(500).json({ message: 'Failed to generate category SEO', error: err.message });
  }
});

// GET /api/seo/category-share/:category?subCategory=... (Crawler-friendly OG HTML)
router.get('/api/seo/category-share/:category', async (req, res) => {
  try {
    const payload = await buildCategorySeoPayload(
      req.params.category,
      req.query.subCategory || '',
      getSiteUrl()
    );
    const title = escapeXml(payload.title);
    const desc = escapeXml(payload.description);
    const keywords = escapeXml(payload.keywords.join(', '));
    const canonical = escapeXml(payload.canonical);
    const image = escapeXml(payload.image);
    const jsonLd = JSON.stringify(payload.jsonLd);

    res.set('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${title}</title>
  <meta name="description" content="${desc}" />
  <meta name="keywords" content="${keywords}" />
  <meta name="robots" content="index, follow" />
  <link rel="canonical" href="${canonical}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Business Story BD" />
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${desc}" />
  <meta property="og:url" content="${canonical}" />
  <meta property="og:image" content="${image}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${title}" />
  <meta name="twitter:description" content="${desc}" />
  <meta name="twitter:image" content="${image}" />
  <script type="application/ld+json">${jsonLd}</script>
  <meta http-equiv="refresh" content="0;url=${canonical}" />
</head>
<body>
  <p>Redirecting to <a href="${canonical}">${title}</a>...</p>
</body>
</html>`);
  } catch {
    res.status(500).send('Internal server error');
  }
});

export default router;
