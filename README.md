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

- Dashboard: create a custom or generated alias, copy it, add a note, enable/disable, delete with confirm, search and filter
- Per-alias destinations from the `DESTINATIONS` list, with `DEFAULT_DESTINATION` preselected
- Optional live destination management when `CF_API_TOKEN` and `CF_ACCOUNT_ID` are set
- Optional expiry date and max-forward count; the alias auto-disables when either limit is hit
- Per-alias activity log: timestamp, sender, subject, action. Message bodies are never stored
- Dashboard stats for forwards and blocks over the last 30 days
- JSON REST API for everything the UI does
- Daily cron that expires aliases and deletes logs older than the retention window

## Deploy

### 1. Create the Worker and database

```sh
git clone https://github.com/patrick-benito/mask.git
cd mask
npm install
npx wrangler d1 create mask
```

Copy the printed `database_id` into `wrangler.jsonc`. Then apply migrations and deploy:

```sh
npx wrangler d1 migrations apply mask --remote
npx wrangler deploy
```

Or use the Deploy to Cloudflare button, then run the remote migration command once.

### 2. Point a hostname at the Worker

Add a custom domain such as `alias.example.com` to the Worker. The dashboard and API live on that hostname.

### 3. Configure Email Routing

1. Enable Email Routing on the domain that will receive aliases, for example `example.com`.
2. Verify at least one destination address. Cloudflare only forwards to addresses already verified on the account.
3. Keep any specific rules you already use (`me@`, `hello@`, …).
4. Set the catch-all rule to **Send to Worker** → `mask`.

Set `ALIAS_DOMAIN` to the domain that receives aliases, and `DESTINATIONS` / `DEFAULT_DESTINATION` to the verified inbox addresses.

### 4. Protect the dashboard with Cloudflare Access

Create an Access application for the dashboard hostname (`alias.example.com`). Then set:

- `CF_ACCESS_TEAM_DOMAIN` = `https://<your-team-name>.cloudflareaccess.com`
- `CF_ACCESS_AUD` = the application's AUD tag

Mask validates the `Cf-Access-Jwt-Assertion` JWT against the team JWKS on every dashboard and `/api/*` request. Optional `ADMIN_EMAILS` further restricts which Access identities can sign in.

Local `wrangler dev` bypasses auth only when `DEV_BYPASS_AUTH=true`.

### 5. Local development

```sh
cp .dev.vars.example .dev.vars
npx wrangler d1 migrations apply mask --local
```

Set `DEV_BYPASS_AUTH=true` in `.dev.vars` or `wrangler.jsonc` for local work, then:

```sh
npm run build
npx wrangler dev
```

Send a test message to the local email endpoint described in [Cloudflare's Email Routing docs](https://developers.cloudflare.com/email-service/observability/local-development/routing/).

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
