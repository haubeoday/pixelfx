#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
REPO_DIR="$(pwd)"

find_node() {
  if command -v node >/dev/null 2>&1; then
    command -v node
    return 0
  fi
  for candidate in \
    "$HOME/.local/node/bin/node" \
    "/opt/homebrew/bin/node" \
    "/usr/local/bin/node" \
    "$HOME"/.nvm/versions/node/*/bin/node
  do
    if [ -x "$candidate" ]; then
      echo "$candidate"
      return 0
    fi
  done
  return 1
}

open_chrome() {
  local target_url="$1"
  if [ -d "/Applications/Google Chrome.app" ]; then
    open -a "Google Chrome" "$target_url" || open "$target_url"
  else
    open "$target_url"
  fi
}

echo "=========================================="
echo "   PixelFX Studio - Khoi dong cuc bo"
echo "=========================================="
echo "Thu muc: $REPO_DIR"

# Neu server da chay san o cong 8765 thi mo thang Google Chrome luon
if curl -fsS --max-time 1 "http://127.0.0.1:8765/api/effects" >/dev/null 2>&1; then
  URL="http://127.0.0.1:8765/studio/"
  echo "Server da san sang: $URL"
  open_chrome "$URL"
  exit 0
fi

SERVER_PID=""
TMP_LOG=""
cleanup() {
  if [ -n "$SERVER_PID" ] && kill -0 "$SERVER_PID" >/dev/null 2>&1; then
    kill "$SERVER_PID" >/dev/null 2>&1 || true
  fi
  if [ -n "$TMP_LOG" ] && [ -f "$TMP_LOG" ]; then
    rm -f "$TMP_LOG"
  fi
}
trap cleanup EXIT INT TERM

URL=""
if NODE_BIN="$(find_node)"; then
  TMP_LOG="$(mktemp)"
  "$NODE_BIN" "$REPO_DIR/studio/server.mjs" 8765 >"$TMP_LOG" 2>&1 &
  SERVER_PID=$!

  for _ in $(seq 1 50); do
    if ! kill -0 "$SERVER_PID" >/dev/null 2>&1; then
      echo "Loi: Server khong the khoi dong:"
      cat "$TMP_LOG"
      exit 1
    fi
    if grep -q "^READY " "$TMP_LOG" 2>/dev/null; then
      URL="$(grep "^READY " "$TMP_LOG" | head -n 1 | sed 's/^READY //')"
      break
    fi
    sleep 0.1
  done
elif command -v python3 >/dev/null 2>&1; then
  PORT="$(python3 -c 'import socket
for p in range(8765, 8900):
    with socket.socket() as s:
        if s.connect_ex(("127.0.0.1", p)) != 0:
            print(p); break')"
  python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1 &
  SERVER_PID=$!
  URL="http://127.0.0.1:${PORT}/studio/"
  sleep 0.4
else
  echo "Khong tim thay Node.js hoac Python3 tren may."
  read -r -p "Nhan Enter de dong..."
  exit 1
fi

if [ -z "$URL" ]; then
  echo "Khong lay duoc dia chi server."
  exit 1
fi

echo "Dang mo Google Chrome: $URL"
echo "Giu cua so Terminal nay mo trong luc su dung. Nhan Ctrl+C de tat server."
echo ""

open_chrome "$URL"

wait "$SERVER_PID"
