# KG-STORIES-FIX.4B.4A.HF1 — Gateway Security Hardening

Source-only correction following the Cloudflare read-only preflight and owner
confirmation of the Images bundle and variant settings. Base: merged PR #8
(`424316000984b54223e146aea769dd6641a0c284`). No deployment, DNS changes,
new subscriptions, secrets, production flags, observability, or cache purge.

## Cache boundary correction

`[cache] enabled = false` disables **Workers Caching**, the separate
pre-execution response cache. Workers Caching can answer a request without
running the signature/expiry check. The independently available Cache API
(`caches.default.match/put`) stays in the handler, after HMAC and expiry
validation. Its synthetic key never matches the only public GET route.

References:
- https://developers.cloudflare.com/workers/cache/
- https://developers.cloudflare.com/workers/cache/configuration/
- https://developers.cloudflare.com/workers/runtime-apis/cache/

The existing core emits private/no-store and security headers on successes
and errors, and rechecks expiry after asynchronous work. The runtime entry
point now catches binding acquisition failures with the same generic 503
header contract. When disabled, it does not acquire cache or Images binding.
The parser still requires the exact HTTPS hostname and canonical public path;
the complete received path must match. HTTP rejection does not prevent a
credential sent over plaintext HTTP from being exposed in transit; never send
signed URLs over HTTP. No global TLS/HSTS, zone cache rules or image variants
are changed. Runtime/edge URL normalization before Request construction remains
a separate test gate. Platform-generated errors may differ from handler output.

The actual Node API signer is exercised against the Worker parser and Web
Crypto at the three quality tiers and expiry boundaries. Existing signed
origin deliveries, Stream, client contracts and image-size policy remain
unchanged. The 10 MB per-body cap is not a concurrency/memory guarantee;
measure isolate memory under representative load before production activation.

Keep the committed Worker name `kilogram-stories-media` (the audit used a
different proposed name). Resolve domain attachment only in the subsequent
approved deployment stage. No account ID, custom route or secret is committed.

## Local verification (Node 22)

```sh
npm run typecheck
npm run build
npm test
npm run test:media-gateway
git diff --check
WRANGLER_SEND_METRICS=false npx --yes wrangler@4.176.0 deploy --dry-run \
  --config workers/media-gateway/wrangler.toml \
  --outdir /tmp/kg-stories-worker-4b4a-hf1
```

Dry-run is not deployment and does not establish entitlement or real cache
behavior. Never remove --dry-run during HF1. The Worker tests include
offline execution of the later pilot script against the real core with mocked
cache, provider and clock.

## Future runtime pilot — NOT an HF1 deployment instruction

After a separately approved 4B.4B deployment, keep API signing disabled
(`STORIES_MEDIA_GATEWAY_SIGNING_ENABLED=false`). A disabled Worker should
respond 503, not deliver media. No secret is needed for this read-only check:

```sh
node scripts/media-gateway-live-smoke.cjs --disabled
```

For 4B.4C only, after verified entitlement/binding, configure a dedicated
disposable **private** image (never a user asset), exact account hash,
generation and the independent gateway key locally. A cold fixture needs a
new asset ID or fresh isolated test namespace. Confirm variant access settings
and test unsigned direct-origin URLs separately. Keep the API signing flag
false until rollout is explicitly approved. The controlled test Worker must
be temporarily enabled for this test alone. Do not execute this against a
production asset. This script makes only GET and an OPTIONS denial probe;
it does not deploy, upload, publish, mutate, or purge resources.

Use a local trusted terminal (bash), with no shell tracing, no HTTP debug
logging and no request URL telemetry. Build the API first. Never pass the key
as a CLI argument or paste it into chat. Enter existing test key without echo:

```sh
set +x
read -r -s -p 'Gateway signing key: ' STORIES_MEDIA_GATEWAY_SIGNING_KEY; printf '\n'
export STORIES_MEDIA_GATEWAY_SIGNING_KEY
export KG_STORIES_GATEWAY_CONFIRM_DISPOSABLE=true
# Set these to the exact disposable asset ID and verified delivery account
# hash from the owner's dashboard, not the Cloudflare account ID.
read -r -p 'Disposable asset ID: ' KG_STORIES_GATEWAY_TEST_ASSET_ID
read -r -p 'Images delivery account hash: ' STORIES_MEDIA_IMAGES_ACCOUNT_HASH
export KG_STORIES_GATEWAY_TEST_ASSET_ID STORIES_MEDIA_IMAGES_ACCOUNT_HASH
export STORIES_MEDIA_CACHE_GENERATION=v1
node scripts/media-gateway-live-smoke.cjs --active
unset STORIES_MEDIA_GATEWAY_SIGNING_KEY KG_STORIES_GATEWAY_CONFIRM_DISPOSABLE KG_STORIES_GATEWAY_TEST_ASSET_ID STORIES_MEDIA_IMAGES_ACCOUNT_HASH STORIES_MEDIA_CACHE_GENERATION
```

Expected cases: cold MISS, different valid grant HIT with identical bytes,
tampered/unsigned/internal key 403, OPTIONS 405, unacceptable format 406,
replay of the identical first URL after expiry 403, and still-valid different
grant HIT with identical bytes. The first grant is valid for 45 seconds; the
script waits until expiry plus 1.1 seconds. It prints only labels, status,
internal cache verdict, and wall time, not URLs, IDs, key, bodies or raw
exceptions. The script accepts absent or DYNAMIC/BYPASS outer cache status
rather than inventing an obligatory BYPASS header; any other status is a
pilot failure requiring investigation. Cloudflare may consume its own
Cloudflare-CDN-Cache-Control directive; its emitted value is tested offline.
A missing mandatory external header is a pilot failure, not silently waived.
Cold/HIT can fail if subsequent requests reach a different POP or an entry is
evicted: investigate; do not lower acceptance criteria or repeat blindly.
This pilot does not measure CPU, memory, all codec profiles or geographic
cache hit rate, and cannot prove that the external log pipeline redacts URLs.

Keep observability disabled until verified safe telemetry redaction. Operator
must return the test Worker to disabled state after pilot. Legacy direct
signed origin URLs and their historical cached replay remain open until 4B.4E.
Client releases (including older mobile installations), CSP and actual account
limits must be verified before global activation. Disabled state and API signing
off preserve current playback; do not bypass the staged rollout.
