const express = require('express');
const router = express.Router();
const {
  register, login, googleLogin, appleLogin, getMe, changePassword,
  forgotPasswordCheck, forgotPasswordVerifyAndReset,
  getSessions, deleteSession, getLoginHistory, logoutAll,
  createSession, recordLoginHistory,
} = require('../controllers/auth.controller');
const { getAllUsers } = require('../controllers/user.controller');
const auth = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');
const passport = require('passport');
const jwt = require('jsonwebtoken');

// Swagger documentation...
/**
 * @swagger
 * tags:
 *   name: Auth
 *   description: Authentication management
 */

/**
 * @swagger
 * /api/auth/register:
 *   post:
 *     summary: Register a new user
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *               - password
 *               - username
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *               password:
 *                 type: string
 *                 minLength: 6
 *               username:
 *                 type: string
 *               full_name:
 *                 type: string
 *               phone:
 *                 type: string
 *               age:
 *                 type: integer
 *                 description: User age
 *                 example: 25
 *               gender:
 *                 type: string
 *                 enum: [male, female]
 *                 description: User gender (only for role=member)
 *                 example: "male"
 *               location:
 *                 type: string
 *                 description: User location city or country - optional for all roles
 *                 example: "Mumbai, India"
 *               address:
 *                 type: object
 *                 description: Location address (only for role=member)
 *                 properties:
 *                   address_line1:
 *                     type: string
 *                     example: "Address line 1"
 *                   address_line2:
 *                     type: string
 *                     example: "Address line 2"
 *                   pincode:
 *                     type: string
 *                     example: "560001"
 *                   city:
 *                     type: string
 *                     example: "Bengaluru"
 *                   state:
 *                     type: string
 *                     example: "Karnataka"
 *                   country:
 *                     type: string
 *                     example: "India"
 *               role:
 *                 type: string
 *                 enum: [member, vendor, admin]
 *                 default: member
 *                 description: User role
 *               company_details:
 *                 type: object
 *                 description: Required when role is vendor (ignore for member/admin)
 *                 properties:
 *                   company_name:
 *                     type: string
 *                   "Registered Name":
 *                     type: string
 *                   industry:
 *                     type: string
 *                   "Registration Number":
 *                     type: string
 *                   "Tax ID / VAT / GST":
 *                     type: string
 *                   "Year Established":
 *                     type: string
 *                   "Company Type":
 *                     type: string
 *               credits:
 *                 type: number
 *                 description: Optional wallet credits for vendor, valid for 1 year
 *     responses:
 *       201:
 *         description: User registered successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 token:
 *                   type: string
 *                 user:
 *                   $ref: '#/components/schemas/User'
 *             examples:
 *               member:
 *                 summary: Member registration response
 *                 value:
 *                   token: "jwt_token_here"
 *                   user:
 *                     id: "60f1b2c3d4e5f67890123456"
 *                     email: "member@example.com"
 *                     username: "member123"
 *                     full_name: "Member Name"
 *                     avatar_url: ""
 *                     phone: "+911234567890"
 *                     age: 25
 *                     gender: "male"
 *                     location: "Mumbai, India"
 *                     role: "member"
 *                     followers_count: 0
 *                     following_count: 0
 *                     wallet:
 *                       balance: 0
 *                       currency: "Coins"
 *               vendor:
 *                 summary: Vendor registration response
 *                 value:
 *                   token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
 *                   user:
 *                     id: "60f1b2c3d4e5f67890123457"
 *                     email: "vendor@example.com"
 *                     username: "vendor_shop"
 *                     full_name: "Vendor Name"
 *                     phone: "+919876543211"
 *                     age: 30
 *                     gender: "female"
 *                     location: "Delhi, India"
 *                     role: "vendor"
 *                     company_details:
 *                       company_name: "My Shop"
 *                     credits: 100
 *                     vendor_validated: false
 *                     followers_count: 0
 *                     following_count: 0
 *       400:
 *         description: User already exists or invalid role
 *       500:
 *         description: Server error
 */
router.post('/register', register);

/**
 * @swagger
 * /api/auth/google/token:
 *   post:
 *     summary: Login or Register with Google ID Token
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - id_token
 *             properties:
 *               id_token:
 *                 type: string
 *                 description: Google ID Token
 *     responses:
 *       200:
 *         description: Login successful
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 token:
 *                   type: string
 *                 user:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                     email:
 *                       type: string
 *                     username:
 *                       type: string
 *                     full_name:
 *                       type: string
 *                     avatar_url:
 *                       type: string
 *                     age:
 *                       type: integer
 *                       example: 25
 *                     gender:
 *                       type: string
 *                       example: ""
 *                     location:
 *                       type: string
 *                       example: ""
 *                     role:
 *                       type: string
 *                     createdAt:
 *                       type: string
 *       400:
 *         description: Invalid input
 *       401:
 *         description: Invalid Google token
 *       500:
 *         description: Server error
 */
router.post('/google/token', googleLogin);

/**
 * @swagger
 * /api/auth/apple/token:
 *   post:
 *     summary: Login or Register with Apple Identity Token (native app flow)
 *     description: |
 *       For native iOS apps using Apple's AuthenticationServices SDK. The app
 *       obtains an identity_token from Apple directly and sends it here.
 *       full_name is only ever available from Apple on a user's very first
 *       authorization ever — the client must forward it that one time since
 *       there is no other way for the backend to receive it.
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - identity_token
 *             properties:
 *               identity_token:
 *                 type: string
 *                 description: The identityToken JWT returned by Apple's native sign-in
 *               full_name:
 *                 type: string
 *                 description: Only present/needed on the very first sign-in
 *               email:
 *                 type: string
 *                 description: Fallback if not present in the token payload
 *     responses:
 *       200:
 *         description: Login/registration successful, returns JWT and user
 *       400:
 *         description: Invalid input
 *       401:
 *         description: Invalid Apple token
 *       500:
 *         description: Server error
 */
router.post('/apple/token', appleLogin);

/**
 * @swagger
 * /api/auth/login:
 *   post:
 *     summary: Login user
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *               - password
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *               password:
 *                 type: string
 *               otp:
 *                 type: string
 *                 description: Required only to complete login when 2FA is enabled
 *     responses:
 *       200:
 *         description: Login successful or 2FA verification required
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 token:
 *                   type: string
 *                 requires_2fa:
 *                   type: boolean
 *                 message:
 *                   type: string
 *                 email:
 *                   type: string
 *                 user:
 *                   oneOf:
 *                     - $ref: '#/components/schemas/User'
 *                     - type: object
 *                       properties:
 *                         id:
 *                           type: string
 *                         email:
 *                           type: string
 *                         username:
 *                           type: string
 *                         full_name:
 *                           type: string
 *                         role:
 *                           type: string
 *                         twoFA:
 *                           type: object
 *                           properties:
 *                             enabled:
 *                               type: boolean
 *             examples:
 *               login_success:
 *                 value:
 *                   token: "jwt_token_here"
 *                   user:
 *                     id: "60f1b2c3d4e5f67890123456"
 *                     email: "member@example.com"
 *                     username: "member123"
 *                     full_name: "Member Name"
 *                     avatar_url: ""
 *                     phone: "+911234567890"
 *                     age: 25
 *                     gender: "male"
 *                     location: "Mumbai, India"
 *                     role: "member"
 *                     twoFA:
 *                       enabled: false
 *                     followers_count: 0
 *                     following_count: 0
 *                     wallet:
 *                       balance: 0
 *                       currency: "Coins"
 *               two_factor_required:
 *                 value:
 *                   requires_2fa: true
 *                   message: "A verification code has been sent to your email."
 *                   email: "member@example.com"
 *                   user:
 *                     id: "60f1b2c3d4e5f67890123456"
 *                     email: "member@example.com"
 *                     username: "member123"
 *                     full_name: "Member Name"
 *                     role: "member"
 *                     twoFA:
 *                       enabled: true
 *       400:
 *         description: Invalid credentials
 *       500:
 *         description: Server error
*/
router.post('/login', login);

/**
 * @swagger
 * /api/auth/me:
 *   get:
 *     summary: Get current user profile
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: User profile retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/User'
 *             examples:
 *               member:
 *                 value:
 *                   _id: "69b0754f32556f54fb1c2783"
 *                   email: "member@example.com"
 *                   username: "member123"
 *                   full_name: "Member Name"
 *                   phone: "+911234567890"
 *                   age: 25
 *                   gender: "male"
 *                   location: "Mumbai, India"
 *                   address:
 *                     address_line1: "Address line 1"
 *                     address_line2: "Address line 2"
 *                     pincode: "560001"
 *                     city: "Bengaluru"
 *                     state: "Karnataka"
 *                     country: "India"
 *                   role: "member"
 *                   twoFA:
 *                     enabled: false
 *                   wallet:
 *                     balance: 0
 *                     currency: "Coins"
 *       401:
 *         description: Not authorized
 *       404:
 *         description: User not found
 *       500:
 *         description: Server error
 */
router.get('/me', auth, getMe);

/**
 * @swagger
 * /api/auth/change-password:
 *   post:
 *     summary: Change user password
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - currentPassword
 *               - newPassword
 *             properties:
 *               currentPassword:
 *                 type: string
 *               newPassword:
 *                 type: string
 *                 minLength: 6
 *               user_id:
 *                 type: string
 *                 description: Optional user ID to change password for (if not provided, uses logged-in user)
 *     responses:
 *       200:
 *         description: Password updated successfully
 *       400:
 *         description: Invalid password or new password too short
 *       404:
 *         description: User not found
 */
router.post('/change-password', auth, changePassword);

/**
 * @swagger
 * /api/auth/users:
 *   get:
 *     summary: Get all users with their posts, comments and likes
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of users with embedded posts
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/UserWithPosts'
 *       500:
 *         description: Server error
 */
router.get('/users', auth, requireRole('admin'), getAllUsers);

/**
 * @swagger
 * /api/auth/google:
 *   get:
 *     summary: Initiate Google Authentication
 *     description: Redirects user to Google login page. NOTE - This cannot be tested directly in Swagger UI as it causes a redirect. Open in browser.
 *     tags: [Auth]
 *     responses:
 *       302:
 *         description: Redirects to Google
 */
router.get('/google', passport.authenticate('google', { scope: ['profile', 'email'] }));

/**
 * @swagger
 * /api/auth/google/callback:
 *   get:
 *     summary: Google Authentication Callback
 *     description: Handle callback from Google. Redirects to frontend with token.
 *     tags: [Auth]
 *     parameters:
 *       - in: query
 *         name: code
 *         schema:
 *           type: string
 *         description: Authorization code from Google
 *     responses:
 *       302:
 *         description: Redirects to frontend with JWT token
 *       401:
 *         description: Authentication failed
 */
router.get(
  '/google/callback',
  passport.authenticate('google', { session: false, failureRedirect: '/login' }),
  async (req, res) => {
    // Generate token
    const token = jwt.sign({ id: req.user._id }, process.env.JWT_SECRET, {
      expiresIn: '30d',
    });
    await createSession(req.user._id, token, req);
    recordLoginHistory(req.user._id, req, 'success');

    // Redirect to client with token
    const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
    res.redirect(`${clientUrl}/auth/google/success?token=${token}`);
  }
);

/**
 * @swagger
 * /api/auth/apple:
 *   get:
 *     summary: Initiate Apple Authentication (web)
 *     description: Redirects user to Apple's Sign in with Apple consent page. NOTE - This cannot be tested directly in Swagger UI as it causes a redirect. Open in browser.
 *     tags: [Auth]
 *     responses:
 *       302:
 *         description: Redirects to Apple
 */
router.get('/apple', passport.authenticate('apple'));

/**
 * @swagger
 * /api/auth/apple/callback:
 *   post:
 *     summary: Apple Authentication Callback
 *     description: |
 *       Handles Apple's callback. Apple uses response_mode=form_post, so this
 *       is a POST endpoint (unlike Google's GET callback). Redirects to the
 *       frontend with a JWT token.
 *     tags: [Auth]
 *     responses:
 *       302:
 *         description: Redirects to frontend with JWT token
 *       401:
 *         description: Authentication failed
 */
router.post(
  '/apple/callback',
  (req, res, next) => {
    passport.authenticate('apple', { session: false }, (err, user, info) => {
      const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';

      if (err) {
        // Log the real Apple OAuth error (code/message) — the generic
        // "TokenError" stack trace alone doesn't show which check failed.
        console.error('[Apple OAuth] Token exchange failed:', {
          message: err.message,
          code: err.code,
          oauthError: err.oauthError,
        });
        return res.redirect(`${clientUrl}/auth/apple/success?error=${encodeURIComponent(err.code || err.message || 'apple_auth_failed')}`);
      }
      if (!user) {
        return res.redirect(`${clientUrl}/auth/apple/success?error=${encodeURIComponent(info?.message || 'apple_auth_failed')}`);
      }

      req.user = user;
      next();
    })(req, res, next);
  },
  async (req, res) => {
    const token = jwt.sign({ id: req.user._id }, process.env.JWT_SECRET, {
      expiresIn: '30d',
    });
    await createSession(req.user._id, token, req);
    recordLoginHistory(req.user._id, req, 'success');

    const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
    res.redirect(`${clientUrl}/auth/apple/success?token=${token}`);
  }
);

/**
 * @swagger
 * components:
 *   schemas:
 *     User:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           description: The auto-generated id of the user
 *         username:
 *           type: string
 *         email:
 *           type: string
 *         full_name:
 *           type: string
 *         avatar_url:
 *           type: string
 *         phone:
 *           type: string
 *         age:
 *           type: integer
 *           description: User age
 *           example: 25
 *         gender:
 *           type: string
 *           description: User gender (male, female, other, or empty string)
 *           example: "male"
 *         location:
 *           type: string
 *           description: User location city or country
 *           example: "Mumbai, India"
 *         role:
 *           type: string
 *           enum: [member, vendor, admin]
 *         twoFA:
 *           type: object
 *           properties:
 *             enabled:
 *               type: boolean
 *               example: false
 *         validated:
 *           type: boolean
 *           description: Vendor validation status (true if vendor is validated; false otherwise)
 *         vendor_id:
 *           type: string
 *           description: The ID of the vendor profile if the user is a vendor
 *         wallet:
 *           type: object
 *           properties:
 *             balance:
 *               type: number
 *             currency:
 *               type: string
 *         createdAt:
 *           type: string
 *           format: date-time
 *         updatedAt:
 *           type: string
 *           format: date-time
 *     UserWithPosts:
 *       allOf:
 *         - $ref: '#/components/schemas/User'
 *         - type: object
 *           properties:
 *             posts:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/Post'
 */

router.post('/forgot-password/check', forgotPasswordCheck);
router.post('/forgot-password/verify-reset', forgotPasswordVerifyAndReset);

/**
 * @swagger
 * /api/auth/sessions:
 *   get:
 *     summary: Get all active sessions for the current user
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of active sessions
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 sessions:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       _id:
 *                         type: string
 *                       device_name:
 *                         type: string
 *                       device_type:
 *                         type: string
 *                         enum: [web, mobile, unknown]
 *                       ip:
 *                         type: string
 *                       location:
 *                         type: string
 *                       last_active:
 *                         type: string
 *                         format: date-time
 *                       created_at:
 *                         type: string
 *                         format: date-time
 *                       isCurrent:
 *                         type: boolean
 *                         description: True if this is the session making the request
 */
router.get('/sessions', auth, getSessions);

/**
 * @swagger
 * /api/auth/sessions/{sessionId}:
 *   delete:
 *     summary: Revoke a specific session
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: sessionId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Session revoked
 *       400:
 *         description: Cannot revoke current session
 *       404:
 *         description: Session not found
 */
router.delete('/sessions/:sessionId', auth, deleteSession);

/**
 * @swagger
 * /api/auth/login-history:
 *   get:
 *     summary: Get login history (last 50 attempts)
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Login history
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 history:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       _id:
 *                         type: string
 *                       device_name:
 *                         type: string
 *                       ip:
 *                         type: string
 *                       location:
 *                         type: string
 *                       login_at:
 *                         type: string
 *                         format: date-time
 *                       status:
 *                         type: string
 *                         enum: [success, failed]
 */
router.get('/login-history', auth, getLoginHistory);

/**
 * @swagger
 * /api/auth/logout-all:
 *   post:
 *     summary: Log out all devices except the current one
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: All other sessions logged out
 */
router.post('/logout-all', auth, logoutAll);

module.exports = router;
