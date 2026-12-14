export type MediaDimensions = { width: number; height: number };
export type MediaOrientation = 'PORTRAIT' | 'LANDSCAPE' | 'SQUARE' | 'UNKNOWN';
const MAX_DIMENSION = 32768;
const MAX_HEADER_BYTES = 256 * 1024;

export function validDimensions(width: unknown, height: unknown): MediaDimensions | null {
  if (typeof width !== 'number' || typeof height !== 'number' ||
      !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width < 1 || height < 1 || width > MAX_DIMENSION || height > MAX_DIMENSION) return null;
  return { width, height };
}

export function publicMediaMetadata(media: {kind: string; width?: unknown; height?: unknown; durationSeconds?: unknown}) {
  const dimensions = validDimensions(media.width, media.height);
  const orientation: MediaOrientation = !dimensions ? 'UNKNOWN' : dimensions.width === dimensions.height ? 'SQUARE' : dimensions.width > dimensions.height ? 'LANDSCAPE' : 'PORTRAIT';
  const duration = media.durationSeconds;
  return {width: dimensions?.width ?? null, height: dimensions?.height ?? null, orientation,
    durationSeconds: media.kind === 'VIDEO' && typeof duration === 'number' && Number.isFinite(duration) && duration > 0 && duration <= 60 ? duration : null};
}

// Only the dimensions of the delivered representation are needed. Do not decode pixels.
export function imageHeaderDimensions(b: Buffer): MediaDimensions | null {
  if (b.length >= 24 && b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) &&
      b.readUInt32BE(8) === 13 && b.toString('ascii',12,16) === 'IHDR') {
    return validDimensions(b.readUInt32BE(16),b.readUInt32BE(20));
  }
  if (b.length >= 20 && b.toString('ascii',0,4) === 'RIFF' && b.toString('ascii',8,12) === 'WEBP') {
    const chunk = b.toString('ascii',12,16);
    const size = b.readUInt32LE(16);
    if (chunk === 'VP8X' && size === 10 && b.length >= 30) return validDimensions(1+b.readUIntLE(24,3),1+b.readUIntLE(27,3));
    if (chunk === 'VP8L' && size >= 5 && b.length >= 25 && b[20] === 0x2f) {
      const bits=b.readUInt32LE(21);
      if ((bits >>> 29) !== 0) return null;
      return validDimensions(1+(bits & 0x3fff),1+((bits >>> 14) & 0x3fff));
    }
    if (chunk === 'VP8 ' && size >= 10 && b.length >= 30 && (b[20]&1) === 0 && b[23]===0x9d && b[24]===1 && b[25]===0x2a) {
      return validDimensions(b.readUInt16LE(26)&0x3fff,b.readUInt16LE(28)&0x3fff);
    }
    return null;
  }
  if (b.length < 2 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let p=2;
  while (p < b.length) {
    if (b[p++] !== 0xff) return null;
    while (p < b.length && b[p] === 0xff) p++;
    if (p >= b.length) return null;
    const marker=b[p++];
    if (marker===0xda || marker===0xd9 || marker===0x00 || marker===0xd8) return null;
    if (marker===1 || (marker>=0xd0 && marker<=0xd7)) continue;
    if (p+2>b.length) return null;
    const length=b.readUInt16BE(p);
    if (length<2 || p+length>b.length) return null;
    if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
      if (length<8 || b[p+7]===0 || length!==8+3*b[p+7]) return null;
      return validDimensions(b.readUInt16BE(p+5),b.readUInt16BE(p+3));
    }
    p+=length;
  }
  return null;
}

// Called only during final ADMIN verification. Unknown dimensions are non-fatal.
export async function readDeliveredImageDimensions(signedUrl: string, request: typeof fetch = fetch): Promise<MediaDimensions|null> {
  try {
    const url=new URL(signedUrl);
    if (url.protocol!=='https:' || url.hostname!=='imagedelivery.net' || url.port || url.username || url.password || url.hash ||
        !/^\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/.test(url.pathname) ||
        !/^\d+$/.test(url.searchParams.get('exp')??'') || !/^[a-f0-9]{64}$/.test(url.searchParams.get('sig')??'') ||
        [...url.searchParams.keys()].length!==2) return null;
    const response=await request(url.toString(),{method:'GET',headers:{Accept:'image/png,image/jpeg,image/webp',Range:`bytes=0-${MAX_HEADER_BYTES-1}`},redirect:'error',signal:AbortSignal.timeout(3000)});
    const reader=response.body?.getReader();
    if (!reader) return null;
    try {
      if ((response.status!==200 && response.status!==206) || !/^image\/(png|jpeg|webp)(?:;|$)/i.test(response.headers.get('content-type')??'')) return null;
      if (response.status===206 && !/^bytes 0-\d+\/(\d+|\*)$/.test(response.headers.get('content-range')??'')) return null;
      const prefix=Buffer.alloc(MAX_HEADER_BYTES);
      let total=0;
      // Bound bytes retained even if the CDN ignores Range. Parse once per 4 KiB or end.
      let nextCheck=0;
      while (total<MAX_HEADER_BYTES) {
        const {done,value}=await reader.read();
        if (done) break;
        const count=Math.min(value.byteLength,MAX_HEADER_BYTES-total);
        prefix.set(value.subarray(0,count),total);
        total+=count;
        if (total>=nextCheck) {
          const dimensions=imageHeaderDimensions(prefix.subarray(0,total));
          if (dimensions) return dimensions;
          nextCheck=total+4096;
        }
      }
      return imageHeaderDimensions(prefix.subarray(0,total));
    } finally { void reader.cancel().catch(()=>{}); reader.releaseLock(); }
  } catch { return null; }
}
