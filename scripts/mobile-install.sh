#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

# CutiAIBrowser — Termux installer
# Usage: bash scripts/mobile-install.sh [/path/to/cutiaibrowser]

if [ -z "${TERMUX_VERSION:-}" ] && [ ! -d "/data/data/com.termux/files/usr" ]; then
  echo "This script is for Termux on Android." >&2
  exit 1
fi

PROJECT_DIR="${1:-$(cd "$(dirname "$0")/.." && pwd)}"
PREFIX="${PREFIX:-/data/data/com.termux/files/usr}"
DATA_DIR="${CUTI_DATA_DIR:-$HOME/.cuti/data}"
DEFAULT_WORKSPACE="/storage/emulated/0/CutiAI/workspaces"
WORKSPACE_ROOT="${CUTI_WORKSPACE_ROOT:-$DEFAULT_WORKSPACE}"

echo "==> Installing Termux packages"
pkg update -y
pkg install -y nodejs-lts git python termux-api termux-services

if [ ! -d "$(dirname "$DEFAULT_WORKSPACE")" ]; then
  echo "==> Requesting shared-storage access (accept the Android prompt)"
  termux-setup-storage || true
fi

if ! mkdir -p "$WORKSPACE_ROOT" 2>/dev/null; then
  echo "==> Shared storage is not writable, falling back to $HOME/CutiAI/workspaces"
  WORKSPACE_ROOT="$HOME/CutiAI/workspaces"
fi
mkdir -p "$DATA_DIR" "$WORKSPACE_ROOT" "$DATA_DIR/logs"

cat > "$PROJECT_DIR/.env.mobile" <<EOF
CUTI_DATA_DIR=$DATA_DIR
CUTI_WORKSPACE_ROOT=$WORKSPACE_ROOT
CUTI_NO_OPEN=1
PORT=3210
NODE_OPTIONS=--max-old-space-size=384
EOF
chmod 600 "$PROJECT_DIR/.env.mobile"

echo "==> Installing runit service"
SERVICE_DIR="$PREFIX/var/service/cuti"
mkdir -p "$SERVICE_DIR"
cat > "$SERVICE_DIR/run" <<EOF
#!/data/data/com.termux/files/usr/bin/sh
exec 2>&1
cd "$PROJECT_DIR" || exit 1
. "$PROJECT_DIR/.env.mobile"
export CUTI_DATA_DIR CUTI_WORKSPACE_ROOT CUTI_NO_OPEN PORT NODE_OPTIONS
exec node "$PROJECT_DIR/mobile/main.js"
EOF
chmod +x "$SERVICE_DIR/run"

if command -v sv-enable >/dev/null 2>&1; then
  sv-enable cuti || true
  sv up cuti || true
else
  echo "==> runit not available; starting with nohup"
  cd "$PROJECT_DIR"
  set -a
  . "$PROJECT_DIR/.env.mobile"
  set +a
  nohup node "$PROJECT_DIR/mobile/main.js" >> "$DATA_DIR/logs/mobile.out" 2>&1 &
fi

echo "==> Keeping Termux alive"
termux-wake-lock || true

BOOT_DIR="$HOME/.termux/boot"
mkdir -p "$BOOT_DIR"
cat > "$BOOT_DIR/start-cuti.sh" <<'EOF'
#!/data/data/com.termux/files/usr/bin/sh
termux-wake-lock
sv up cuti 2>/dev/null || true
EOF
chmod +x "$BOOT_DIR/start-cuti.sh"

sleep 2
TOKEN_FILE="$DATA_DIR/.auth-token"
if [ -f "$TOKEN_FILE" ]; then
  TOKEN="$(cat "$TOKEN_FILE")"
  echo
  echo "Cuti is running:"
  echo "  http://127.0.0.1:3210/?token=$TOKEN"
  echo
  echo "Open that URL in Chrome, then use 'Add to Home screen'."
else
  echo "Cuti was started, but the token file is not ready yet. Check $DATA_DIR/logs/mobile.log"
fi

echo "Data:      $DATA_DIR"
echo "Workspace: $WORKSPACE_ROOT"
echo
echo "Battery: allow Termux to run without optimization, otherwise Android may stop it."
echo "Boot:    install Termux:Boot from F-Droid to start automatically after reboot."
