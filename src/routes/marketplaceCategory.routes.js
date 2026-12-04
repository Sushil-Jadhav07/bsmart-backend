const express = require('express');
const router = express.Router();
const requireAdmin = require('../middleware/requireAdmin');
const {
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
} = require('../controllers/marketplaceCategory.controller');

/**
 * @swagger
 * tags:
 *   name: MarketplaceCategories
 *   description: Admin-managed product/service categories for the marketplace
 */

/**
 * @swagger
 * /api/marketplace-categories:
 *   get:
 *     summary: List active categories
 *     tags: [MarketplaceCategories]
 *     parameters:
 *       - in: query
 *         name: type
 *         schema: { type: string, enum: [product, service] }
 *     responses:
 *       200: { description: OK }
 */
router.get('/', listCategories);

/**
 * @swagger
 * /api/marketplace-categories:
 *   post:
 *     summary: Create a category (admin only)
 *     tags: [MarketplaceCategories]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       201: { description: Created }
 */
router.post('/', requireAdmin, createCategory);

/**
 * @swagger
 * /api/marketplace-categories/{id}:
 *   put:
 *     summary: Update a category (admin only)
 *     tags: [MarketplaceCategories]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.put('/:id', requireAdmin, updateCategory);

/**
 * @swagger
 * /api/marketplace-categories/{id}:
 *   delete:
 *     summary: >
 *       Delete a category (admin only). Listings using it are NOT removed or
 *       deactivated — they're cleared to uncategorized and the owner is
 *       notified to pick a new one.
 *     tags: [MarketplaceCategories]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Deleted }
 */
router.delete('/:id', requireAdmin, deleteCategory);

module.exports = router;
