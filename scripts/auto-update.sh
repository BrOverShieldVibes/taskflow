#!/usr/bin/env bash
# Run as the same account / Docker context used to deploy this project.
set -Eeuo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
state="$PWD/.taskflow-updates"
mkdir -p -- "$state/backups"
exec 9>"$state/update.lock"
flock -n 9 || { echo 'Another Taskflow update is running.'; exit 0; }
compose=(docker compose -f compose.image.yaml)
log(){ printf '[%s] %s\n' "$(date -Is)" "$*"; }
# Do not create a second workspace or start an intentionally stopped instance.
cid=$("${compose[@]}" ps -q taskflow)
if [[ -z "$cid" ]]; then log 'Taskflow is not running; nothing to update.'; exit 0; fi
if [[ $(docker inspect --format '{{.State.Running}}' "$cid") != true ]]; then
 log 'Taskflow is stopped; nothing to update.'; exit 0
fi
help=$(docker compose up --help)
if [[ $help != *--wait-timeout* ]]; then
 log 'Docker Compose v2 with --wait-timeout is required.'; exit 1
fi
image=$("${compose[@]}" config --images)
if [[ ! "$image" =~ ^ghcr\.io/brovershieldvibes/taskflow:[a-zA-Z0-9_.-]+$ ]]; then
 log 'Auto-updates require the Taskflow Registry image (a tag, not a digest).'; exit 1
fi
# The container must actually have the expected persistent data mount.
mount=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Type}}{{end}}{{end}}' "$cid")
if [[ "$mount" != volume ]]; then log 'Expected a named /data volume. Refusing automatic replacement.'; exit 1; fi
old=$(docker inspect --format '{{.Image}}' "$cid")
project=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$cid")
if [[ ! "$project" =~ ^[a-z0-9][a-z0-9_-]*$ ]]; then log 'Cannot identify Compose project.'; exit 1; fi
rollback="taskflow-local-rollback:$project"
log "Checking $image for updates."
# Pull while the old service continues running. Failure leaves it untouched.
"${compose[@]}" pull taskflow
new=$(docker image inspect --format '{{.Id}}' "$image")
if [[ "$new" == "$old" ]]; then log 'Taskflow is already up to date.'; exit 0; fi
if [[ -f "$state/failed-image" && $(cat "$state/failed-image") == "$new" ]]; then
 log 'This image failed previously. Waiting for a new image (see README to retry).'; exit 0
fi
# Keep old image available even when latest is moved. Never prune old data.
docker image tag "$old" "$rollback"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
archive="$state/backups/$stamp-$$.tar.gz"
temp="$archive.partial"
displaced=0
rollback_on_error(){
 local rc=$?
 trap - EXIT
 if (( displaced )); then
  log 'Update did not finish. Attempting to restore the previous image.'
  printf '%s\n' "$new" > "$state/failed-image"
  if ! TASKFLOW_IMAGE="$rollback" "${compose[@]}" up -d --no-build --pull never --no-deps --wait --wait-timeout 120 taskflow; then
   log "Rollback failed. Review container logs; backup, if completed: $archive"
  else
   log 'Previous image restored. Data volume was not deleted or overwritten.'
  fi
 fi
 rm -f -- "$temp"
 exit "$rc"
}
trap rollback_on_error EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
log 'Stopping Taskflow briefly for a consistent backup.'
displaced=1
"${compose[@]}" stop taskflow
# The existing container is stopped, so SQLite and its WAL are copied consistently.
# Backup writes only to the designated backup folder; the data volume is read-only.
docker run --rm --pull never --network none --read-only --user 0:0 \
 --volumes-from "$cid:ro" --mount "type=bind,source=$state/backups,target=/backup" \
 --entrypoint tar "$old" -czf "/backup/$(basename "$temp")" -C /data .
mv -- "$temp" "$archive"
log "Backup created: $archive"
# Use exactly the image we just pulled; a health-check failure triggers rollback.
"${compose[@]}" up -d --no-build --pull never --no-deps --wait --wait-timeout 120 taskflow
actual=$("${compose[@]}" ps -q taskflow)
[[ -n "$actual" ]] && [[ $(docker inspect --format '{{.Image}}' "$actual") == "$new" ]]
displaced=0
rm -f -- "$state/failed-image"
log 'Taskflow updated successfully.'
