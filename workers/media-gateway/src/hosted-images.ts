import {type OriginProvider} from './origin';
import {isVariant} from './protocol';

// Only the read-only hosted APIs used by the gateway. Cloudflare owns
// the origin signing key; no REST API token or origin key is handled here.
export interface HostedImagesBinding {
  hosted?: {
    image?: (id: string) => {
      signedUrl?: (options: {variant: string; expiresIn: number}) => Promise<string>;
    };
  };
}

// Never omit expiresIn: the binding otherwise returns a URL without expiry.
// This short-lived upstream grant is independent of the client grant.
export const ORIGIN_SIGNED_URL_SECONDS = 120;
const ASSET = /^[A-Za-z0-9_-]{1,128}$/;

export function createHostedImagesOrigin(images: HostedImagesBinding | null | undefined): OriginProvider | null {
  if (!images?.hosted || typeof images.hosted.image !== 'function') return null;
  return {
    async signedUrl(assetId, variant, signal): Promise<string> {
      if (signal.aborted || !ASSET.test(assetId) || !isVariant(variant)) {
        throw new Error('Origin unavailable');
      }
      const handle = images.hosted!.image!(assetId);
      if (!handle || typeof handle.signedUrl !== 'function') throw new Error('Origin unavailable');
      const url = await handle.signedUrl({variant, expiresIn: ORIGIN_SIGNED_URL_SECONDS});
      if (signal.aborted || typeof url !== 'string') throw new Error('Origin unavailable');
      // fetchOrigin subsequently validates HTTPS, the exact account hash,
      // asset, variant, exp and sig before issuing an outbound request.
      return url;
    },
  };
}
