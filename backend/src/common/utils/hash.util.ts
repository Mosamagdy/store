import { createHash, randomBytes } from 'node:crypto';
import { hash, verify, argon2id, type HashOptions } from 'argon2';

const ARGON2_OPTIONS: HashOptions = {
  type: argon2id,
  memoryCost: 19_456, // 19 MiB
  timeCost: 2,
  parallelism: 1,
};

export async function hashPassword(plain: string): Promise<string> {
  return hash(plain, ARGON2_OPTIONS);
}

export async function verifyPassword(hashStr: string, plain: string): Promise<boolean> {
  try {
    return await verify(hashStr, plain);
  } catch {
    return false;
  }
}

/** sha256 hex — used to store refresh/claim tokens without persisting the raw value. */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Cryptographically random url-safe token (raw value shown once, stored hashed). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}
