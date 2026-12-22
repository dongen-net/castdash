import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export function createHubKey(): string {
  return randomBytes(24).toString('base64url');
}

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

/** Compares digests, because timingSafeEqual needs equal lengths and an early length check would leak the length. */
export function isHubKeyValid(expected: unknown, given: unknown): boolean {
  if (typeof expected !== 'string' || expected === '' || typeof given !== 'string') return false;
  return timingSafeEqual(digest(expected), digest(given));
}
