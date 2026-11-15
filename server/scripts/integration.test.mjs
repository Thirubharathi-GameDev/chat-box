import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { io as ioClient } from 'socket.io-client';

process.env.JWT_SECRET = 'integration-test-secret-value';
process.env.CLOUDINARY_CLOUD_NAME = 'demo';
process.env.LOG_LEVEL = 'silent';

let memory;
let server;
let base;

function waitFor(emitter, event, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label)), ms);
    emitter.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

async function request(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

before(async () => {
  memory = await MongoMemoryServer.create();
  process.env.MONGODB_URI = memory.getUri();
  const { connectDb } = await import('../src/db.js');
  const { createServer } = await import('../src/app.js');
  await connectDb();
  ({ server } = createServer());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await memory.stop();
});

describe('chatbox integration', () => {
  it('registers, pairs, sends, dedupes, edits, hides, and receipts', async () => {
    const ada = await request('/api/auth/register', {
      method: 'POST',
      body: { userId: 'ada', password: 'secret1', deviceName: 'Ada Phone' },
    });
    assert.equal(ada.status, 201);

    await request('/api/me', {
      method: 'PATCH',
      token: ada.data.token,
      body: { displayName: 'Ada' },
    });

    const wrong = await request('/api/auth/login', {
      method: 'POST',
      body: { userId: 'ada', password: 'not-the-password' },
    });
    assert.equal(wrong.status, 401);

    const ben = await request('/api/auth/register', {
      method: 'POST',
      body: { userId: 'ben', password: 'secret2' },
    });
    await request('/api/me', {
      method: 'PATCH',
      token: ben.data.token,
      body: { displayName: 'Ben' },
    });

    const code = await request('/api/pair/code', { method: 'POST', token: ada.data.token, body: {} });
    assert.equal(code.status, 200);
    assert.equal(code.data.code.length, 6);

    const paired = await request('/api/pair/redeem', {
      method: 'POST',
      token: ben.data.token,
      body: { code: code.data.code },
    });
    assert.equal(paired.status, 200);
    const conversationId = paired.data.conversation.id;

    const socketA = ioClient(base, { auth: { token: ada.data.token } });
    const socketB = ioClient(base, { auth: { token: ben.data.token } });
    await Promise.all([
      new Promise((resolve) => socketA.on('connect', resolve)),
      new Promise((resolve) => socketB.on('connect', resolve)),
    ]);

    const received = waitFor(socketB, 'message:new', 3000, 'message not received');
    const ack = await new Promise((resolve) => {
      socketA.emit(
        'message:send',
        {
          conversationId,
          clientId: 'c1',
          type: 'text',
          text: 'Hello 😊',
        },
        resolve
      );
    });
    assert.equal(ack.ok, true);
    const event = await received;
    assert.equal(event.message.text, 'Hello 😊');
    assert.equal(event.clientId, 'c1');

    const dedupe = await new Promise((resolve) => {
      socketA.emit(
        'message:send',
        {
          conversationId,
          clientId: 'c1',
          type: 'text',
          text: 'Hello 😊',
        },
        resolve
      );
    });
    assert.equal(dedupe.ok, true);
    assert.equal(dedupe.message.id, ack.message.id);

    const readReceipt = waitFor(socketA, 'message:status', 3000, 'read receipt missing');
    socketB.emit('chat:open', { conversationId });
    const receipt = await readReceipt;
    assert.equal(receipt.status, 'read');
    assert.ok(receipt.messageIds.includes(ack.message.id));

    const editAck = await new Promise((resolve) => {
      socketA.emit(
        'message:edit',
        { conversationId, messageId: ack.message.id, text: 'Hello edited' },
        resolve
      );
    });
    assert.equal(editAck.ok, true);
    assert.equal(editAck.text, 'Hello edited');

    const hideAck = await new Promise((resolve) => {
      socketA.emit(
        'message:hide',
        { conversationId, messageId: ack.message.id },
        resolve
      );
    });
    assert.equal(hideAck.ok, true);

    const health = await request('/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);

    const sessions = await request('/api/auth/sessions', { token: ada.data.token });
    assert.ok(sessions.data.sessions.length >= 1);

    socketA.disconnect();
    socketB.disconnect();
  });
});
