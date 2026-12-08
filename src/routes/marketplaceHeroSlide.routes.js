const express = require('express');
const router = express.Router();
const requireAdmin = require('../middleware/requireAdmin');
const { makeUploader } = require('../config/multer');
const {
  listSlides,
  listAllSlides,
  uploadSlideImage,
  createSlide,
  updateSlide,
  deleteSlide,
} = require('../controllers/marketplaceHeroSlide.controller');

const uploadSlideFile = makeUploader('marketplace-hero-slides');

/**
 * @swagger
 * tags:
 *   name: MarketplaceHeroSlides
 *   description: Admin-managed slides for the marketplace page's main hero carousel
 */

/**
 * @swagger
 * /api/marketplace-hero-slides:
 *   get:
 *     summary: List active slides, sorted for display
 *     tags: [MarketplaceHeroSlides]
 *     responses:
 *       200: { description: OK }
 */
router.get('/', listSlides);

/**
 * @swagger
 * /api/marketplace-hero-slides/admin/all:
 *   get:
 *     summary: List every slide, including inactive (admin only)
 *     tags: [MarketplaceHeroSlides]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.get('/admin/all', requireAdmin, listAllSlides);

/**
 * @swagger
 * /api/marketplace-hero-slides/upload:
 *   post:
 *     summary: Upload a slide background image (admin only)
 *     tags: [MarketplaceHeroSlides]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.post('/upload', requireAdmin, uploadSlideFile.single('file'), uploadSlideImage);

/**
 * @swagger
 * /api/marketplace-hero-slides:
 *   post:
 *     summary: Create a slide (admin only)
 *     tags: [MarketplaceHeroSlides]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       201: { description: Created }
 */
router.post('/', requireAdmin, createSlide);

/**
 * @swagger
 * /api/marketplace-hero-slides/{id}:
 *   put:
 *     summary: Update a slide (admin only)
 *     tags: [MarketplaceHeroSlides]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.put('/:id', requireAdmin, updateSlide);

/**
 * @swagger
 * /api/marketplace-hero-slides/{id}:
 *   delete:
 *     summary: Delete a slide (admin only)
 *     tags: [MarketplaceHeroSlides]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Deleted }
 */
router.delete('/:id', requireAdmin, deleteSlide);

module.exports = router;
