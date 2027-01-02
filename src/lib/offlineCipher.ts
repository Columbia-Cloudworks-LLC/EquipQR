import { gcm } from '@noble/ciphers/aes.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { offlineKey } from './offlineKeys';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const VERSION = 'eq1.';

export function opaqueHash(value: string): string {
  return bytesToHex(sha256(encoder.encode(value)));
}

// Authenticate the entire storage address, including account and organization.
// A copied value must never be accepted under a different key.
export function sealBytes(userId: string, address: string, bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = gcm(offlineKey(userId), nonce, encoder.encode(address)).encrypt(bytes);
  const result = new Uint8Array(nonce.length + encrypted.length);
  result.set(nonce);
  result.set(encrypted, nonce.length);
  return result;
}

export function openBytes(userId: string, address: string, bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.length < 28) throw new Error('Incomplete offline record');
  const cipher = gcm(offlineKey(userId), bytes.subarray(0, 12), encoder.encode(address));
  return new Uint8Array(cipher.decrypt(bytes.subarray(12)));
}

export function sealText(userId: string, address: string, text: string): string {
  const bytes = sealBytes(userId, address, encoder.encode(text));
  const native = bytes as Uint8Array & { toBase64?: () => string };
  if (native.toBase64) return VERSION + native.toBase64();
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  }
  return VERSION + btoa(binary);
}

export function isSealed(text: string): boolean {
  return text.startsWith(VERSION);
}

export function openText(userId: string, address: string, text: string): string {
  if (!isSealed(text)) throw new Error('Unrecognized offline record');
  const body = text.slice(VERSION.length);
  // Both writers emit padded Base64. Some decoders silently accept a
  // missing final character, so check the stored format before decoding.
  if (body.length % 4 !== 0) throw new Error('Incomplete offline record');
  const native = Uint8Array as Uint8ArrayConstructor & { fromBase64?: (s: string) => Uint8Array };
  if (native.fromBase64) return decoder.decode(openBytes(userId, address, native.fromBase64(body)));
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return decoder.decode(openBytes(userId, address, bytes));
}
