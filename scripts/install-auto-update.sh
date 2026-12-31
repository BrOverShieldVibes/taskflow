#!/usr/bin/env bash
# Installs a per-user systemd timer. Run as the account that can use Docker.
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
docker info >/dev/null
# Restrict generated unit paths to ordinary characters so systemd cannot reinterpret them.
if [[ "$root" =~ [[:cntrl:]%\\"\$] ]]; then
 echo 'Move Taskflow to a directory without %, $, quotes, backslashes or control characters.' >&2
 exit 1
fi
command -v flock >/dev/null || { echo 'Install util-linux (flock) first.'; exit 1; }
systemctl --user show-environment >/dev/null || {
 echo 'No user systemd manager. Use cron or the systemd instructions in README.' >&2; exit 1;
}
dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mkdir -p -- "$dir"
cat > "$dir/taskflow-auto-update.service" <<UNIT
[Unit]
Description=Update Taskflow from its Docker image registry

[Service]
Type=oneshot
WorkingDirectory="$root"
ExecStart=/bin/bash "$root/scripts/auto-update.sh"
TimeoutStartSec=30min
UNIT
cat > "$dir/taskflow-auto-update.timer" <<'UNIT'
[Unit]
Description=Check for Taskflow updates daily

[Timer]
OnCalendar=*-*-* 03:00:00
Persistent=true
RandomizedDelaySec=15min

[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now taskflow-auto-update.timer
echo 'Automatic update timer enabled (daily at 3 AM with up to 15 minutes of jitter).'
echo 'For updates while logged out, run: sudo loginctl enable-linger "$(whoami)"'
echo 'Test immediately: systemctl --user start taskflow-auto-update.service'
echo 'View logs: journalctl --user -u taskflow-auto-update.service -n 50'
