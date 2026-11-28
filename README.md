# Who Killed Ana?

An AI-driven murder-mystery game set inside **KirkBook**, a fictional social network at San Lorenzo Senior High School.

Each new game deals **5 classmates** from a pool of 10 and randomly combines a **Motive (`WHY`)**, **Time Window (`WHEN`)**, and **Method (`HOW`)**. Every innocent classmate has an active investigative role—motive evidence, method evidence, last-confirmed sighting + alibi vouch, or an alibi contradiction against the killer—alongside an unrelated red-herring secret.

## Run Locally

1. Add your API key to `.env` in this folder.
2. Start Streamlit from the project root:

```bash
.venv/bin/streamlit run app.py
```

## Project Layout

### Backend (Python)
- `app.py` — Streamlit entrypoint, session state, police review flow, and custom component bridge.
- `game.py` — Core game loop: `deal()`, KirkBook `feed()`, progressive `hints()`, `reveal()`, and `decide_arrest()`.
- `cases.py` — Scenario bank (10 `WHY`, 10 `WHEN`, 10 `HOW` Python dicts).
- `case_bank.py` — Scenario validator, placeholder substitution (`{culprit}`, `{looks}`, `{habit}`), and time helpers.
- `alibis.py` — Timeline/alibi reconciliation (`WHEN` overlaps, late-window cover stories, alibi breaks/vouches, and Clarisse's Freedom Wall awareness).
- `prompts.py` — System prompt builders for suspects, the blind evidence checker, and Officer Santos.
- `students.py` — Character sheets, avatar look descriptions, verbal habits, alibis, secrets, and pre-incident KirkBook posts/comments.
- `llm.py` — LangChain chat model wrapper and structured-output evidence reviewer.

### Frontend (`frontend/` — Streamlit custom component)
- `frontend/index.html` — KirkBook page markup.
- `frontend/styles.css` — Pixel murder-mystery theme, responsive layout, and 5-chat dock styling.
- `frontend/app.js` — Client state sync, feed/comment rendering, hints, notepad, and up to 5 simultaneous chat windows.
- `frontend/avatars/` & `frontend/posts/` — Pixel-art avatars and post media.

## Tuning Difficulty

- `PROOF_NEEDED` in `app.py` (`1` = easy, `2` = default, `3` = hard).
- `CAST_SIZE` in `game.py` (`5` default, up to `10`).
- Clue cooperation, killer tells, and checker strictness in `prompts.py` and `alibis.py`.
- Progressive hints in `hints()` (`game.py`).
