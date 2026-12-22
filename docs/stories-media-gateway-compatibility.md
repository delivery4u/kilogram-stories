# KG-STORIES-FIX-4B4D.2 — Gateway compatibility rollout

The Worker pilot and production API readiness are already verified separately.
Do not globally switch every client to gateway URLs: old store builds and old
browser tabs may validate only the direct Images provider.

## Delivery matrix

| Request | Signing off/unset | Signing on |
|---|---|---|
| Public IMAGE without delivery or with delivery=legacy | Direct signed Images | Direct signed Images |
| Public IMAGE with delivery=gateway-v1 | Direct signed Images | Gateway v1 |
| Authenticated ADMIN IMAGE preview, admin switch off/unset | Direct signed Images | Direct signed Images |
| Authenticated ADMIN IMAGE preview, admin switch on | Direct signed Images | Gateway v1 |
| VIDEO (all the above) | Existing Stream | Existing Stream |

The capability is a public compatibility hint, not authentication or a
security boundary. Quality remains a closed enum; duplicate or invalid
delivery values return 400 before admission/service work. Existing active
story filtering, provider identity, private variant verification, revision
recheck, expiry cap, no-store headers and ADMIN gateway authentication remain.
When selected and enabled, gateway signing failures return 502 — **no runtime
fallback to direct Images**. The intentionally disabled master flag is the
explicit operational rollback. Nothing changes for media upload, internal
dimension inspection or Stream. Only the API signs; no client holds a key.

WEB adds two fixed rewrites, keeping both previous routes and the existing
no-store header rules. New WEB image requests use
`/_kg-stories/playback/:id/gateway-v1` or
`/_kg-stories/playback/:id/gateway-v1/:quality` (three quality tiers).
New MOBILE image requests append the fixed `delivery=gateway-v1` query
parameter to the direct API request. VIDEO requests are unchanged.
ADMIN already accepts gateway grants after FIX-4B3C; it needs no further
frontend or main API patch for this stage. Its separate activation switch
must stay off until the deployed ADMIN is verified (old open tabs need reload).

## Safe deployment sequence (this stage, both switches OFF)

1. Keep the Worker runtime flag `STORIES_MEDIA_GATEWAY_ENABLED=false`.
   Confirm Render `STORIES_MEDIA_GATEWAY_SIGNING_ENABLED=false` before
   deployment. Set `STORIES_MEDIA_GATEWAY_ADMIN_PREVIEW_ENABLED=false`.
   Do not modify the Worker routing, existing adaptive flags or provider keys.
2. Merge/deploy this Stories API change. Run the normal CI, then from Mac:
   `node scripts/media-gateway-compat-smoke.cjs --disabled --api-only`.
   This needs one active IMAGE story with at least 45 seconds left, but no
   secret or asset ID. The test only reads the public feed and playback grants.
3. Apply the WEB opt-in patch on top of FIX-4B3A, run tests/typecheck/build and
   the performance budget, deploy WEB. Rerun
   `node scripts/media-gateway-compat-smoke.cjs --disabled` and
   `node scripts/media-gateway-live-smoke.cjs --disabled`.
4. Apply the MOBILE opt-in patch on top of FIX-4B3B. Run the Stories tests.
   No store build or release is required in this stage. ADMIN stays deployed
   with its existing patch. No production flag activation yet.

## Subsequent controlled activation (not this stage)

Confirm a newly rotated independent 32-byte lowercase hex secret is installed
in both Worker and Render; never paste or log it. Verify the paid Images
binding, private variant configuration, cache behaviour and Worker pilot
before any signers start issuing live gateway grants. Enable the Worker first,
then enable the API master flag with the ADMIN preview flag still false.
Run `node scripts/media-gateway-compat-smoke.cjs --active` to verify direct
legacy clients, gateway-capable clients, both WEB rewrites, rejects and an actual
gateway image body. The script does not use a key. Then perform browser/mobile
device acceptance; ADMIN preview activation is separate and requires an
authenticated draft/active preview acceptance (including Stream).
If rollback is needed, turn off API signing first, allow already-issued
grants to expire (at most five minutes) where operationally safe, then turn
off the Worker. For a security incident disable immediately as appropriate.

The signed direct Images path remains intentionally available to legacy and
opt-out callers, including upgraded clients. This is not completion of
gateway-only enforcement. A future gate must remove this path only after
the required clients have migrated and older builds are retired. No new
dependencies, infrastructure resources, subscription upgrades or DB changes.
