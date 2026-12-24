import {
  ForbiddenException,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { AvniServerClient } from './avni-server.client';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

const httpError = (status: number, contentType = 'application/json') =>
  Object.assign(new Error('request failed'), {
    response: { status, headers: { 'content-type': contentType }, data: '' },
  });

const clientWith = (env: Record<string, string>) =>
  new AvniServerClient({ get: (name: string) => env[name] } as ConfigService);

describe('AvniServerClient', () => {
  const env = { AVNI_MEDIA_AVNI_SERVER_URL: 'https://server.example/' };
  const auth = { 'AUTH-TOKEN': 'secret-token' };
  let errorLog: jest.SpyInstance;

  beforeEach(() => {
    jest.resetAllMocks();
    errorLog = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    const logged = JSON.stringify(errorLog.mock.calls);
    expect(logged).not.toContain('secret-token');
    errorLog.mockRestore();
  });

  describe('forwardedAuth', () => {
    it('forwards only the token when a sign-in provider is in use', () => {
      const client = clientWith(env);
      expect(
        client.forwardedAuth({
          'auth-token': 't',
          'user-name': 'u',
          'organisation-uuid': 'o',
        }),
      ).toEqual({ 'AUTH-TOKEN': 't' });
    });

    it('forwards the user name only with no sign-in provider', () => {
      const client = clientWith({ ...env, AVNI_MEDIA_IDP_TYPE: 'none' });
      expect(
        client.forwardedAuth({ 'user-name': 'u', 'organisation-uuid': 'o' }),
      ).toEqual({ 'USER-NAME': 'u' });
    });
  });

  describe('getUserUuid', () => {
    it('returns the user id from avni-server', async () => {
      mockedAxios.get.mockResolvedValue({
        status: 200,
        data: { userUUID: 'u-1' },
      });

      await expect(clientWith(env).getUserUuid(auth)).resolves.toBe('u-1');
      expect(mockedAxios.get).toHaveBeenCalledWith(
        'https://server.example/userInfo',
        { headers: auth, timeout: 10000 },
      );
    });

    it('refuses without calling avni-server when there is no sign-in', async () => {
      await expect(clientWith(env).getUserUuid({})).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(mockedAxios.get).not.toHaveBeenCalled();
    });

    it('maps 401 to not signed in', async () => {
      mockedAxios.get.mockRejectedValue(httpError(401));
      await expect(clientWith(env).getUserUuid(auth)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('maps a 500 to unavailable', async () => {
      mockedAxios.get.mockRejectedValue(httpError(500));
      await expect(clientWith(env).getUserUuid(auth)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    });

    it('maps a timeout to unavailable', async () => {
      mockedAxios.get.mockRejectedValue(
        Object.assign(new Error('timeout'), {
          code: 'ECONNABORTED',
          config: { headers: auth },
        }),
      );
      await expect(clientWith(env).getUserUuid(auth)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    });

    it('refuses a reply with no user id', async () => {
      mockedAxios.get.mockResolvedValue({ status: 200, data: {} });
      await expect(clientWith(env).getUserUuid(auth)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    });
  });

  describe('checkUrls', () => {
    const urls = ['https://s3.x.amazonaws.com/b/o/1.jpg'];

    it('accepts a 200 that answers every address', async () => {
      mockedAxios.post.mockResolvedValue({
        status: 200,
        data: { [urls[0]]: 'signed' },
      });
      await expect(
        clientWith(env).checkUrls(auth, urls),
      ).resolves.toBeUndefined();
      expect(mockedAxios.post.mock.calls[0][0]).toBe(
        'https://server.example/media/signedUrls',
      );
      expect(mockedAxios.post.mock.calls[0][1]).toEqual(urls);
    });

    it('refuses a 200 that leaves an address out', async () => {
      mockedAxios.post.mockResolvedValue({ status: 200, data: {} });
      await expect(
        clientWith(env).checkUrls(auth, urls),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
    });

    it('maps 403 to forbidden, and logs a firewall block by its content type', async () => {
      mockedAxios.post.mockRejectedValue(
        httpError(403, 'text/html; charset=utf-8'),
      );
      await expect(
        clientWith(env).checkUrls(auth, urls),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(errorLog).toHaveBeenCalledWith(
        'media-viewer: avni-server call blocked upstream',
      );
    });

    it('maps a 403 from avni-server to forbidden', async () => {
      mockedAxios.post.mockRejectedValue(httpError(403));
      await expect(
        clientWith(env).checkUrls(auth, urls),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(errorLog.mock.calls[0][0]).toContain(
        'media-viewer: avni-server refused the request',
      );
    });
  });
});
