'use strict';

/**
 * MSG91 WhatsApp service — sends approved WhatsApp template messages
 * (order confirmation, status updates, invoice document) via MSG91's
 * WhatsApp Business API, which wraps Meta's own WhatsApp Cloud API template
 * format (`messaging_product`/`type: "template"`/`components`).
 *
 * Every message sent outside a live customer conversation MUST use a
 * Meta-approved template — there's no free-text fallback, unlike SMS.
 *
 * Env vars required:
 *   MSG91_AUTH_KEY                  – same key already used for OTP SMS
 *   MSG91_WHATSAPP_INTEGRATED_NUMBER – the WhatsApp Business number (with
 *                                      country code, no "+") shown in the
 *                                      MSG91 dashboard's WhatsApp number list
 *   MSG91_WHATSAPP_NAMESPACE         – the WABA namespace, from the same
 *                                      dashboard (Templates section)
 *
 * Docs: https://docs.msg91.com/whatsapp
 */

const axios = require('axios');
const { toE164 } = require('./msg91.service');

const BASE_URL = 'https://api.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/';

/**
 * Sends one WhatsApp template message.
 *
 * @param {object} opts
 * @param {string} opts.to - recipient phone, any format (auto-normalised)
 * @param {string} opts.templateName - the approved template's name
 * @param {string[]} [opts.bodyParams] - body {{1}}, {{2}}, ... values in order
 * @param {{ url: string, filename: string }} [opts.document] - for a
 *   template whose header component is a document (e.g. the invoice)
 * @param {string} [opts.languageCode] - defaults to "en"
 */
const sendWhatsAppTemplate = async ({ to, templateName, bodyParams = [], document, languageCode = 'en' }) => {
  const authkey = process.env.MSG91_AUTH_KEY;
  const integratedNumber = process.env.MSG91_WHATSAPP_INTEGRATED_NUMBER;
  const namespace = process.env.MSG91_WHATSAPP_NAMESPACE;
  if (!authkey) throw new Error('MSG91_AUTH_KEY is not configured in .env');
  if (!integratedNumber) throw new Error('MSG91_WHATSAPP_INTEGRATED_NUMBER is not configured in .env');
  if (!namespace) throw new Error('MSG91_WHATSAPP_NAMESPACE is not configured in .env');

  const components = {};
  if (document) {
    components.header_1 = {
      type: 'document',
      filename: document.filename,
      value: document.url,
    };
  }
  bodyParams.forEach((value, i) => {
    components[`body_${i + 1}`] = { type: 'text', value: String(value) };
  });

  const payload = {
    integrated_number: integratedNumber,
    content_type: 'template',
    payload: {
      messaging_product: 'whatsapp',
      type: 'template',
      template: {
        name: templateName,
        language: { code: languageCode, policy: 'deterministic' },
        namespace,
        to_and_components: [
          { to: [toE164(to)], components },
        ],
      },
    },
  };

  const { data } = await axios.post(BASE_URL, payload, {
    headers: { authkey, 'Content-Type': 'application/json' },
  });

  if (data.status && data.status !== 'success') {
    throw new Error(data.message || 'MSG91 failed to send WhatsApp message');
  }

  return data;
};

module.exports = { sendWhatsAppTemplate };
