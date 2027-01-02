<img src="docs/logo.svg" width="64" height="64" alt="Mask logo">

# Mask

Self-hosted email aliases on a single Cloudflare Worker. Create addresses like `airbnb@example.com`, forward them to a real inbox, and turn them off when a site starts leaking mail.

Mask is a small, open-source alternative to SimpleLogin or Proton Hide-My-Email. It runs on the Cloudflare free tier: one Worker, D1, Email Routing, and Cloudflare Access.

![Mask dashboard](docs/screenshot.png)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/patrick-benito/mask)

## How it works

Cloudflare Email Routing keeps one catch-all rule: **Send to Worker `mask`**. Specific routing rules such as `me@` or `hello@` stay in front of the catch-all and never reach Mask.

When mail arrives, the Worker looks up the recipient in D1:

- **Active alias** → `message.forward(destination)` for each destination on that alias
- **Disabled, deleted, or unknown** → reject with `Address not found`, or silently drop, depending on install config
- **Wildcard mode** (off by default) → unknown addresses auto-create an alias on first mail

The Worker never edits Cloudflare config at runtime. Core features do not need a Cloudflare API token.

## Features

- Dashboard: create an alias, click the address to copy it, enable/disable, delete with confirm, search and filter
- Destination dropdown from the `DESTINATIONS` list, with `DEFAULT_DESTINATION` preselected
- Optional live destination management when `CF_API_TOKEN` and `CF_ACCOUNT_ID` are set
- JSON API behind the same Access login
- Daily cron that expires aliases and deletes logs older than the retention window

## Deploy

Keep real database IDs, emails, hostnames, and Access values in your local `wrangler.jsonc`. The committed file uses placeholders only.

```sh
git clone https://github.com/patrick-benito/mask.git
cd mask
npm install
npx wrangler d1 create mask
```

Put the printed `database_id` in `wrangler.jsonc`. Set `ALIAS_DOMAIN`, `DESTINATIONS`, `DEFAULT_DESTINATION`, `CF_ACCESS_TEAM_DOMAIN`, and `CF_ACCESS_AUD`. Then:

```sh
npm run build
npm run deploy
```

Attach a custom domain, point Email Routing catch-all at Worker `mask`, and protect the dashboard hostname with Cloudflare Access. Keep any specific mail rules you already use.

Redeploy later with `npm run build` and `npx wrangler deploy`.

## Configuration

Optional:

- `WILDCARD_MODE=true` creates an alias when unknown mail arrives
- `UNKNOWN_ADDRESS_ACTION=drop` silently discards blocked mail
- `ADMIN_EMAILS` limits the dashboard to those Access emails
- `CF_API_TOKEN` and `CF_ACCOUNT_ID` list verified destinations from Cloudflare; otherwise destinations come from `DESTINATIONS`

## API

Mask has a JSON API at `/api/*`, behind the same Cloudflare Access login as the dashboard.

## Privacy

Inbound mail only passes through the Worker in memory. Mask reads envelope addresses and headers needed for the activity log (`From`, `Subject`). It does not parse or store message bodies.

## Limitations

- Aliases are inbound only. Mask cannot send or reply as the alias.
- Destinations must already be verified in the Cloudflare account. `message.forward()` fails otherwise.
- Specific Email Routing rules keep priority over the catch-all Worker.
- Free-tier Workers, D1, Email Routing, and Access limits apply.

## Development

```sh
npm install
npm run build
npm run typecheck
npm run lint
npm test
```

## License

MIT
