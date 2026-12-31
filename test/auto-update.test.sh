#!/usr/bin/env bash
# Exercise updater control flow with a fake Docker CLI, without Docker access.
set -euo pipefail
root=$(cd -- "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
mkdir -p "$tmp/project/scripts" "$tmp/bin"
cp "$root/scripts/auto-update.sh" "$tmp/project/scripts/"
cp "$root/compose.image.yaml" "$tmp/project/"
export MOCK_STATE="$tmp/mock" MOCK_COMMANDS="$tmp/commands"
cat > "$tmp/bin/docker" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
echo "$*" >> "$MOCK_COMMANDS"
case "$1" in
 compose)
  if [[ "$2" == up && "$3" == --help ]]; then echo '--wait-timeout'; exit; fi
  shift 3
  case "$1" in
   ps) [[ $SCENARIO != stopped ]] && echo cid || true;;
   config) echo "ghcr.io/brovershieldvibes/taskflow:latest";;
   pull) [[ $SCENARIO != pullfail ]];;
   stop) touch "$MOCK_STATE/stopped";;
   up)
    if [[ ${TASKFLOW_IMAGE:-} == taskflow-local-rollback:* ]]; then
      echo old > "$MOCK_STATE/current"; touch "$MOCK_STATE/rollback"; rm -f "$MOCK_STATE/stopped"
    elif [[ $SCENARIO == healthfail ]]; then
      exit 1
    else
      echo new > "$MOCK_STATE/current"; rm -f "$MOCK_STATE/stopped"
    fi
    ;;
   *) exit 99;;
  esac;;
 inspect)
  case "$3" in
   *State.Running*) echo true;;
   *Mounts*) echo volume;;
   *compose.project*) echo testproject;;
   *Image*) cat "$MOCK_STATE/current";;
   *) exit 99;;
  esac;;
 image)
  case "$2" in
   inspect) if [[ $SCENARIO == same ]]; then echo old; else echo new; fi;;
   tag) touch "$MOCK_STATE/tag";;
   *) exit 99;;
  esac;;
 run)
  [[ $SCENARIO != backupfail ]] || exit 1
  # Last arguments are -czf /backup/<file> -C /data .
  for arg in "$@"; do [[ $arg == /backup/*.partial ]] && archive="$arg"; done
  printf 'backup\n' > "$PWD/.taskflow-updates/backups/${archive##*/}"
  ;;
 *) exit 99;;
esac
MOCK
chmod +x "$tmp/bin/docker"
export PATH="$tmp/bin:$PATH"
reset(){
 rm -rf "$MOCK_STATE" "$tmp/project/.taskflow-updates"
 mkdir -p "$MOCK_STATE"; echo old > "$MOCK_STATE/current"; : > "$MOCK_COMMANDS"
}
run(){ SCENARIO=$1 bash "$tmp/project/scripts/auto-update.sh"; }
reset; run stopped; if grep -q ' pull ' "$MOCK_COMMANDS"; then exit 1; fi
reset; run same; if grep -q ' stop ' "$MOCK_COMMANDS"; then exit 1; fi; test "$(cat "$MOCK_STATE/current")" = old
reset; if run pullfail; then exit 1; fi; if grep -q ' stop ' "$MOCK_COMMANDS"; then exit 1; fi; test "$(cat "$MOCK_STATE/current")" = old
reset; run update; test "$(cat "$MOCK_STATE/current")" = new
test -f "$MOCK_STATE/tag"; test -z "$(find "$tmp/project/.taskflow-updates/backups" -name '*.partial')"
test "$(find "$tmp/project/.taskflow-updates/backups" -name '*.tar.gz' | wc -l)" -eq 1
reset; if run backupfail; then exit 1; fi; test -f "$MOCK_STATE/rollback"; test "$(cat "$MOCK_STATE/current")" = old
reset; if run healthfail; then exit 1; fi; test -f "$MOCK_STATE/rollback"; test "$(cat "$MOCK_STATE/current")" = old
test "$(cat "$tmp/project/.taskflow-updates/failed-image")" = new
rm "$MOCK_STATE/rollback"; run healthfail; test ! -f "$MOCK_STATE/rollback"
echo 'Auto-update tests passed: stopped, unchanged, failed pull, upgrade, failed backup, unhealthy image, rollback and blocked retry.'
