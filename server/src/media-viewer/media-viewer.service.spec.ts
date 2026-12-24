import { IsNull, Not } from 'typeorm';
import { MediaViewerService } from './media-viewer.service';
import { Logger } from '@nestjs/common';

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
    expect(repository.find).toHaveBeenCalledWith({
      where: { username: 'user-a', checked_at: Not(IsNull()) },
    });
  });

  it('builds only checked pending jobs', async () => {
    await service.createZipOfMediaFiles();
    expect(repository.find).toHaveBeenCalledWith({
      where: { status: 'Pending', checked_at: Not(IsNull()) },
    });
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
