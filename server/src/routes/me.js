import { Router } from 'express';
import multer from 'multer';
import { asyncHandler, HttpError } from '../errors.js';
import { requireAuth } from '../middleware/auth.js';
import { uploadBuffer } from '../services/cloudinary.js';
import { User } from '../models/User.js';
import { publicUser } from '../services/serialize.js';
import { acknowledgeDelivery, emitProfileUpdate } from '../sockets/chat.js';
import { assertDisplayName, assertNickname } from '../validate.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
});

function isImage(file) {
  const name = (file.originalname || '').toLowerCase();
  return (
    ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].includes(file.mimetype) ||
    /\.(jpe?g|png|webp|heic|heif)$/.test(name)
  );
}

export const meRouter = Router();

meRouter.use(requireAuth);

meRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ user: publicUser(req.user) });
  })
);

meRouter.patch(
  '/',
  asyncHandler(async (req, res) => {
    req.user.displayName = assertDisplayName(req.body?.displayName);
    await req.user.save();
    emitProfileUpdate(req.user);
    res.json({ user: publicUser(req.user) });
  })
);

meRouter.patch(
  '/nickname',
  asyncHandler(async (req, res) => {
    req.user.partnerNickname = assertNickname(req.body?.nickname ?? '');
    await req.user.save();
    res.json({ user: publicUser(req.user) });
  })
);

meRouter.patch(
  '/mood',
  asyncHandler(async (req, res) => {
    const mood = String(req.body?.mood || '').trim().slice(0, 40);
    const moodEmoji = String(req.body?.moodEmoji || '').trim().slice(0, 8);
    req.user.mood = mood;
    req.user.moodEmoji = moodEmoji;
    await req.user.save();
    emitProfileUpdate(req.user);
    res.json({ user: publicUser(req.user) });
  })
);

meRouter.patch(
  '/e2ee',
  asyncHandler(async (req, res) => {
    const publicKey = String(req.body?.publicKey || '').trim().slice(0, 2000);
    const enabled = Boolean(req.body?.enabled);
    if (enabled && !publicKey) throw new HttpError(400, 'Public key is required.');
    req.user.publicKey = enabled ? publicKey : '';
    req.user.e2eeEnabled = enabled;
    await req.user.save();
    emitProfileUpdate(req.user);
    res.json({ user: publicUser(req.user) });
  })
);

meRouter.post(
  '/photo',
  (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (!err) {
        next();
        return;
      }
      if (err.code === 'LIMIT_FILE_SIZE') {
        next(new HttpError(400, 'Photo must be under 8 MB.'));
        return;
      }
      next(new HttpError(400, 'Could not read that photo.'));
    });
  },
  asyncHandler(async (req, res) => {
    if (!req.file || !isImage(req.file)) throw new HttpError(400, 'Choose a photo.');
    const uploaded = await uploadBuffer(req.file.buffer, {
      folder: 'chatbox/profiles',
      resourceType: 'image',
    });
    req.user.photoUrl = uploaded.secure_url;
    await req.user.save();
    emitProfileUpdate(req.user);
    res.json({ user: publicUser(req.user) });
  })
);

meRouter.post(
  '/delivered',
  asyncHandler(async (req, res) => {
    const messageId = typeof req.body?.messageId === 'string' ? req.body.messageId.trim() : '';
    const conversationId =
      typeof req.body?.conversationId === 'string' ? req.body.conversationId.trim() : '';
    await acknowledgeDelivery(req.user._id, { messageId, conversationId });
    res.json({ ok: true });
  })
);

meRouter.post(
  '/push-token',
  asyncHandler(async (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (token.length > 4096) {
      throw new HttpError(400, 'Missing notification token.');
    }
    if (token) {
      await User.updateMany({ _id: { $ne: req.user._id }, pushToken: token }, { $set: { pushToken: '' } });
    }
    req.user.pushToken = token;
    await req.user.save();
    res.json({ ok: true });
  })
);
