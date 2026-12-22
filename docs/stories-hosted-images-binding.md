# KG-STORIES-PERF-3A.1-FIX.4B.1B — Hosted Images Binding

**Status:** source integration only; not deployed, not enabled, no live Cloudflare
account verification. Branch based on merged PR #6 (`fa2075f`).

## Scope

- Add a small read-only adapter for `env.IMAGES.hosted.image(assetId).signedUrl({
  variant, expiresIn: 120
  })`. Cloudflare signs the upstream URL, so this Worker needs no Cloudflare
  Images signing key, REST API token or origin-key fallback.
- Declare the Hosted Images binding in Wrangler. HF1 explicitly disables
  pre-execution Workers Caching; the in-handler Cache API is independent.
- The already implemented gateway checks the generated URL against the exact
  configured account hash, asset, allowlisted variant, HTTPS
  `imagedelivery.net`, exp and sig **before** the origin fetch.
- Existing Worker HMAC validation, internal cache, no-store client headers,
  response validation, timeouts, expiry checks, format handling and telemetry
  are unchanged. Only the three private variants `kgstory960`,
  `kgstory1280` and `kgstory1920` are permitted.
- All existing API, WEB, MOBILE, ADMIN, Stream and database logic is unchanged.

## Rollout controls and requirements

`workers/media-gateway/wrangler.toml` retains:

```toml
workers_dev = false
preview_urls = false

[images]
binding = "IMAGES"

[cache]
enabled = false

[vars]
STORIES_MEDIA_GATEWAY_ENABLED = "false"
STORIES_MEDIA_GATEWAY_HOSTNAME = "stories-media.kilogram.info"
STORIES_MEDIA_CACHE_GENERATION = "v1"

[observability]
enabled = false
```

See `stories-media-gateway-hardening.md` for the security correction and runtime gate.

No custom domain/route, Cloudflare account ID, deploy pipeline or production
secret is committed. Missing/invalid binding or configuration returns the
existing generic 503 response; disabled gateway performs no signing operations.
Even with a valid binding, the Worker does not become an active playback endpoint
until separately deployed, configured and routed. Do not set ENABLED=true in
production as part of this source-only stage.

The Worker requires:

- An existing **paid Hosted Images storage** plan with the Hosted Images binding
  available for this account. This has **not** been confirmed by the agent.
- Cloudflare Images **account hash**, not the Cloudflare account ID, supplied as
  `STORIES_MEDIA_IMAGES_ACCOUNT_HASH`; verify from Cloudflare Images Developer
  Resources and compare to real image delivery URLs before configuring.
- Existing gateway-specific, independent HMAC key set as a **Worker secret**
  `STORIES_MEDIA_GATEWAY_SIGNING_KEY` only at the separately approved deployment
  stage. Generate a 32-byte random key (`openssl rand -hex 32`); never commit,
  paste into logs, or reuse the Cloudflare Images signing key.
- Images must have `requireSignedURLs=true`, and all relevant variants must
  disallow **always public access**, including the legacy `public` variant.
  An API setting requiring signed URLs is not proof every existing image
  and variant is private.

The upstream `signedUrl` method is invoked with explicit `expiresIn: 120`.
**Never omit expiresIn**: Cloudflare documents that an omitted value means
the URL never expires. The origin URL stays server-side, with no redirects or
client-visible upstream URL. The client gateway grant remains at most 300 seconds
and is issued only by the future Stories API integration; 120-second upstream
signing does not change story expiry or authorization.

## Verification before any deployment

Read-only Cloudflare operator checks:

1. Verify account and active Hosted Images storage entitlement, Images binding
   availability, account hash, variants and public-access settings.
2. Confirm `signedUrl({variant,expiresIn:120})` returns the expected canonical
   `https://imagedelivery.net/{accountHash}/{assetId}/{variant}?exp=...&sig=...`
   (either order of exp and sig is supported) and that `exp` is near now+120.
   Use only a **dedicated disposable private test image**. Do not put its signed
   URL in tickets, console logs or screenshots.
3. Before testing any new URL, verify it cannot be fetched unsigned using
   any existing direct Images delivery route, including public/legacy variants.
   Remediate bypasses in a separate approved step; do not delete live assets.
4. Confirm Workers Cache API `match`/`put` behavior in a test environment,
   especially origin Content-Length, MIME, actual AVIF/WebP negotiation,
   HIT/MISS, expired-grant 403 after HIT, edge-to-edge cold cache and cache
   generation changes. Cache API is per-data-center and a successful put
   does not guarantee persistence.
5. Measure p50/p95 TTFB, cache HIT ratio, CPU, peak memory, execution time,
   image byte distributions up to the 10 MB limit, signing calls and billable
   usage against the current Cloudflare plan. Do **not** assume an edge-local
   Worker meets Free 10 ms CPU without measurement.
6. Verify Cloudflare route/DNS, security policies, URL logging/redaction
   and that the internal cache path is never accessible directly.
   Signed URLs are bearer credentials. Do not enable raw request URL logs.
7. Do not change global Stories playback until FIX.4B.2/4B.3/4B.4 have passed.
   Existing native clients must remain compatible. Video/Stream is out of scope.

Local validation (Node 22; **no Cloudflare credentials or deployment**):

```bash
npm ci --no-audit --no-fund
npm run test:media-gateway
npm run typecheck
npm run build
npm test
git diff --check
```

Optional Wrangler **dry-run only**, using the existing Wrangler 4.x:

```bash
WRANGLER_SEND_METRICS=false npx --yes wrangler@4.176.0 deploy --dry-run \
  --config workers/media-gateway/wrangler.toml \
  --outdir /tmp/kg-stories-worker-4b1b
```

The dry-run may require the CLI's supported Images binding and cache config
version; it does not demonstrate entitlement or real operation. **Never
remove `--dry-run` during this stage.** No new DB, KV, R2, D1, Redis,
Durable Objects or Render upgrade is required by this code delta.

## Remaining acceptance blockers

The source integration cannot prove: active paid Images entitlement, actual
Cloudflare binding returns, real variants' privacy, cross-POP cache behavior,
live image MIME/Content-Length, billable use, production CPU/TTFB, or API /
WEB / MOBILE compatibility. These require explicit read-only Cloudflare
verification and, later, a controlled approved test deployment.

Documentation: [Hosted Images binding](https://developers.cloudflare.com/images/storage/binding/),
[Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/),
[Private hosted images](https://developers.cloudflare.com/images/optimization/hosted-images/serve-private-images/),
[Images optimization binding](https://developers.cloudflare.com/images/optimization/binding/).
