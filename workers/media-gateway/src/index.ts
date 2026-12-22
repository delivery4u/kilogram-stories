import { createGateway, gatewayUnavailable, type MediaCache } from './gateway';
import { createHostedImagesOrigin, type HostedImagesBinding } from './hosted-images';

interface Env {
  IMAGES?: HostedImagesBinding;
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
    try {
      const enabled = env.STORIES_MEDIA_GATEWAY_ENABLED === 'true';
      return await createGateway({
        enabled,
        config: {
          hostname: env.STORIES_MEDIA_GATEWAY_HOSTNAME ?? '',
          signingKeyHex: env.STORIES_MEDIA_GATEWAY_SIGNING_KEY ?? '',
          generation: env.STORIES_MEDIA_CACHE_GENERATION ?? '',
          imagesAccountHash: env.STORIES_MEDIA_IMAGES_ACCOUNT_HASH ?? '',
        },
        cache: enabled ? (globalThis.caches as WorkerCacheStorage | undefined)?.default ?? null : null,
        // Missing/incompatible binding fails closed. No access while disabled.
        origin: enabled ? createHostedImagesOrigin(env.IMAGES) : null,
        telemetry: event => console.info('stories_media_gateway', event),
      })(request);
    } catch {
      // Acquisition of a runtime binding can fail before the handler exists.
      // Never forward the exception or let the runtime emit a cacheable error.
      return gatewayUnavailable();
    }
  },
};
