/**
 * One-off migration: stop disappearing messages.
 * Unsets expiresAt on messages, drops the TTL index, and clears disappearAfterMs.
 *
 * Usage: node scripts/drop-disappear.mjs
 * Requires MONGODB_URI (or MONGO_URL) in the environment.
 */
import mongoose from 'mongoose';

const uri = process.env.MONGODB_URI || process.env.MONGO_URL || '';
if (!uri) {
  console.error('Set MONGODB_URI (or MONGO_URL) before running this script.');
  process.exit(1);
}

await mongoose.connect(uri);
const db = mongoose.connection.db;

const messages = db.collection('messages');
const conversations = db.collection('conversations');

const unsetExpires = await messages.updateMany(
  { expiresAt: { $exists: true } },
  { $unset: { expiresAt: '' } }
);
console.log(`Cleared expiresAt on ${unsetExpires.modifiedCount} messages.`);

const indexes = await messages.indexes();
for (const index of indexes) {
  const keys = Object.keys(index.key || {});
  if (keys.length === 1 && keys[0] === 'expiresAt') {
    await messages.dropIndex(index.name);
    console.log(`Dropped index ${index.name}`);
  }
}

const clearedConversations = await conversations.updateMany(
  { disappearAfterMs: { $exists: true } },
  { $unset: { disappearAfterMs: '' } }
);
console.log(`Cleared disappearAfterMs on ${clearedConversations.modifiedCount} conversations.`);

await mongoose.disconnect();
console.log('Done.');
