import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { AvniServerClient } from '../auth/avni-server.client';
import { MediaViewerController } from './media-viewer.controller';
import { MediaViewerService } from './media-viewer.service';

const bucket = 'bkt';
const region = 'ap-south-1';
const base = `https://s3.${region}.amazonaws.com/${bucket}`;

const photo = (url: string, extra: Record<string, unknown> = {}) => ({
  url,
  address: '{"District": "D1", "id": 7, "Block": null}',
  subjectTypeName: 'Individual',
  encounterTypeName: null,
  conceptName: 'Photo',
  ...extra,
});

const request = (data: unknown[], extra: Record<string, unknown> = {}) => ({
  username: 'someone-else',
  data,
  description: 'desc',
  addressLevelTypes: [{ name: 'District' }, { name: 'Block' }],
  ...extra,
});

describe('MediaViewerController', () => {
  let controller: MediaViewerController;
  let avniServer: {
    getUserUuid: jest.Mock;
    checkUrls: jest.Mock;
    forwardedAuth: jest.Mock;
  };
  let service: {
    saveDownloadRequestMetadata: jest.Mock;
    getAvailableDownloadsList: jest.Mock;
  };
  const headers = { 'auth-token': 'token-a' };
  const auth = { 'AUTH-TOKEN': 'token-a' };

  beforeEach(async () => {
    avniServer = {
      forwardedAuth: jest.fn().mockReturnValue(auth),
      getUserUuid: jest.fn().mockResolvedValue('user-a'),
      checkUrls: jest.fn().mockResolvedValue(undefined),
    };
    service = {
      saveDownloadRequestMetadata: jest.fn().mockResolvedValue({}),
      getAvailableDownloadsList: jest.fn().mockResolvedValue([]),
    };
    const config = {
      get: (name: string) =>
        ({ AVNI_MEDIA_S3_BUCKET_NAME: bucket, AVNI_MEDIA_AWS_REGION: region }[
          name
        ]),
    };
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MediaViewerController],
      providers: [
        { provide: AvniServerClient, useValue: avniServer },
        { provide: MediaViewerService, useValue: service },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();
    controller = module.get<MediaViewerController>(MediaViewerController);
  });

  describe('requestDownload', () => {
    it('files the request under the signed-in user, not the one named', async () => {
      await controller.postMedia(
        request([photo(`${base}/orgA/p1.jpg`), photo(`${base}/orgA/p2.png`)]),
        headers,
      );

      expect(avniServer.getUserUuid).toHaveBeenCalledWith(auth);
      expect(avniServer.checkUrls).toHaveBeenCalledWith(auth, [
        `${base}/orgA/p1.jpg`,
        `${base}/orgA/p2.png`,
      ]);
      const [userUuid, records] =
        service.saveDownloadRequestMetadata.mock.calls[0];
      expect(userUuid).toBe('user-a');
      expect(records.map((r) => r.objectKey)).toEqual([
        'orgA/p1.jpg',
        'orgA/p2.png',
      ]);
    });

    it('refuses when the sign-in is refused, and saves nothing', async () => {
      avniServer.getUserUuid.mockRejectedValue(new UnauthorizedException());

      await expect(
        controller.postMedia(request([photo(`${base}/orgA/p1.jpg`)]), {}),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(avniServer.checkUrls).not.toHaveBeenCalled();
      expect(service.saveDownloadRequestMetadata).not.toHaveBeenCalled();
    });

    it('refuses the whole request when the photo check is refused', async () => {
      avniServer.checkUrls.mockRejectedValue(new ForbiddenException());

      await expect(
        controller.postMedia(
          request([photo(`${base}/orgA/p1.jpg`), photo(`${base}/orgB/p2.jpg`)]),
          headers,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(service.saveDownloadRequestMetadata).not.toHaveBeenCalled();
    });

    it('refuses when the main server cannot be reached', async () => {
      avniServer.getUserUuid.mockRejectedValue(
        new ServiceUnavailableException(),
      );

      await expect(
        controller.postMedia(request([photo(`${base}/orgA/p1.jpg`)]), headers),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(service.saveDownloadRequestMetadata).not.toHaveBeenCalled();
    });

    it('sends the folder a disguised address really points at to the check', async () => {
      await controller.postMedia(
        request([photo(`${base}/orgA/%2e%2e/orgB/p.jpg`)]),
        headers,
      );

      expect(avniServer.checkUrls).toHaveBeenCalledWith(auth, [
        `${base}/orgB/p.jpg`,
      ]);
    });

    it('never checks or keeps an address that hides a folder step', async () => {
      await controller.postMedia(
        request([
          photo(`${base}/orgA%2F..%2ForgB/p.jpg`),
          photo(`${base}/orgA/p1.jpg`),
        ]),
        headers,
      );

      expect(avniServer.checkUrls).toHaveBeenCalledWith(auth, [
        `${base}/orgA/p1.jpg`,
      ]);
    });

    it('leaves out an address that is not a photo address, and drops duplicates', async () => {
      await controller.postMedia(
        request([
          photo('just some text'),
          photo(`${base}/orgA/p1.jpg`),
          photo(`${base}/orgA/p1.jpg`),
        ]),
        headers,
      );

      const records = service.saveDownloadRequestMetadata.mock.calls[0][1];
      expect(records).toHaveLength(1);
    });

    it('refuses when no photo address is left', async () => {
      await expect(
        controller.postMedia(request([photo('just some text')]), headers),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(avniServer.checkUrls).not.toHaveBeenCalled();
    });

    it('refuses more than 1,000 photos', async () => {
      const data = Array.from({ length: 1001 }, (_, i) =>
        photo(`${base}/orgA/p${i}.jpg`),
      );
      await expect(
        controller.postMedia(request(data), headers),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(avniServer.checkUrls).not.toHaveBeenCalled();
    });

    it.each([
      [{ subjectTypeName: '..' }],
      [{ encounterTypeName: '.' }],
      [{ conceptName: 'a/../../x' }],
      [{ conceptName: '../' }],
      [{ subjectTypeName: 5 }],
      [{ address: '{"District": "../x"}' }],
      [{ address: '{"District": 4}' }],
      [{ address: 'not json' }],
      [{ address: '[1]' }],
    ])('refuses a malformed record %j', async (extra) => {
      await expect(
        controller.postMedia(
          request([photo(`${base}/orgA/p1.jpg`, extra)]),
          headers,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(service.saveDownloadRequestMetadata).not.toHaveBeenCalled();
    });

    it.each([
      [{ data: [] }],
      [{ data: 'x' }],
      [{ addressLevelTypes: [{ name: 3 }] }],
      [{ addressLevelTypes: undefined }],
    ])('refuses a malformed request %j', async (extra) => {
      await expect(
        controller.postMedia(
          request([photo(`${base}/orgA/p1.jpg`)], extra),
          headers,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('accepts names with a slash in them', async () => {
      await controller.postMedia(
        request([
          photo(`${base}/orgA/p1.jpg`, { conceptName: 'Mother/Child' }),
        ]),
        headers,
      );
      expect(service.saveDownloadRequestMetadata).toHaveBeenCalled();
    });
  });

  describe('allData', () => {
    it("lists the signed-in user's downloads only", async () => {
      await controller.getAllData(headers);

      expect(service.getAvailableDownloadsList).toHaveBeenCalledWith('user-a');
    });

    it('returns nothing without sign-in', async () => {
      avniServer.getUserUuid.mockRejectedValue(new UnauthorizedException());

      await expect(controller.getAllData({})).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(service.getAvailableDownloadsList).not.toHaveBeenCalled();
    });
  });
});
