const express = require('express');
const router = express.Router();
const requireAdmin = require('../middleware/requireAdmin');
const { makeUploader } = require('../config/multer');
const {
  listBanners,
  listAllBanners,
  uploadBannerImage,
  createBanner,
  updateBanner,
  deleteBanner,
} = require('../controllers/marketplacePromoBanner.controller');

const uploadBannerFile = makeUploader('marketplace-banners');

/**
 * @swagger
 * tags:
 *   name: MarketplacePromoBanners
 *   description: Admin-managed promotional banner cards shown on the b-smart marketplace
 */

/**
 * @swagger
 * /api/marketplace-banners:
 *   get:
 *     summary: List active banners, sorted for display
 *     tags: [MarketplacePromoBanners]
 *     responses:
 *       200: { description: OK }
 */
router.get('/', listBanners);

/**
 * @swagger
 * /api/marketplace-banners/admin/all:
 *   get:
 *     summary: List every banner, including inactive (admin only)
 *     tags: [MarketplacePromoBanners]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get('/admin/all', requireAdmin, listAllBanners);

/**
 * @swagger
 * /api/marketplace-banners/upload:
 *   post:
 *     summary: Upload a banner background image (admin only)
 *     tags: [MarketplacePromoBanners]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.post('/upload', requireAdmin, uploadBannerFile.single('file'), uploadBannerImage);

/**
 * @swagger
 * /api/marketplace-banners:
 *   post:
 *     summary: Create a banner (admin only)
 *     tags: [MarketplacePromoBanners]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       201: { description: Created }
 */
router.post('/', requireAdmin, createBanner);

/**
 * @swagger
 * /api/marketplace-banners/{id}:
 *   put:
 *     summary: Update a banner (admin only)
 *     tags: [MarketplacePromoBanners]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.put('/:id', requireAdmin, updateBanner);

/**
 * @swagger
 * /api/marketplace-banners/{id}:
 *   delete:
 *     summary: Delete a banner (admin only)
 *     tags: [MarketplacePromoBanners]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Deleted }
 */
router.delete('/:id', requireAdmin, deleteBanner);

module.exports = router;
