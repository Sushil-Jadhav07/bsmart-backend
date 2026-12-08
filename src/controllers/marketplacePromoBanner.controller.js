'use strict';

const MarketplacePromoBanner = require('../models/MarketplacePromoBanner');
const { getFileUrl, getFileName } = require('../config/multer');

// GET /api/marketplace-banners — public, only active banners, sorted for display
exports.listBanners = async (_req, res) => {
  try {
    const banners = await MarketplacePromoBanner.find({ isActive: true }).sort({ order: 1, createdAt: 1 }).lean();
    res.json({ banners });
  } catch (error) {
    console.error('[MarketplacePromoBanner] listBanners error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// GET /api/marketplace-banners/admin/all — admin only, every banner regardless of isActive
exports.listAllBanners = async (_req, res) => {
  try {
    const banners = await MarketplacePromoBanner.find({}).sort({ order: 1, createdAt: 1 }).lean();
    res.json({ banners });
  } catch (error) {
    console.error('[MarketplacePromoBanner] listAllBanners error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// POST /api/marketplace-banners/upload — admin only
exports.uploadBannerImage = (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Please upload an image file' });
    }
    const media = { url: getFileUrl(req, req.file), type: req.file.mimetype?.startsWith('video/') ? 'video' : 'image' };
    return res.json({ success: true, message: 'Image uploaded successfully', fileName: getFileName(req.file), media });
  } catch (error) {
    console.error('[MarketplacePromoBanner] uploadBannerImage error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const ALLOWED_FIELDS = ['title', 'highlight', 'description', 'ctaText', 'ctaLink', 'backgroundColor', 'theme', 'size', 'order', 'isActive'];

// POST /api/marketplace-banners — admin only
exports.createBanner = async (req, res) => {
  try {
    const { title, highlight, ctaLink } = req.body;
    if (!title || !String(title).trim()) return res.status(400).json({ message: 'title is required' });
    if (!highlight || !String(highlight).trim()) return res.status(400).json({ message: 'highlight is required' });
    if (!ctaLink || !String(ctaLink).trim()) return res.status(400).json({ message: 'ctaLink is required' });

    const data = {};
    for (const field of ALLOWED_FIELDS) if (req.body[field] !== undefined) data[field] = req.body[field];
    if (req.body.image?.fileName) data.image = { fileName: req.body.image.fileName, fileUrl: req.body.image.fileUrl || '' };

    const banner = await MarketplacePromoBanner.create(data);
    res.status(201).json({ banner });
  } catch (error) {
    console.error('[MarketplacePromoBanner] createBanner error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// PUT /api/marketplace-banners/:id — admin only
exports.updateBanner = async (req, res) => {
  try {
    const { id } = req.params;
    const update = {};
    for (const field of ALLOWED_FIELDS) if (req.body[field] !== undefined) update[field] = req.body[field];
    if (req.body.image !== undefined) {
      update.image = req.body.image?.fileName ? { fileName: req.body.image.fileName, fileUrl: req.body.image.fileUrl || '' } : { fileName: '', fileUrl: '' };
    }

    const banner = await MarketplacePromoBanner.findByIdAndUpdate(id, { $set: update }, { new: true });
    if (!banner) return res.status(404).json({ message: 'Banner not found' });
    res.json({ banner });
  } catch (error) {
    console.error('[MarketplacePromoBanner] updateBanner error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// DELETE /api/marketplace-banners/:id — admin only
exports.deleteBanner = async (req, res) => {
  try {
    const { id } = req.params;
    const banner = await MarketplacePromoBanner.findByIdAndDelete(id);
    if (!banner) return res.status(404).json({ message: 'Banner not found' });
    res.json({ message: 'Banner deleted' });
  } catch (error) {
    console.error('[MarketplacePromoBanner] deleteBanner error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};
