# Worm News

A static site at [wormnews.net](https://wormnews.net) built with Lit Web Components and hosted on AWS.

## Quick Start

```bash
# Development
cd frontend
pnpm install
pnpm dev

# Deploy
./deploy.sh
```

## Infrastructure

Managed with Terraform. Uses S3 + CloudFront with proper security headers.

```bash
cd terraform
terraform init
terraform plan
terraform apply
```

## Stack

- **Frontend**: Lit 3.x, Vite 5.x, TypeScript
- **Hosting**: AWS S3 + CloudFront
- **DNS**: Route53
- **SSL**: ACM (auto-renewed)

See [CLAUDE.md](./CLAUDE.md) for detailed documentation.
