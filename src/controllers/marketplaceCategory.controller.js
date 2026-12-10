'use strict';

const MarketplaceCategory = require('../models/MarketplaceCategory');
const InfluencerProduct = require('../models/InfluencerProduct');
const InfluencerService = require('../models/InfluencerService');
const sendNotification = require('../utils/sendNotification');
const { getFileUrl, getFileName } = require('../config/multer');

// Required tile image size — enforced client-side in the dashboard upload
// form (see bsmart_dashboard_dev's MarketplaceCategories.jsx), not here;
// kept as a named constant so both ends can reference the same number if
// this ever changes.
exports.CATEGORY_IMAGE_SIZE = 400;

// POST /api/marketplace-categories/upload — admin only
exports.uploadCategoryImage = (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Please upload an image file' });
    }
    const media = { url: getFileUrl(req, req.file), type: 'image' };
    return res.json({ success: true, message: 'Image uploaded successfully', fileName: getFileName(req.file), media });
  } catch (error) {
    console.error('[MarketplaceCategory] uploadCategoryImage error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// GET /api/marketplace-categories?type=product|service
// Public — used by both the buyer-facing category tiles and the
// seller-facing Add Product/Service forms. Only active categories.
exports.listCategories = async (req, res) => {
  try {
    const { type } = req.query;
    const filter = { isActive: true };
    if (type) {
      if (!['product', 'service'].includes(type)) {
        return res.status(400).json({ message: 'type must be "product" or "service"' });
      }
      filter.type = type;
    }
    const categories = await MarketplaceCategory.find(filter).sort({ name: 1 }).lean();
    res.json({ categories });
  } catch (error) {
    console.error('[MarketplaceCategory] listCategories error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// POST /api/marketplace-categories — admin only
exports.createCategory = async (req, res) => {
  try {
    const { name, type, icon = '', color = '' } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ message: 'name is required' });
    }
    if (!['product', 'service'].includes(type)) {
      return res.status(400).json({ message: 'type must be "product" or "service"' });
    }

    const existing = await MarketplaceCategory.findOne({ name: String(name).trim(), type });
    if (existing) {
      return res.status(409).json({ message: `A ${type} category named "${name}" already exists` });
    }

    const data = { name: String(name).trim(), type, icon, color };
    if (req.body.image?.fileName) data.image = { fileName: req.body.image.fileName, fileUrl: req.body.image.fileUrl || '' };

    const category = await MarketplaceCategory.create(data);
    res.status(201).json({ category });
  } catch (error) {
    console.error('[MarketplaceCategory] createCategory error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// PUT /api/marketplace-categories/:id — admin only
// Renaming does NOT update products/services already using the old name —
// those listings get the same "now uncategorized, please update" treatment
// as a delete would (a rename and a delete are the same event from a
// listing's point of view: the category string it was saved under no
// longer exists), handled the same way below.
exports.updateCategory = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, icon, color, isActive, image } = req.body;

    const category = await MarketplaceCategory.findById(id);
    if (!category) return res.status(404).json({ message: 'Category not found' });

    const oldName = category.name;
    if (name !== undefined && String(name).trim() && String(name).trim() !== oldName) {
      category.name = String(name).trim();
    }
    if (icon !== undefined) category.icon = icon;
    if (color !== undefined) category.color = color;
    if (isActive !== undefined) category.isActive = Boolean(isActive);
    if (image !== undefined) {
      category.image = image?.fileName ? { fileName: image.fileName, fileUrl: image.fileUrl || '' } : { fileName: '', fileUrl: '' };
    }
    await category.save();

    if (category.name !== oldName) {
      await orphanListingsForCategory(req.app, { name: oldName, type: category.type });
    }

    res.json({ category });
  } catch (error) {
    console.error('[MarketplaceCategory] updateCategory error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// DELETE /api/marketplace-categories/:id — admin only
//
// Deleting a category never deactivates or hides the listings that were
// using it — they stay exactly as listed (active/inactive/draft status
// untouched), just with their `category` field cleared, so they show up
// as "uncategorized" instead of disappearing. Each affected owner gets an
// in-app notification telling them to pick a new category.
exports.deleteCategory = async (req, res) => {
  try {
    const { id } = req.params;
    const category = await MarketplaceCategory.findById(id);
    if (!category) return res.status(404).json({ message: 'Category not found' });

    const affected = await orphanListingsForCategory(req.app, { name: category.name, type: category.type });
    await category.deleteOne();

    res.json({ message: 'Category deleted', affected_listings: affected });
  } catch (error) {
    console.error('[MarketplaceCategory] deleteCategory error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// Clears `category` on every active listing of the given type that was
// using this name, and notifies each owner once (not once per listing, if
// a seller has several affected products/services).
async function orphanListingsForCategory(app, { name, type }) {
  const Model = type === 'product' ? InfluencerProduct : InfluencerService;
  const listings = await Model.find({ category: name, isDeleted: { $ne: true } })
    .select('_id name user_id')
    .lean();
  if (!listings.length) return 0;

  await Model.updateMany(
    { category: name, isDeleted: { $ne: true } },
    { $set: { category: '' } }
  );

  const byOwner = new Map();
  for (const listing of listings) {
    const ownerId = String(listing.user_id);
    if (!byOwner.has(ownerId)) byOwner.set(ownerId, []);
    byOwner.get(ownerId).push(listing.name);
  }

  const kind = type === 'product' ? 'product' : 'service';
  const link = type === 'product' ? '/market/my-store/products' : '/market/my-store/services';
  for (const [ownerId, names] of byOwner) {
    const summary = names.length === 1
      ? `your ${kind} "${names[0]}"`
      : `${names.length} of your ${kind}s`;
    sendNotification(app, {
      recipient: ownerId,
      type: 'category_removed',
      message: `The category "${name}" was removed, so ${summary} no longer has a category. Update it for better visibility in the marketplace.`,
      link,
    }).catch(() => {});
  }

  return listings.length;
}
