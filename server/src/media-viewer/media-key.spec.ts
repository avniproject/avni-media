import { cleanUrl, deriveObjectKey, safeExtension } from './media-key';

const bucket = 'bkt';
const region = 'ap-south-1';
const base = `https://s3.${region}.amazonaws.com`;

describe('deriveObjectKey', () => {
  it('returns the key of a path-style address', () => {
    expect(deriveObjectKey(`${base}/bkt/orgA/photo.jpg`, bucket)).toBe(
      'orgA/photo.jpg',
    );
  });

  it('keeps nested folders in the key', () => {
    expect(deriveObjectKey(`${base}/bkt/orgA/sub/photo.jpg`, bucket)).toBe(
      'orgA/sub/photo.jpg',
    );
  });

  it('rejects an address with a query', () => {
    expect(
      deriveObjectKey(`${base}/bkt/orgA/photo.jpg?x=y`, bucket),
    ).toBeNull();
  });

  it('rejects an address with a fragment', () => {
    expect(deriveObjectKey(`${base}/bkt/orgA/photo.jpg#f`, bucket)).toBeNull();
  });

  it('rejects another bucket', () => {
    expect(deriveObjectKey(`${base}/other/orgA/photo.jpg`, bucket)).toBeNull();
  });

  it('rejects a folder name that hides a slash and a parent step', () => {
    expect(
      deriveObjectKey(`${base}/bkt/orgA%2F..%2ForgB/p.jpg`, bucket),
    ).toBeNull();
  });

  it('follows the URL standard for an encoded parent step', () => {
    expect(deriveObjectKey(`${base}/bkt/orgA/%2e%2e/orgB/p.jpg`, bucket)).toBe(
      'orgB/p.jpg',
    );
  });

  it('rejects an encoded backslash', () => {
    expect(deriveObjectKey(`${base}/bkt/orgA/a%5Cb.jpg`, bucket)).toBeNull();
  });

  it('rejects a bad escape', () => {
    expect(deriveObjectKey(`${base}/bkt/orgA/a%2.jpg`, bucket)).toBeNull();
  });

  it('rejects plain text', () => {
    expect(deriveObjectKey('not an address', bucket)).toBeNull();
  });

  it('rejects a bare uuid', () => {
    expect(
      deriveObjectKey('0b1a2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', bucket),
    ).toBeNull();
  });

  it('rejects http', () => {
    expect(
      deriveObjectKey(
        `http://s3.${region}.amazonaws.com/bkt/orgA/p.jpg`,
        bucket,
      ),
    ).toBeNull();
  });

  it('rejects a host outside amazonaws.com', () => {
    expect(
      deriveObjectKey('https://example.com/bkt/orgA/p.jpg', bucket),
    ).toBeNull();
    expect(
      deriveObjectKey(
        'https://amazonaws.com.example.com/bkt/orgA/p.jpg',
        bucket,
      ),
    ).toBeNull();
  });

  it('rejects a key with only one segment after the bucket', () => {
    expect(deriveObjectKey(`${base}/bkt/p.jpg`, bucket)).toBeNull();
  });

  it('rejects an empty segment', () => {
    expect(deriveObjectKey(`${base}/bkt/orgA//p.jpg`, bucket)).toBeNull();
    expect(deriveObjectKey(`${base}/bkt/orgA/`, bucket)).toBeNull();
  });

  it('rejects a value that is not a string', () => {
    expect(deriveObjectKey(42 as unknown as string, bucket)).toBeNull();
    expect(deriveObjectKey(undefined, bucket)).toBeNull();
  });
});

describe('cleanUrl', () => {
  it('round-trips a name with a space and a plus', () => {
    const key = deriveObjectKey(`${base}/bkt/orgA/a%20b%2Bc.jpg`, bucket);
    expect(key).toBe('orgA/a b+c.jpg');
    const url = cleanUrl(key, bucket, region);
    expect(url).toBe(`${base}/bkt/orgA/a%20b%2Bc.jpg`);
    expect(deriveObjectKey(url, bucket)).toBe(key);
  });
});

describe('safeExtension', () => {
  it('takes the extension of the last segment', () => {
    expect(safeExtension('orgA/photo.jpg')).toBe('jpg');
    expect(safeExtension('orgA/clip.MP4')).toBe('MP4');
  });

  it('gives nothing when there is no extension', () => {
    expect(safeExtension('orgA/photo')).toBe('');
    expect(safeExtension('org.A/photo')).toBe('');
  });

  it('gives nothing for an extension with other characters or too long', () => {
    expect(safeExtension('orgA/photo.j/pg')).toBe('');
    expect(safeExtension('orgA/photo.jp g')).toBe('');
    expect(safeExtension('orgA/photo.abcdefghijk')).toBe('');
    expect(safeExtension('orgA/photo.')).toBe('');
  });
});
