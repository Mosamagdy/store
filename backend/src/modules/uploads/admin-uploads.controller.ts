import { Controller, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ADMIN_PANEL_ROLES } from '../../common/constants/admin-roles.js';
import { UploadsService } from './uploads.service.js';
import { UploadResultDto } from './dto/upload-result.dto.js';

const IMAGE_UPLOAD_BODY = {
  type: 'object',
  properties: { file: { type: 'string', format: 'binary' } },
  required: ['file'],
};

@ApiTags('uploads')
@ApiBearerAuth()
@Controller('admin/uploads')
@Roles(...ADMIN_PANEL_ROLES)
export class AdminUploadsController {
  constructor(private readonly uploads: UploadsService) {}

  @Post('image')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: IMAGE_UPLOAD_BODY })
  @ApiOperation({ summary: 'Upload an image (magic-byte validated: jpeg/png/gif/webp; re-encoded to WebP)' })
  @ApiOkResponse({ type: UploadResultDto })
  uploadImage(@UploadedFile() file?: unknown) {
    return this.uploads.uploadImage(file);
  }

  @Post('file')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: IMAGE_UPLOAD_BODY })
  @ApiOperation({ summary: 'Upload a generic file (size-limited, random name)' })
  @ApiOkResponse({ type: UploadResultDto })
  uploadFile(@UploadedFile() file?: unknown) {
    return this.uploads.uploadFile(file);
  }
}
