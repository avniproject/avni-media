import { BadRequestException } from '@nestjs/common';
import { validateDownloadRequest } from './download-request';

const request = (
  record: Record<string, unknown>,
  levelValue = 'Village A',
) => ({
  data: [
    {
      url: 'https://s3.ap-south-1.amazonaws.com/bkt/org/p.jpg',
      address: JSON.stringify({ id: 7, Village: levelValue, is_voided: false }),
      ...record,
    },
  ],
  description: 'd',
  addressLevelTypes: [{ name: 'Village' }],
});

describe('validateDownloadRequest folder names', () => {
  it('accepts a name of exactly 255 bytes', () => {
    expect(() =>
      validateDownloadRequest(request({ conceptName: 'a'.repeat(255) })),
    ).not.toThrow();
  });

  it('refuses a name longer than 255 bytes', () => {
    expect(() =>
      validateDownloadRequest(request({ conceptName: 'a'.repeat(256) })),
    ).toThrow(BadRequestException);
  });

  it('counts bytes, not characters', () => {
    expect(() =>
      validateDownloadRequest(request({ subjectTypeName: 'आ'.repeat(86) })),
    ).toThrow(BadRequestException);
  });

  it('refuses a name with a NUL character', () => {
    expect(() =>
      validateDownloadRequest(request({ encounterTypeName: 'Visit\0x' })),
    ).toThrow(BadRequestException);
  });

  it('refuses an address level value with a NUL character', () => {
    expect(() => validateDownloadRequest(request({}, 'Village\0A'))).toThrow(
      BadRequestException,
    );
  });

  it('refuses an address level value longer than 255 bytes', () => {
    expect(() => validateDownloadRequest(request({}, 'v'.repeat(256)))).toThrow(
      BadRequestException,
    );
  });
});
