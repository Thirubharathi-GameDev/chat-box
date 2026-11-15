import mongoose from 'mongoose';

const sessionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    deviceName: { type: String, default: 'Unknown device' },
    platform: { type: String, default: '' },
    lastActiveAt: { type: Date, default: Date.now },
    createdAt: { type: Date, default: Date.now },
  },
  { timestamps: false }
);

sessionSchema.index({ userId: 1, lastActiveAt: -1 });

export const Session = mongoose.model('Session', sessionSchema);
