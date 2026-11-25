import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UploadsService } from './uploads.service.js';
import { AdminUploadsController } from './admin-uploads.controller.js';
import { LocalStorageDriver } from './storage/local-storage.driver.js';
import { S3StorageDriver } from './storage/s3-storage.driver.js';
import { STORAGE_DRIVER, type StorageDriver } from './storage/storage.interface.js';

/**
 * Driver selection lives here so call sites only know the StorageDriver
 * interface. UPLOAD_DRIVER=local (default) writes under UPLOAD_DIR and the
 * folder is served statically; =s3 resolves to the fail-closed stub until an
 * object-storage implementation with real credentials exists.
 */
@Module({
  controllers: [AdminUploadsController],
  providers: [
    LocalStorageDriver,
    S3StorageDriver,
    {
      provide: STORAGE_DRIVER,
      inject: [ConfigService, LocalStorageDriver, S3StorageDriver],
      useFactory: (config: ConfigService, local: LocalStorageDriver, s3: S3StorageDriver): StorageDriver => {
        const driver = config.get<string>('infra.uploadDriver') === 's3' ? s3 : local;
        const isProd = config.get<boolean>('app.isProd') === true;
        const allowLocal = config.get<boolean>('infra.allowLocalUploadsInProd') === true;
        if (isProd && driver.name === 'local' && !allowLocal) {
          new Logger(UploadsModule.name).error(
            'UPLOAD_DRIVER=local is disabled in production (set ALLOW_LOCAL_UPLOADS_IN_PROD=true only for debugging)',
          );
          throw new Error('Local upload driver refused in production');
        }
        return driver;
      },
    },
    UploadsService,
  ],
  exports: [UploadsService],
})
export class UploadsModule {}
