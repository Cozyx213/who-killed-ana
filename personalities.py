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

# Personality-matched chat openers keyed by personality id ("01".."10") so each
# suspect's very first message matches their randomized voice and texting habit.
OPENERS = {
    "01": "Hi Jake, I just heard about Ana. Just to be clear, I'm here if you need anything.",
    "02": "bro... wait wait is it true about ana?? i thought it was a joke at first, sorry that came out wrong",
    "03": "heard about ana. rough.",
    "04": "No way!! Jake, I just heard about Ana!! Are you holding up okay?? Do you know anything yet?",
    "05": "Okay, so I just saw the news about Ana and I'm still processing it. Basically, let me know if I can help.",
    "06": "Jake. Did the police already question our section, or are you investigating on your own?",
    "07": "Hey Jake, how are you holding up? Take your time, I'm here if you want to talk about Ana.",
    "08": "ANA?! No way bro, I still can't believe this happened. Tell me what you know!",
    "09": "Jake. I heard about Ana. Don't quote me on that, though—people are already talking.",
    "10": "heard about ana. wild week to have exams... kidding. sorry, jake.",
}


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
        people.append({
            "id": h[1],
            "title": h[2].strip(),
            "habit": habit[1].strip(),
            "opener": OPENERS.get(h[1], "Hi Jake. I heard about Ana. I'm really sorry."),
            "text": block,
        })

    if len(people) != 10:
        raise ValueError(f"{Path(path).name}: expected 10 personalities, found {len(people)}")
    if not killer:
        raise ValueError(f"{Path(path).name}: no KILLER / SUS PERSONALITY overlay found")
    if len({p["habit"] for p in people}) != len(people):
        raise ValueError(f"{Path(path).name}: texting habits must be unique, or the evidence can't point at one suspect")
    return people, killer
