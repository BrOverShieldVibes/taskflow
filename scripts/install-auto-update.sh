#!/usr/bin/env bash
# Installs a user-level timer, or a system-level timer when run with sudo.
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
# Restrict unit paths to ordinary characters, including spaces.
safe_path='^[-a-zA-Z0-9_./ ]+$'
if [[ ! "$root" =~ $safe_path ]]; then
 echo 'Move Taskflow to a directory containing only letters, numbers, spaces, underscores, dots, slashes and hyphens.' >&2
 exit 1
fi
system_mode=false
if (( EUID == 0 )); then system_mode=true; fi
if $system_mode; then
 ctl=(systemctl)
 dir=/etc/systemd/system
else
 ctl=(systemctl --user)
 dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
fi
service(){
 cat <<UNIT
[Unit]
Description=Update Taskflow from its Docker image registry
UNIT
 if $system_mode; then
  printf '%s\n' 'After=docker.service'
 fi
 cat <<UNIT

[Service]
Type=oneshot
ExecStart=/bin/bash "$root/scripts/auto-update.sh"
TimeoutStartSec=30min
UNIT
}
timer(){
 cat <<'UNIT'
[Unit]
Description=Check for Taskflow updates daily

[Timer]
OnCalendar=*-*-* 03:00:00
Persistent=true
RandomizedDelaySec=15min

[Install]
WantedBy=timers.target
UNIT
}
if [[ ${1:-} == --dry-run ]]; then
 printf 'Destination: %s\n' "$dir"
 service
 timer
 exit
elif (( $# )); then
 echo "Usage: $0 [--dry-run]" >&2; exit 1
fi
docker info >/dev/null
command -v flock >/dev/null || { echo 'Install util-linux (flock) first.' >&2; exit 1; }
if ! "${ctl[@]}" show-environment >/dev/null; then
 echo 'No accessible systemd manager. Use cron as documented in README.' >&2
 exit 1
fi
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
service > "$stage/taskflow-auto-update.service"
timer > "$stage/taskflow-auto-update.timer"
if command -v systemd-analyze >/dev/null; then
 systemd-analyze verify "$stage/taskflow-auto-update.service" "$stage/taskflow-auto-update.timer"
fi
mkdir -p -- "$dir"
install -m 0644 "$stage/taskflow-auto-update.service" "$dir/taskflow-auto-update.service"
install -m 0644 "$stage/taskflow-auto-update.timer" "$dir/taskflow-auto-update.timer"
"${ctl[@]}" daemon-reload
"${ctl[@]}" enable --now taskflow-auto-update.timer
echo 'Automatic update timer enabled (daily at 3 AM with up to 15 minutes of jitter).'
if $system_mode; then
 echo 'The system timer runs even when nobody is logged in.'
 echo 'Test immediately: sudo systemctl start taskflow-auto-update.service'
 echo 'View logs: sudo journalctl -u taskflow-auto-update.service -n 50'
else
 echo 'For updates while logged out, run: sudo loginctl enable-linger "$(whoami)"'
 echo 'Test immediately: systemctl --user start taskflow-auto-update.service'
 echo 'View logs: journalctl --user -u taskflow-auto-update.service -n 50'
fi
