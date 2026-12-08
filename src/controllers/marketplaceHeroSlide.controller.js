'use strict';

const MarketplaceHeroSlide = require('../models/MarketplaceHeroSlide');
const { getFileUrl, getFileName } = require('../config/multer');

// GET /api/marketplace-hero-slides — public, only active slides, sorted for display
exports.listSlides = async (_req, res) => {
  try {
    const slides = await MarketplaceHeroSlide.find({ isActive: true }).sort({ order: 1, createdAt: 1 }).lean();
    res.json({ slides });
  } catch (error) {
    console.error('[MarketplaceHeroSlide] listSlides error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// GET /api/marketplace-hero-slides/admin/all — admin only, every slide regardless of isActive
exports.listAllSlides = async (_req, res) => {
  try {
    const slides = await MarketplaceHeroSlide.find({}).sort({ order: 1, createdAt: 1 }).lean();
    res.json({ slides });
  } catch (error) {
    console.error('[MarketplaceHeroSlide] listAllSlides error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// POST /api/marketplace-hero-slides/upload — admin only
exports.uploadSlideImage = (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Please upload an image file' });
    }
    const media = { url: getFileUrl(req, req.file), type: req.file.mimetype?.startsWith('video/') ? 'video' : 'image' };
    return res.json({ success: true, message: 'Image uploaded successfully', fileName: getFileName(req.file), media });
  } catch (error) {
    console.error('[MarketplaceHeroSlide] uploadSlideImage error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const ALLOWED_FIELDS = ['title', 'description', 'order', 'isActive'];

// POST /api/marketplace-hero-slides — admin only
exports.createSlide = async (req, res) => {
  try {
    const { title } = req.body;
    if (!title || !String(title).trim()) return res.status(400).json({ message: 'title is required' });
    if (!req.body.image?.fileUrl) return res.status(400).json({ message: 'image is required' });

    const data = {};
    for (const field of ALLOWED_FIELDS) if (req.body[field] !== undefined) data[field] = req.body[field];
    data.image = { fileName: req.body.image.fileName || '', fileUrl: req.body.image.fileUrl };

    const slide = await MarketplaceHeroSlide.create(data);
    res.status(201).json({ slide });
  } catch (error) {
    console.error('[MarketplaceHeroSlide] createSlide error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// PUT /api/marketplace-hero-slides/:id — admin only
exports.updateSlide = async (req, res) => {
  try {
    const { id } = req.params;
    const update = {};
    for (const field of ALLOWED_FIELDS) if (req.body[field] !== undefined) update[field] = req.body[field];
    if (req.body.image?.fileUrl) update.image = { fileName: req.body.image.fileName || '', fileUrl: req.body.image.fileUrl };

    const slide = await MarketplaceHeroSlide.findByIdAndUpdate(id, { $set: update }, { new: true });
    if (!slide) return res.status(404).json({ message: 'Slide not found' });
    res.json({ slide });
  } catch (error) {
    console.error('[MarketplaceHeroSlide] updateSlide error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// DELETE /api/marketplace-hero-slides/:id — admin only
exports.deleteSlide = async (req, res) => {
  try {
    const { id } = req.params;
    const slide = await MarketplaceHeroSlide.findByIdAndDelete(id);
    if (!slide) return res.status(404).json({ message: 'Slide not found' });
    res.json({ message: 'Slide deleted' });
  } catch (error) {
    console.error('[MarketplaceHeroSlide] deleteSlide error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};
