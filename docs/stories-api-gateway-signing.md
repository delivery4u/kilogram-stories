# FIX.4B.2 — API gateway signing

Default off: STORIES_MEDIA_GATEWAY_SIGNING_ENABLED=false (or unset).
When enabled, STORIES_MEDIA_GATEWAY_HOSTNAME must be stories-media.kilogram.info
and STORIES_MEDIA_GATEWAY_SIGNING_KEY must be the same independent 32-byte
lowercase hex secret as the Worker. Never commit or log it.

As of FIX.4B4D.2, enabling the master flag does not switch legacy clients.
Public IMAGE playback requires an explicit `delivery=gateway-v1` capability;
missing delivery or `delivery=legacy` selects signed direct delivery. ADMIN
IMAGE preview separately requires `STORIES_MEDIA_GATEWAY_ADMIN_PREVIEW_ENABLED=true`.
Selected gateway delivery uses the canonical grant after adaptive variant
verification; invalid enabled configuration fails closed without direct URL
fallback. Stream and internal dimension inspection retain existing provider
paths. No database or dependency changes. See [compatibility rollout](stories-media-gateway-compatibility.md).

Do not enable until Cloudflare binding, private variants, cache and client
compatibility are verified. Existing direct grants and bypass remediation
remain a separate rollout gate. Rollback by disabling the signing flag restores
the previous direct delivery behavior; this is not a security remediation.

Run npm run typecheck, npm run build, npm test and npm run test:media-gateway.
