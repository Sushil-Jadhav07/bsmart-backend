const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const { sendOtp, verifyOtp } = require('../controllers/whatsappOtp.controller');

/**
 * @swagger
 * tags:
 *   name: WhatsApp
 *   description: WhatsApp OTP endpoints for 2FA and phone verification
 */

/**
 * @swagger
 * /api/whatsapp/send-otp:
 *   post:
 *     summary: Send WhatsApp OTP
 *     tags: [WhatsApp]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - phone
 *               - purpose
 *             properties:
 *               phone:
 *                 type: string
 *                 example: "+919876543210"
 *               purpose:
 *                 type: string
 *                 enum: [two_factor, login_2fa, verify_phone]
 *                 example: "two_factor"
 *     responses:
 *       200:
 *         description: OTP sent
 *       400:
 *         description: Validation error
 *       500:
 *         description: Failed to send OTP
 */
router.post('/send-otp', auth, sendOtp);

/**
 * @swagger
 * /api/whatsapp/verify-otp:
 *   post:
 *     summary: Verify WhatsApp OTP
 *     tags: [WhatsApp]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - phone
 *               - otp
 *               - purpose
 *             properties:
 *               phone:
 *                 type: string
 *                 example: "+919876543210"
 *               otp:
 *                 type: string
 *                 example: "123456"
 *               purpose:
 *                 type: string
 *                 enum: [two_factor, login_2fa, verify_phone]
 *                 example: "two_factor"
 *     responses:
 *       200:
 *         description: OTP verified
 *       400:
 *         description: Invalid or expired OTP
 *       500:
 *         description: Server error
 */
router.post('/verify-otp', auth, verifyOtp);

module.exports = router;
