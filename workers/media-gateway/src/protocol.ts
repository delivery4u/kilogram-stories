// Wire contract shared with the future Node signer. No Cloudflare or Node imports.
export const VARIANTS = ['kgstory960', 'kgstory1280', 'kgstory1920'] as const;
export type Variant = typeof VARIANTS[number];
export const MAX_GRANT_SECONDS = 300;
const ASSET = /^[A-Za-z0-9_-]{1,128}$/;
const HEX_256 = /^[a-f0-9]{64}$/;
const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const GENERATION = /^[A-Za-z0-9_-]{1,32}$/;
const ACCOUNT_HASH = /^[A-Za-z0-9_-]{8,128}$/;
const encoder = new TextEncoder();

export interface GatewayConfig {
  hostname: string;
  signingKeyHex: string;
  generation: string;
  imagesAccountHash: string;
}

export interface Grant {
  hostname: string;
  assetId: string;
  variant: Variant;
  exp: number;
  sig: string;
}

export function validConfig(config: GatewayConfig): boolean {
  return typeof config.hostname === 'string' && HOST.test(config.hostname) &&
    typeof config.signingKeyHex === 'string' && HEX_256.test(config.signingKeyHex) &&
    typeof config.generation === 'string' && GENERATION.test(config.generation) &&
    typeof config.imagesAccountHash === 'string' && ACCOUNT_HASH.test(config.imagesAccountHash);
}

export function isVariant(value: string): value is Variant {
  return VARIANTS.some(variant => variant === value);
}

function decodeHex(value: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(value.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

export function imagePath(assetId: string, variant: Variant): string {
  if (!ASSET.test(assetId) || !isVariant(variant)) throw new Error('Invalid image identity');
  return `/v1/image/${assetId}/${variant}`;
}

// All fields are strictly ASCII and contain no newline. The path binds both
// asset and variant. The domain separator prevents cross-protocol/key reuse.
export function signingMessage(grant: Pick<Grant, 'hostname' | 'assetId' | 'variant' | 'exp'>): string {
  if (!HOST.test(grant.hostname) || !Number.isSafeInteger(grant.exp) || grant.exp <= 0 ||
      !/^[1-9][0-9]{0,12}$/.test(String(grant.exp))) throw new Error('Invalid signing input');
  return ['kg-stories-media', 'v1', 'image-playback', 'GET', grant.hostname,
    imagePath(grant.assetId, grant.variant), String(grant.exp)].join('\n');
}

export function unexpired(exp: number, nowMs: number): boolean {
  const now = Math.floor(nowMs / 1000);
  return Number.isSafeInteger(now) && exp > now && exp - now <= MAX_GRANT_SECONDS;
}

// Exact raw URL spelling as delivered by the runtime. No URLSearchParams
// coercion, duplicate keys, alternate encodings, aliases or query reordering.
export function parseGrant(request: Request, hostname: string, nowMs: number): Grant | null {
  if (request.method !== 'GET' || !HOST.test(hostname) || request.url.length > 512) return null;
  // This is the only public route: plaintext HTTP and synthetic cache keys
  // cannot match, even if a signature is otherwise valid.
  const prefix = 'https://' + hostname;
  if (!request.url.startsWith(prefix + '/')) return null;
  const path = request.url.slice(prefix.length);
  const match = /^\/v1\/image\/([A-Za-z0-9_-]{1,128})\/([A-Za-z0-9_-]{1,64})\?exp=([1-9][0-9]{0,12})&sig=([a-f0-9]{64})$/.exec(path);
  if (!match || match[0] !== path || !isVariant(match[2])) return null;
  const exp = Number(match[3]);
  if (!Number.isSafeInteger(exp) || !unexpired(exp, nowMs)) return null;
  return {hostname, assetId: match[1], variant: match[2], exp, sig: match[4]};
}

export async function verifyGrant(grant: Grant, signingKeyHex: string): Promise<boolean> {
  if (!HEX_256.test(signingKeyHex) || !HEX_256.test(grant.sig)) return false;
  const key = await crypto.subtle.importKey('raw', decodeHex(signingKeyHex),
    {name: 'HMAC', hash: 'SHA-256'}, false, ['verify']);
  return crypto.subtle.verify('HMAC', key, decodeHex(grant.sig), encoder.encode(signingMessage(grant)));
}
