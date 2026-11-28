"""Parser for personalities.txt — the bank of suspect personality system prompts.

The file holds 10 numbered personality blocks (voice, texting habit,
personality, pressure behaviour and suspect-specific rules) plus one
KILLER / SUS overlay appended to whichever suspect turns out to be the killer.
game.py deals a game by sampling 5 of the 10; this module only reads the file.
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BANNER = re.compile(r"^KILLER / SUS PERSONALITY", re.M)
HEADER = re.compile(r"^PERSONALITY (\d+) — (.+)$", re.M)
UNDERLINE = re.compile(r"^[-—=]+\s*$")  # the dashes/equals drawn under a heading
HABIT = re.compile(r"^Texting habit:\s*(.+)$", re.M)


def load(path=ROOT / "personalities.txt"):
    """Return (personalities, killer_overlay).

    personalities is a list of 10 dicts: {id, title, habit, text}.
    text is the whole block — Voice through "As a suspect" — ready to paste
    into a suspect's system prompt. habit is the {habit} the case evidence
    points at, so the killer's evidence matches how they actually text.

    killer_overlay is the text after the KILLER / SUS banner, or "" if the
    file has no banner.
    """
    text = Path(path).read_text(encoding="utf-8-sig")

    killer = ""
    m = BANNER.search(text)
    if m:
        lines = text[m.end():].splitlines()
        # drop the rest of the banner line and the ==== underline under it
        killer = "\n".join(ln for ln in lines[1:] if not (ln.strip() and set(ln.strip()) <= {"="})).strip()
        text = text[:m.start()]

    headers = list(HEADER.finditer(text))
    people = []
    for i, h in enumerate(headers):
        end = headers[i + 1].start() if i + 1 < len(headers) else len(text)
        block = text[h.end():end].strip()
        block = "\n".join(ln for ln in block.splitlines() if not UNDERLINE.match(ln)).strip()
        habit = HABIT.search(block)
        if not habit:
            raise ValueError(f"PERSONALITY {h[1]} in {Path(path).name} has no 'Texting habit:' line")
        people.append({"id": h[1], "title": h[2].strip(), "habit": habit[1].strip(), "text": block})

    if len(people) != 10:
        raise ValueError(f"{Path(path).name}: expected 10 personalities, found {len(people)}")
    if not killer:
        raise ValueError(f"{Path(path).name}: no KILLER / SUS PERSONALITY overlay found")
    if len({p["habit"] for p in people}) != len(people):
        raise ValueError(f"{Path(path).name}: texting habits must be unique, or the evidence can't point at one suspect")
    return people, killer
