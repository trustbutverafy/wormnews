# CLAUDE.md — Worm News Working Context

**Last updated:** 2026-01-13

This file provides context for Claude Code sessions working on wormnews.net.

## Project Overview

Worm News is a static site hosted on AWS (S3 + CloudFront) with a Web Components frontend built with Lit. The infrastructure was lifted from the mnemosyne-platform patterns.

**Live site**: https://wormnews.net

## Architecture

```
┌─────────────────┐     ┌──────────────────┐     ┌─────────────────┐
│   Route53       │────▶│   CloudFront     │────▶│   S3 Bucket     │
│  wormnews.net   │     │  E3TPXLU978JUQH  │     │  (private)      │
└─────────────────┘     └──────────────────┘     └─────────────────┘
        │                       │
        │                       │ OAC (Origin Access Control)
        ▼                       ▼
┌─────────────────┐     ┌──────────────────┐
│  ACM Cert       │     │  Security Headers│
│  (us-east-1)    │     │  CSP, HSTS, etc. │
└─────────────────┘     └──────────────────┘
```

## Project Structure

```
wormnews/
├── CLAUDE.md              # This file
├── terraform/             # Infrastructure as Code
│   ├── main.tf            # Provider config (aws + aws.useast1)
│   ├── variables.tf       # Input variables
│   ├── terraform.tfvars   # Variable values
│   ├── acm.tf             # SSL certificate (us-east-1)
│   ├── s3.tf              # Frontend bucket
│   ├── cloudfront.tf      # CDN + security headers
│   └── outputs.tf         # Bucket name, dist ID, URL
└── frontend/              # Web application
    ├── index.html         # Entry point
    ├── src/
    │   ├── worm-news-app.ts   # Main Lit component
    │   └── index.css          # Design tokens
    ├── package.json
    ├── vite.config.ts
    ├── tsconfig.json
    └── deploy.sh          # Build + S3 sync + invalidate
```

## AWS Resources

| Resource | ID/Name | Region |
|----------|---------|--------|
| Route53 Hosted Zone | Z04141003ESSPG6MKMPRR | global |
| ACM Certificate | 5bbc444f-0f71-4c4a-a67c-2702f0e7fcb1 | us-east-1 |
| S3 Bucket | wormnews-frontend-20260113230239477000000001 | us-west-1 |
| CloudFront Distribution | E3TPXLU978JUQH | global |

**AWS Profile**: `terraform-user`

## Development Workflow

### Local Development

```bash
cd frontend
pnpm install
pnpm dev          # Start Vite dev server on http://localhost:3000
```

### Deploy to Production

```bash
cd frontend
./deploy.sh       # Builds, syncs to S3, invalidates CloudFront
```

The deploy script:
1. Reads bucket name and distribution ID from terraform outputs
2. Builds with `pnpm build`
3. Syncs assets with long cache headers (1 year)
4. Syncs HTML with no-cache headers
5. Invalidates CloudFront cache

### Infrastructure Changes

```bash
cd terraform
terraform plan    # Preview changes
terraform apply   # Apply changes
```

## Frontend Stack

- **Framework**: Lit 3.x (Web Components)
- **Build**: Vite 5.x
- **Language**: TypeScript
- **Styling**: CSS custom properties (design tokens)

### Adding New Components

1. Create `src/components/my-component.ts`
2. Use Lit decorators: `@customElement('my-component')`
3. Import in `worm-news-app.ts` or add to HTML

### Design Tokens

Defined in `src/index.css`:
- `--wn-color-*` — Color palette (dark theme, earthy tones)
- `--wn-space-*` — Spacing scale
- `--wn-font-*` — Typography
- `--wn-radius-*` — Border radii

## Security

CloudFront applies these security headers:
- **HSTS**: 1 year, includeSubdomains, preload
- **X-Frame-Options**: DENY
- **X-Content-Type-Options**: nosniff
- **Referrer-Policy**: strict-origin-when-cross-origin
- **CSP**: Restrictive policy (self + Google Fonts)
- **Permissions-Policy**: Disables geolocation, camera, etc.

## DNS

Domain registered at Squarespace (formerly Google Domains).
Nameservers point to Route53:
- ns-1268.awsdns-30.org
- ns-1716.awsdns-22.co.uk
- ns-810.awsdns-37.net
- ns-193.awsdns-24.com

## Costs

Estimated monthly cost at low traffic: ~$1-2
- Route53 hosted zone: $0.50/month
- CloudFront: Pay per request (free tier covers most)
- S3: Negligible for static assets

## Common Tasks

### Update the landing page
Edit `frontend/src/worm-news-app.ts`, then run `./deploy.sh`

### Add a new page
1. Create new HTML file (e.g., `about.html`)
2. Add to `vite.config.ts` rollupOptions.input
3. Deploy

### Check deployment status
```bash
cd terraform
terraform output
```

### View CloudFront logs
Logging is disabled (cost control). Enable in `cloudfront.tf` if needed.

## What Not To Do

- Don't make S3 bucket public (CloudFront OAC handles access)
- Don't edit terraform state manually
- Don't commit `.terraform/` directory
- Don't hardcode AWS resource IDs in frontend code

---

## Design Reflections

*Notes from building the first essay presentation, January 2026.*

### On the Process

The initial instinct was twilight—dark backgrounds, fog, the melancholy of reading late at night in a foreign city. That impulse came from the writing itself: Benjamin on a rooftop, Townes Van Zandt in earbuds, the Golden Gate through fog. But the author pushed back toward white, toward paper, and that tension proved generative.

What emerged: white paper with something restless beneath it. A breathing point cloud—thousands of soft dots drifting at different depths, fading in and out of visibility. Not fog, not geometric spirits, but texture. Something alive under the surface that you might not consciously notice but that keeps the page from feeling static or dead.

### Typography as Argument

The final typography creates a deliberate tension:

- **Roman numerals**: DM Sans, small, muted, wide-spaced. Cold. Systematic. The rational grid imposed on experience.
- **Section titles**: DM Sans again, but warmer in context—the human names for the numbered containers.
- **Body text**: Spectral, a serif with weight and presence. The literary voice.
- **Main title**: Cormorant Garamond italic. Romantic, evocative.

Sans serif for structure, serif for soul. The architecture vs. the inhabitant.

### What I Learned

First instincts aren't wrong, but they're not final. The twilight aesthetic would have worked—it matched the content's mood. But the white background with restless underlayer creates something more interesting: a clean surface that's secretly unsettled. That mirrors the essay's self-aware irony better than pure atmosphere would have.

The point cloud went through three iterations: geometric angry spirits (too literal, too distracting), then nearly invisible texture (too subtle to matter), then the current breathing field. The right answer was somewhere between statement and whisper.

Craft is iteration. Trust the collaborator's instincts even when they contradict yours—especially then. The friction produces heat.
