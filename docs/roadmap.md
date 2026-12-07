# Approved delivery roadmap
2026-12-07. Sequential gates; no phase is PASS merely because code or documents exist.

| Stage | Deliverable and exit gate |
|---|---|
| KG-STORIES-0 | Audit API/ADMIN/WEB/MOBILE KGS, RBAC, listing DTOs, deep links, translations, storage and infrastructure; record pinned commits and contract decisions. |
| KG-STORIES-1A | Independent service foundation: Node/NestJS/TypeScript, Prisma, separate Neon, validated env, health/readiness, CI, Render configuration; tests/typecheck/build and migration smoke. |
| KG-STORIES-1B | Core and publishing: schema/migrations, channels, draft/schedule/expiry/withdraw, public/admin endpoints, RBAC, audit; lifecycle and access regression tests. |
| KG-STORIES-1C | Cloudflare images/video direct upload, provider verification, webhook/processing/cleanup; upload and readiness tests. |
| KG-STORIES-2A | Existing ADMIN manager, list/filter, draft, preview, upload, publish/archive; UI and authorization tests. |
| KG-STORIES-2A.5A | ADMIN viewer via KG logo, active stories, guarded signed preview independent of public feed, arrows/keyboard/swipe, branded confirmation, sticky preview; browser tests. |
| KG-STORIES-2A.5B | ADMIN thumbnails and signed row preview; scoped smoke-record reconciliation and cleanup with explicit approval. |
| KG-STORIES-2B.1A | Listing eligibility preflight, typed source/id, privacy and async ADMIN test fix; owner local PASS (API 15/15, ADMIN 40/40). |
| KG-STORIES-2B.1B | Verified binding, revision fence, internal target read, click-time CTA resolver; default-off rollout; local/integration acceptance pending. |
| KG-STORIES-2B | Listing-to-story with public snapshots, 9:16 deterministic templates, CTA, Traditional/Managed/HUB/Services, target invalidation; privacy and contract tests. |
| KG-STORIES-3A | WEB carousel integration and player; failure isolation, responsive/RTL navigation and CTA tests. |
| KG-STORIES-3B | MOBILE native player, video, gestures, cache, deep links, existing carousel; device tests. |
| KG-STORIES-4A | PL/EN/AR/RU, analytics aggregation, cache and performance; localization, load and event tests. |
| KG-STORIES-4B | Production readiness: staging integration, migration/restore, security, observability, feature flags, phased rollout and rollback smoke. |

Post-V1: editorial stories/blog/knowledge/SEO-GEO; then optional AI and seller publishing. No expansion before gates. Existing KGS functionality must not regress. Each delta records actual test results, commit SHA, environment changes and rollback. 
