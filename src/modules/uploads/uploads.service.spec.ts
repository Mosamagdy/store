import { UnprocessableEntityException, UnsupportedMediaTypeException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import sharp from 'sharp';
import { UploadsService } from './uploads.service.js';
import type { StorageDriver, StoredUpload, UploadPayload } from './storage/storage.interface.js';

let PNG: Buffer;
let JPEG: Buffer;

beforeAll(async () => {
  PNG = await sharp({
    create: { width: 8, height: 8, channels: 4, background: { r: 200, g: 50, b: 50, alpha: 1 } },
  })
    .png()
    .toBuffer();
  JPEG = await sharp({
    create: { width: 8, height: 8, channels: 3, background: '#336699' },
  })
    .jpeg()
    .toBuffer();
});
const NOT_AN_IMAGE = Buffer.from('MZ\u0090\u0003\u0000\u0004\u0000\u0000\u0000\u0000', 'binary');

class RecordingDriver implements StorageDriver {
  readonly name = 'recording';
  saved: UploadPayload[] = [];

  async save(payload: UploadPayload): Promise<StoredUpload> {
    this.saved.push(payload);
    return { url: `/uploads/${payload.kind}-generated.${payload.extension}`, key: 'k', bytes: 1 };
  }

  async remove(): Promise<void> {
    /* not used */
  }
}

function setup(maxBytes = 5 * 1024 * 1024) {
  const driver = new RecordingDriver();
  const config = { get: (key: string) => (key === 'infra.maxUploadSizeMb' ? maxBytes / (1024 * 1024) : undefined) };
  const service = new UploadsService(driver, config as unknown as ConfigService);
  return { service, driver };
}

describe('UploadsService', () => {
  it('rejects a request with no file part', async () => {
    const { service } = setup();
    await expect(service.uploadImage(undefined)).rejects.toThrow(UnsupportedMediaTypeException);
  });

  it('sniffs the real image format and derives the extension from bytes', async () => {
    const { service, driver } = setup();
    // Client lies about the name; content decides.
    await service.uploadImage({ buffer: PNG, originalname: 'photo.gif', mimetype: 'image/gif' });
    expect(driver.saved[0].extension).toBe('webp');
    expect(driver.saved[0].mimeType).toBe('image/webp');
    expect(driver.saved).toHaveLength(2);
  });

  it('accepts jpeg by signature', async () => {
    const { service, driver } = setup();
    await service.uploadImage({ buffer: JPEG, originalname: 'x.bin', mimetype: 'application/octect-stream' });
    expect(driver.saved[0].extension).toBe('webp');
  });

  it('rejects a file named .png whose bytes are not an image', async () => {
    const { service, driver } = setup();
    await expect(
      service.uploadImage({ buffer: NOT_AN_IMAGE, originalname: 'evil.png', mimetype: 'image/png' }),
    ).rejects.toThrow(UnprocessableEntityException);
    expect(driver.saved).toHaveLength(0);
  });

  it('enforces the size limit', async () => {
    const { service, driver } = setup(16); // 16 bytes
    const big = Buffer.concat([PNG, Buffer.alloc(1024)]);
    await expect(service.uploadImage({ buffer: big })).rejects.toThrow(/exceeds/);
    expect(driver.saved).toHaveLength(0);
  });

  it('sanitises generic file extensions instead of trusting the client name', async () => {
    const { service, driver } = setup();
    await expect(
      service.uploadFile({ buffer: Buffer.from('hi'), originalname: '../../etc/pa\u0000ss.php', mimetype: 'text/csv' }),
    ).rejects.toThrow(/not allowed/);
    expect(driver.saved).toHaveLength(0);
  });

  it('rejects generic files without an allowed extension', async () => {
    const { service, driver } = setup();
    await expect(
      service.uploadFile({ buffer: Buffer.from('data'), originalname: 'noextension', mimetype: 'x/y' }),
    ).rejects.toThrow(/not allowed/);
    expect(driver.saved).toHaveLength(0);
  });

  it('never lets the client-supplied filename reach the storage key', async () => {
    const { service, driver } = setup();
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
    await service.uploadFile({ buffer: pdf, originalname: 'weird name.pdf', mimetype: 'application/pdf' });
    expect(driver.saved[0].mimeType).toBe('application/pdf');
    expect(JSON.stringify(driver.saved[0])).not.toContain('weird name');
  });

  it('sniffs PDF magic and rejects HTML disguised as pdf (QA-0048)', async () => {
    const { service, driver } = setup();
    await expect(
      service.uploadFile({
        buffer: Buffer.from('<!DOCTYPE html><script>alert(1)</script>'),
        originalname: 'x.pdf',
        mimetype: 'application/pdf',
      }),
    ).rejects.toThrow(UnprocessableEntityException);
    expect(driver.saved).toHaveLength(0);

    await expect(
      service.uploadFile({
        buffer: Buffer.from('%PDF-1.4\n<script>alert(1)</script>\n%%EOF\n'),
        originalname: 'polyglot.pdf',
        mimetype: 'application/pdf',
      }),
    ).rejects.toThrow(/HTML content is not allowed/);

    await expect(
      service.uploadFile({
        buffer: Buffer.from('not-a-pdf'),
        originalname: 'x.pdf',
        mimetype: 'application/pdf',
      }),
    ).rejects.toThrow(/does not look like a PDF/);

    const pdf = Buffer.from('%PDF-1.7\n1 0 obj<<>>endobj\n%%EOF\n');
    await service.uploadFile({ buffer: pdf, originalname: 'ok.pdf', mimetype: 'application/octet-stream' });
    expect(driver.saved[0]).toMatchObject({ extension: 'pdf', mimeType: 'application/pdf' });
  });

  it('sniffs CSV text and rejects HTML or binary disguised as csv (QA-0048)', async () => {
    const { service, driver } = setup();
    await service.uploadFile({
      buffer: Buffer.from('sku,qty\nEXR-1,2\n'),
      originalname: 'stock.csv',
      mimetype: 'application/octet-stream',
    });
    expect(driver.saved[0]).toMatchObject({ extension: 'csv', mimeType: 'text/csv' });

    await expect(
      service.uploadFile({
        buffer: Buffer.from('<html><script>alert(1)</script></html>'),
        originalname: 'evil.csv',
        mimetype: 'text/csv',
      }),
    ).rejects.toThrow(/HTML content is not allowed/);

    await expect(
      service.uploadFile({
        buffer: Buffer.from('sku,qty\n\0binary'),
        originalname: 'evil.csv',
        mimetype: 'text/csv',
      }),
    ).rejects.toThrow(/CSV must be text/);
  });

  it('sniffs JSON and rejects HTML or invalid JSON (QA-0048)', async () => {
    const { service, driver } = setup();
    await service.uploadFile({
      buffer: Buffer.from('{"sku":"EXR-1","qty":2}\n'),
      originalname: 'feed.json',
      mimetype: 'text/plain',
    });
    expect(driver.saved[0]).toMatchObject({ extension: 'json', mimeType: 'application/json' });

    await expect(
      service.uploadFile({
        buffer: Buffer.from('<!DOCTYPE html><html></html>'),
        originalname: 'page.json',
        mimetype: 'application/json',
      }),
    ).rejects.toThrow(/HTML content is not allowed/);

    await expect(
      service.uploadFile({
        buffer: Buffer.from('{not json'),
        originalname: 'broken.json',
        mimetype: 'application/json',
      }),
    ).rejects.toThrow(/does not look like JSON/);
  });
});
