import * as SecureStore from 'expo-secure-store';
import nacl from 'tweetnacl';
import { decodeBase64, decodeUTF8, encodeBase64, encodeUTF8 } from 'tweetnacl-util';

const KEY = 'chatbox.e2ee.secret';

function bytesToB64(bytes) {
  return encodeBase64(bytes);
}

function b64ToBytes(value) {
  return decodeBase64(value);
}

export async function loadOrCreateKeyPair() {
  const saved = await SecureStore.getItemAsync(KEY);
  if (saved) {
    const parsed = JSON.parse(saved);
    return {
      publicKey: parsed.publicKey,
      secretKey: parsed.secretKey,
    };
  }
  const pair = nacl.box.keyPair();
  const packed = {
    publicKey: bytesToB64(pair.publicKey),
    secretKey: bytesToB64(pair.secretKey),
  };
  await SecureStore.setItemAsync(KEY, JSON.stringify(packed));
  return packed;
}

export async function clearKeyPair() {
  await SecureStore.deleteItemAsync(KEY);
}

export function encryptText(plain, theirPublicKeyB64, mySecretKeyB64) {
  const nonce = nacl.randomBytes(nacl.box.nonceLength);
  const message = decodeUTF8(String(plain || ''));
  const boxed = nacl.box(message, nonce, b64ToBytes(theirPublicKeyB64), b64ToBytes(mySecretKeyB64));
  return `${bytesToB64(nonce)}.${bytesToB64(boxed)}`;
}

export function decryptText(ciphertext, theirPublicKeyB64, mySecretKeyB64) {
  if (!ciphertext || !ciphertext.includes('.')) return '';
  const [nonceB64, boxB64] = ciphertext.split('.');
  const opened = nacl.box.open(
    b64ToBytes(boxB64),
    b64ToBytes(nonceB64),
    b64ToBytes(theirPublicKeyB64),
    b64ToBytes(mySecretKeyB64)
  );
  if (!opened) return '';
  return encodeUTF8(opened);
}
