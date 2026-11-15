import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { Session } from '../models/Session.js';
import { asyncHandler, HttpError } from '../errors.js';
import { assertPassword, assertUserId } from '../validate.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import { publicUser } from '../services/serialize.js';

export const authRouter = Router();

async function trackSession(user, req) {
  const deviceName = String(req.body?.deviceName || req.headers['x-device-name'] || 'Unknown device').slice(0, 80);
  const platform = String(req.body?.platform || req.headers['x-platform'] || '').slice(0, 40);
  await Session.create({
    userId: user._id,
    deviceName,
    platform,
    lastActiveAt: new Date(),
  });
  const old = await Session.find({ userId: user._id }).sort({ lastActiveAt: -1 }).skip(10).select('_id');
  if (old.length) {
    await Session.deleteMany({ _id: { $in: old.map((item) => item._id) } });
  }
}

authRouter.post(
  '/register',
  asyncHandler(async (req, res) => {
    const userId = assertUserId(req.body?.userId);
    const password = assertPassword(req.body?.password);
    const passwordHash = await bcrypt.hash(password, 10);
    try {
      const user = await User.create({ userId, passwordHash, displayName: '', tokenVersion: 0 });
      await trackSession(user, req);
      res.status(201).json({ token: signToken(user), user: publicUser(user) });
    } catch (err) {
      if (err?.code === 11000) throw new HttpError(409, 'That user ID is taken.');
      throw err;
    }
  })
);

authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const userId = assertUserId(req.body?.userId);
    const password = assertPassword(req.body?.password);
    const user = await User.findOne({ userId });
    const matches = await bcrypt.compare(
      password,
      user?.passwordHash || '$2b$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi'
    );
    if (!user || !matches) {
      throw new HttpError(401, 'User ID or password is wrong.');
    }
    await trackSession(user, req);
    res.json({ token: signToken(user), user: publicUser(user) });
  })
);

authRouter.post(
  '/logout-everywhere',
  requireAuth,
  asyncHandler(async (req, res) => {
    req.user.tokenVersion = (req.user.tokenVersion || 0) + 1;
    await req.user.save();
    await Session.deleteMany({ userId: req.user._id });
    res.json({ token: signToken(req.user), user: publicUser(req.user) });
  })
);

authRouter.get(
  '/sessions',
  requireAuth,
  asyncHandler(async (req, res) => {
    const sessions = await Session.find({ userId: req.user._id }).sort({ lastActiveAt: -1 }).limit(20).lean();
    res.json({
      sessions: sessions.map((item) => ({
        id: item._id.toString(),
        deviceName: item.deviceName,
        platform: item.platform,
        lastActiveAt: item.lastActiveAt?.toISOString?.() || null,
        createdAt: item.createdAt?.toISOString?.() || null,
      })),
    });
  })
);

authRouter.delete(
  '/sessions/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    await Session.deleteOne({ _id: req.params.id, userId: req.user._id });
    res.json({ ok: true });
  })
);
