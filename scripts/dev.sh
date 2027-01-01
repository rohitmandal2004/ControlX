#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "Starting ControlX Agent on http://0.0.0.0:8765 ..."
(cd "$ROOT_DIR/apps/agent" && .venv/bin/python -m app.main) &
AGENT_PID=$!

trap "kill $AGENT_PID 2>/dev/null || true" EXIT

echo "Starting ControlX Mobile PWA dev server on http://0.0.0.0:5173 ..."
cd "$ROOT_DIR/apps/mobile"
npm run dev
