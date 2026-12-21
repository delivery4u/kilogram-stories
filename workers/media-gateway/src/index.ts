import { createGateway, type MediaCache } from './gateway';

interface Env {
  STORIES_MEDIA_GATEWAY_ENABLED?: string;
  STORIES_MEDIA_GATEWAY_HOSTNAME?: string;
  STORIES_MEDIA_GATEWAY_SIGNING_KEY?: string;
  STORIES_MEDIA_CACHE_GENERATION?: string;
  STORIES_MEDIA_IMAGES_ACCOUNT_HASH?: string;
}

// CacheStorage.default is Cloudflare-specific. Keep the small runtime
// boundary structural; the pure core is tested with standard Web APIs.
type WorkerCacheStorage = CacheStorage & {default?: MediaCache};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return createGateway({
      enabled: env.STORIES_MEDIA_GATEWAY_ENABLED === 'true',
      config: {
        hostname: env.STORIES_MEDIA_GATEWAY_HOSTNAME ?? '',
        signingKeyHex: env.STORIES_MEDIA_GATEWAY_SIGNING_KEY ?? '',
        generation: env.STORIES_MEDIA_CACHE_GENERATION ?? '',
        imagesAccountHash: env.STORIES_MEDIA_IMAGES_ACCOUNT_HASH ?? '',
      },
      cache: (globalThis.caches as WorkerCacheStorage | undefined)?.default ?? null,
      // Deliberately unavailable, even if enabled. FIX.4B.1B wires the
      // authenticated Hosted Images adapter after account verification.
      origin: null,
      telemetry: event => console.info('stories_media_gateway', event),
    })(request);
  },
};
