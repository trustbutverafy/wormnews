# Publishing wormnews.net

Since 2026-11-30 the site is **published from the `wormnews` graph in the owner's Sophia** by `publisher/`
(design: the hub's `plans/2026-11-11-wormnews-graph-site/DESIGN.md`). It is real HTML per page on a Cloudflare
Worker named `wormnews` that has no code of its own, only static assets (static asset requests are free).

- An essay is a document in the folder **Essays** (published) or **Drafts** (not). Its title and description are the
  document's own. Moving a document between the two folders is publishing and unpublishing (on the next Publish).
- The first time an essay is published it gets an address `/<slug>/` (from its title) and a date, written once as
  `wn:slug` and `wn:publishedAt` in the graph's `:user:rdf`; later title edits never move it.
- The pages: `/` (essays newest first), `/<slug>/` (numbered sections at each level-2 heading), `404.html` (a real
  404), `feed.xml` (Atom, summaries only), `sitemap.xml`, `robots.txt`, `_headers` (CSP and the security headers
  CloudFront sent). Drafts appear in no published file. Fonts come from Google Fonts.
- The look (`publisher/site/site.css`, since 2026-12-08): black type on white, set large, in Newsreader; one accent
  colour; a worm at the end of each essay. A section's numeral and title stand in the margin beside it, on the
  text's own lines. The banner is a drawing (`publisher/site/wordmark.svg`, made by `publisher/tools/wordmark.py`,
  which holds its letter spacing), so it runs the full width at every size. Apostrophes and ellipses typed plain
  are set as type when a page is rendered. A piece that is all hand-broken lines is a poem and is set as verse:
  large, a long line turning over with an indent, every fifth line numbered in the margin. The pages carry no
  script (the CSP says `script-src 'none'`); the Lit site's ink shader and scroll reveals are gone.

## In Sophia (the owner)

Open **Worm News** in Sophia's app picker (the page `/wormnews`). **Preview** renders the site with the drafts
(marked) and serves it on this Mac only, at `http://127.0.0.1:4326/`. **Publish** first says what it would do (the
essays, any new address); **Publish now** does it and links the live address. In chat, inside the `wormnews`
graph, "preview worm news" works (the `wormnews_preview` and `wormnews_status` tools); publishing is the page's.

The pieces: `publisher/service/` is the service gardend supervises (`service.json`, off until the owner turns it
on; `install-into-app.sh` puts it into Sophia.app), `publisher/sophia-page/` is the page (a Shrubbery shell
extension; `build-ui.sh` builds Sophia's UI with it). Settings are the service's environment
(`gardend service env set NAME --service wormnews`, or the page's Settings on a gardend with the control plane's
`service_env_set`): `WORMNEWS_CF_ACCOUNT_ID` (required to publish), `WORMNEWS_CF_TOKEN_ITEM` (the Keychain item
holding the Cloudflare API token, default `cloudflare-api-token`; its account `WORMNEWS_CF_TOKEN_ACCOUNT`, default
the user), `WORMNEWS_CUSTOM_DOMAINS`, `WORMNEWS_WORKER`, `WORMNEWS_GRAPH`, `WORMNEWS_PREVIEW_PORT`. The token is read
from the Keychain at the moment of a deploy, given to wrangler in its environment, and never stored or printed.

## From a terminal

```bash
cd publisher && pnpm install
node src/cli.mjs status  --profile ~/sophia             # what is published, what is a draft, what would be minted
node src/cli.mjs import  --profile ~/sophia [--apply]   # once: the two Markdown essays into the graph
node src/cli.mjs preview --profile ~/sophia             # http://127.0.0.1:4326/ until Ctrl-C
node src/cli.mjs publish --profile ~/sophia [--check]   # a dry run (--check: wrangler checks the deploy too)
WORMNEWS_CF_ACCOUNT_ID=... node src/cli.mjs publish --profile ~/sophia --apply
```

`--profile` names a Sophia home that a running gardend serves (its `loopback.json`). Tests (`pnpm test`) start
their own gardend on a throwaway profile: set `WORMNEWS_TEST_GARDEND` to a gardend binary.
`test/browser-check.mjs <url> <dir> [<old-url>]` and `test/sophia-page-check.mjs` drive a real Chrome.

## The domain (not done)

1. Cloudflare dashboard: add the site `wormnews.net` (a zone; Free is enough). Copy any MX or TXT records first.
2. Set `WORMNEWS_CUSTOM_DOMAINS=wormnews.net` (and `www.wormnews.net` if wanted) and publish: the Worker
   configuration the publisher writes then carries them as custom domains; Cloudflare makes the DNS records and
   the certificate.
3. At the registrar (GoDaddy per the owner; CLAUDE.md says Squarespace), change the nameservers to Cloudflare's.

## Roll back

Each publish is a Worker version: `wrangler rollback` (or the dashboard's Deployments) returns to the one before.
Moving an essay back to Drafts and publishing again takes it off the site; its address stays reserved for it.

## History

`wrangler.jsonc` at the repo root and `frontend/` are the Lit site as it was (Part A, 2026-11-11: that build is
byte-for-byte the copy that was live on S3). Deploying that file would put the old site back. `terraform/` and
`frontend/deploy.sh` describe the retired AWS home; do not run them.
