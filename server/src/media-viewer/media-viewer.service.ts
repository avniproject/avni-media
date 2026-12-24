import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';
import { DownloadJobs } from '../entity/media.entity';
import { Status } from './status.enum';
import { FileUtility } from '../utils/file-utility';
import axios from 'axios';
import { S3Service } from '../s3/s3.Service';
import * as fs from 'fs';
import * as fsExtra from 'fs-extra';
import * as path from 'path';
import { zip } from 'zip-a-folder';

export type DownloadListItem = Pick<
  DownloadJobs,
  | 'image_description'
  | 'image_count'
  | 'status'
  | 'file_size'
  | 'created_date_time'
> & { zip_url: string | null };
import { safeExtension } from './media-key';
import { AddressLevelType, RecordWithKey } from './download-request';

@Injectable()
export class MediaViewerService {
  private readonly logger = new Logger(MediaViewerService.name);

  constructor(
    private readonly s3Service: S3Service,
    private readonly fileUtility: FileUtility,
    @InjectRepository(DownloadJobs)
    private readonly mediaRepository: Repository<DownloadJobs>,
  ) {}

  async createZipOfMediaFiles(): Promise<{ job: number }[]> {
    const data = await this.mediaRepository.find({
      where: { status: Status.Pending, checked_at: Not(IsNull()) },
    });

    const jsonData = JSON.stringify(data);

    const parsedData = JSON.parse(jsonData);

    await Promise.all(
      Object.keys(parsedData).map(async (id) => {
        const jobId = parsedData[id].id;
        try {
          await this.buildJob(parsedData, id);
        } catch (error) {
          this.logger.error(`Error building job ${jobId}: ${error}`);
        }
      }),
    );

    return data.map((d) => ({ job: d.id }));
  }

  private async buildJob(parsedData, id: string) {
    const jobId = parsedData[id].id;
    const downloadRoot = `job${jobId}`;
    const locationHierarchy = parsedData[id].location_level;
    const downloadResults = await Promise.all(
      parsedData[id].image_metadata.map(
        async (metadata: RecordWithKey, i: number) => {
          const folderName = await this.fileUtility.folderStructure(
            downloadRoot,
            metadata,
            locationHierarchy,
          );
          return await this.downloadMediaItemToFilesystem(
            metadata,
            i,
            folderName,
          );
        },
      ),
    );
    const imageCount = downloadResults.filter(
      (downloadResult) => downloadResult,
    ).length;
    this.logger.log(
      `Completed media downloads for job ${jobId} with ${imageCount} images`,
    );

    const { zipFileName, localZipfilePath, fileSizeInBytes } =
      await this.createZip(jobId, downloadRoot);

    const fileSizeLabel = this.fileUtility.getFileSizeText(fileSizeInBytes);
    const s3FileName = 'media-zipped-files/' + zipFileName;

    this.logger.log(
      `Uploading the zip file ${s3FileName} to S3 at ${localZipfilePath} `,
    );
    const zipFileS3url = await this.s3Service.uploadFileToS3(
      localZipfilePath,
      s3FileName,
    );

    await this.updateDBRecord(
      parsedData,
      id,
      zipFileS3url,
      fileSizeLabel,
      imageCount,
    );
    await this.cleanup(localZipfilePath, downloadRoot);
  }

  private async downloadMediaItemToFilesystem(
    metadata: RecordWithKey,
    index: number,
    folderName: string,
  ) {
    let downloadSuccessful: boolean;
    const s3objectKey = metadata.objectKey;

    try {
      if (typeof s3objectKey === 'string' && s3objectKey !== '') {
        this.logger.debug(`Creating pre-signed url for: ${s3objectKey}`);
        const presignedURL = await this.s3Service.generatePresignedUrl(
          s3objectKey,
        );

        const response = await axios.get(presignedURL, {
          responseType: 'arraybuffer',
        });
        const extension = safeExtension(s3objectKey);
        if (response.status === 200) {
          const fileName = `mediaItem${index}${
            extension ? `.${extension}` : ''
          }`;
          this.logger.debug(
            `Writing local file: ${folderName}/${fileName} for ${s3objectKey}`,
          );
          fs.writeFileSync(
            path.join(folderName, fileName),
            response.data,
            'binary',
          );
        }
        downloadSuccessful = true;
      } else {
        downloadSuccessful = false;
        this.logger.error(`Skipping media item ${index}, no object key`);
      }
    } catch (error) {
      this.logger.error(
        `Error downloading media item ${s3objectKey}: ${error?.message}`,
      );
      downloadSuccessful = false;
    }
    return downloadSuccessful;
  }

  private async cleanup(localZipFilePath: string, downloadRootFolder: string) {
    fs.unlinkSync(localZipFilePath);
    try {
      const rmFolder = this.getRootFolder(downloadRootFolder);
      await fsExtra.removeSync(rmFolder);
      this.logger.log(`Temp directory ${rmFolder} cleaned successfully.`);
    } catch (err) {
      this.logger.error(
        `Error deleting directory ${downloadRootFolder}: ${err}`,
      );
    }
  }

  private async updateDBRecord(
    parsedData,
    id: string,
    zipFileS3url: string,
    fileSizeLabel: string,
    imageCount: number,
  ) {
    const record = parsedData[id];
    const updatedRecord = {
      ...record,
      status: 'Complete',
      zip_url: zipFileS3url,
      file_size: fileSizeLabel,
      image_count: imageCount,
    };
    this.logger.log('Updating the zip URL and job status');
    await this.mediaRepository.update(record.id, updatedRecord);
  }

  private async createZip(id: string, folderName: string) {
    const timestamp = new Date().getTime();
    const zipFileName = `${id}${timestamp}.zip`;
    const filePath = __dirname + zipFileName;
    const fsZipOutputStream = fs.createWriteStream(filePath);
    await zip(folderName, undefined, { customWriteStream: fsZipOutputStream });
    const stats = fs.statSync(filePath);
    const fileSizeInBytes = stats.size;
    return { zipFileName, localZipfilePath: filePath, fileSizeInBytes };
  }

  private getRootFolder(folderName: string) {
    const folderSName = folderName.split('/');
    return folderSName[0];
  }

  async saveDownloadRequestMetadata(
    userUuid: string,
    records: RecordWithKey[],
    description: unknown,
    addressLevelTypes: AddressLevelType[],
  ): Promise<DownloadJobs> {
    if (!userUuid || !Array.isArray(records) || records.length === 0) {
      this.logger.error(`Received invalid download request data`);
      throw new Error('Invalid media data');
    }

    try {
      const media = new DownloadJobs();
      media.username = userUuid;
      media.image_metadata = records;
      media.image_description = description as string;
      media.location_level = addressLevelTypes;
      media.checked_at = new Date();
      this.logger.log('Saving the download request metadata');
      const savedMedia = await this.mediaRepository.save(media);

      return savedMedia;
    } catch (error) {
      this.logger.error(`Error while saving media data: ${error}`);
      throw new Error('Failed to save media data');
    }
  }

  async getAvailableDownloadsList(
    userUuid: string,
  ): Promise<DownloadListItem[]> {
    this.logger.log(`Finding the available download for the user ${userUuid}`);
    const jobs = await this.mediaRepository.find({
      select: {
        id: true,
        image_description: true,
        image_count: true,
        status: true,
        zip_url: true,
        file_size: true,
        created_date_time: true,
      },
      where: { username: userUuid, checked_at: Not(IsNull()) },
      order: { created_date_time: 'DESC' },
    });

    this.logger.log(`Creating presigned URL for all the zip files.`);
    return Promise.all(
      jobs.map(async (job) => ({
        image_description: job.image_description,
        image_count: job.image_count,
        status: job.status,
        file_size: job.file_size,
        created_date_time: job.created_date_time,
        zip_url: job.zip_url
          ? await this.s3Service.generatePresignedUrl(
              job.zip_url.split('.com/')[1],
            )
          : null,
      })),
    );
  }
}
