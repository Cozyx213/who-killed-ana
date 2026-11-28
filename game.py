"""Core game engine for "Who Killed Ana?".

Plain Python (no Streamlit, no AI calls). Deals each case, builds the KirkBook feed,
generates spoiler-safe hints, and decides arrests. Case parsing, alibi reconciliation,
and prompt builders live in case_bank.py, alibis.py, and prompts.py.
"""
import random

from alibis import WHEN_ALIBI_OVERRIDES
from case_bank import CASE_BANK, clock_minutes, fill, load_case_bank, window_minutes
from prompts import POINTS, checker_prompt, officer_prompt, suspect_prompt
from students import BY_NAME, STUDENTS

VICTIM = "Ana Reyes"
CAST_SIZE = 5

__all__ = [
    "BY_NAME",
    "CASE_BANK",
    "CAST_SIZE",
    "POINTS",
    "VICTIM",
    "checker_prompt",
    "deal",
    "decide_arrest",
    "feed",
    "fill",
    "hints",
    "load_case_bank",
    "officer_prompt",
    "reveal",
    "suspect_prompt",
]


def deal(rng=random):
    """Deal a fresh 5-suspect mystery where every innocent classmate has an active role."""
    bank = load_case_bank()
    cast = rng.sample(STUDENTS, CAST_SIZE)
    culprit = rng.choice(cast)
    why = rng.choice(bank["WHY"])
    when = rng.choice(bank["WHEN"])
    how = rng.choice(bank["HOW"])
    w_start, w_end = window_minutes(when["window"])

    innocents = [s for s in cast if s is not culprit]
    overlap_innocents = [s for s in innocents if (when["id"], s["name"]) in WHEN_ALIBI_OVERRIDES]
    time_holder = overlap_innocents[0] if overlap_innocents else rng.choice(innocents)
    remaining = [s for s in innocents if s is not time_holder]

    on_campus_breakers = [s for s in remaining if clock_minutes(s["on_campus_until"]) >= w_start]
    alibi_breaker = rng.choice(on_campus_breakers or remaining)
    evidence_pool = [s for s in remaining if s is not alibi_breaker]
    motive_holder, method_holder = rng.sample(evidence_pool, 2)

    # time_holder vouches for one other innocent (never Mika in WHEN01, keeping her return ambiguous).
    vouch_candidates = [
        s for s in remaining
        if not (s["name"] == "Mika Fernandez" and w_end <= clock_minutes("15:45"))
    ]
    on_campus_vouch = [s for s in vouch_candidates if clock_minutes(s["on_campus_until"]) >= w_start]
    vouched_student = rng.choice(on_campus_vouch or vouch_candidates)

    cast_names = [s["name"] for s in cast]
    return {
        "cast": cast_names,
        "feed_order": rng.sample(cast_names, len(cast_names)),
        "culprit": culprit["name"],
        "motive_holder": motive_holder["name"],
        "method_holder": method_holder["name"],
        "time_holder": time_holder["name"],
        "alibi_breaker": alibi_breaker["name"],
        "vouched_student": vouched_student["name"],
        "why": why,
        "when": when,
        "how": how,
        "vigil_by": rng.choice(cast)["name"],
    }


def feed(game):
    """Public KirkBook feed: case framing, Freedom Wall leads, vigil, Ana's last post, and cast posts."""
    why, how, when = game["why"], game["how"], game["when"]
    order = game.get("feed_order") or game["cast"]
    vigil_by = game["vigil_by"]
    vigil_commenters = [n for n in order if n != vigil_by][:2]
    ana_commenters = [n for n in order if n not in vigil_commenters][:3]

    posts = [
        {
            "author": "San Lorenzo Herald",
            "verified": True,
            "time": "18h",
            "text": (
                f"BREAKING: San Lorenzo Senior High Grade 12 honor student Ana Reyes has been found dead inside her "
                f"classroom after the 3:30 p.m. dismissal. {when['discovery']} Police are treating her death as a homicide."
            ),
            "likes": 4821,
            "comments": 913,
            "shares": 2104,
        },
        {
            "author": "San Lorenzo Herald",
            "verified": True,
            "time": "15h",
            "text": (
                "UPDATE: Police are asking anyone who spoke to or saw Ana Reyes after the 3:30 p.m. dismissal to come "
                "forward so they can narrow down the time of death. Students who stayed on campus for clubs or after-school "
                "activities are being interviewed."
            ),
            "likes": 2310,
            "comments": 486,
            "shares": 731,
        },
        {
            "author": "San Lorenzo Freedom Wall",
            "verified": True,
            "time": "9h",
            "text": f"CAMPUS TIP — {why['title']}. {why['discoverable_clue']}",
            "likes": 1893,
            "comments": 640,
            "shares": 512,
        },
        {
            "author": "San Lorenzo Freedom Wall",
            "verified": True,
            "time": "6h",
            "text": f"CAMPUS TIP — {how['title']}. {how['discoverable_clue']}",
            "likes": 1207,
            "comments": 388,
            "shares": 204,
        },
        {
            "author": vigil_by,
            "time": "3h",
            "text": "Candle lighting for Ana tonight at 6, by the flagpole. Please wear white. She looked out for our whole section—she deserves justice.",
            "img": "posts/vigil.png",
            "alt": "Candles lit around a framed photo with a black ribbon",
            "likes": 1204,
            "comments": 187,
            "shares": 96,
            "post_comments": [
                {"author": n, "time": f"{2 - i}h", "text": BY_NAME[n]["vigil_comment"]}
                for i, n in enumerate(vigil_commenters)
            ],
        },
        {
            "author": VICTIM,
            "time": "1d",
            "text": (
                "Staying behind in our classroom after the 3:30 dismissal to settle a few things I can't keep quiet "
                "about anymore. Jake, if you're still around later, drop by—I need to talk to someone I actually trust."
            ),
            "likes": 61,
            "comments": 9,
            "shares": 0,
            "post_comments": [
                {"author": n, "time": "1d", "text": BY_NAME[n]["ana_comment"]}
                for n in ana_commenters
            ],
        },
    ]

    times = ("1d", "1d", "2d", "2d", "2d")
    likes = (42, 37, 29, 51, 24)
    comments = (8, 11, 6, 14, 5)
    for idx, name in enumerate(order):
        posts.append({
            "author": name,
            "time": times[idx % len(times)],
            "text": BY_NAME[name]["bio_post"],
            "likes": likes[idx % len(likes)],
            "comments": comments[idx % len(comments)],
            "shares": 0,
        })
    return posts


def reveal(game):
    """What really happened, shown only after the game ends."""
    culprit = game["culprit"]
    return [
        fill(game["why"]["hidden_motive"], culprit),
        fill(game["how"]["hidden_account"], culprit),
        "Time of death: between " + game["when"]["window"].replace(" to ", " and "),
    ]


def hints(game):
    """Progressive hints that guide the player without naming or isolating the killer."""
    why, how = game["why"], game["how"]
    motive_holder = game["motive_holder"]
    time_holder = game["time_holder"]
    remaining = sorted(n for n in game["cast"] if n not in (time_holder, motive_holder))
    trio = f"{remaining[0]}, {remaining[1]}, and {remaining[2]}"

    uses_looks = "{looks}" in why["private_evidence"] or "{looks}" in how["private_evidence"]
    uses_habit = "{habit}" in why["private_evidence"] or "{habit}" in how["private_evidence"]
    if uses_looks and uses_habit:
        trait_tip = (
            "Watch BOTH everyone's KirkBook profile pictures (hair, glasses, shirt color) "
            "and their texting habits (catchphrases, tone, punctuation)"
        )
    elif uses_habit:
        trait_tip = "Pay close attention to how each classmate texts (catchphrases, tone, punctuation)"
    else:
        trait_tip = "Compare the physical details you uncover against everyone's KirkBook profile pictures (hair, glasses, shirt color)"

    return [
        (
            f"Start with the timeline: ask {time_holder} when Ana was last seen alive "
            "and whether they can vouch for anyone's alibi."
        ),
        (
            f"Follow the Freedom Wall posts: press {motive_holder} directly about \"{why['title']}\", "
            f"and ask the rest of the class what they know about \"{how['title']}\"."
        ),
        (
            f"{trait_tip}. Match the clues from the Freedom Wall posts against who has a gap in "
            "their alibi—ask around if anyone noticed a classmate missing after dismissal."
        ),
        (
            f"You can rule out {time_holder} and {motive_holder}—focus on {trio} to find who knows about "
            f"\"{how['title']}\" and whose alibi doesn't hold up. Once you're sure, report them via 911 "
            "and give Officer Santos at least 2 of 3: motive + proof, how Ana died + proof, or the exact "
            "time window (including who last saw her alive)."
        ),
    ]


def decide_arrest(game, accused, proven, needed):
    """Return 'refused' (not enough proof), 'solved', or 'wrong' (game over)."""
    if sum(proven.values()) < needed:
        return "refused"
    return "solved" if accused == game["culprit"] else "wrong"
