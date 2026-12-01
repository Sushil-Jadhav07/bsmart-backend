'use strict';

/**
 * One-off: publishes real Terms, Privacy, and Refund content. The original
 * seed only sets content on first INSERT ($setOnInsert) — these three types
 * already existed as empty drafts in the DB, so re-running the seed never
 * touched them. This script directly updates the existing documents instead.
 *
 * Run once: node src/seeds/policy.content.update.js
 */

const dns = require('dns');
dns.setServers(['8.8.8.8']); // local resolver can't do SRV lookups for mongodb+srv
const mongoose = require('mongoose');
require('dotenv').config({ path: '.env.dev' });
const Policy = require('../models/Policy');

const TERMS_CONTENT = `
<h1>Terms &amp; Conditions</h1>
<p class="SmallNote">Last updated: 2026</p>

<p>These Terms govern your use of B-Smart, a social commerce platform operated by RuVees IT Solution Pvt Ltd ("B-Smart", "we", "us"). By creating an account or using the app, you agree to these Terms.</p>

<h2>1. Eligibility</h2>
<p>You must be at least 13 years old to create a B-Smart account. If you are under 18, you confirm you have a parent or guardian's permission to use the platform. Vendor accounts require you to be able to enter into binding contracts under applicable law.</p>

<h2>2. Your account</h2>
<p>You're responsible for keeping your login credentials secure and for all activity under your account. Let us know immediately at <a href="mailto:info@ruvees.in">info@ruvees.in</a> if you suspect unauthorized access.</p>

<h2>3. Content you post</h2>
<p>You keep ownership of the posts, reels, tweets, comments, and other content you share on B-Smart. By posting, you grant B-Smart a worldwide, non-exclusive license to host, display, and distribute that content within the app so other users can see it. You're responsible for making sure you have the rights to anything you upload.</p>
<p>Content that violates our Community Guidelines or Child Safety Standards — including harassment, hate speech, spam, or sexually exploitative material involving minors — will be removed, and the account may be permanently banned.</p>

<h2>4. Marketplace, orders, and payments</h2>
<p>Vendors may list products and services for sale through B-Smart's marketplace. When you place an order, you agree to pay the listed price plus any applicable shipping fee. Payments are processed through Razorpay or via your B-Smart wallet (coins). Order confirmations, status updates, and invoices may be sent to you by email, in-app notification, or WhatsApp if you've provided a phone number.</p>
<p>Vendors are responsible for the accuracy of their listings and for fulfilling orders in a timely manner. See our <a href="/legal/refund">Refund Policy</a> for cancellations and refunds.</p>

<h2>5. Promotions and advertising</h2>
<p>Vendors may promote posts, reels, or ads to reach a wider audience through paid promotion features. Promoted content is still subject to these Terms and our Community Guidelines, regardless of payment.</p>

<h2>6. Prohibited conduct</h2>
<ul>
  <li>Impersonating another person or business</li>
  <li>Posting fraudulent listings or engaging in payment fraud</li>
  <li>Harassing, threatening, or stalking other users</li>
  <li>Attempting to access another user's account or B-Smart's systems without authorization</li>
  <li>Using automated tools (bots/scrapers) against the platform without our written permission</li>
</ul>

<h2>7. Suspension and termination</h2>
<p>We may suspend or terminate your account if you violate these Terms, our Community Guidelines, or applicable law. You may also delete your own account at any time from Settings.</p>

<h2>8. Limitation of liability</h2>
<p>B-Smart is provided "as is." To the fullest extent permitted by law, RuVees IT Solution Pvt Ltd is not liable for indirect, incidental, or consequential damages arising from your use of the platform, including disputes between buyers and vendors.</p>

<h2>9. Changes to these Terms</h2>
<p>We may update these Terms from time to time. Continuing to use B-Smart after changes take effect means you accept the revised Terms.</p>

<h2>10. Contact</h2>
<p>Questions about these Terms? Reach us at <a href="mailto:info@ruvees.in">info@ruvees.in</a>.</p>
`.trim();

const PRIVACY_CONTENT = `
<h1>Privacy Policy</h1>
<p class="SmallNote">Last updated: 2026</p>

<p>This Privacy Policy explains what information B-Smart (operated by RuVees IT Solution Pvt Ltd) collects, how we use it, and the choices you have.</p>

<h2>1. Information we collect</h2>
<ul>
  <li><strong>Account information:</strong> name, username, email, phone number, date of birth, gender, profile photo</li>
  <li><strong>Content:</strong> posts, reels, tweets, comments, messages, and the media you upload</li>
  <li><strong>Location:</strong> if you grant permission, we use your approximate location to show relevant vendors and content near you</li>
  <li><strong>Marketplace activity:</strong> orders, shipping addresses, wallet/coin balance and transaction history</li>
  <li><strong>Usage data:</strong> how you interact with posts and reels (views, likes, watch time) so we can show you relevant content and give creators honest insights</li>
  <li><strong>Device information:</strong> device type, push notification tokens, and app version, used to deliver notifications and keep the app working correctly</li>
</ul>

<h2>2. How we use your information</h2>
<ul>
  <li>To operate core features: your feed, messaging, the marketplace, and your wallet</li>
  <li>To send order confirmations, status updates, and invoices by email, in-app notification, or WhatsApp</li>
  <li>To show you content and vendors relevant to your location and interests</li>
  <li>To detect and prevent fraud, spam, and violations of our Community Guidelines</li>
  <li>To improve the platform based on aggregate usage patterns</li>
</ul>

<h2>3. Sharing your information</h2>
<p>We don't sell your personal data. We share information only with:</p>
<ul>
  <li><strong>Payment processors</strong> (Razorpay) to process marketplace payments</li>
  <li><strong>Messaging providers</strong> (for SMS/WhatsApp/email delivery of OTPs, order updates, and notifications)</li>
  <li><strong>Cloud infrastructure providers</strong> that host the app and store your data securely</li>
  <li><strong>Law enforcement</strong>, where legally required — including mandatory reporting related to child safety, per our <a href="/legal/child-safety-standards">Child Safety Standards</a></li>
</ul>

<h2>4. Your choices and rights</h2>
<p>You can access, correct, or delete most of your information directly from Settings. You can also:</p>
<ul>
  <li>Request a copy of your data, or request deletion, by emailing <a href="mailto:info@ruvees.in">info@ruvees.in</a></li>
  <li>Control who can see your posts, profile, and activity status via Settings → Privacy</li>
  <li>Turn off push notifications at any time</li>
</ul>

<h2>5. Children's privacy</h2>
<p>B-Smart is not directed at children under 13, and accounts for users under 18 require a parent or guardian's permission. See our <a href="/legal/child-safety-standards">Child Safety Standards</a> for how we handle reports involving minors.</p>

<h2>6. Data retention and security</h2>
<p>We retain your data for as long as your account is active, or as needed to comply with legal obligations. We use industry-standard safeguards to protect your information, but no system is 100% secure.</p>

<h2>7. Changes to this policy</h2>
<p>We may update this Privacy Policy periodically. Material changes will be communicated in-app.</p>

<h2>8. Contact</h2>
<p>Questions about this Privacy Policy or your data? Email <a href="mailto:info@ruvees.in">info@ruvees.in</a>.</p>
`.trim();

const REFUND_CONTENT = `
<h1>Refund Policy</h1>
<p class="SmallNote">Last updated: 2026</p>

<p>This policy covers cancellations and refunds for orders placed through the B-Smart marketplace.</p>

<h2>1. Cancelling an order</h2>
<p>You can cancel an order from Orders → Order Details as long as the seller hasn't marked it shipped. Once an order is cancelled, any amount paid via Razorpay or wallet coins is refunded automatically.</p>

<h2>2. Refund method</h2>
<ul>
  <li>Razorpay payments are refunded to the original payment method. Depending on your bank, this can take 5–7 business days to reflect.</li>
  <li>Wallet coins used for an order are credited back to your B-Smart wallet immediately upon cancellation or refund approval.</li>
</ul>

<h2>3. After an order has shipped</h2>
<p>Once an order is marked shipped, cancellation is no longer available through the app. If you receive a damaged, incorrect, or missing item, contact the vendor directly through chat, or reach our support team at <a href="mailto:info@ruvees.in">info@ruvees.in</a> within 48 hours of delivery.</p>

<h2>4. If an automatic refund fails</h2>
<p>In rare cases an automatic refund may fail (for example, a payment provider issue). When this happens, our team is notified and processes the refund manually — you don't need to do anything beyond waiting a little longer, but you're welcome to follow up at <a href="mailto:info@ruvees.in">info@ruvees.in</a> if it's been more than a few days.</p>

<h2>5. Non-refundable items</h2>
<p>Some listings (perishable goods, custom/made-to-order items, or digital services already delivered) may be marked non-refundable by the vendor at the time of purchase. This will be stated clearly on the product listing before you order.</p>

<h2>6. Contact</h2>
<p>Questions about a specific order's refund? Email <a href="mailto:info@ruvees.in">info@ruvees.in</a> with your order number.</p>
`.trim();

const UPDATES = [
  { type: 'terms', content: TERMS_CONTENT },
  { type: 'privacy', content: PRIVACY_CONTENT },
  { type: 'refund', content: REFUND_CONTENT },
];

async function run() {
  await mongoose.connect(process.env.MONGO_URI);
  for (const u of UPDATES) {
    const doc = await Policy.findOneAndUpdate(
      { type: u.type },
      { $set: { content: u.content, status: 'published' }, $inc: { version: 1 } },
      { new: true }
    );
    console.log(doc ? `Updated "${u.type}" -> published, v${doc.version}` : `No existing doc for "${u.type}" — run the seed first`);
  }
  await mongoose.disconnect();
}

run().catch((err) => { console.error(err); process.exit(1); });
