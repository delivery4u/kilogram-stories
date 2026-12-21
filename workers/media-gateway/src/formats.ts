const TYPES = ['image/avif', 'image/webp', 'image/png', 'image/jpeg'] as const;
export type ImageType = typeof TYPES[number];
export interface FormatProfile {
  types: readonly ImageType[];
  key: string;
  accept: string;
}

// Accept is normalized to an ordered subset of four types (at most 64
// profiles). Explicit support is required for newer codecs; generic clients
// get PNG/JPEG. q=0 always excludes the matching type.
export function negotiateFormat(header: string | null): FormatProfile | null {
  const raw = header === null || !header.trim() ? '*/*' : header;
  if (raw.length > 2048) return null;
  const ranges = new Map<string, number>();
  for (const entry of raw.split(',')) {
    const [range, ...params] = entry.trim().toLowerCase().split(';').map(part => part.trim());
    if (!/^(?:image\/(?:avif|webp|png|jpeg|\*)|\*\/\*)$/.test(range)) continue;
    if (ranges.has(range) || params.length > 1) return null;
    const q = params[0] === undefined ? 1 :
      /^q=(?:0(?:\.[0-9]{0,3})?|1(?:\.0{0,3})?)$/.test(params[0]) ? Number(params[0].slice(2)) : NaN;
    if (!Number.isFinite(q)) return null;
    ranges.set(range, q);
  }
  const weights = TYPES.map((type, order) => ({
    type, order, q: ranges.get(type) ??
      (type === 'image/avif' || type === 'image/webp' ? 0 : ranges.get('image/*') ?? ranges.get('*/*') ?? 0),
  })).filter(item => item.q > 0).sort((a, b) => b.q - a.q || a.order - b.order);
  if (!weights.length) return null;
  const types = weights.map(item => item.type);
  return {
    types,
    key: types.map(type => type.slice(6)).join('-'),
    accept: types.map((type, i) => i === 0 ? type : `${type};q=0.${10 - i}`).join(', '),
  };
}

export function supportedType(value: string | null, profile: FormatProfile): value is ImageType {
  return profile.types.some(type => type === value);
}

// Lightweight format sniffing, not full decoding. Prevent caching HTML/JSON
// masquerading as an image. AVIF must advertise an AVIF brand in its ftyp box.
export function imageSignature(bytes: Uint8Array, type: ImageType): boolean {
  const at = (offset: number, value: string) => bytes.length >= offset + value.length &&
    [...value].every((ch, index) => bytes[offset + index] === ch.charCodeAt(0));
  switch (type) {
    case 'image/png':
      return bytes.length >= 24 && bytes[0] === 137 && at(1, 'PNG\r\n\x1a\n') && at(12, 'IHDR');
    case 'image/jpeg':
      return bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    case 'image/webp':
      return bytes.length >= 16 && at(0, 'RIFF') && at(8, 'WEBP') &&
        (at(12, 'VP8 ') || at(12, 'VP8L') || at(12, 'VP8X'));
    case 'image/avif': {
      if (bytes.length < 16 || !at(4, 'ftyp')) return false;
      const end = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
      if (end < 16 || end > bytes.length || end % 4 !== 0 || end > 4096) return false;
      if (at(8, 'avif') || at(8, 'avis')) return true;
      for (let i = 16; i < end; i += 4) if (at(i, 'avif') || at(i, 'avis')) return true;
      return false;
    }
  }
}
