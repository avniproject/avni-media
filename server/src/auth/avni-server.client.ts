import {
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosError } from 'axios';

export type ForwardedAuth = { 'AUTH-TOKEN'?: string; 'USER-NAME'?: string };

const TIMEOUT_MS = 10000;

@Injectable()
export class AvniServerClient {
  private readonly logger = new Logger(AvniServerClient.name);

  constructor(private readonly configService: ConfigService) {}

  forwardedAuth(requestHeaders: Record<string, unknown>): ForwardedAuth {
    const auth: ForwardedAuth = {};
    const token = requestHeaders?.['auth-token'];
    if (typeof token === 'string' && token !== '') {
      auth['AUTH-TOKEN'] = token;
    }
    if (this.configService.get('AVNI_MEDIA_IDP_TYPE') === 'none') {
      const userName = requestHeaders?.['user-name'];
      if (typeof userName === 'string' && userName !== '') {
        auth['USER-NAME'] = userName;
      }
    }
    return auth;
  }

  async getUserUuid(headers: ForwardedAuth): Promise<string> {
    this.requireCredentials(headers);
    let userUuid: unknown;
    try {
      const response = await axios.get(`${this.baseUrl()}/userInfo`, {
        headers: { ...headers },
        timeout: TIMEOUT_MS,
      });
      userUuid = response.data?.userUUID;
    } catch (error) {
      throw this.toNestException(error);
    }
    if (typeof userUuid !== 'string' || userUuid === '') {
      this.logger.error('media-viewer: avni-server gave no user id');
      throw new ServiceUnavailableException();
    }
    return userUuid;
  }

  async checkUrls(headers: ForwardedAuth, urls: string[]): Promise<void> {
    this.requireCredentials(headers);
    let status: number;
    let data: unknown;
    try {
      const response = await axios.post(
        `${this.baseUrl()}/media/signedUrls`,
        urls,
        {
          headers: { ...headers, 'Content-Type': 'application/json' },
          timeout: TIMEOUT_MS,
        },
      );
      status = response.status;
      data = response.data;
    } catch (error) {
      throw this.toNestException(error);
    }
    const allPresent =
      status === 200 &&
      data !== null &&
      typeof data === 'object' &&
      urls.every((url) => Object.prototype.hasOwnProperty.call(data, url));
    if (!allPresent) {
      this.logger.error(
        `media-viewer: avni-server media check incomplete, status ${status}`,
      );
      throw new ServiceUnavailableException();
    }
  }

  private requireCredentials(headers: ForwardedAuth) {
    if (!headers?.['AUTH-TOKEN'] && !headers?.['USER-NAME']) {
      throw new UnauthorizedException();
    }
  }

  private baseUrl(): string {
    const url = this.configService.get<string>('AVNI_MEDIA_AVNI_SERVER_URL');
    if (!url) {
      throw new ServiceUnavailableException();
    }
    return url.replace(/\/+$/, '');
  }

  private toNestException(error: unknown): HttpException {
    if (error instanceof HttpException) {
      return error;
    }
    const axiosError = error as AxiosError;
    const status = axiosError?.response?.status;
    if (status === 401) {
      return new UnauthorizedException();
    }
    if (status === 403) {
      const contentType = String(
        axiosError.response.headers?.['content-type'] ?? '',
      );
      if (contentType.toLowerCase().startsWith('text/html')) {
        this.logger.error('media-viewer: avni-server call blocked upstream');
      } else {
        this.logger.error(
          `media-viewer: avni-server refused the request, status ${status}`,
        );
      }
      return new ForbiddenException();
    }
    if (status) {
      this.logger.error(`media-viewer: avni-server answered status ${status}`);
    } else {
      this.logger.error(
        `media-viewer: avni-server unreachable (${
          axiosError?.code ?? 'unknown'
        })`,
      );
    }
    return new ServiceUnavailableException();
  }
}
