# FIX.4B.2 — API gateway signing

Default off: STORIES_MEDIA_GATEWAY_SIGNING_ENABLED=false (or unset).
When enabled, STORIES_MEDIA_GATEWAY_HOSTNAME must be stories-media.kilogram.info
and STORIES_MEDIA_GATEWAY_SIGNING_KEY must be the same independent 32-byte
lowercase hex secret as the Worker. Never commit or log it.

Public image playback and admin image preview use the canonical gateway grant
after adaptive variant verification. Invalid enabled configuration fails closed,
without direct URL fallback. Stream and internal dimension inspection retain
existing provider paths. No database or dependency changes.

Do not enable until Cloudflare binding, private variants, cache and client
compatibility are verified. Existing direct grants and bypass remediation
remain a separate rollout gate. Rollback by disabling the signing flag restores
the previous direct delivery behavior; this is not a security remediation.

Run npm run typecheck, npm run build, npm test and npm run test:media-gateway.
