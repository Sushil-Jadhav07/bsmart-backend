const mongoose = require('mongoose');
const Wishlist = require('../models/Wishlist');
const InfluencerProduct = require('../models/InfluencerProduct');
const InfluencerService = require('../models/InfluencerService');

const resolveMediaUrl = (fileName, fileUrl, baseUrl) => {
  const cloudfront = (process.env.R2_PUBLIC_BASE_URL || process.env.CLOUDFRONT_BASE_URL)
    ? (process.env.R2_PUBLIC_BASE_URL || process.env.CLOUDFRONT_BASE_URL).replace(/\/+$/, '')
    : null;
  if (fileUrl && fileUrl.startsWith('http')) return fileUrl;
  if (fileName) {
    const key = fileName.replace(/^\/+/, '');
    if (cloudfront) return `${cloudfront}/${key.startsWith('uploads/') ? key : `uploads/${key}`}`;
    return `${baseUrl}/${key.startsWith('uploads/') ? key : `uploads/${key}`}`;
  }
  return '';
};

const transformMedia = (doc, baseUrl) => {
  const obj = doc.toObject ? doc.toObject() : doc;
  obj.images = Array.isArray(obj.images)
    ? obj.images.map((img) => ({ ...img, fileUrl: resolveMediaUrl(img.fileName, img.fileUrl, baseUrl) }))
    : [];
  return obj;
};

// Every wishlist item's type/id, normalized — old entries have no
// `item_type` in the raw DB doc, but the schema default resolves it to
// 'product' on load (see Wishlist.js), and `product_id` is still how those
// were stored.
const normalizeEntry = (entry) => ({
  item_type: entry.item_type || 'product',
  id: entry.item_type === 'service' ? entry.service_id : entry.product_id,
  added_at: entry.added_at,
});

// Builds the wishlist response with live product/service data (dropping
// items whose listing is gone).
const buildWishlistResponse = async (wishlist, baseUrl) => {
  const entries = wishlist.items.map(normalizeEntry).filter((e) => e.id);
  const productIds = entries.filter((e) => e.item_type === 'product').map((e) => e.id);
  const serviceIds = entries.filter((e) => e.item_type === 'service').map((e) => e.id);

  const [products, services] = await Promise.all([
    productIds.length
      ? InfluencerProduct.find({ _id: { $in: productIds }, isDeleted: false }).populate('user_id', 'username full_name avatar_url').lean()
      : [],
    serviceIds.length
      ? InfluencerService.find({ _id: { $in: serviceIds }, isDeleted: false }).populate('user_id', 'username full_name avatar_url').lean()
      : [],
  ]);

  const productMap = Object.fromEntries(products.map((p) => [String(p._id), p]));
  const serviceMap = Object.fromEntries(services.map((s) => [String(s._id), s]));

  const items = entries
    .map((e) => {
      const doc = e.item_type === 'service' ? serviceMap[String(e.id)] : productMap[String(e.id)];
      if (!doc) return null;
      return { ...transformMedia(doc, baseUrl), item_type: e.item_type, wishlisted_at: e.added_at };
    })
    .filter(Boolean)
    .sort((a, b) => new Date(b.wishlisted_at) - new Date(a.wishlisted_at));

  const productItems = items.filter((i) => i.item_type === 'product');
  const serviceItems = items.filter((i) => i.item_type === 'service');

  // `products` kept as the product-only list for back-compat with existing
  // frontend code that only ever read this field; `services`/`items` are new.
  return { success: true, total: items.length, products: productItems, services: serviceItems, items };
};

// ─── Get current user's wishlist (full product/service data) ────────────────
exports.getWishlist = async (req, res) => {
  try {
    let wishlist = await Wishlist.findOne({ user_id: req.userId });
    if (!wishlist) wishlist = await Wishlist.create({ user_id: req.userId, items: [] });

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    return res.json(await buildWishlistResponse(wishlist, baseUrl));
  } catch (error) {
    console.error('[getWishlist]', error);
    return res.status(500).json({ message: 'Server error' });
  }
};

// ─── Add a product or service to the wishlist (idempotent) ──────────────────
exports.addItem = async (req, res) => {
  try {
    // Back-compat: a bare `{ product_id }` body (the only shape this ever
    // accepted before services were supported) is still treated as a product.
    const itemType = req.body.item_type === 'service' ? 'service' : 'product';
    const itemId = itemType === 'service' ? req.body.item_id : (req.body.item_id || req.body.product_id);

    if (!mongoose.Types.ObjectId.isValid(itemId)) {
      return res.status(400).json({ message: `Invalid ${itemType === 'service' ? 'service_id' : 'product_id'}` });
    }

    const Model = itemType === 'service' ? InfluencerService : InfluencerProduct;
    const doc = await Model.findOne({ _id: itemId, isDeleted: false });
    if (!doc) return res.status(404).json({ message: `${itemType === 'service' ? 'Service' : 'Product'} not found` });

    let wishlist = await Wishlist.findOne({ user_id: req.userId });
    if (!wishlist) wishlist = new Wishlist({ user_id: req.userId, items: [] });

    const alreadyIn = wishlist.items.some((i) => {
      const e = normalizeEntry(i);
      return e.item_type === itemType && String(e.id) === String(itemId);
    });
    if (!alreadyIn) {
      wishlist.items.push(itemType === 'service'
        ? { item_type: 'service', service_id: itemId }
        : { item_type: 'product', product_id: itemId });
      await wishlist.save();
    }

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    return res.json(await buildWishlistResponse(wishlist, baseUrl));
  } catch (error) {
    console.error('[addItem]', error);
    return res.status(500).json({ message: 'Server error' });
  }
};

// ─── Remove a product or service from the wishlist ───────────────────────────
exports.removeItem = async (req, res) => {
  try {
    // :itemType is optional in the route for back-compat with the old
    // product-only URL (/items/:productId) — defaults to 'product'.
    const itemType = req.params.itemType === 'service' ? 'service' : 'product';
    const itemId = req.params.itemId || req.params.productId;

    if (!mongoose.Types.ObjectId.isValid(itemId)) {
      return res.status(400).json({ message: 'Invalid ID' });
    }

    const wishlist = await Wishlist.findOne({ user_id: req.userId });
    if (!wishlist) return res.status(404).json({ message: 'Wishlist not found' });

    wishlist.items = wishlist.items.filter((i) => {
      const e = normalizeEntry(i);
      return !(e.item_type === itemType && String(e.id) === String(itemId));
    });
    await wishlist.save();

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    return res.json(await buildWishlistResponse(wishlist, baseUrl));
  } catch (error) {
    console.error('[removeItem]', error);
    return res.status(500).json({ message: 'Server error' });
  }
};

// ─── Clear the entire wishlist ────────────────────────────────────────────────
exports.clearWishlist = async (req, res) => {
  try {
    await Wishlist.findOneAndUpdate({ user_id: req.userId }, { items: [] }, { upsert: true });
    return res.json({ success: true, message: 'Wishlist cleared', total: 0, products: [], services: [], items: [] });
  } catch (error) {
    console.error('[clearWishlist]', error);
    return res.status(500).json({ message: 'Server error' });
  }
};
