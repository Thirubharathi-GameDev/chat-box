import mongoose from 'mongoose';

const messageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
    },
    senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    clientId: { type: String, default: '' },
    type: {
      type: String,
      enum: ['text', 'image', 'voice', 'gif', 'sticker', 'system'],
      required: true,
    },
    text: { type: String, default: '' },
    mediaUrl: { type: String, default: '' },
    thumbUrl: { type: String, default: '' },
    durationMs: { type: Number, default: 0 },
    waveform: { type: [Number], default: [] },
    transcript: { type: String, default: '' },
    status: { type: String, enum: ['sent', 'delivered', 'read'], default: 'sent' },
    replyTo: {
      messageId: { type: String, default: '' },
      senderId: { type: String, default: '' },
      type: { type: String, default: '' },
      text: { type: String, default: '' },
      mediaUrl: { type: String, default: '' },
    },
    linkPreview: {
      url: { type: String, default: '' },
      title: { type: String, default: '' },
      description: { type: String, default: '' },
      image: { type: String, default: '' },
    },
    reactions: {
      type: [
        {
          userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
          emoji: { type: String, default: '' },
        },
      ],
      default: [],
    },
    starredBy: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: [] },
    hiddenFor: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: [] },
    pinned: { type: Boolean, default: false },
    pinnedAt: { type: Date, default: null },
    edited: { type: Boolean, default: false },
    deleted: { type: Boolean, default: false },
    removedBySender: { type: Boolean, default: false },
    ciphertext: { type: String, default: '' },
    encrypted: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

messageSchema.index({ conversationId: 1, createdAt: -1 });
messageSchema.index({ conversationId: 1, senderId: 1, status: 1 });
messageSchema.index({ conversationId: 1, starredBy: 1 });
messageSchema.index({ conversationId: 1, type: 1, createdAt: -1 });
messageSchema.index({ conversationId: 1, pinned: 1 });
messageSchema.index(
  { conversationId: 1, senderId: 1, clientId: 1 },
  { unique: true, partialFilterExpression: { clientId: { $type: 'string', $gt: '' } } }
);
messageSchema.index({ text: 'text' });

export const Message = mongoose.model('Message', messageSchema);
