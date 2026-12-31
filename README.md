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

### Updates (prebuilt images and automatic updates)

GitHub Actions tests the application and updater, smoke-tests the Docker image, and publishes an AMD64/ARM64 image to **`ghcr.io/brovershieldvibes/taskflow:latest`** after successful pushes to `main`. Each build also gets a `sha-<commit>` tag; pushing a semantic-version Git tag such as `v0.2.0` publishes a corresponding image tag without changing `latest`. Do not enable unattended updates until the first image has been published successfully.

Check the [Actions workflow](https://github.com/BrOverShieldVibes/taskflow/actions/workflows/docker.yml) and [Taskflow container package](https://github.com/BrOverShieldVibes/taskflow/pkgs/container/taskflow). GitHub initially makes a newly published GHCR package private, even when its repository is public. The package owner must make it public for unauthenticated downloads, or authenticate the server with a GitHub token limited to `read:packages` via `docker login ghcr.io`.

#### Switch an existing running installation to prebuilt images

Run these commands in the **same checkout directory and Docker context** where you originally ran Docker Compose. If you originally used a custom Compose project name, set `COMPOSE_PROJECT_NAME` to exactly that name in your existing `.env` first. Run Docker commands as the same account you used for installation (with `sudo` if necessary).

```sh
git pull --ff-only
bash scripts/auto-update.sh
```

The updater discovers the running Taskflow container and existing named volume using the unchanged Compose project and service names. It pulls the prebuilt image before stopping anything, backs up the existing volume, and switches to the registry image. If Taskflow is stopped, start it using the original `docker compose up -d` before migrating. If your Docker commands require sudo, use `sudo bash scripts/auto-update.sh` instead.

The original local-build `compose.yaml` is unchanged. From now on, use `compose.image.yaml` for manual operations, or simply use the updater script.

#### Fresh installation using prebuilt images

Once the registry image is available, download or clone this repository (the scripts and Compose file are needed). No local application build is necessary:

```sh
docker compose -f compose.image.yaml up -d --wait
docker compose -f compose.image.yaml exec taskflow cat /data/setup-token
```

#### Enable daily automatic updates (Linux with systemd)

For an account that can run Docker without sudo:

```sh
bash scripts/install-auto-update.sh
sudo loginctl enable-linger "$(whoami)"
```

This installs a **user-level** timer, scheduled daily at 3 AM local time with up to 15 minutes of jitter. Linger allows the user timer to run even when logged out. Only enable the timer from a trusted checkout managed by the Docker operator. The Docker socket is not mounted into an updater container.

Check or run the timer immediately:

```sh
systemctl --user list-timers taskflow-auto-update.timer
systemctl --user start taskflow-auto-update.service
journalctl --user -u taskflow-auto-update.service -n 50
```

To disable automatic updates:

```sh
systemctl --user disable --now taskflow-auto-update.timer
```

If Docker requires sudo, install the system-level timer instead:

```sh
sudo bash scripts/install-auto-update.sh
sudo systemctl start taskflow-auto-update.service
sudo systemctl list-timers taskflow-auto-update.timer
sudo journalctl -u taskflow-auto-update.service -n 50
```

The system timer runs without a logged-in user; no lingering is needed. To disable it, use `sudo systemctl disable --now taskflow-auto-update.timer`. Do not install both a system and user timer.

For a server lacking systemd, use cron instead. Run the same updater manually first as the account that will run it, then use `crontab -e` (or `sudo crontab -e` if Docker requires root) and add the following line, substituting your absolute Taskflow path:

```cron
0 3 * * * /bin/bash /absolute/path/to/taskflow/scripts/auto-update.sh >> /absolute/path/to/taskflow/.taskflow-updates/cron.log 2>&1
```

Keep only one schedule. The script uses a file lock to avoid concurrent scheduled updates, but do not run manual Compose operations while an update is in progress.

#### What happens during an update?

1. Check the registry and pull the new image while the existing container is still running.
2. If the image has not changed, or Taskflow is deliberately stopped, do nothing.
3. Tag the current image as a local rollback image, stop the running container, and make a consistent compressed backup of the persistent `/data` volume under `.taskflow-updates/backups/`.
4. Recreate only the Taskflow container, preserving the existing named volume and Compose settings.
5. Wait for the new container's health check. If the update or backup fails, attempt to restart the previous image, and skip retrying that failed image until a different image is published.

The updater never deletes volumes or restores over current data automatically. A health check verifies server startup, not every feature. Backups include private workspace data and should be protected; they accumulate locally, so periodically archive them to another disk or remove backups you no longer need. Keep at least one tested, off-server copy. Future schema changes must support rollback or be documented separately; restoring data from backup is a manual recovery decision.

To manually retry a failed image after resolving the issue:

```sh
rm -f .taskflow-updates/failed-image
bash scripts/auto-update.sh
```

For manual rollback, first disable the timer, then use the existing local rollback tag. For a default Compose project named `taskflow`:

```sh
TASKFLOW_IMAGE=taskflow-local-rollback:taskflow docker compose -f compose.image.yaml up -d --no-build --pull never --wait
```

Use your actual Compose project name in the rollback tag if different. You can also pin a published `sha-<commit>` image using `TASKFLOW_IMAGE` in `.env`. Do not remove the local rollback image or prune stopped containers/images while an update is running.

#### Continue building locally (optional)

```sh
docker compose stop
git pull --ff-only
docker compose up -d --build
```

Use either registry deployment or local-build deployment, not both at once. Back up your data before updating. The named volume keeps your database when the container is rebuilt. Do **not** run `docker compose down -v` unless you intend to erase the installation's data.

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
- Separate buckets, granular bucket permissions, member assignment and shared shopping access. Workspace owners can create a new bucket directly from the task form; it is saved together with the task.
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

Each installation is a fresh workspace. No hosted Taskflow or Shoplist records, user identities, private settings or service credentials are included. The existing hosted website is not modified. There is no automatic migration from the hosted website, Google login, email delivery or password reset UI. An owner can remove and re-invite a member who loses their password; owner password recovery requires an administrator-assisted database recovery, so safeguard the owner credentials and backup.

## Development

```sh
npm ci
npm test
```

The integration test launches a temporary instance, exercises initial setup, session login, invitation redemption, bucket access, revision conflicts, shopping arrival, task prerequisites and database persistence across restarts, then deletes the test data. The frontend build bundles the original dashboard with the standalone login screen. Run `bash test/auto-update.test.sh` to test the updater's control flow using a simulated Docker CLI. The publishing workflow additionally tests the real Docker image on GitHub Actions before publishing.

Taskflow is licensed under the MIT License (see LICENSE). The repository owner controls its GitHub visibility.
