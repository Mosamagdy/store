import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { StorageDriver, StoredUpload, UploadPayload } from './storage.interface.js';

/**
 * Writes uploads under `UPLOAD_DIR` (relative to CWD) in kind subfolders
 * (`products/2026-04-<uuid>.webp`, `files/2026-04-<uuid>.pdf`). File names are
 * fully generated — the client's original name is never used, which kills path
 * traversal and clobbering by construction. Served statically at `/uploads`
 * (see app.setup.ts).
 *
 * Legacy flat keys (`images-2026-11-<uuid>.webp`) are still deletable for GC of
 * older product rows; new writes always use the subdirectory layout.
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
    const key = `${payload.kind}/${monthSegment()}-${randomUUID()}.${payload.extension}`;
    const fullPath = join(this.rootDir, ...key.split('/'));
    // Defence in depth: the generated key must stay inside the root dir.
    if (!fullPath.startsWith(this.rootDir + sep)) {
      throw new ServiceUnavailableException('Upload path rejected');
    }
    await mkdir(dirname(fullPath), { recursive: true });
    await writeFile(fullPath, payload.buffer);
    return { url: `/uploads/${key}`, key, bytes: payload.buffer.byteLength };
  }

  async remove(key: string): Promise<void> {
    if (!isSafeUploadKey(key)) return;
    try {
      await unlink(join(this.rootDir, ...key.split('/')));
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

/** Flat legacy keys or `{kind}/{filename}` — never `..` or absolute paths. */
export function isSafeUploadKey(key: string): boolean {
  if (!key || key.includes('..') || key.startsWith('/') || key.startsWith('\\')) {
    return false;
  }
  // Legacy flat: images-2026-11-<uuid>.webp
  if (/^[\w.-]+$/.test(key)) return true;
  // Subdir: products/2026-12-<uuid>.webp | files/... | images/...
  return /^(products|images|files)\/[\w.-]+$/.test(key);
}
