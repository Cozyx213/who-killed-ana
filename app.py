"""Who Killed Ana? Streamlit app.

The KirkBook page (frontend/index.html) runs inside Streamlit as a custom component.
Python holds the game: who the killer is, the case, every prompt and the API key.
The page only receives what a player is allowed to see, and sends back what the player does.

Run from this folder:  .venv/bin/streamlit run app.py
"""
import logging
import uuid
from pathlib import Path

import streamlit as st
import streamlit.components.v1 as components

import game as g
import llm

ROOT = Path(__file__).resolve().parent
PROOF_NEEDED = 2  # how many of motive, method, and time the player must prove before an arrest
MAX_TEXT = 1000  # longest chat message accepted from the page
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

st.set_page_config(page_title="Who Killed Ana?", page_icon="🕯️", layout="wide",
                   initial_sidebar_state="collapsed")
st.markdown(PAGE_CSS, unsafe_allow_html=True)

kirkbook = components.declare_component("kirkbook", path=str(ROOT / "frontend"))


def new_game():
    game = g.deal()
    st.session_state.game = game
    st.session_state.game_id = uuid.uuid4().hex[:8]
    st.session_state.chats = {n: [["them", g.BY_NAME[n]["opener"]]] for n in game["cast"]}
    st.session_state.police = {"accused": None, "messages": [], "proven": dict.fromkeys(g.POINTS, False)}
    st.session_state.hints_used = 0
    st.session_state.outcome = None
    # Debug: shows only in the terminal running Streamlit, never in the players' browser.
    motive, method, when = g.reveal(game)
    print(f"[game {st.session_state.game_id}] killer: {game['culprit']} | motive: {game['motive_holder']}"
          f" | method: {game['method_holder']} | time/vouch: {game['time_holder']} (clears {game['vouched_student']})"
          f" | alibi break: {game['alibi_breaker']}\n"
          f"  motive ({game['why']['id']} {game['why']['title']}): {motive}\n"
          f"  method ({game['how']['id']} {game['how']['title']}): {method}\n"
          f"  {when}", flush=True)


def public_state():
    """Everything the page may know. Never the killer, the case or the prompts, until the game is over."""
    game, police, outcome = st.session_state.game, st.session_state.police, st.session_state.outcome
    all_hints = g.hints(game)
    hints_used = min(st.session_state.get("hints_used", 0), len(all_hints))
    return {
        "game_id": st.session_state.game_id,
        "victim": g.VICTIM,
        "cast": sorted(({"name": n, "avatar": g.BY_NAME[n]["avatar"]} for n in game["cast"]),
                       key=lambda c: c["name"]),  # alphabetical, so the order gives nothing away
        "posts": g.feed(game),
        "chats": st.session_state.chats,
        "victim_chat": VICTIM_CHAT,
        "police": {"name": POLICE_NAME, "accused": police["accused"], "messages": police["messages"]},
        "hints": all_hints[:hints_used],
        "hints_total": len(all_hints),
        "outcome": outcome and {**outcome, "culprit": game["culprit"], "reveal": g.reveal(game)},
        "handled": st.session_state.last_handled,
    }


def answer(prompt, history):
    try:
        return ["them", llm.reply(prompt, history)]
    except Exception:
        log.exception("Model call failed")
        return ["system", SEND_FAILED]


def case_file():
    """What the police have accepted so far, shown in the police chat after every officer message."""
    proven = st.session_state.police["proven"]
    marks = " · ".join(f"{k.title()} {'✓' if proven[k] else '✗'}" for k in g.POINTS)
    return ["system", f"Case file: {marks}. An arrest needs {PROOF_NEEDED} of 3."]


def handle(event):
    """Apply one player action sent by the page. The page is untrusted, so check everything."""
    kind = event.get("type")
    if kind == "new_game":
        new_game()
        return
    if st.session_state.outcome:  # game over: only a new game is allowed
        return
    game, police = st.session_state.game, st.session_state.police
    text = str(event.get("text") or "").strip()[:MAX_TEXT]

    if kind == "chat" and event.get("to") in game["cast"] and text:
        history = st.session_state.chats[event["to"]]
        history.append(["jake", text])
        history.append(answer(g.suspect_prompt(game, event["to"]), history))

    elif kind == "report" and event.get("accused") in game["cast"]:
        police["accused"] = event["accused"]
        police["messages"] += [["them", OFFICER_GREETING.format(accused=event["accused"])], case_file()]

    elif kind == "police" and police["accused"] and text:
        police["messages"].append(["jake", text])
        statements = [t for who, t in police["messages"] if who == "jake"]
        try:
            result = llm.review(g.checker_prompt(game), statements)
            for k in g.POINTS:  # once a point is proven it stays proven
                police["proven"][k] = police["proven"][k] or bool(result[k])
        except Exception:
            log.exception("Evidence review failed")
        prompt = g.officer_prompt(police["accused"], police["proven"], PROOF_NEEDED)
        police["messages"] += [answer(prompt, police["messages"]), case_file()]

    elif kind == "hint":
        total = len(g.hints(game))
        st.session_state.hints_used = min(st.session_state.get("hints_used", 0) + 1, total)

    elif kind == "arrest" and police["accused"]:
        result = g.decide_arrest(game, police["accused"], police["proven"], PROOF_NEEDED)
        if result == "refused":
            police["messages"] += [["them", ARREST_REFUSED], case_file()]
        else:
            st.session_state.outcome = {"result": result, "accused": police["accused"]}


if "game" not in st.session_state:
    new_game()
    st.session_state.handled = []  # ids of page events already applied, kept across games
    st.session_state.last_handled = None

event = kirkbook(state=public_state(), key="kirkbook", default=None)

# The page keeps sending its last event on every rerun, so apply each one only once.
if isinstance(event, dict) and event.get("id") and event["id"] not in st.session_state.handled:
    st.session_state.handled = (st.session_state.handled + [event["id"]])[-100:]
    st.session_state.last_handled = event["id"]
    try:
        handle(event)
    except Exception:  # keep the page responsive; the details go to the server log
        log.exception("Could not handle %s", event.get("type"))
    st.rerun()
