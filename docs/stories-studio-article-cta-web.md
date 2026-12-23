# STUDIO-3A.3 — Public editorial CTA protocol

The feed descriptor and resolver result have separate versions. Listing, managed,
HUB and standalone stories remain unchanged.

| Story target | Public feed CTA descriptor |
|---|---|
| LISTING / MANAGED / HUB | `{version:1, resolvePath:"/api/stories/<id>/cta"}` |
| ARTICLE | `{version:2, kind:"ARTICLE", resolvePath:"/api/stories/<id>/cta"}` |
| No valid target | No CTA |

The article slug is never included in the feed. On explicit user action the
existing API resolver revalidates the active story and returns the existing
`{version:1, source:"ARTICLE", id:"<catalog-slug>"}` contract. The WEB client
requires matching descriptor/result types and a known catalog ID, then constructs
`/<interface-locale>/knowledge#<catalog-slug>`. No new rewrite, arbitrary URL,
public commerce call or extra feed request is needed.

Older WEB and MOBILE clients accept only v1 feed descriptors, so they play
ARTICLE media without a CTA rather than showing a misleading offer button.
The updated WEB handles both descriptors; its ARTICLE action is separate from
commerce, including gestures, layout, and status text.

Deploy this service, main API STUDIO-3A.1B, ADMIN STUDIO-3A.2 and WEB STUDIO-3A.3
before the editorial rollout. Keep STORIES_ARTICLE_TARGETS_ENABLED=false in
both services until the next acceptance gate (including MOBILE compatibility).
No flag defaults, permissions, media access or database schema change here.
