# Mask

Self-hosted email aliases on a single Cloudflare Worker. Create addresses like `airbnb.k3x9@example.com`, forward them to a real inbox, and turn them off when a site starts leaking mail.

Mask is a small, open-source alternative to SimpleLogin or Proton Hide-My-Email. It runs on the Cloudflare free tier: one Worker, D1, Email Routing, and Cloudflare Access.

![Mask dashboard placeholder](docs/screenshot.svg)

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
- JSON REST API, including notes, expiry, max forwards, stats, and activity logs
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

Local:

```sh
npm run build
npx wrangler d1 migrations apply DB --local
npx wrangler dev --var DEV_BYPASS_AUTH:true
```

## Configuration

| Name | Kind | Default | Purpose |
| --- | --- | --- | --- |
| `DESTINATIONS` | var | required | Comma-separated verified destination addresses shown in the dashboard |
| `DEFAULT_DESTINATION` | var | first destination | Preselected destination for new aliases and wildcard auto-create |
| `ALIAS_DOMAIN` | var | required | Domain appended to alias local parts in the UI and API |
| `UNKNOWN_ADDRESS_ACTION` | var | `reject` | `reject` calls `setReject("Address not found")`; `drop` silently discards |
| `REJECT_REASON` | var | `Address not found` | SMTP reject text for blocked mail |
| `WILDCARD_MODE` | var | `false` | When `true`, unknown addresses create an alias on first mail |
| `LOG_RETENTION_DAYS` | var | `30` | Activity log retention; cleaned by the daily cron |
| `CF_ACCESS_TEAM_DOMAIN` | var | required in production | Access team domain used to fetch JWKS and check the JWT issuer |
| `CF_ACCESS_AUD` | var | required in production | Access application AUD tag |
| `ADMIN_EMAILS` | var | empty | Optional comma-separated allowlist checked against the JWT email |
| `DEV_BYPASS_AUTH` | var | `false` | Local-only auth bypass. Leave `false` in production |
| `CF_API_TOKEN` | secret | unset | **Optional.** Email Routing Addresses read/edit token for live destination lists |
| `CF_ACCOUNT_ID` | var | unset | **Optional.** Account ID used with `CF_API_TOKEN` |
| `DB` | D1 binding | required | Aliases and activity logs |
| `ASSETS` | assets binding | required | Static dashboard |

`CF_API_TOKEN` is optional. Without it, destinations come only from `DESTINATIONS`. With it, Mask lists verified destinations from Cloudflare and can request a new destination; Cloudflare still sends the verification email.

## API

All `/api/*` routes require the same Access authentication as the dashboard.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/me` | Signed-in identity and install flags |
| `GET` | `/api/config` | Domain, destinations, wildcard and retention settings |
| `GET` | `/api/stats` | Alias counts plus 30-day forwards and blocks |
| `GET` | `/api/aliases?q=&status=` | List aliases |
| `POST` | `/api/aliases` | Create an alias |
| `POST` | `/api/aliases/generate` | Generate a local part such as `airbnb.k3x9` |
| `GET` | `/api/aliases/:id` | Fetch one alias |
| `PATCH` | `/api/aliases/:id` | Update note, destinations, enabled, expiry, max forwards |
| `DELETE` | `/api/aliases/:id` | Soft-delete an alias |
| `GET` | `/api/aliases/:id/logs` | Activity log for one alias |
| `GET` | `/api/destinations` | Destinations available to this install |
| `POST` | `/api/destinations` | Add a destination when the optional Cloudflare token is set |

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
