# KG-STORIES-2A.4 — deployment candidate
Consolidation preserves all nine feature branch histories, 17 commits ahead of original main. Accepted application baseline a62eef4a4a18608054dc41ca78a015c04401363c; deployment commit changes docs and Render blueprint only. No schema, lockfile, application or CI changes.

## Gates
Owner reports 63/63 local tests and live media publication/cleanup PASS. Main API 8/8 and ADMIN 34/34 plus builds PASS. GitHub Actions run 47922927701 failed for verify and dependency-security with no steps; fetching both logs returned 404 BlobNotFound. Root cause unknown; do not mark CI green or disable checks. Inspect repository Actions UI and organization billing/runner policy; rerun after remediation. Render build includes tests as an additional independent guard, not a substitute for CI.

## Render
Create paid Starter web service kilogram-stories-api in Frankfurt, branch main, Node 22.22.3. Use blueprint or identical manual configuration. Auto-deploy off; build npm ci --include=dev && npm run prisma:validate && npm run build && npm test; pre-deploy npm run prisma:deploy; start npm start; health /health/ready. Set DATABASE_URL (pooled) and DIRECT_URL (direct) to dedicated Stories database, never main API DB. Render supplies PORT. Initially all three flags false. Verify /health/live and /health/ready HTTP 200, migrations applied. Add custom domain stories-api.kilogram.info using Render-provided DNS target; verify TLS. No credentials in Git.

## Controlled admin activation
Set same fresh 64 lowercase hex STORIES_GATEWAY_TOKEN on both services (generate locally with openssl rand -hex 32, do not share). Configure Cloudflare keys from .env.example in Stories API only. Set STORIES_ADMIN_GATEWAY_ENABLED=true and STORIES_MEDIA_ENABLED=true on Stories service; STORIES_PUBLIC_FEED_ENABLED=false. Main API must include gateway 1B1B and media gateway 1C3C2; set STORIES_GATEWAY_ENABLED=true, STORIES_API_BASE_URL=https://stories-api.kilogram.info and same token. Deploy ADMIN 2A1/2A2/2A3. Verify authorized admin channels, actual browser upload image/video, preview, publication schedule, withdrawal/archive and denied supplier role. Test actual production origin; do not broaden origin policy to wildcard. Public feed remains disabled. No public activation until CI, browser E2E, CORS, rate limiting, retry/cleanup and WEB/MOBILE readiness are addressed.

## Rollback
Disable main API gateway first, then Stories admin/media flags if required; leave public feed false. Roll back service code to known deployment if needed, never reset database or remove applied migrations. Historical branches retained for audit; no force pushes.
