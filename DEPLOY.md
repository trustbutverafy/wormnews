# Deploying wormnews.net on Cloudflare

The site is a Vite build (`frontend/dist`) served by a Cloudflare Worker named `wormnews` that has no code of
its own, only static assets (`wrangler.jsonc`). Static asset requests are free.

`terraform/` and `frontend/deploy.sh` describe the AWS home (S3 + CloudFront + Route 53 + ACM) that is being
retired. They are left untouched as history; do not run them.

## Build

```bash
cd frontend
pnpm install --frozen-lockfile
pnpm build            # writes frontend/dist
```

Checked 2026-11-11: this build is byte-for-byte the copy that was live on S3 (same file list, same hashes).

## Deploy (one command, from the repo root)

```bash
npx wrangler@4 deploy
```

Needs `wrangler login` (or `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`). This publishes the Worker at
`wormnews.<account-subdomain>.workers.dev`. Look at it there before touching DNS.

How addresses behave (`html_handling: auto-trailing-slash`, `not_found_handling: single-page-application`):
`/prufrock-in-mexico-city` and `/prufrock-in-mexico-city/` both serve that folder's `index.html`; an unknown
path serves `/index.html` with status 200 (the app shows "Essay not found"), as CloudFront did; a missing
file under `/assets/` is a real 404.

## DNS steps that remain (not done)

1. Cloudflare dashboard: add the site `wormnews.net` (a zone). Pick the plan; Free is enough for a static site.
   Cloudflare scans the existing Route 53 records; keep only what is still wanted. The current A record is an
   alias to CloudFront and must not be copied.
2. Attach the domain to the Worker: either add to `wrangler.jsonc`
   `"routes": [{ "pattern": "wormnews.net", "custom_domain": true }]` and deploy again, or Workers & Pages >
   wormnews > Settings > Domains & Routes > Add > Custom domain. Cloudflare creates the DNS record and
   certificate itself. Add `www.wormnews.net` the same way if wanted (or a redirect to the apex).
3. At the registrar, change the nameservers to the two that Cloudflare assigns to the zone. Note: the
   registrar for this domain is GoDaddy per the owner (CLAUDE.md in this repo says Squarespace; check which
   one actually holds it). Lower the NS TTL beforehand if the registrar allows. Propagation can take hours.
4. After Cloudflare shows the zone active and the site answers on `https://wormnews.net`, the Route 53 zone
   and the CloudFront distribution can be retired (their runbook, not this file).

Email: if `wormnews.net` has MX or TXT records in Route 53, copy them into the Cloudflare zone before the
nameserver change, or mail breaks.

## Not carried over (decide later)

CloudFront sent security headers (HSTS, X-Frame-Options DENY, a CSP, Permissions-Policy). Cloudflare serves
none of them unless a `_headers` file is placed in the build (for example `frontend/public/_headers`). Not
added here because it changes the build output; the CSP would also need testing against the Google Fonts links.

## Roll back

Each deploy is a Worker version. `npx wrangler@4 rollback` returns to the previous version (or pick one in the
dashboard under Deployments). To roll back past DNS, point the nameservers back to Route 53 (the four
`ns-*.awsdns-*` servers listed in CLAUDE.md) while the AWS stack still exists; it does not after the AWS
shutdown, so keep the old build (`git checkout 738ba7f` and rebuild) as the way to redeploy any earlier state.
