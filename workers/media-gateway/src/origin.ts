import { type Grant, type GatewayConfig, unexpired } from './protocol';
import { type FormatProfile, type ImageType, supportedType, imageSignature } from './formats';

export const MAX_IMAGE_BYTES = 10_000_000;
export const ORIGIN_TIMEOUT_MS = 4000;

export interface OriginProvider {
  // A future Hosted Images Binding adapter supplies the URL. No client data
  // besides the already authenticated asset and allowlisted variant is used.
  signedUrl(assetId: string, variant: Grant['variant'], signal: AbortSignal): Promise<string>;
}

export interface ImageBytes {
  bytes: Uint8Array<ArrayBuffer>;
  type: ImageType;
}

export function trustedOriginUrl(raw: string, config: GatewayConfig, grant: Grant, nowMs: number): string {
  if (typeof raw !== 'string' || raw.length > 1024) throw new Error('Invalid origin');
  const prefix = `https://imagedelivery.net/${config.imagesAccountHash}/${grant.assetId}/${grant.variant}?`;
  if (!raw.startsWith(prefix)) throw new Error('Invalid origin');
  const url = new URL(raw);
  if (url.href !== raw || url.hash || url.username || url.password || url.port) throw new Error('Invalid origin');
  const query = url.search.slice(1);
  // Cloudflare may order exp/sig differently; both are required exactly once.
  if (!/^(?:exp=[1-9][0-9]{0,12}&sig=[a-f0-9]{64}|sig=[a-f0-9]{64}&exp=[1-9][0-9]{0,12})$/.test(query) ||
      !Number.isSafeInteger(Number(url.searchParams.get('exp'))) ||
      Number(url.searchParams.get('exp')) <= Math.floor(nowMs / 1000)) throw new Error('Invalid origin');
  return raw;
}

// One deadline covers provider lookup, network headers and reading the body.
// A non-cooperative dependency cannot delay the handler beyond the deadline.
export async function withDeadline<T>(ms: number, operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('Dependency timeout'));
      }, ms);
    });
    return await Promise.race([Promise.resolve().then(() => operation(controller.signal)), deadline]);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

function cancelBody(response: Response): void {
  if (response.body) void response.body.cancel().catch(() => undefined);
}

// Bounded pre-response read: even an origin without Content-Length, or one
// lying about length, cannot make us deliver/cache an oversized payload.
// Grow one contiguous buffer geometrically; do not retain arbitrary chunks.
export async function readImage(response: Response, profile: FormatProfile, signal: AbortSignal,
    requireLength = false): Promise<ImageBytes> {
  const type = response.headers.get('content-type');
  const length = response.headers.get('content-length');
  const encoded = response.headers.get('content-encoding');
  const declared = length === null ? null : Number(length);
  if (response.status !== 200 || response.redirected || !response.body ||
      !supportedType(type, profile) || response.headers.has('content-range') ||
      (encoded !== null && encoded !== 'identity') ||
      (requireLength && length === null) ||
      (length !== null && (!/^[1-9][0-9]{0,7}$/.test(length) || !Number.isSafeInteger(declared) ||
        declared! > MAX_IMAGE_BYTES))) {
    cancelBody(response);
    throw new Error('Invalid image response');
  }
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener('abort', cancel, {once: true});
  let bytes = new Uint8Array(Math.min(declared ?? 65536, 65536));
  let used = 0;
  let complete = false;
  let chunks = 0;
  try {
    while (true) {
      if (signal.aborted) throw new Error('Image read aborted');
      const {done, value} = await reader.read();
      if (signal.aborted) throw new Error('Image read aborted');
      if (done) break;
      if (++chunks > 16384) throw new Error('Excessive image chunks');
      const next = used + value.byteLength;
      if (next > MAX_IMAGE_BYTES || (declared !== null && next > declared)) throw new Error('Image too large');
      if (next > bytes.length) {
        const grown = new Uint8Array(Math.min(MAX_IMAGE_BYTES, Math.max(next, bytes.length * 2)));
        grown.set(bytes.subarray(0, used));
        bytes = grown;
      }
      bytes.set(value, used);
      used = next;
    }
    const result = bytes.subarray(0, used);
    if (!used || (declared !== null && used !== declared) || !imageSignature(result, type)) throw new Error('Invalid image bytes');
    complete = true;
    return {bytes: result, type};
  } finally {
    signal.removeEventListener('abort', cancel);
    if (!complete) cancel();
    reader.releaseLock();
  }
}

export async function fetchOrigin(provider: OriginProvider, request: typeof fetch, config: GatewayConfig,
    grant: Grant, profile: FormatProfile, signal: AbortSignal, clock: () => number): Promise<ImageBytes> {
  const raw = await provider.signedUrl(grant.assetId, grant.variant, signal);
  if (signal.aborted || !unexpired(grant.exp, clock())) throw new Error('Origin grant unavailable');
  const url = trustedOriginUrl(raw, config, grant, clock());
  const response = await request(url, {
    method: 'GET', redirect: 'manual', signal,
    headers: {Accept: profile.accept, 'Accept-Encoding': 'identity'},
  });
  if (signal.aborted || (response.url && response.url !== url)) {
    cancelBody(response);
    throw new Error('Invalid origin response');
  }
  return readImage(response, profile, signal);
}
