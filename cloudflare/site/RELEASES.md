# Paper Gremlin release process

- `development` is the integration/testing branch. Feature work targets it.
- `main` is the stable source for production. Merge tested changes from development into main.
- Production: https://paper-gremlin.threegremlinsliteraryagency.workers.dev/
- The production release workflow is manual, main-only, and requires its explicit release checkbox. It uses a dedicated `PAPER_GREMLIN_SITE_DEPLOY_TOKEN` secret (not the existing catalog/import token).
- Test branch updates produce a downloadable isolated site artifact and run mock catalog tests. They do not deploy a worker or run database imports.
- Run `node scripts/prepare-paper-gremlin-test.mjs`, then serve `cloudflare/site/test-dist` locally. By default the test backend points to local Supabase (port 54321), which must be running to test accounts and mutations. Configure a separate test project with `PG_TEST_SUPABASE_URL` and `PG_TEST_SUPABASE_PUBLISHABLE_KEY` when available; never use production credentials or the production database.
- The real catalog can be shared read-only from an approved test origin. Production customer data must not be used for testing writes.
- A protected hosted staging environment is pending Cloudflare Access setup and a test backend. Do not expose test assets publicly or enable preview URLs before access control is in place.
- Keep the existing GitHub Pages deployment as a temporary fallback until production authentication and email redirects are verified. Then change Pages to serve the legacy redirect, so only the Cloudflare production URL is customer-facing.
- Roll back production via Cloudflare's deployed Worker versions; rolling back website code does not revert live data or database migrations.
