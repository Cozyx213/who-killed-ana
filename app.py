"""Who Killed Ana? Streamlit app.

The KirkBook page (frontend/index.html) runs inside Streamlit as a custom component.
Python holds the game: killer, case, prompts, hints, scoring, and API key.
The page only receives what a player is allowed to see, and sends back player actions.

Run from this folder:  .venv/bin/streamlit run app.py
"""
import logging
import time
import uuid
from pathlib import Path

import streamlit as st
import streamlit.components.v1 as components

import game as g
import llm
import scores

ROOT = Path(__file__).resolve().parent
PROOF_NEEDED = 2  # how many of motive, method, and time the player must prove before an arrest
SCORE_RULES = {
    "base": g.SCORE_BASE,
    "minimum": g.SCORE_FLOOR,
    "suspect_message": g.PER_SUSPECT_MESSAGE,
    "police_message": g.PER_POLICE_MESSAGE,
    "hint": g.PER_HINT,
    "refused_arrest": g.PER_REFUSED_ARREST,
    "minute": g.PER_MINUTE,
    "extra_proof": g.BONUS_PER_EXTRA_POINT,
    "proof_needed": PROOF_NEEDED,
    "proof_total": len(g.POINTS),
}
MAX_TEXT = 1000  # longest chat message accepted from the page (police chat)
SUSPECT_MAX_TEXT = 100  # longest message Jake can send a suspect: keeps chatbot calls compact
POLICE_NAME = "San Lorenzo Police"
OFFICER_GREETING = (
    "San Lorenzo Police, Officer Santos speaking. You're reporting {accused} "
    "in the death of Ana Reyes. What evidence do you have?"
)
ARREST_REFUSED = "I can't hold anyone on what you've given me so far. Bring me something solid."
SEND_FAILED = "Message not delivered. Try again."
# Ana's unread messages to Jake. Kept vague so they fit every case.
VICTIM_CHAT = [
    ["them", "Jake, are you still at school?"],
    ["them", "I need to tell you something. Not over chat."],
    ["jake", "What is it? Is everything okay?"],
    ["jake", "Ana?"],
]
PAGE_CSS = """
<style>
  header[data-testid="stHeader"], [data-testid="stToolbar"], [data-testid="stDecoration"],
  [data-testid="stStatusWidget"], #MainMenu, footer { display: none !important; }
  .stApp { background: #14121f; }
  [data-testid="stMainBlockContainer"], .block-container { padding: 0 !important; max-width: 100% !important; }
  [data-testid="stMain"] [data-testid="stVerticalBlock"] { gap: 0 !important; }
  iframe { display: block !important; border: 0; }  /* an inline iframe leaves a gap below it */
</style>
"""

log = logging.getLogger("who-killed-ana")

st.set_page_config(
    page_title="Who Killed Ana?",
    page_icon="🕯️",
    layout="wide",
    initial_sidebar_state="collapsed",
)
st.markdown(PAGE_CSS, unsafe_allow_html=True)

kirkbook = components.declare_component("kirkbook", path=str(ROOT / "frontend"))


def new_game(difficulty=None):
    """Deal a new game at the picked level (tambay/chismosa/marites; unknown plays as Medium)."""
    game = g.deal(difficulty)
    try:
        game["story"] = llm.story(g.master_prompt(game))
    except Exception:
        log.exception("Game master failed; suspects will play without the shared story")
        game["story"] = ""
    st.session_state.game = game
    st.session_state.game_id = uuid.uuid4().hex[:8]
    st.session_state.chats = {n: [["them", g.opener_for(game, n)]] for n in game["cast"]}
    st.session_state.police = {"accused": None, "messages": [], "proven": dict.fromkeys(g.POINTS, False)}
    st.session_state.hints_used = 0
    st.session_state.outcome = None
    st.session_state.stats = {
        "started": time.time(),
        "suspect_msgs": 0,
        "police_msgs": 0,
        "hints_used": 0,
        "refused": 0,
    }
    # Debug: shows only in the terminal running Streamlit, never in the players' browser.
    motive, method, when = g.reveal(game)
    personalities = ", ".join(f"{n}={game['personalities'][n]['title']}" for n in game["cast"])
    print(
        f"[game {st.session_state.game_id}] difficulty: {game['difficulty']} | killer: {game['culprit']}"
        f" | motive: {game['motive_holder']} | method: {game['method_holder']}"
        f" | time/vouch: {game['time_holder']} (clears {game['vouched_student']})"
        f" | alibi break: {game['alibi_breaker']}\n"
        f"  personalities: {personalities}\n"
        f"  story: {len(game['story'])} chars\n"
        f"  motive ({game['why']['id']} {game['why']['title']}): {motive}\n"
        f"  method ({game['how']['id']} {game['how']['title']}): {method}\n"
        f"  {when}",
        flush=True,
    )


def public_state():
    """Everything the page may know. Never the killer, case, prompts, or locked hints until game over.

    Before the player starts, send menu state and the shared scoreboard. The
    case and game master call wait until the player chooses a difficulty.
    """
    if not st.session_state.get("game"):
        board = scores.scoreboard()
        return {
            "started": False,
            "game_id": None,
            "handled": st.session_state.last_handled,
            "high_score": board["score"],
            "score_board": board,
            "score_rules": SCORE_RULES,
        }
    game, police, outcome = st.session_state.game, st.session_state.police, st.session_state.outcome
    all_hints = g.hints(game)
    hints_used = min(st.session_state.get("hints_used", 0), len(all_hints))
    return {
        "started": True,
        "difficulty": game["difficulty"],
        "high_score": scores.best(),
        "game_id": st.session_state.game_id,
        "victim": g.VICTIM,
        "cast": sorted(
            ({"name": n, "avatar": g.BY_NAME[n]["avatar"]} for n in game["cast"]),
            key=lambda c: c["name"],  # alphabetical, so the order gives nothing away
        ),
        "posts": g.feed(game),
        "chats": st.session_state.chats,
        "victim_chat": VICTIM_CHAT,
        "chat_limit": SUSPECT_MAX_TEXT,
        "police": {"name": POLICE_NAME, "accused": police["accused"], "messages": police["messages"]},
        "hints": all_hints[:hints_used],
        "hints_total": len(all_hints),
        "outcome": outcome and {**outcome, "culprit": game["culprit"], "reveal": g.reveal(game)},
        "handled": st.session_state.last_handled,
    }


def answer(prompt, history):
    delivered = [
        m for i, m in enumerate(history)
        if not (
            m[0] == "jake"
            and i + 1 < len(history)
            and history[i + 1][:2] == ["system", SEND_FAILED]
        )
    ]
    try:
        return ["them", llm.reply(prompt, delivered)]
    except Exception:
        log.exception("Model call failed")
        return ["system", SEND_FAILED, "action-refused"]


def case_file(sound=None):
    """What the police have accepted so far, shown in the police chat after every officer message."""
    proven = st.session_state.police["proven"]
    marks = " · ".join(f"{k.title()} {'✓' if proven[k] else '✗'}" for k in g.POINTS)
    message = ["system", f"Case file: {marks}. An arrest needs {PROOF_NEEDED} of 3."]
    if sound:
        message.append(sound)
    return message


def handle(event):
    """Apply one player action sent by the page. The page is untrusted, so check everything."""
    kind = event.get("type")
    if kind == "new_game":
        new_game(event.get("difficulty"))
        return
    if kind == "scores":
        return  # the next render rereads the shared scoreboard
    if kind in ("menu", "main_menu"):
        st.session_state.game = None
        st.session_state.outcome = None
        return
    if not st.session_state.game:  # start menu is up: only the Start button matters
        return
    if st.session_state.outcome:  # game over: only new_game or menu is allowed
        return
    game, police = st.session_state.game, st.session_state.police
    text = str(event.get("text") or "").strip()[:MAX_TEXT]

    if kind == "chat" and event.get("to") in game["cast"] and text:
        text = text[:SUSPECT_MAX_TEXT]
        history = st.session_state.chats[event["to"]]
        history.append(["jake", text])
        reply_msg = answer(g.suspect_prompt(game, event["to"]), history)
        history.append(reply_msg)
        if reply_msg[0] == "them":
            st.session_state.stats["suspect_msgs"] += 1

    elif kind == "report" and event.get("accused") in game["cast"]:
        accused = event["accused"]
        greeting = ["them", OFFICER_GREETING.format(accused=accused)]
        if police["accused"] is None:
            greeting.append("police-connected")
        police["accused"] = accused
        police["messages"] += [greeting, case_file()]

    elif kind == "police" and police["accused"] and text:
        police["messages"].append(["jake", text])
        statements = [statement for who, statement, *_ in police["messages"] if who == "jake"]
        before = sum(police["proven"].values())
        try:
            result = llm.review(g.checker_prompt(game), statements)
            for k in g.POINTS:  # once a point is proven it stays proven
                police["proven"][k] = police["proven"][k] or bool(result[k])
        except Exception:
            log.exception("Evidence review failed")
        after = sum(police["proven"].values())
        sound = None
        if before < PROOF_NEEDED <= after:
            sound = "evidence-arrest-ready"
        elif after > before:
            sound = "evidence-accepted"
        prompt = g.officer_prompt(police["accused"], police["proven"], PROOF_NEEDED)
        reply_msg = answer(prompt, police["messages"])
        police["messages"] += [reply_msg, case_file(sound)]
        if reply_msg[0] == "them":
            st.session_state.stats["police_msgs"] += 1

    elif kind == "hint":
        total = len(g.hints(game))
        current = st.session_state.get("hints_used", 0)
        if current < total:
            st.session_state.hints_used = current + 1
            st.session_state.stats["hints_used"] = st.session_state.hints_used

    elif kind == "arrest" and police["accused"]:
        result = g.decide_arrest(game, police["accused"], police["proven"], PROOF_NEEDED)
        stats = st.session_state.stats
        if result == "refused":
            stats["refused"] += 1
            police["messages"] += [["them", ARREST_REFUSED, "action-refused"], case_file()]
        else:
            outcome = {"result": result, "accused": police["accused"]}
            if result == "solved":
                try:
                    elapsed = max(0, time.time() - stats["started"])
                    outcome["score"] = g.score_game(stats, police["proven"], PROOF_NEEDED, elapsed)
                    outcome.update(scores.record(outcome["score"]["total"], details={
                        "difficulty": game.get("difficulty", g.DEFAULT_DIFFICULTY),
                        "elapsed": int(elapsed),
                        "proof_count": sum(police["proven"].values()),
                        "lines": outcome["score"]["lines"],
                    }))
                except Exception:
                    log.exception("Scoring failed; the arrest still counts, without a score")
                    outcome.pop("score", None)
            st.session_state.outcome = outcome


if "game" not in st.session_state:
    st.session_state.game = None  # menu runs first; pressing Start spends the first API call
    st.session_state.handled = []
    st.session_state.last_handled = None

event = kirkbook(state=public_state(), key="kirkbook", default=None)

# The page keeps sending its last event on every rerun, so apply each one only once.
if isinstance(event, dict) and event.get("id") and event["id"] not in st.session_state.handled:
    st.session_state.handled = (st.session_state.handled + [event["id"]])[-100:]
    st.session_state.last_handled = event["id"]
    try:
        handle(event)
    except Exception:
        log.exception("Could not handle %s", event.get("type"))
    st.rerun()
