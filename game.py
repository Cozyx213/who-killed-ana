"""Core game engine for "Who Killed Ana?".

Plain Python (no Streamlit, no AI calls). Deals each case (cast, personalities,
difficulty, all-5-suspect roles, KirkBook feed), builds hints, scores solved cases,
and decides arrests.
"""
import random

from alibis import WHEN_ALIBI_OVERRIDES
from case_bank import CASE_BANK, clock_minutes, fill, killer_habit, load_case_bank, window_minutes
from personalities import load as load_personalities
from prompts import (
    DEFAULT_DIFFICULTY,
    DIFFICULTIES,
    KILLER_TALK,
    POINTS,
    checker_prompt,
    load_templates,
    master_prompt,
    officer_prompt,
    suspect_prompt,
)
from students import BY_NAME, STUDENTS

VICTIM = "Ana Reyes"
CAST_SIZE = 5

# ---------- scoring ----------
SCORE_BASE = 1000
SCORE_FLOOR = 100
PER_SUSPECT_MESSAGE = 10
PER_POLICE_MESSAGE = 20
PER_REFUSED_ARREST = 100
PER_MINUTE = 5
PER_HINT = 50
BONUS_PER_EXTRA_POINT = 150

__all__ = [
    "BY_NAME",
    "CASE_BANK",
    "CAST_SIZE",
    "DEFAULT_DIFFICULTY",
    "DIFFICULTIES",
    "POINTS",
    "VICTIM",
    "build_posts",
    "checker_prompt",
    "deal",
    "decide_arrest",
    "feed",
    "fill",
    "hints",
    "killer_habit",
    "load_case_bank",
    "load_templates",
    "master_prompt",
    "officer_prompt",
    "opener_for",
    "reveal",
    "score_game",
    "suspect_prompt",
]


def opener_for(game, name):
    """Return the opening chat line matching a suspect's dealt personality."""
    personality = game.get("personalities", {}).get(name)
    if personality and personality.get("opener"):
        return personality["opener"]
    return BY_NAME[name]["opener"]


def deal(difficulty=None, rng=random):
    """Deal a fresh 5-suspect mystery at the picked difficulty (tambay/chismosa/marites)."""
    if difficulty not in DIFFICULTIES:
        difficulty = DEFAULT_DIFFICULTY

    bank = load_case_bank()
    personalities, killer_overlay = load_personalities()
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

    picked_personalities = rng.sample(personalities, CAST_SIZE)
    if KILLER_TALK[difficulty]:
        killer_overlay = killer_overlay + "\n\n" + KILLER_TALK[difficulty]

    cast_names = [s["name"] for s in cast]
    game = {
        "cast": cast_names,
        "feed_order": rng.sample(cast_names, len(cast_names)),
        "culprit": culprit["name"],
        "motive_holder": motive_holder["name"],
        "method_holder": method_holder["name"],
        "time_holder": time_holder["name"],
        "alibi_breaker": alibi_breaker["name"],
        "vouched_student": vouched_student["name"],
        "difficulty": difficulty,
        "why": why,
        "when": when,
        "how": how,
        "personalities": {s["name"]: p for s, p in zip(cast, picked_personalities)},
        "killer_overlay": killer_overlay,
        "template": rng.choice(load_templates()),
        "vigil_by": rng.choice(cast)["name"],
    }
    game["posts"] = build_posts(game, rng)
    return game


def build_posts(game, rng=random):
    """Build the KirkBook feed once per game, scaled by difficulty with story context & comments."""
    why, how, when = game["why"], game["how"], game["when"]
    difficulty = game.get("difficulty", DEFAULT_DIFFICULTY)
    level = DIFFICULTIES.index(difficulty)
    order = game.get("feed_order") or game["cast"]
    vigil_by = game["vigil_by"]
    vigil_commenters = [n for n in order if n != vigil_by][:2]
    ana_commenters = [n for n in order if n not in vigil_commenters][:3]
    c1, c2 = rng.sample(game["cast"], 2)

    def engage(likes, comments, shares):
        jitter = lambda n: rng.randint(n - max(1, n // 12), n + max(1, n // 12)) if n else 0
        return {"likes": jitter(likes), "comments": jitter(comments), "shares": jitter(shares)}

    # On Tambay (Easy), last_confirmed_sighting is public in the Herald; on Medium/Hard, uncover it from classmates.
    update_text = (
        f"UPDATE: Police have confirmed the last time Ana was seen alive. {when['last_confirmed_sighting']}"
        if difficulty == "tambay"
        else (
            "UPDATE: Police are asking anyone who spoke to or saw Ana Reyes after the 3:30 p.m. dismissal to come "
            "forward so they can narrow down the time of death. Students who stayed on campus for clubs or after-school "
            "activities are being interviewed."
        )
    )

    vigil_text = (
        "Connect the two Herald posts: the last time Ana was seen alive, and the time she was found. "
        "Everything that matters happened between those two. Candle lighting for Ana tonight at 6, by the flagpole — "
        "wear white, and come with anything you saw in between."
        if difficulty == "tambay"
        else "Candle lighting for Ana tonight at 6, by the flagpole. Please wear white. She looked out for our whole section—she deserves justice."
    )

    posts = [
        {
            "tier": "marites",
            "author": "San Lorenzo Herald",
            "verified": True,
            "time": "18h",
            "text": (
                f"BREAKING: San Lorenzo Senior High Grade 12 honor student Ana Reyes has been found dead inside her "
                f"classroom after the 3:30 p.m. dismissal. {when['discovery']} Police are treating her death as a homicide."
            ),
            "img": "posts/news.png",
            "alt": "San Lorenzo classroom doorway taped off with yellow crime-scene tape under flashing police lights",
            **engage(4821, 913, 2104),
        },
        {
            "tier": "marites",
            "author": "San Lorenzo Herald",
            "verified": True,
            "time": "15h",
            "text": update_text,
            **engage(2310, 486, 731),
        },
        {
            "tier": "marites",
            "author": "San Lorenzo Freedom Wall",
            "verified": True,
            "time": "9h",
            "text": f"CAMPUS TIP — {why['title']}. {why['discoverable_clue']}",
            "img": "posts/phone.png",
            "alt": "A phone displaying the campus tip everyone is sharing",
            **engage(1893, 640, 512),
        },
        {
            "tier": "chismosa",
            "author": c1,
            "time": "8h",
            "text": rng.choice([
                f'Did everyone see "{why["title"]}" on the Freedom Wall? Someone in our section definitely knows more about that.',
                f'Everyone in the group chat is whispering about "{why["title"]}" right now, but nobody wants to speak up.',
            ]),
            **engage(640, 231, 74),
        },
        {
            "tier": "marites",
            "author": "San Lorenzo Freedom Wall",
            "verified": True,
            "time": "6h",
            "text": f"CAMPUS TIP — {how['title']}. {how['discoverable_clue']}",
            **engage(1207, 388, 204),
        },
        {
            "tier": "chismosa",
            "author": c2,
            "time": "5h",
            "text": rng.choice([
                f'That "{how["title"]}" tip on the Freedom Wall is chilling—somebody has to have seen something in the hallway.',
                f'Still can\'t stop thinking about "{how["title"]}" on the Freedom Wall. Who else was still near our room after 3:30?',
            ]),
            **engage(512, 176, 61),
        },
        {
            "tier": "marites",
            "author": vigil_by,
            "time": "3h",
            "text": vigil_text,
            "img": "posts/vigil.png",
            "alt": "Candles lit around a framed photo with a black ribbon",
            **engage(1204, 187, 96),
            "post_comments": [
                {"author": n, "time": f"{2 - i}h", "text": BY_NAME[n]["vigil_comment"]}
                for i, n in enumerate(vigil_commenters)
            ],
        },
        {
            "tier": "marites",
            "author": VICTIM,
            "time": "1d",
            "text": (
                "Staying behind in our classroom after the 3:30 dismissal to settle a few things I can't keep quiet "
                "about anymore. Jake, if you're still around later, drop by—I need to talk to someone I actually trust."
            ),
            **engage(61, 9, 0),
            "post_comments": [
                {"author": n, "time": "1d", "text": BY_NAME[n]["ana_comment"]}
                for n in ana_commenters
            ],
        },
    ]

    times = ("1d", "1d", "2d", "2d", "2d")
    for idx, name in enumerate(order):
        posts.append({
            "tier": "marites",
            "author": name,
            "time": times[idx % len(times)],
            "text": BY_NAME[name]["bio_post"],
            **engage(36, 9, 0),
        })

    return [p for p in posts if level <= DIFFICULTIES.index(p.pop("tier"))]


def feed(game):
    """Return the dealt KirkBook feed (stable across Streamlit reruns)."""
    return game["posts"] if "posts" in game else build_posts(game)


def reveal(game):
    """What really happened, shown only after the game ends."""
    culprit = game["culprit"]
    habit = killer_habit(game)
    return [
        fill(game["why"]["hidden_motive"], culprit, habit),
        fill(game["how"]["hidden_account"], culprit, habit),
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

    first_hint = (
        f"Check the two San Lorenzo Herald posts to get the exact time window, "
        f"and ask {time_holder} whose alibi they can vouch for."
        if game.get("difficulty") == "tambay"
        else (
            f"Start with the timeline: ask {time_holder} when Ana was last seen alive "
            "and whether they can vouch for anyone's alibi."
        )
    )

    return [
        first_hint,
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


def score_game(stats, proven, needed, elapsed):
    """Score for a solved case: {'total': int, 'lines': [[label, points], ...]}."""
    lines = [["Case solved", SCORE_BASE]]
    for label, count, each in (
        ("Suspect messages", stats["suspect_msgs"], PER_SUSPECT_MESSAGE),
        ("Police messages", stats["police_msgs"], PER_POLICE_MESSAGE),
        ("Hints used", stats.get("hints_used", 0), PER_HINT),
        ("Arrests refused", stats["refused"], PER_REFUSED_ARREST),
        ("Minutes taken", int(elapsed // 60), PER_MINUTE),
    ):
        if count:
            lines.append([f"{label} ({count})", -count * each])
    extra = max(0, sum(proven.values()) - needed)
    if extra:
        lines.append([f"Extra proof ({extra})", extra * BONUS_PER_EXTRA_POINT])
    raw = sum(points for _, points in lines)
    if raw < SCORE_FLOOR:
        lines.append(["Minimum score", SCORE_FLOOR - raw])
    return {"total": max(raw, SCORE_FLOOR), "lines": lines}


def decide_arrest(game, accused, proven, needed):
    """Return 'refused' (not enough proof), 'solved', or 'wrong' (game over)."""
    if sum(proven.values()) < needed:
        return "refused"
    return "solved" if accused == game["culprit"] else "wrong"
