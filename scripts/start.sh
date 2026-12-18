#!/usr/bin/env bash
# HAI Expo 실행: 프론트엔드를 빌드하고 백엔드 하나로 http://localhost:8100 에서 제공한다.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
PY="${EXPO_PYTHON:-}"
if [[ -z "$PY" ]]; then
  if [[ -x "$ROOT/../asdahuka/.venv-agent/bin/python" ]]; then PY="$ROOT/../asdahuka/.venv-agent/bin/python"
  else
    [[ -x .venv/bin/python ]] || { python3 -m venv .venv && .venv/bin/pip install -q -r backend/requirements.txt; }
    PY=".venv/bin/python"
  fi
fi
[[ -f .env ]] || { echo ".env 가 없습니다. .env.example 을 복사해 OPENAI_API_KEY 를 넣어 주세요."; exit 1; }
if [[ ! -d frontend/node_modules ]]; then (cd frontend && npm install --no-audit --no-fund); fi
(cd frontend && npm run build >/dev/null)
echo "HAI Expo → http://localhost:8100"
exec "$PY" -m uvicorn app:app --app-dir backend --host 127.0.0.1 --port "${EXPO_PORT:-8100}"
