const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  recipient: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  sender: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  type: {
    type: String,
    enum: [
      'like', 'comment', 'follow', 'mention', 'order', 'payout', 'admin',
      'vendor_approved', 'ad_approved',
      'comment_like', 'comment_reply', 'post_save', 'post_tag',
      'ad_comment', 'ad_like', 'ad_save', 'ad_rejected',
      'vendor_rejected',
      'coins_credited', 'coins_debited',
      'story_view', 'login_alert',
      'follow_request', 'follow_accepted',

      // ── Tweet types ───────────────────────────────────────────────────────
      'tweet_like',        // liked a tweet
      'tweet_comment',     // commented on a tweet

      // ── Tag / mention types ────────────────────────────────────────────────
      'reel_tag',          // tagged in a reel
      'ad_tag',            // tagged in an ad
      'promote_reel_tag',  // tagged in a promote reel

      // ── Chat ──────────────────────────────────────────────────────────────
      'chat_message',      // new chat message

      // ── Subscriber types ──────────────────────────────────────────────────
      // Fired to subscribers when a watched user/vendor publishes content
      'subscribed_user_post',   // watched user posted a photo/video post
      'subscribed_user_reel',   // watched user posted a reel
      'subscribed_vendor_post', // watched vendor posted content

      // Fired to the vendor themselves when their subscription is expiring
      'subscription_expiring',  // sent X days before expiry
      'subscription_expired',   // sent on/after expiry day

      // ── Support queries ───────────────────────────────────────────────────
      'support_query',   // new query submitted — sent to admins/sales
      'support_reply',   // reply added — sent to the other party
      'support_status',  // status changed — sent to user
      'support_assign',  // query assigned — sent to sales officer

      // ── Gift card orders ─────────────────────────────────────────────────
      // ── Marketplace product orders ───────────────────────────────────────
      'order_placed',           // buyer — order paid and placed
      'order_seller_new',       // seller — a new order includes their items
      'order_status',           // buyer — order moved to confirmed/processing/shipped/delivered
      'order_cancelled',        // buyer or seller — order cancelled
      'order_refunded',         // buyer — refund processed
      'order_payment_failed',   // buyer — checkout payment could not be verified
      'order_refund_pending',   // buyer — cancelled, automatic refund failed, handled manually
      'order_refund_failed',    // admin — automatic Razorpay refund failed, needs manual refund

      // ── Voice/video calling ──────────────────────────────────────────────
      'call_missed',            // the other person's call went unanswered
      'gift_card_order',        // sent to the member — their order's status changed
      'gift_card_order_admin',  // sent to admin/sales — an order needs attention or changed

      // ── Bug reports ───────────────────────────────────────────────────────
      'bug_report_status',  // sent to the reporter — their bug report's status changed
      'bug_report_admin',   // sent to admin/sales — a new bug report was submitted

      // ── Content reports ──────────────────────────────────────────────────
      'content_report_status',     // sent to the reporter — their report's status changed
      'content_report_admin',      // sent to admin/sales — a new content report was submitted
      'content_moderation_action', // sent to the content owner — action was taken on their content/account

      // ── Marketplace categories ───────────────────────────────────────────
      'category_removed', // sent to a seller — their product/service's category was retired/renamed

      // ── Marketplace tags ──────────────────────────────────────────────────
      'tag_removed', // sent to a seller — a tag on their product/service was retired/renamed
    ],
    required: true
  },
  message: { type: String, required: true },
  link:    { type: String },
  isRead:  { type: Boolean, default: false }
}, { timestamps: true });

module.exports = mongoose.model('Notification', notificationSchema);
