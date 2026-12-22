import { type GatewayConfig, type Grant, parseGrant, validConfig, verifyGrant, unexpired } from './protocol';
import { type FormatProfile, negotiateFormat } from './formats';
import { type ImageBytes, type OriginProvider, ORIGIN_TIMEOUT_MS, fetchOrigin, readImage, withDeadline } from './origin';

export const CACHE_TTL_SECONDS = 3600;
const CACHE_TIMEOUT_MS = 1500;

export interface MediaCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

type Event = 'disabled' | 'configuration' | 'denied' | 'method' | 'format' | 'expired' |
  'cache_hit' | 'cache_miss' | 'cache_error' | 'origin_error' | 'internal_error';

export interface GatewayDependencies {
  enabled: boolean;
  config: GatewayConfig;
  cache: MediaCache | null;
  origin: OriginProvider | null;
  request?: typeof fetch;
  clock?: () => number;
  telemetry?: (event: Event) => void;
  // Only for deterministic tests; production uses the bounded defaults.
  timeouts?: {cacheMs: number; originMs: number};
}

export function internalCacheKey(config: GatewayConfig, grant: Grant, profile: FormatProfile): Request {
  return new Request(`https://${config.hostname}/_kg-internal-media-cache/v1/${config.generation}/${config.imagesAccountHash}/${grant.assetId}/${grant.variant}/${profile.key}`);
}

function privateHeaders(): Headers {
  return new Headers({
    'Cache-Control': 'private, no-store',
    'CDN-Cache-Control': 'no-store',
    'Cloudflare-CDN-Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  });
}

function failure(status: number): Response {
  const headers = privateHeaders();
  if (status === 405) headers.set('Allow', 'GET');
  headers.set('Content-Type', 'text/plain; charset=utf-8');
  return new Response(status === 403 ? 'Forbidden' : 'Media unavailable', {status, headers});
}

// Also used at the runtime boundary if binding/cache acquisition fails.
export function gatewayUnavailable(): Response {
  return failure(503);
}

function cachedCopy(image: ImageBytes): Response {
  return new Response(image.bytes, {status: 200, headers: {
    'Cache-Control': `public, max-age=${CACHE_TTL_SECONDS}`,
    'Content-Type': image.type,
    'Content-Length': String(image.bytes.byteLength),
  }});
}

function clientCopy(image: ImageBytes, cache: 'HIT' | 'MISS'): Response {
  const headers = privateHeaders();
  headers.set('Content-Type', image.type);
  headers.set('Content-Length', String(image.bytes.byteLength));
  headers.set('Vary', 'Accept');
  // Image embedding across the platform origins is allowed, but CORS read
  // access is not granted. The signed URL is the only authorization.
  headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
  headers.set('X-Stories-Media-Cache', cache);
  return new Response(image.bytes, {status: 200, headers});
}

export function createGateway(deps: GatewayDependencies): (request: Request) => Promise<Response> {
  const clock = deps.clock ?? Date.now;
  const requestOrigin = deps.request ?? fetch;
  const cacheMs = deps.timeouts?.cacheMs ?? CACHE_TIMEOUT_MS;
  const originMs = deps.timeouts?.originMs ?? ORIGIN_TIMEOUT_MS;
  // Only constant event codes leave the handler. Never log exception messages,
  // URLs, headers, IDs, secrets or signatures. Telemetry cannot break delivery.
  const emit = (event: Event) => { try { deps.telemetry?.(event); } catch { /* no-op */ } };
  const error = (event: Event, status: number) => { emit(event); return failure(status); };
  const deliver = (grant: Grant, image: ImageBytes, cache: 'HIT' | 'MISS') => {
    const response = clientCopy(image, cache);
    // Constructing the response can copy bytes. Check after that work too,
    // immediately before releasing the response to the runtime.
    if (!unexpired(grant.exp, clock())) {
      if (response.body) void response.body.cancel().catch(() => undefined);
      return error('expired', 403);
    }
    emit(cache === 'HIT' ? 'cache_hit' : 'cache_miss');
    return response;
  };
  return async request => {
    try {
      if (!deps.enabled) return error('disabled', 503);
      const {config, cache, origin} = deps;
      if (!validConfig(config) || !cache || !origin) return error('configuration', 503);
      if (request.method !== 'GET') return error('method', 405);
      const grant = parseGrant(request, config.hostname, clock());
      if (!grant || !await verifyGrant(grant, config.signingKeyHex)) return error('denied', 403);
      if (!unexpired(grant.exp, clock())) return error('expired', 403);
      const profile = negotiateFormat(request.headers.get('Accept'));
      if (!profile) return error('format', 406);
      // Do not forward ranges, validators, cookies, credentials or other
      // request headers into Cache API or to the origin.
      const key = internalCacheKey(config, grant, profile);
      let image: ImageBytes | undefined;
      try {
        image = await withDeadline(cacheMs, async signal => {
          const hit = await cache.match(key);
          if (!hit) return undefined;
          if (signal.aborted || !unexpired(grant.exp, clock())) {
            if (hit.body) void hit.body.cancel().catch(() => undefined);
            return undefined;
          }
          return readImage(hit, profile, signal, true);
        });
      } catch {
        if (!unexpired(grant.exp, clock())) return error('expired', 403);
        return error('cache_error', 503);
      }
      if (!unexpired(grant.exp, clock())) return error('expired', 403);
      if (image) return deliver(grant, image, 'HIT');

      try {
        image = await withDeadline(originMs, signal => fetchOrigin(origin, requestOrigin, config, grant, profile, signal, clock));
      } catch {
        if (!unexpired(grant.exp, clock())) return error('expired', 403);
        return error('origin_error', 502);
      }
      if (!unexpired(grant.exp, clock())) return error('expired', 403);
      try {
        // Await the write so a rejected cache operation fails closed.
        // Cache API may still evict/not store the object; a later MISS is safe.
        await withDeadline(cacheMs, () => cache.put(key, cachedCopy(image!)));
      } catch {
        if (!unexpired(grant.exp, clock())) return error('expired', 403);
        return error('cache_error', 503);
      }
      if (!unexpired(grant.exp, clock())) return error('expired', 403);
      return deliver(grant, image, 'MISS');
    } catch {
      return error('internal_error', 503);
    }
  };
}
