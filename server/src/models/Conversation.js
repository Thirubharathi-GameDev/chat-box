import mongoose from 'mongoose';

const lastMessageSchema = new mongoose.Schema(
  {
    text: { type: String, default: '' },
    type: {
      type: String,
      enum: ['text', 'image', 'voice', 'gif', 'sticker', 'system'],
      required: true,
    },
    senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    createdAt: { type: Date, required: true },
  },
  { _id: false }
);

const noteSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    text: { type: String, default: '' },
    done: { type: Boolean, default: false },
    updatedAt: { type: Date, default: Date.now },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: false }
);

const photoOfDaySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    mediaUrl: { type: String, required: true },
    day: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const conversationSchema = new mongoose.Schema(
  {
    participants: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }],
    pairKey: { type: String, required: true, unique: true },
    lastMessage: { type: lastMessageSchema, default: null },
    unread: {
      type: Map,
      of: Number,
      default: {},
    },
    anniversaryAt: { type: Date, default: null },
    countdownAt: { type: Date, default: null },
    countdownLabel: { type: String, default: '' },
    notes: { type: [noteSchema], default: [] },
    pinnedMessageId: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null },
    photoOfDay: { type: [photoOfDaySchema], default: [] },
  },
  { timestamps: true }
);

conversationSchema.index({ participants: 1 });

export const Conversation = mongoose.model('Conversation', conversationSchema);
