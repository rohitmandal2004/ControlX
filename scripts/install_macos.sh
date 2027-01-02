#!/usr/bin/env bash
set -euo pipefail

INSTALL_DIR="$HOME/.click-it"
REPO_URL="https://github.com/rohitmandal2004/ControlX.git"

echo ""
echo "  ============================================"
echo "    Installing Click-It Host Agent for macOS"
echo "  ============================================"
echo ""

if ! command -v python3 >/dev/null 2>&1; then
  echo "Python 3 is required. Install it from https://www.python.org/downloads/macos/ or via 'brew install python'."
  exit 1
fi

if [ -d "$INSTALL_DIR/.git" ]; then
  echo "==> Updating existing Click-It installation..."
  git -C "$INSTALL_DIR" pull --ff-only
else
  echo "==> Downloading Click-It..."
  rm -rf "$INSTALL_DIR"
  git clone --depth 1 "$REPO_URL" "$INSTALL_DIR"
fi

echo "==> Setting up Python environment & macOS Quartz input bindings..."
cd "$INSTALL_DIR/apps/agent"
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip >/dev/null
pip install -r requirements.txt

# Build mobile web bundle if Node.js is available so iPhone/iPad Safari PWA works immediately
if command -v npm >/dev/null 2>&1; then
  echo "==> Building mobile web app for iPhone / iPad & Android..."
  cd "$INSTALL_DIR/apps/mobile"
  npm ci --silent
  npm run build
  rm -rf "$INSTALL_DIR/apps/agent/mobile_dist"
  cp -R "$INSTALL_DIR/apps/mobile/dist" "$INSTALL_DIR/apps/agent/mobile_dist"
fi

echo ""
echo "Click-It is ready on your Mac!"
echo "IMPORTANT (first time only): Grant Accessibility permission to Terminal/Python in:"
echo "  System Settings -> Privacy & Security -> Accessibility"
echo "  (and Screen Recording for Live Screen View)"
echo ""
echo "==> Launching Click-It QR Pairing Hub..."
cd "$INSTALL_DIR/apps/agent"
exec "$INSTALL_DIR/apps/agent/.venv/bin/python" -m app.main --open-pair
