'use strict';

const MarketplaceTag = require('../models/MarketplaceTag');
const InfluencerProduct = require('../models/InfluencerProduct');
const InfluencerService = require('../models/InfluencerService');
const sendNotification = require('../utils/sendNotification');

// GET /api/marketplace-tags?type=product|service
// Public — used by the buyer-facing listing badges and the seller-facing
// Add Product/Service forms. Only active tags.
exports.listTags = async (req, res) => {
  try {
    const { type } = req.query;
    const filter = { isActive: true };
    if (type) {
      if (!['product', 'service'].includes(type)) {
        return res.status(400).json({ message: 'type must be "product" or "service"' });
      }
      filter.type = type;
    }
    const tags = await MarketplaceTag.find(filter).sort({ name: 1 }).lean();
    res.json({ tags });
  } catch (error) {
    console.error('[MarketplaceTag] listTags error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// POST /api/marketplace-tags — admin only
exports.createTag = async (req, res) => {
  try {
    const { name, type, color = '' } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ message: 'name is required' });
    }
    if (!['product', 'service'].includes(type)) {
      return res.status(400).json({ message: 'type must be "product" or "service"' });
    }

    const existing = await MarketplaceTag.findOne({ name: String(name).trim(), type });
    if (existing) {
      return res.status(409).json({ message: `A ${type} tag named "${name}" already exists` });
    }

    const tag = await MarketplaceTag.create({ name: String(name).trim(), type, color });
    res.status(201).json({ tag });
  } catch (error) {
    console.error('[MarketplaceTag] createTag error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// PUT /api/marketplace-tags/:id — admin only
// Renaming moves every listing's reference to the old name — a rename and a
// delete are the same event from a listing's point of view: the tag string
// it had no longer exists — handled the same way below.
exports.updateTag = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, color, isActive } = req.body;

    const tag = await MarketplaceTag.findById(id);
    if (!tag) return res.status(404).json({ message: 'Tag not found' });

    const oldName = tag.name;
    if (name !== undefined && String(name).trim() && String(name).trim() !== oldName) {
      tag.name = String(name).trim();
    }
    if (color !== undefined) tag.color = color;
    if (isActive !== undefined) tag.isActive = Boolean(isActive);
    await tag.save();

    if (tag.name !== oldName) {
      await removeTagFromListings(req.app, { name: oldName, type: tag.type });
    }

    res.json({ tag });
  } catch (error) {
    console.error('[MarketplaceTag] updateTag error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// DELETE /api/marketplace-tags/:id — admin only
//
// Deleting a tag never deactivates or hides the listings that were using
// it — they stay exactly as listed, just with this one tag pulled out of
// their `tags` array (any other tags they have stay put, and having zero
// tags left is a perfectly normal state since tags are optional). Each
// affected owner gets an in-app notification.
exports.deleteTag = async (req, res) => {
  try {
    const { id } = req.params;
    const tag = await MarketplaceTag.findById(id);
    if (!tag) return res.status(404).json({ message: 'Tag not found' });

    const affected = await removeTagFromListings(req.app, { name: tag.name, type: tag.type });
    await tag.deleteOne();

    res.json({ message: 'Tag deleted', affected_listings: affected });
  } catch (error) {
    console.error('[MarketplaceTag] deleteTag error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// Pulls `name` out of `tags` on every active listing of the given type that
// had it, and notifies each owner once (not once per listing).
async function removeTagFromListings(app, { name, type }) {
  const Model = type === 'product' ? InfluencerProduct : InfluencerService;
  const listings = await Model.find({ tags: name, isDeleted: { $ne: true } })
    .select('_id name user_id')
    .lean();
  if (!listings.length) return 0;

  await Model.updateMany(
    { tags: name, isDeleted: { $ne: true } },
    { $pull: { tags: name } }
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
      type: 'tag_removed',
      message: `The tag "${name}" was removed, so it's no longer on ${summary}.`,
      link,
    }).catch(() => {});
  }

  return listings.length;
}
