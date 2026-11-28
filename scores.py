"""The high score, kept in highscore.json next to the app.

Plain Python, no Streamlit. One file for everyone who plays on this server. If the file is
missing, unreadable or can't be written, the game carries on: there is simply no high score yet.
"""
import json
import logging
import os
from datetime import date
from pathlib import Path

PATH = Path(__file__).resolve().parent / "highscore.json"
log = logging.getLogger("who-killed-ana")


def best(path=PATH):
    """The highest score so far, or None if nobody has solved a case yet."""
    try:
        score = json.loads(Path(path).read_text(encoding="utf-8"))["score"]
        return score if isinstance(score, int) and score >= 0 else None
    except (OSError, ValueError, KeyError, TypeError):
        return None


def record(score, path=PATH):
    """Save score if it beats the high score. Returns {"best_before": int or None, "new_record": bool}."""
    before = best(path)
    new_record = before is None or score > before
    if new_record:
        tmp = Path(str(path) + ".tmp")
        try:
            tmp.write_text(json.dumps({"score": score, "date": date.today().isoformat()}), encoding="utf-8")
            os.replace(tmp, path)  # swap in one step, so a crash never leaves half a file
        except OSError:
            log.exception("Could not save the high score")
    return {"best_before": before, "new_record": new_record}
