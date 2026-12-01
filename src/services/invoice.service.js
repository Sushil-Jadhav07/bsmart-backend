'use strict';

/**
 * Generates a simple invoice PDF for an order and uploads it to R2, so it has
 * a public URL that can be attached as a WhatsApp document-header message.
 *
 * No invoice generation existed in this codebase before — this is new.
 */

const PDFDocument = require('pdfkit');
const { PutObjectCommand } = require('@aws-sdk/client-s3');
const { s3, BUCKET } = require('../config/multer');

const money = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN')}`;

const buildInvoicePdfBuffer = (order) => new Promise((resolve, reject) => {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));
  doc.on('end', () => resolve(Buffer.concat(chunks)));
  doc.on('error', reject);

  doc.fontSize(20).text('BSmart', { continued: false });
  doc.fontSize(10).fillColor('#666').text('Invoice').moveDown(1.5);

  doc.fillColor('#000').fontSize(12);
  doc.text(`Order: ${order.order_number}`);
  doc.text(`Date: ${new Date(order.placed_at || order.createdAt).toLocaleDateString('en-IN')}`);
  doc.moveDown();

  const addr = order.shipping_address || {};
  doc.fontSize(11).text('Shipping to:');
  doc.fontSize(10).fillColor('#333');
  doc.text(addr.name || '');
  doc.text(addr.address_line1 || '');
  if (addr.address_line2) doc.text(addr.address_line2);
  doc.text([addr.city, addr.state, addr.pincode].filter(Boolean).join(', '));
  doc.text(addr.country || '');
  doc.moveDown(1.5);

  doc.fillColor('#000').fontSize(11);
  const tableTop = doc.y;
  doc.text('Item', 50, tableTop, { width: 220 });
  doc.text('Qty', 280, tableTop, { width: 50, align: 'right' });
  doc.text('Unit Price', 340, tableTop, { width: 90, align: 'right' });
  doc.text('Subtotal', 440, tableTop, { width: 90, align: 'right' });
  doc.moveDown(0.5);
  doc.moveTo(50, doc.y).lineTo(530, doc.y).strokeColor('#ccc').stroke();
  doc.moveDown(0.5);

  doc.fontSize(10).fillColor('#333');
  for (const item of order.items) {
    const rowY = doc.y;
    doc.text(item.name, 50, rowY, { width: 220 });
    doc.text(String(item.quantity), 280, rowY, { width: 50, align: 'right' });
    doc.text(money(item.unit_price), 340, rowY, { width: 90, align: 'right' });
    doc.text(money(item.subtotal), 440, rowY, { width: 90, align: 'right' });
    doc.moveDown(0.8);
  }

  doc.moveDown(0.5);
  doc.moveTo(50, doc.y).lineTo(530, doc.y).strokeColor('#ccc').stroke();
  doc.moveDown(0.5);

  doc.fontSize(10).fillColor('#000');
  doc.text(`Subtotal: ${money(order.subtotal_amount)}`, { align: 'right' });
  if (order.shipping_fee) doc.text(`Shipping: ${money(order.shipping_fee)}`, { align: 'right' });
  if (order.coins_used) doc.text(`Coins used: -${money(order.coins_used)}`, { align: 'right' });
  doc.fontSize(12).text(`Total: ${money(order.total_amount)}`, { align: 'right' });

  doc.moveDown(2);
  doc.fontSize(9).fillColor('#999').text('Thank you for shopping with BSmart.', { align: 'center' });

  doc.end();
});

const buildPublicUrl = (key) => {
  let base = process.env.R2_PUBLIC_BASE_URL || '';
  if (!base) throw new Error('R2_PUBLIC_BASE_URL is not set');
  if (!base.startsWith('http')) base = `https://${base}`;
  base = base.replace(/\/+$/, '');
  return `${base}/${key}`;
};

/**
 * Generates and uploads the invoice for an order, returning its public URL
 * and filename (for the WhatsApp document-header message). Always
 * regenerates — the content is deterministic from the order, and
 * overwriting the same R2 key is harmless, so there's no need to check
 * whether one already exists first.
 */
const generateInvoiceUrl = async (order) => {
  const key = `uploads/invoices/${order.order_number}.pdf`;
  const buffer = await buildInvoicePdfBuffer(order);

  await s3.send(new PutObjectCommand({
    Bucket: BUCKET,
    Key: key,
    Body: buffer,
    ContentType: 'application/pdf',
  }));

  return { url: buildPublicUrl(key), filename: `${order.order_number}.pdf` };
};

module.exports = { generateInvoiceUrl, buildInvoicePdfBuffer };
