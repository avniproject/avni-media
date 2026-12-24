import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  Logger,
  Post,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MediaViewerService } from './media-viewer.service';
import { AvniServerClient } from '../auth/avni-server.client';
import { cleanUrl, deriveObjectKey } from './media-key';
import { RecordWithKey, validateDownloadRequest } from './download-request';

@Controller('media-viewer')
export class MediaViewerController {
  private readonly logger = new Logger(MediaViewerController.name);
  constructor(
    private readonly mediaService: MediaViewerService,
    private readonly avniServerClient: AvniServerClient,
    private readonly configService: ConfigService,
  ) {}

  @Post('/requestDownload')
  @HttpCode(HttpStatus.OK)
  async postMedia(
    @Body() body: unknown,
    @Headers() headers: Record<string, unknown>,
  ) {
    const auth = this.avniServerClient.forwardedAuth(headers);
    const userUuid = await this.avniServerClient.getUserUuid(auth);

    const request = validateDownloadRequest(body);

    const bucket = this.configService.get<string>('AVNI_MEDIA_S3_BUCKET_NAME');
    const region = this.configService.get<string>('AVNI_MEDIA_AWS_REGION');
    const seenKeys = new Set<string>();
    const records: RecordWithKey[] = [];
    for (const record of request.data) {
      const objectKey = deriveObjectKey(record.url, bucket);
      if (objectKey === null || seenKeys.has(objectKey)) {
        continue;
      }
      seenKeys.add(objectKey);
      records.push({ ...record, objectKey });
    }
    if (records.length === 0) {
      throw new BadRequestException('Invalid download request');
    }

    await this.avniServerClient.checkUrls(
      auth,
      records.map((record) => cleanUrl(record.objectKey, bucket, region)),
    );

    try {
      await this.mediaService.saveDownloadRequestMetadata(
        userUuid,
        records,
        request.description,
        request.addressLevelTypes,
      );
      return HttpStatus.OK;
    } catch (error) {
      this.logger.error(
        `ERROR occurred while saving the download request  ${error}`,
      );
      throw new HttpException(
        'Error saving download request',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get('/allData')
  async getAllData(@Headers() headers: Record<string, unknown>) {
    const auth = this.avniServerClient.forwardedAuth(headers);
    const userUuid = await this.avniServerClient.getUserUuid(auth);
    try {
      return await this.mediaService.getAvailableDownloadsList(userUuid);
    } catch (error) {
      this.logger.error(`ERROR occurred while fetching all data  ${error}`);
      throw new HttpException(
        'Error getting all media data',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
