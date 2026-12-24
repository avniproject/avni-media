import { BadRequestException } from '@nestjs/common';

export const MAX_MEDIA_PER_DOWNLOAD = 1000;

export type MediaRecord = {
  url: string;
  address: string;
  subjectTypeName?: string | null;
  encounterTypeName?: string | null;
  conceptName?: string | null;
  [field: string]: unknown;
};

export type RecordWithKey = MediaRecord & { objectKey: string };

export type AddressLevelType = { name: string; [field: string]: unknown };

export type DownloadRequest = {
  data: MediaRecord[];
  description: unknown;
  addressLevelTypes: AddressLevelType[];
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const hasFolderStep = (value: string): boolean =>
  value.split(/[\\/]/).some((part) => part === '.' || part === '..');

const MAX_FOLDER_NAME_BYTES = 255;

const isFolderName = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  (typeof value === 'string' &&
    !hasFolderStep(value) &&
    !value.includes('\0') &&
    Buffer.byteLength(value, 'utf8') <= MAX_FOLDER_NAME_BYTES);

function isValidAddress(
  address: unknown,
  addressLevelTypes: AddressLevelType[],
): boolean {
  if (typeof address !== 'string') {
    return false;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(address);
  } catch {
    return false;
  }
  if (!isPlainObject(parsed)) {
    return false;
  }
  return addressLevelTypes.every((levelType) =>
    isFolderName(parsed[levelType.name]),
  );
}

export function validateDownloadRequest(body: unknown): DownloadRequest {
  const invalid = () => new BadRequestException('Invalid download request');
  if (!isPlainObject(body)) {
    throw invalid();
  }
  const { data, description, addressLevelTypes } = body;

  if (!Array.isArray(data) || data.length < 1) {
    throw invalid();
  }
  if (data.length > MAX_MEDIA_PER_DOWNLOAD) {
    throw new BadRequestException('TooManyMedia');
  }
  if (
    !Array.isArray(addressLevelTypes) ||
    !addressLevelTypes.every(
      (levelType) =>
        isPlainObject(levelType) && typeof levelType.name === 'string',
    )
  ) {
    throw invalid();
  }
  const levelTypes = addressLevelTypes as AddressLevelType[];

  for (const record of data) {
    if (
      !isPlainObject(record) ||
      !isValidAddress(record.address, levelTypes) ||
      !isFolderName(record.subjectTypeName) ||
      !isFolderName(record.encounterTypeName) ||
      !isFolderName(record.conceptName)
    ) {
      throw invalid();
    }
  }

  return {
    data: data as MediaRecord[],
    description,
    addressLevelTypes: levelTypes,
  };
}
