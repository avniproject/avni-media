import { Injectable } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';

Injectable();

export class FileUtility {
  getFileSizeText(fileSizeInBytes: number): string {
    const BYTE_TO_KB = 1024;
    const KB_TO_MB = 1024;
    const MB_TO_GB = 1024;

    if (!Number.isFinite(fileSizeInBytes) || fileSizeInBytes < 0) {
      throw new Error('Invalid file size');
    }

    let size: string | number;
    let unit: string;

    if (fileSizeInBytes < BYTE_TO_KB) {
      size = fileSizeInBytes;
      unit = 'bytes';
    } else if (fileSizeInBytes < BYTE_TO_KB * KB_TO_MB) {
      size = (fileSizeInBytes / BYTE_TO_KB).toFixed(2);
      unit = 'KB';
    } else if (fileSizeInBytes < BYTE_TO_KB * KB_TO_MB * MB_TO_GB) {
      size = (fileSizeInBytes / BYTE_TO_KB / KB_TO_MB).toFixed(2);
      unit = 'MB';
    } else {
      size = (fileSizeInBytes / BYTE_TO_KB / KB_TO_MB / MB_TO_GB).toFixed(2);
      unit = 'GB';
    }

    return `${size} ${unit}`;
  }

  async folderStructure(
    downloadRoot: string,
    metadata: any,
    locationHierarchy: { name: any }[],
  ): Promise<string> {
    const address = metadata.address;
    const conceptType = metadata.conceptName;
    const subjectType = metadata.subjectTypeName;
    const encounterType = metadata.encounterTypeName;
    const keys = (locationHierarchy || []).map(
      (index: { name: any }) => index.name,
    );
    const jsonAddress = JSON.parse(address);
    const pathPartsArray = [downloadRoot];
    let val = '';
    for (const key of keys) {
      val = key.toString();
      if (jsonAddress[val]) {
        pathPartsArray.push(this.folderName(jsonAddress[val]));
      }
    }
    if (subjectType) {
      pathPartsArray.push(this.folderName(subjectType));
    }
    if (encounterType) {
      pathPartsArray.push(this.folderName(encounterType));
    }
    if (conceptType) {
      pathPartsArray.push(this.folderName(conceptType));
    }
    const directoryPath = path.join(...pathPartsArray);
    const root = path.resolve(downloadRoot);
    const resolved = path.resolve(directoryPath);
    if (resolved !== root && !resolved.startsWith(root + path.sep)) {
      throw new Error(`Folder for ${downloadRoot} is outside the job folder`);
    }
    if (!fs.existsSync(directoryPath)) {
      fs.mkdirSync(directoryPath, { recursive: true });
    }
    return directoryPath;
  }

  private folderName(value: unknown): string {
    return String(value).replace(/[\\/]/g, '-');
  }
}
