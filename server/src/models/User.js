import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    displayName: { type: String, default: '' },
    photoUrl: { type: String, default: '' },
    partnerNickname: { type: String, default: '' },
    partnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    pushToken: { type: String, default: '' },
    lastSeenAt: { type: Date, default: null },
    tokenVersion: { type: Number, default: 0 },
    mood: { type: String, default: '' },
    moodEmoji: { type: String, default: '' },
    publicKey: { type: String, default: '' },
    e2eeEnabled: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const User = mongoose.model('User', userSchema);
