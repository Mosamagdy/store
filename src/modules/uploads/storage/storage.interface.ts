/** Where an uploaded object is filed under inside the storage bucket/dir. */
export type UploadKind = 'products' | 'images' | 'files';

export interface StoredUpload {
  /** Public, app-relative URL (e.g. `/uploads/products/2026-04-ab12.webp`). */
  url: string;
  /** Driver-internal key, needed to delete the object later. */
  key: string;
  bytes: number;
  /** Optional companion thumbnail (WebP). */
  thumbnailUrl?: string;
  thumbnailKey?: string;
}

export interface UploadPayload {
  /** Buffer as buffered by multer (memory storage). */
  buffer: Buffer;
  /** Extension WITHOUT dot, already validated/sanitised. */
  extension: string;
  /** Validated mime type. */
  mimeType: string;
  kind: UploadKind;
}

/**
 * Storage abstraction. v1 ships the local disk driver; the S3 driver exists
 * as a config-gated stub so swapping in object storage later does not touch
 * call sites.
 */
export interface StorageDriver {
  readonly name: string;
  save(payload: UploadPayload): Promise<StoredUpload>;
  remove(key: string): Promise<void>;
}

export const STORAGE_DRIVER = Symbol('STORAGE_DRIVER');
