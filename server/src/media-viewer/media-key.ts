export function deriveObjectKey(url: string, bucket: string): string | null {
  if (typeof url !== 'string' || !bucket) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (
    parsed.protocol !== 'https:' ||
    !parsed.hostname.endsWith('.amazonaws.com') ||
    parsed.search !== '' ||
    parsed.hash !== ''
  ) {
    return null;
  }

  const rawSegments = parsed.pathname.split('/').slice(1);
  const segments: string[] = [];
  for (const rawSegment of rawSegments) {
    let segment: string;
    try {
      segment = decodeURIComponent(rawSegment);
    } catch {
      return null;
    }
    if (
      segment === '' ||
      segment === '.' ||
      segment === '..' ||
      segment.includes('/') ||
      segment.includes('\\')
    ) {
      return null;
    }
    segments.push(segment);
  }

  if (segments.length < 3 || segments[0] !== bucket) {
    return null;
  }
  return segments.slice(1).join('/');
}

export function cleanUrl(key: string, bucket: string, region: string): string {
  return (
    `https://s3.${region}.amazonaws.com/${bucket}/` +
    key.split('/').map(encodeURIComponent).join('/')
  );
}

export function safeExtension(key: string): string {
  const lastSegment = key.substring(key.lastIndexOf('/') + 1);
  const dot = lastSegment.lastIndexOf('.');
  if (dot < 0) {
    return '';
  }
  const extension = lastSegment.substring(dot + 1);
  return /^[A-Za-z0-9]{1,10}$/.test(extension) ? extension : '';
}
