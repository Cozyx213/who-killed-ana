"""The high score and recent solved cases shared by players on this server."""
import json
import logging
import os
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock

PATH = Path(__file__).resolve().parent / "highscore.json"
HISTORY_LIMIT = 10
_LOCK = Lock()
log = logging.getLogger("who-killed-ana")


def _valid_score(value):
    return type(value) is int and value >= 0


def _read(path):
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = {}
    if not isinstance(data, dict):
        data = {}

    score = data.get("score")
    score = score if _valid_score(score) else None
    date = data.get("date")
    date = date if isinstance(date, str) else None
    history = data.get("history")
    if isinstance(history, list):
        history = [entry for entry in history if isinstance(entry, dict) and _valid_score(entry.get("score"))]
    elif score is not None:
        # Older files only stored the record. Preserve it as the first known solve.
        history = [{"score": score, "date": date, "new_record": True}]
    else:
        history = []
    return {"score": score, "date": date, "history": history[:HISTORY_LIMIT]}


def scoreboard(path=PATH):
    """Read the all-time best and the recent solves, newest first."""
    with _LOCK:
        return _read(Path(path))


def best(path=PATH):
    """The highest score so far, or None if nobody has solved a case yet."""
    return scoreboard(path)["score"]


def record(score, path=PATH, *, details=None):
    """Save a solved case and report whether its score set a record."""
    path = Path(path)
    with _LOCK:
        data = _read(path)
        before = data["score"]
        new_record = before is None or score > before
        date = datetime.now(timezone.utc).isoformat(timespec="seconds")
        entry = {**(details or {}), "score": score, "date": date, "new_record": new_record}
        data["history"] = [entry, *data["history"]][:HISTORY_LIMIT]
        if new_record:
            data.update(score=score, date=date)
        tmp = path.with_name(path.name + ".tmp")
        try:
            tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            os.replace(tmp, path)  # readers see either the old board or the complete new one
        except OSError:
            log.exception("Could not save the score")
            return {"best_before": before, "new_record": False, "score_saved": False}
        return {"best_before": before, "new_record": new_record}
