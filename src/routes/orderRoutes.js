import express from 'express';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Coupon, { isCouponExpired } from '../models/Coupon.js';
import { protect, optionalAuth, adminOnly } from '../middleware/auth.js';

const router = express.Router();

async function calculateCoupon(code, subtotal, deliveryFee) {
  if (!code) return { valid: false, discount: 0, freeShipping: false, message: 'No coupon provided' };
  if (!Number.isFinite(subtotal) || subtotal < 0 || !Number.isFinite(deliveryFee) || deliveryFee < 0) {
    return { valid: false, discount: 0, freeShipping: false, message: 'Invalid order amount' };
  }

  const coupon = await Coupon.findOne({ code: code.trim().toUpperCase() });
  if (!coupon || !coupon.active) {
    return { valid: false, discount: 0, freeShipping: false, message: 'Invalid or inactive coupon code' };
  }
  if (isCouponExpired(coupon.validUntil)) {
    return { valid: false, discount: 0, freeShipping: false, message: 'This coupon has expired' };
  }
  if (coupon.usageLimit > 0 && coupon.usageCount >= coupon.usageLimit) {
    return { valid: false, discount: 0, freeShipping: false, message: 'This coupon has reached its usage limit' };
  }
  if (subtotal < (coupon.minOrder || 0)) {
    return {
      valid: false,
      discount: 0,
      freeShipping: false,
      message: `Minimum order of ৳${coupon.minOrder.toLocaleString()} required for ${coupon.code}`,
    };
  }
  if (coupon.type === 'shipping') {
    return {
      valid: true,
      discount: deliveryFee,
      freeShipping: true,
      coupon,
      message: `${coupon.code} applied: Free Delivery!`,
    };
  }
  const requestedDiscount =
    coupon.type === 'percent'
      ? Math.min(Math.round((subtotal * coupon.value) / 100), coupon.maxDiscount > 0 ? coupon.maxDiscount : Infinity)
      : coupon.value;
  const discount = Math.min(subtotal, Math.max(0, requestedDiscount));

  return {
    valid: true,
    discount,
    freeShipping: false,
    coupon,
    message: `${coupon.code} applied: Saved ৳${discount.toLocaleString()}!`,
  };
}

// POST /api/orders/validate-coupon
router.post('/validate-coupon', async (req, res) => {
  try {
    const { code, subtotal = 0, deliveryFee = 60 } = req.body;
    const result = await calculateCoupon(code, Number(subtotal), Number(deliveryFee));
    if (!result.valid) {
      return res.status(400).json(result);
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ message: 'Failed to validate coupon', error: err.message });
  }
});

// POST /api/orders
router.post('/', optionalAuth, async (req, res) => {
  let couponReservationId = null;
  try {
    const { customer, items, couponCode, paymentMethod = 'COD', transactionId = '' } = req.body;

    if (!customer?.name || !customer?.phone || !customer?.address) {
      return res.status(400).json({ message: 'Customer name, phone, and address are required' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: 'Order must contain at least one item' });
    }

    // Re-verify prices & stock from MongoDB so client cannot tamper with prices
    const verifiedItems = [];
    for (const item of items) {
      const qty = Math.max(1, Number(item.quantity) || 1);
      if (item.product) {
        const dbProd = await Product.findById(item.product).catch(() => null);
        if (dbProd) {
          if (
            dbProd.status !== 'Pre-Order' &&
            (dbProd.status === 'Out of Stock' || qty > dbProd.stock)
          ) {
            return res.status(400).json({
              message:
                dbProd.status === 'Out of Stock' || dbProd.stock <= 0
                  ? `"${dbProd.name}" is currently out of stock.`
                  : `Only ${dbProd.stock} unit(s) available for "${dbProd.name}".`,
            });
          }
          verifiedItems.push({
            product: dbProd._id,
            name: dbProd.name,
            slug: dbProd.slug,
            image: dbProd.images?.[0] || item.image || '',
            price: dbProd.price,
            quantity: qty,
          });
          continue;
        }
      }
      verifiedItems.push({
        product: item.product || undefined,
        name: item.name,
        slug: item.slug,
        image: item.image || '',
        price: Math.max(0, Number(item.price) || 0),
        quantity: qty,
      });
    }

    const subtotal = verifiedItems.reduce((sum, i) => sum + Number(i.price) * Number(i.quantity), 0);
    let deliveryFee = 60;
    if (customer.deliveryZone === 'outside_dhaka') deliveryFee = 120;
    if (customer.deliveryZone === 'store_pickup') deliveryFee = 0;

    let discount = 0;
    let appliedCode = '';
    if (couponCode) {
      const couponResult = await calculateCoupon(couponCode, subtotal, deliveryFee);
      if (!couponResult.valid) {
        return res.status(400).json({ message: couponResult.message });
      }

      const reservationFilter = { _id: couponResult.coupon._id, active: true };
      if (couponResult.coupon.usageLimit > 0) {
        reservationFilter.usageLimit = couponResult.coupon.usageLimit;
        reservationFilter.usageCount = { $lt: couponResult.coupon.usageLimit };
      } else {
        reservationFilter.usageLimit = 0;
      }

      const reservedCoupon = await Coupon.findOneAndUpdate(
        reservationFilter,
        { $inc: { usageCount: 1 } },
        { new: true }
      );
      if (!reservedCoupon) {
        return res.status(409).json({ message: 'This coupon is no longer available. Please apply it again.' });
      }

      couponReservationId = reservedCoupon._id;
      discount = couponResult.discount;
      appliedCode = reservedCoupon.code;
    }

    const total = Math.max(0, subtotal + deliveryFee - discount);
    const orderNumber = `TP-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 90000)}`;

    const order = await Order.create({
      orderNumber,
      user: req.user?._id || null,
      customer,
      items: verifiedItems,
      subtotal,
      discount,
      couponCode: appliedCode,
      deliveryFee,
      total,
      paymentMethod,
      paymentStatus: 'Pending',
      transactionId,
      status: 'Confirmed',
      timeline: [
        {
          status: 'Pending',
          note: 'Order received by Business Story BD system',
          timestamp: new Date(),
        },
        {
          status: 'Confirmed',
          note:
            paymentMethod === 'COD'
              ? 'Order confirmed for Cash on Delivery. Preparing dispatch.'
              : `Order received via ${paymentMethod}${transactionId ? ` (TrxID: ${transactionId})` : ''}. Payment is pending verification.`,
          timestamp: new Date(),
        },
      ],
    });
    couponReservationId = null;

    // Decrement stock safely and update status if 0
    for (const item of verifiedItems) {
      if (item.product) {
        const prod = await Product.findById(item.product).catch(() => null);
        if (prod) {
          prod.stock = Math.max(0, prod.stock - Math.abs(Number(item.quantity) || 1));
          if (prod.stock === 0 && prod.status === 'In Stock') prod.status = 'Out of Stock';
          await prod.save().catch(() => {});
        }
      }
    }

    res.status(201).json({ order });
  } catch (err) {
    if (couponReservationId) {
      try {
        await Coupon.updateOne(
          { _id: couponReservationId, usageCount: { $gt: 0 } },
          { $inc: { usageCount: -1 } }
        );
      } catch (rollbackError) {
        console.error('Failed to release coupon usage after order creation failed:', rollbackError);
      }
    }
    res.status(500).json({ message: 'Failed to place order', error: err.message });
  }
});

// GET /api/orders/track/:orderNumber
router.get('/track/:orderNumber', async (req, res) => {
  try {
    const order = await Order.findOne({
      orderNumber: req.params.orderNumber.trim().toUpperCase(),
    });
    if (!order) {
      return res.status(404).json({ message: 'Order not found. Please verify your Order ID.' });
    }
    res.json({ order });
  } catch (err) {
    res.status(500).json({ message: 'Failed to track order', error: err.message });
  }
});

// GET /api/orders/my
router.get('/my', protect, async (req, res) => {
  try {
    const orders = await Order.find({ user: req.user._id }).sort({ createdAt: -1 });
    res.json({ orders });
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch orders', error: err.message });
  }
});

// Admin: GET /api/orders/stats/summary
router.get('/stats/summary', protect, adminOnly, async (req, res) => {
  try {
    const [totalOrders, totalProducts, lowStockProducts, orders] = await Promise.all([
      Order.countDocuments(),
      Product.countDocuments(),
      Product.countDocuments({ stock: { $lte: 5 } }),
      Order.find().select('total status createdAt').lean(),
    ]);

    const totalRevenue = orders
      .filter((o) => o.status !== 'Cancelled')
      .reduce((sum, o) => sum + (o.total || 0), 0);

    const statusBreakdown = orders.reduce((acc, o) => {
      acc[o.status] = (acc[o.status] || 0) + 1;
      return acc;
    }, {});

    res.json({
      totalOrders,
      totalProducts,
      lowStockProducts,
      totalRevenue,
      statusBreakdown,
    });
  } catch (err) {
    res.status(500).json({ message: 'Failed to compute stats', error: err.message });
  }
});

// Admin: GET /api/orders
router.get('/', protect, adminOnly, async (req, res) => {
  try {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.paymentMethod) filter.paymentMethod = req.query.paymentMethod;
    if (req.query.search && req.query.search.trim()) {
      const rx = new RegExp(req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [
        { orderNumber: rx },
        { 'customer.name': rx },
        { 'customer.phone': rx },
        { 'customer.city': rx },
      ];
    }
    const orders = await Order.find(filter).sort({ createdAt: -1 }).limit(200);
    res.json({ orders });
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch orders', error: err.message });
  }
});

// Admin: PUT /api/orders/:id/status
router.put('/:id/status', protect, adminOnly, async (req, res) => {
  try {
    const { status, note, paymentStatus, transactionId } = req.body;
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    if (status) {
      order.status = status;
      order.timeline.push({
        status,
        note: note?.trim() || `Order status updated to ${status} by Admin`,
        timestamp: new Date(),
      });
      if (status === 'Delivered' && !paymentStatus) order.paymentStatus = 'Paid';
    }
    if (paymentStatus && ['Pending', 'Paid', 'Failed'].includes(paymentStatus)) {
      order.paymentStatus = paymentStatus;
    }
    if (transactionId !== undefined) {
      order.transactionId = transactionId;
    }

    await order.save();
    res.json({ order });
  } catch (err) {
    res.status(500).json({ message: 'Failed to update status', error: err.message });
  }
});

export default router;
