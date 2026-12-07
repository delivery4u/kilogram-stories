# Local acceptance — 2026-12-07
- Stories 1A: 7/7, schema/build, Neon migration and health PASS (owner logs).
- Stories 1B: 15/15, schema/build, second migration, health, PL/AR/RU empty feed PASS.
- Stories 1B.1A: 22/22, schema/build, HTTP unauthorized 401, channel list, draft creation and listing, draft absent from public feed PASS.
- Main API 1B.1B patch: git apply, 5/5 regression tests, Prisma validate and build PASS (owner logs). Real session/RBAC end-to-end remains pending.
- Security 1A.1: owner npm registry output confirms Nest common/core/platform-express 12.6.3 available; core Node >=20, matching major peer dependencies, existing RxJS and reflect-metadata ranges compatible. Candidate only, not installed or audited yet. Run node scripts/security-upgrade.cjs on Node 22 to generate a matching manifest and lock, execute static/unit checks and both audits. Do not commit partial upgrade if checks fail; inspect diff and share failure. Keep public flags disabled; HTTP smoke and CI remain mandatory. No migration or main API dependency change required.
