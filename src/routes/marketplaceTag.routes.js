const express = require('express');
const router = express.Router();
const requireAdmin = require('../middleware/requireAdmin');
const {
  listTags,
  createTag,
  updateTag,
  deleteTag,
} = require('../controllers/marketplaceTag.controller');

/**
 * @swagger
 * tags:
 *   name: MarketplaceTags
 *   description: Admin-managed optional, multi-value badges (e.g. "25% off") for products/services
 */

/**
 * @swagger
 * /api/marketplace-tags:
 *   get:
 *     summary: List active tags
 *     tags: [MarketplaceTags]
 *     parameters:
 *       - in: query
 *         name: type
 *         schema: { type: string, enum: [product, service] }
 *     responses:
 *       200: { description: OK }
 */
router.get('/', listTags);

/**
 * @swagger
 * /api/marketplace-tags:
 *   post:
 *     summary: Create a tag (admin only)
 *     tags: [MarketplaceTags]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       201: { description: Created }
 */
router.post('/', requireAdmin, createTag);

/**
 * @swagger
 * /api/marketplace-tags/{id}:
 *   put:
 *     summary: Update a tag (admin only)
 *     tags: [MarketplaceTags]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: OK }
 */
router.put('/:id', requireAdmin, updateTag);

/**
 * @swagger
 * /api/marketplace-tags/{id}:
 *   delete:
 *     summary: >
 *       Delete a tag (admin only). Listings using it are NOT removed or
 *       deactivated — the tag is pulled from their `tags` array and the
 *       owner is notified.
 *     tags: [MarketplaceTags]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Deleted }
 */
router.delete('/:id', requireAdmin, deleteTag);

module.exports = router;
