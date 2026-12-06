import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { StorageDriver, StoredUpload, UploadPayload } from './storage.interface.js';

/**
 * Placeholder for object storage. Deliberately NOT wired to the AWS SDK:
 * no credentials or bucket exist yet, and pulling an unnecessary dependency
 * would violate the project rules. Selecting UPLOAD_DRIVER=s3 therefore fails
 * closed with 503 instead of silently mis-storing files. Implement by adding
 * the SDK behind this same interface when real bucket config is available.
 */
@Injectable()
export class S3StorageDriver implements StorageDriver {
  readonly name = 's3';

  save(_payload: UploadPayload): Promise<StoredUpload> {
    throw new ServiceUnavailableException(
      'S3 storage driver is not configured (no SDK/credentials yet)',
    );
  }

  remove(_key: string): Promise<void> {
    throw new ServiceUnavailableException(
      'S3 storage driver is not configured (no SDK/credentials yet)',
    );
  }
}
