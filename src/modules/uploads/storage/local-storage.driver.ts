import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { StorageDriver, StoredUpload, UploadPayload } from './storage.interface.js';

/**
 * Writes uploads under `UPLOAD_DIR` (relative to CWD) in flat, date-prefixed
 * folders (`images/2026-04-<uuid>.jpeg`). File names are fully generated —
 * the client's original name is never used, which kills path traversal and
 * clobbering by construction. Served statically at `/uploads` (see main.ts).
 */
@Injectable()
export class LocalStorageDriver implements StorageDriver {
  readonly name = 'local';

  private readonly rootDir: string;

  constructor(config: ConfigService) {
    const dir = config.get<string>('infra.uploadDir') ?? 'uploads';
    this.rootDir = resolve(process.cwd(), dir);
  }

  async save(payload: UploadPayload): Promise<StoredUpload> {
    const key = `${payload.kind}-${monthSegment()}-${randomUUID()}.${payload.extension}`;
    const fullPath = join(this.rootDir, key);
    // Defence in depth: the generated key must stay inside the root dir.
    if (!fullPath.startsWith(this.rootDir + requireSep())) {
      throw new ServiceUnavailableException('Upload path rejected');
    }
    await mkdir(dirname(fullPath), { recursive: true });
    await writeFile(fullPath, payload.buffer);
    return { url: `/uploads/${key}`, key, bytes: payload.buffer.byteLength };
  }

  async remove(key: string): Promise<void> {
    // Only flat generated names may be deleted; no separators, no "..".
    if (!/^[\w.-]+$/.test(key)) return;
    try {
      await unlink(join(this.rootDir, key));
    } catch {
      // Already gone / never written: removal is best-effort.
    }
  }
}

function monthSegment(): string {
  const now = new Date();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${now.getUTCFullYear()}-${month}`;
}

/** Platform path separator as a regex-free literal for the startsWith check. */
function requireSep(): string {
  return process.platform === 'win32' ? '\\' : '/';
}
