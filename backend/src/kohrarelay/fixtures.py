"""Shared JSON data helpers for handlers and local server."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

DATA_DIR = Path(__file__).resolve().parents[2] / "data"

SUPPORTED_CORRIDORS = ("BPL-NDLS-DDN", "CNB-NDLS-UMB")
CORRIDOR_REPLAY_FILES = {
    "BPL-NDLS-DDN": "dec17_replay.json",
    "CNB-NDLS-UMB": "cnb_ndls_umb_replay.json",
}


def load_corridors() -> dict[str, Any]:
    return json.loads((DATA_DIR / "corridors.json").read_text(encoding="utf-8"))


def load_replay(corridor_id: str = "BPL-NDLS-DDN") -> dict[str, Any]:
    """Load the replay JSON fixture for a supported corridor, falling back cleanly."""
    normalized = str(corridor_id or "BPL-NDLS-DDN").strip().upper()
    filename = CORRIDOR_REPLAY_FILES.get(normalized, "dec17_replay.json")
    path = DATA_DIR / filename
    if not path.exists():
        path = DATA_DIR / "dec17_replay.json"
    return json.loads(path.read_text(encoding="utf-8"))


def load_dec17_replay() -> dict[str, Any]:
    return load_replay("BPL-NDLS-DDN")
