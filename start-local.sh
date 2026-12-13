#!/usr/bin/env bash
# Install the local workspace and serve both the API and the compiled dashboard.
set -euo pipefail
cd "$(dirname "$0")"
python3 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements.txt
(
  cd frontend
  npm ci
  VITE_API_URL="" npm run build -- --base=/dashboard/
)
cd backend
export APPLYFLOW_SERVE_DASHBOARD=1
# Keep a configured key, otherwise limit this key to a single process lifetime.
exec .venv/bin/python - <<'PY'
import os
import secrets
from dotenv import load_dotenv
import uvicorn

load_dotenv(".env")
if not os.getenv("JWT_SECRET_KEY"):
    os.environ["JWT_SECRET_KEY"] = secrets.token_hex(32)
print("Open http://127.0.0.1:8000/dashboard/")
uvicorn.run("main:app", host="127.0.0.1", port=8000)
PY
