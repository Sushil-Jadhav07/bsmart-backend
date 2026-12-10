// One-off migration: reshapes every InfluencerProduct's `variants` from the
// old flat { color, size, stock_quantity, price, image } rows into the new
// generic { variant_type, value, dependent_type, dependent_values, ... }
// rows, so the whole catalog uses one consistent shape going forward.
//
// Only touches rows that look old (no `variant_type` field yet) — already-
// migrated or brand-new generic rows are left alone, so this is safe to
// run more than once.
//
// Usage:
//   node scripts/migrateProductVariants.js            (dry run — reports only)
//   node scripts/migrateProductVariants.js --apply     (writes the changes)
'use strict';

require('dotenv').config();
const dns = require('dns');
dns.setServers(['8.8.8.8']); // local resolver can't do SRV lookups for mongodb+srv://

const mongoose = require('mongoose');
const InfluencerProduct = require('../src/models/InfluencerProduct');

const APPLY = process.argv.includes('--apply');

const migrateVariant = (v, index) => {
  if (v.variant_type) return v; // already migrated or already generic
  return {
    variant_type: 'Color',
    value: v.color || '',
    dependent_type: v.size ? 'Size' : '',
    dependent_values: v.size ? [v.size] : [],
    stock_quantity: v.stock_quantity || 0,
    price: v.price || 0,
    image: v.image || null,
    is_default: index === 0,
    is_active: true,
    color: v.color || '',
    size: v.size || '',
  };
};

async function main() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log('[migrateProductVariants] connected, mode:', APPLY ? 'APPLY' : 'DRY RUN');

  const products = await InfluencerProduct.find({ 'variants.0': { $exists: true } }).select('_id name variants').lean();
  console.log(`[migrateProductVariants] ${products.length} product(s) with at least one variant`);

  let needsMigration = 0;
  let alreadyMigrated = 0;

  for (const product of products) {
    const hasOldShape = product.variants.some((v) => !v.variant_type);
    if (!hasOldShape) { alreadyMigrated += 1; continue; }
    needsMigration += 1;

    const migrated = product.variants.map(migrateVariant);

    if (APPLY) {
      await InfluencerProduct.updateOne({ _id: product._id }, { $set: { variants: migrated } });
      console.log(`[migrateProductVariants] migrated "${product.name}" (${product._id}) — ${migrated.length} variant row(s)`);
    } else {
      console.log(`[migrateProductVariants] WOULD migrate "${product.name}" (${product._id}) — ${migrated.length} variant row(s)`);
    }
  }

  console.log(`[migrateProductVariants] done — ${needsMigration} migrated, ${alreadyMigrated} already up to date, ${products.length - needsMigration - alreadyMigrated} skipped`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('[migrateProductVariants] FAILED:', err);
  process.exit(1);
});
