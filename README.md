# KILOGRAM Stories

Independent NestJS/TypeScript service for KILOGRAM Stories, Node 22, Prisma 5.22, dedicated Neon PostgreSQL, Cloudflare Images and Stream. Main KILOGRAM API owns identity and admin authorization; media uploads and playback use Cloudflare directly.

## Current release baseline (2026-12-07)
Owner-validated commit a62eef4: 63/63 tests, typecheck/build, actual image and video upload, verification, signed CDN image/HLS manifest access, publication, withdrawal and cleanup PASS. Main API gateway 8/8 and ADMIN 34/34/build PASS are separate repositories, not included here. CI remains unresolved (jobs failed without steps, logs unavailable). Browser integration and production readiness are pending.

## Run locally
Use Node 22.22.3 and a dedicated development database. Copy .env.example to .env and configure secrets locally; never commit them.
```sh
npm ci
npm run prisma:validate
npm run typecheck
npm run build
npm test
npm run prisma:deploy
node --env-file=.env dist/main.js
```
For deployment and activation see [Render runbook](docs/deployment-2a4.md). Keep public feed disabled until WEB/MOBILE readiness.

## Documentation
- [Architecture](docs/architecture.md)
- [Roadmap](docs/roadmap.md)
- [Media acceptance](docs/media-1c3c1-recovery.md)
- [Main API gateway](docs/main-api-gateway-1b1b.md)
