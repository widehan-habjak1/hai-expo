"""Vercel Python function: the FastAPI app serves every /api/* route."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backend'))

from app import app  # noqa: E402,F401
