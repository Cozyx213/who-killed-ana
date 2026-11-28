"""Case bank validator, placeholder filler, and time-window helpers."""
import re

from cases import CASE_BANK
from students import BY_NAME

WINDOW_RE = re.compile(
    r"^(\d{1,2}):(\d{2})\s+(a\.m\.|p\.m\.)\s+to\s+(\d{1,2}):(\d{2})\s+(a\.m\.|p\.m\.)$",
    re.IGNORECASE,
)

REQUIRED = {
    "WHY": ("id", "kind", "title", "hidden_motive", "discoverable_clue", "private_evidence"),
    "WHEN": ("id", "kind", "title", "window", "last_confirmed_sighting", "discovery"),
    "HOW": ("id", "kind", "title", "hidden_account", "discoverable_clue", "private_evidence"),
}


def clock_minutes(hhmm):
    """Convert 24-hour 'HH:MM' text into minutes past midnight."""
    hour, minute = map(int, hhmm.split(":"))
    return hour * 60 + minute


def _to_24h_minutes(hour, minute, meridiem):
    hour = int(hour) % 12
    if meridiem.lower() == "p.m.":
        hour += 12
    return hour * 60 + int(minute)


def format_minutes(total_min):
    """Format minutes past midnight as '4:19 p.m.'."""
    hour24, minute = divmod(total_min, 60)
    meridiem = "a.m." if hour24 < 12 else "p.m."
    hour12 = hour24 % 12 or 12
    return f"{hour12}:{minute:02d} {meridiem}"


def window_minutes(window):
    """Parse a WHEN window like '3:35 p.m. to 3:42 p.m.' into (start_min, end_min)."""
    match = WINDOW_RE.match(window.strip())
    if not match:
        raise ValueError(f"Invalid WHEN time window: {window!r}")
    return (
        _to_24h_minutes(match[1], match[2], match[3]),
        _to_24h_minutes(match[4], match[5], match[6]),
    )


def window_start_label(window):
    return window.split(" to ", 1)[0].strip()


def window_midpoint(window):
    start_min, end_min = window_minutes(window)
    mid = (start_min + end_min) // 2
    return mid, format_minutes(mid)


def load_case_bank(bank=CASE_BANK):
    """Validate and return the WHY, WHEN, and HOW case bank from cases.py."""
    for kind, required in REQUIRED.items():
        entries = bank.get(kind)
        if not entries:
            raise ValueError(f"No {kind} entries found in cases.py")
        for item in entries:
            missing = [k for k in required if not item.get(k)]
            if missing:
                raise ValueError(f"{item.get('id', kind)} in cases.py is missing: {', '.join(missing)}")
            if kind == "WHEN":
                window_minutes(item["window"])
            else:
                evidence = item["private_evidence"]
                if "{culprit}" in evidence or ("{looks}" not in evidence and "{habit}" not in evidence):
                    raise ValueError(
                        f"{item['id']} in cases.py: private_evidence must describe the killer "
                        "with {looks} or {habit}, never name them with {culprit}"
                    )
    return bank


def killer_habit(game):
    """Return the texting habit the killer actually plays with (from personalities.txt if dealt)."""
    personality = game.get("personalities", {}).get(game["culprit"])
    return personality["habit"] if personality else None


def fill(text, culprit, habit=None):
    """Substitute {culprit}, {looks}, and {habit} in case text.

    For the blind checker and game master, culprit is '[the killer]' so descriptions stay neutral.
    """
    student = BY_NAME.get(culprit)
    looks = student["looks"] if student else "[the killer's look]"
    if habit is None:
        habit = student["habit"] if student else "[the killer's verbal habit]"
    return (
        text.replace("{culprit}", culprit)
        .replace("{looks}", looks)
        .replace("{habit}", habit)
        .replace("the detective", "Jake")
    )
