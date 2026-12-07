# KILOGRAM Stories

Independent Stories service for the KILOGRAM marketplace. Architecture and V1 scope approved by project owner on 2026-12-07.

## Product
Admin-only creation and publishing in existing KILOGRAM ADMIN: image, video or visual listing share with a CTA. Public playback in WEB and MOBILE using existing KGS featured-profile carousel. PL/EN/AR/RU. Traditional, Managed, HUB and Services listings. Editorial Stories/blog/SEO integration follows stable V1.

## Architecture
Independent NestJS/TypeScript service on Render, planned hostname stories-api.kilogram.info, separate Neon PostgreSQL project and Prisma migrations; Cloudflare direct upload/CDN (R2 or Images for images, Stream for video). Main API owns identity, authorization, listings and featured profiles. No direct main database access, no per-view main API dependency, no new user accounts. No dedicated Redis or worker required initially.

## Documents
- [Architecture and decisions](docs/architecture.md)
- [Delivery roadmap](docs/roadmap.md)
- [KG-STORIES-0 audit](docs/audit-0.md)

## Status
Documentation initialization; no production resources provisioned. Audit and implementation acceptance are tracked separately. Do not deploy before readiness gates.
