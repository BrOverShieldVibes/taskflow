# Taskflow — self-hosted

A shared task dashboard with priority scoring, prerequisites, buckets, user assignment, and an integrated shopping list. This is the independent version of the original Taskflow project; it does not require ChatGPT, Cloudflare, an external Shoplist server, or a cloud database.

## Quick start (Docker recommended)

Requirements: Docker Engine or Docker Desktop with Docker Compose v2, and access to this GitHub repository. Clone it, or download its ZIP and extract it.

```sh
git clone https://github.com/BrOverShieldVibes/taskflow.git
cd taskflow
docker compose up -d --build
docker compose exec taskflow cat /data/setup-token
```

Open **http://localhost:8080**. If running on a separate server, use its LAN address instead of localhost. Paste the setup token, your name, email address and a password (at least 12 characters). The token is randomized per installation, is needed only once, and is removed after the owner account is created. Keep it private.

To invite someone, go to **People & access → Invite person**, enter their email and choose their permitted buckets and shopping access. Use the envelope icon next to the pending member to generate a single-use link that expires after seven days. Send the link privately; Taskflow does not send email automatically. The invite recipient sets their own password. Only the person holding that link can redeem it, so treat it like a password. Reissuing a link invalidates the old one. Removing a member revokes their sessions and login and unassigns their tasks.

### Use a different port

Copy `.env.example` to `.env` and set `TASKFLOW_PORT=8090` (or another free port). Run `docker compose up -d` again and visit the corresponding port.

### Updates

```sh
docker compose stop
git pull
docker compose up -d --build
```

Back up your data before updating. The named volume keeps your database when the container is rebuilt. Do **not** run `docker compose down -v` unless you intend to erase the installation's data.

### Backups and restore

Stop the application before copying its SQLite database so all WAL state is consistent. The following commands run from the project directory on a Linux/macOS shell (Windows PowerShell users can use WSL or Docker Desktop's terminal):

```sh
docker compose stop taskflow
docker compose run --rm --no-deps --user root -v "${PWD}:/backup" --entrypoint tar taskflow -czf /backup/taskflow-backup.tar.gz -C /data .
docker compose start taskflow
```

To restore, stop the application, keep a copy of the existing volume, and extract the trusted archive into a clean data volume. For an existing volume, this command deliberately overwrites the files represented in the backup:

```sh
docker compose stop taskflow
docker compose run --rm --no-deps --user root -v "${PWD}:/backup:ro" --entrypoint sh taskflow -c 'rm -f /data/taskflow.sqlite /data/taskflow.sqlite-wal /data/taskflow.sqlite-shm /data/setup-token && tar -xzf /backup/taskflow-backup.tar.gz -C /data && chown -R node:node /data'
docker compose start taskflow
```

Protect backups: they contain task data, email addresses, password hashes, and session metadata. Never commit backups, `.env`, or the data directory to Git.

## Running without Docker

Install Node.js 24 or later, then:

```sh
npm ci
npm run build
npm start
```

The default data folder is `./data`; change it with the `DATA_DIR` environment variable. Retrieve the token from `data/setup-token`, and open http://localhost:8080. To change the listening port, set `PORT`. Delete neither the data directory nor its database on update. To run the integration tests, use `npm test`.

## Features

- Ready tasks shown by default, alongside Open, Blocked, Completed and All filters.
- Adjustable priority, importance, duration and due-date weights; automatic task score and sorting.
- Task prerequisites with circular dependency prevention.
- Separate buckets, granular bucket permissions, member assignment and shared shopping access.
- Local password accounts; owner-controlled invitation links.
- Shopping list grouped by shop, optional product URL and past-purchase suggestions.
- Bought only marks an item awaiting arrival. Arrived and Bought and Arrived remove it from the active list and unlock dependent tasks when all their other prerequisites are complete.
- Undo a purchase or arrival where doing so would not invalidate started or completed dependent tasks.
- Responsive browser interface with no runtime dependency on external services.

## Configuration and security

| Environment variable | Default | Purpose |
| --- | --- | --- |
| DATA_DIR | `data` (Docker: `/data`) | Persistent SQLite data and first-run token |
| PORT | `8080` | Server listen port |
| PUBLIC_ORIGIN | Automatic from request host | Exact public origin, e.g. `https://tasks.example.com` |
| COOKIE_SECURE | `false` | Set `true` when accessing through HTTPS |
| TASKFLOW_SETUP_TOKEN | Random | Optional operator-supplied token, at least 24 characters, for first boot only |

The server is intended for a trusted LAN by default. HTTP does not encrypt passwords or sessions. For internet access, put Taskflow behind an HTTPS reverse proxy (Caddy, nginx, Traefik, etc.), preserve the original Host header, set `PUBLIC_ORIGIN` to the HTTPS URL and `COOKIE_SECURE=true`, and restrict direct access to the HTTP container port. For example, change the Compose port mapping to `127.0.0.1:8080:8080` if the HTTPS proxy runs directly on the same host. Alternatively, use a trusted VPN. Do not expose the default HTTP port to the public internet. Secure session cookies require HTTPS.

Passwords use salted scrypt hashes. Session tokens and invitation tokens are randomly generated and hashed before being stored; sessions expire after seven days. Mutations require an exact same-origin request. Authentication is rate-limited per observed connection IP (a proxy may share that limit across clients). The owner is the only person who can manage permissions or generate invitation links; authorization is enforced on the server.

## Architecture

The original React dashboard and its CSS are retained. The build uses esbuild to make a browser bundle and a Node.js HTTP server; the runtime needs only Node.js and its built-in SQLite module, with no separate database container. The Docker image builds the assets and runs as a non-root user. A single application instance owns the SQLite database; do not mount it across multiple replicas or onto a network filesystem.

Each installation is a fresh workspace. No hosted Taskflow or Shoplist records, user identities, private settings or service credentials are included. The existing hosted website is not modified. There is no automatic data migration, Google login, email delivery, password reset UI or published Docker image in this version. An owner can remove and re-invite a member who loses their password; owner password recovery requires an administrator-assisted database recovery, so safeguard the owner credentials and backup.

## Development

```sh
npm ci
npm test
```

The integration test launches a temporary instance, exercises initial setup, session login, invitation redemption, bucket access, revision conflicts, shopping arrival, task prerequisites and database persistence across restarts, then deletes the test data. The frontend build bundles the original dashboard with the new standalone login screen.

Taskflow is licensed under the MIT License (see LICENSE). The repository owner controls its GitHub visibility.
