import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FileUtility } from './file-utility';

describe('FileSize', () => {
  let fileSize: FileUtility;
  beforeEach(() => {
    fileSize = new FileUtility();
  });

  describe('getFileSizeText', () => {
    it("should return '0 bytes' for fileSizeInBytes = 0", () => {
      expect(fileSize.getFileSizeText(0)).toEqual('0 bytes');
    });

    it("should return '1 bytes' for fileSizeInBytes = 1", () => {
      expect(fileSize.getFileSizeText(1)).toEqual('1 bytes');
    });

    it("should return '1.00 KB' for fileSizeInBytes = 1024", () => {
      expect(fileSize.getFileSizeText(1024)).toEqual('1.00 KB');
    });

    it("should return '1.50 MB' for fileSizeInBytes = 1572864", () => {
      expect(fileSize.getFileSizeText(1572864)).toEqual('1.50 MB');
    });

    it("should return '1.20 GB' for fileSizeInBytes = 1288490188", () => {
      expect(fileSize.getFileSizeText(1288490188)).toEqual('1.20 GB');
    });

    it('should throw an error for non-finite file sizes', () => {
      expect(() => fileSize.getFileSizeText(NaN)).toThrow('Invalid file size');
      expect(() => fileSize.getFileSizeText(Infinity)).toThrow(
        'Invalid file size',
      );
    });
  });
});

describe('folderStructure', () => {
  let workDir: string;
  let downloadRoot: string;
  const fileUtility = new FileUtility();
  const locationHierarchy = [{ name: 'state' }, { name: 'Dist' }];

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'folder-structure-'));
    downloadRoot = path.join(workDir, 'job1');
  });

  afterEach(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  it('creates the folder from the address and names', async () => {
    const metadata = {
      address: '{"Dist": "Mumbai", "state": "MH"}',
      conceptName: 'testConcept',
      subjectTypeName: 'testSubject',
      encounterTypeName: 'testEncounter',
    };

    const result = await fileUtility.folderStructure(
      downloadRoot,
      metadata,
      locationHierarchy,
    );

    expect(result).toBe(
      path.join(
        downloadRoot,
        'MH',
        'Mumbai',
        'testSubject',
        'testEncounter',
        'testConcept',
      ),
    );
    expect(fs.existsSync(result)).toBe(true);
  });

  it('replaces every slash and backslash in a name', async () => {
    const metadata = {
      address: '{"Dist": "a/b/c", "state": "x\\\\y"}',
      subjectTypeName: 'a/../../x',
    };

    const result = await fileUtility.folderStructure(
      downloadRoot,
      metadata,
      locationHierarchy,
    );

    expect(result).toBe(path.join(downloadRoot, 'x-y', 'a-b-c', 'a-..-..-x'));
  });

  it('refuses a folder outside the job folder', async () => {
    const metadata = { address: '{}', subjectTypeName: '..' };

    await expect(
      fileUtility.folderStructure(downloadRoot, metadata, locationHierarchy),
    ).rejects.toThrow();
    expect(fs.readdirSync(workDir)).toEqual([]);
  });
});
