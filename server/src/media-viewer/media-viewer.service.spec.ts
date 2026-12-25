import { IsNull, Not } from 'typeorm';
import { MediaViewerService } from './media-viewer.service';
import { Logger } from '@nestjs/common';
import axios from 'axios';

describe('MediaViewerService', () => {
  let repository: { find: jest.Mock; save: jest.Mock; update: jest.Mock };
  let service: MediaViewerService;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    repository = {
      find: jest.fn().mockResolvedValue([]),
      save: jest.fn().mockImplementation(async (job) => job),
      update: jest.fn(),
    };
    service = new MediaViewerService(
      { generatePresignedUrl: jest.fn() } as any,
      { folderStructure: jest.fn() } as any,
      repository as any,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  it('stamps a saved request as checked and files it under the user', async () => {
    const records = [{ url: 'u', address: '{}', objectKey: 'org/p.jpg' }];
    const saved = await service.saveDownloadRequestMetadata(
      'user-a',
      records,
      'desc',
      [],
    );
    expect(saved.username).toBe('user-a');
    expect(saved.checked_at).toBeInstanceOf(Date);
    expect(saved.image_metadata).toEqual(records);
  });

  it('lists only checked downloads of the user', async () => {
    await service.getAvailableDownloadsList('user-a');
    expect(repository.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { username: 'user-a', checked_at: Not(IsNull()) },
      }),
    );
  });

  it('lists only the fields the downloads page shows', async () => {
    const generatePresignedUrl = jest.fn().mockResolvedValue('signed');
    service = new MediaViewerService(
      { generatePresignedUrl } as any,
      { folderStructure: jest.fn() } as any,
      repository as any,
    );
    repository.find.mockResolvedValue([
      {
        id: 1,
        image_description: 'd',
        image_count: 2,
        status: 'Complete',
        zip_url: 'https://s3.ap-south-1.amazonaws.com/bkt/zips/a.zip',
        file_size: '1 MB',
        created_date_time: 't',
      },
      { id: 2, image_description: 'e', image_count: 1, status: 'Pending' },
    ]);
    const list = await service.getAvailableDownloadsList('user-a');
    const query = repository.find.mock.calls[0][0];
    expect(query.select.image_metadata).toBeUndefined();
    expect(query.select.location_level).toBeUndefined();
    expect(query.select.username).toBeUndefined();
    expect(generatePresignedUrl).toHaveBeenCalledWith('bkt/zips/a.zip');
    expect(list[0]).toEqual({
      image_description: 'd',
      image_count: 2,
      status: 'Complete',
      file_size: '1 MB',
      created_date_time: 't',
      zip_url: 'signed',
    });
    expect(Object.keys(list[1]).sort()).toEqual(
      [
        'created_date_time',
        'file_size',
        'image_count',
        'image_description',
        'status',
        'zip_url',
      ].sort(),
    );
    expect(list[1].zip_url).toBeNull();
  });

  it('builds only checked pending jobs', async () => {
    await service.createZipOfMediaFiles();
    expect(repository.find).toHaveBeenCalledWith({
      where: { status: 'Pending', checked_at: Not(IsNull()) },
    });
  });

  it('builds the zip from the checked key, not the address sent', async () => {
    jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    const generatePresignedUrl = jest.fn().mockResolvedValue('signed');
    const get = jest.spyOn(axios, 'get').mockRejectedValue(new Error('stop'));
    service = new MediaViewerService(
      { generatePresignedUrl } as any,
      { folderStructure: jest.fn().mockResolvedValue('folder') } as any,
      repository as any,
    );
    // Stop after the downloads, before anything is written to disk.
    jest
      .spyOn(service as any, 'createZip')
      .mockRejectedValue(new Error('stop'));
    repository.find.mockResolvedValue([
      {
        id: 1,
        image_metadata: [
          {
            url: 'https://s3.ap-south-1.amazonaws.com/bkt/org/sent.jpg',
            objectKey: 'org/checked.jpg',
          },
        ],
        location_level: [],
      },
    ]);

    await service.createZipOfMediaFiles();

    expect(generatePresignedUrl.mock.calls).toEqual([['org/checked.jpg']]);
    expect(get.mock.calls.map(([address]) => address)).toEqual(['signed']);
  });

  it('keeps going when one job fails', async () => {
    repository.find.mockResolvedValue([
      { id: 1, image_metadata: 'not a list', location_level: [] },
      { id: 2, image_metadata: 'not a list', location_level: [] },
    ]);
    await expect(service.createZipOfMediaFiles()).resolves.toEqual([
      { job: 1 },
      { job: 2 },
    ]);
    expect(Logger.prototype.error).toHaveBeenCalledTimes(2);
  });
});
