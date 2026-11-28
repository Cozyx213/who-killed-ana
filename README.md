# Who Killed Ana?

An AI-driven murder-mystery game set inside **KirkBook**, a fictional social network at San Lorenzo Senior High School.

Each game deals **5 classmates** (with randomized personalities), a Game Master shared story, and a random **Motive (`WHY`)**, **Time Window (`WHEN`)**, and **Method (`HOW`)** at your chosen difficulty (**Tambay / Easy**, **Chismosa / Medium**, or **Marites / Hard**). Every innocent classmate has an active role—motive evidence, method evidence, last-confirmed sighting + alibi vouch, or an alibi contradiction against the killer—alongside an unrelated red-herring secret.

## Run Locally

1. Add your API key to `.env` in this folder.
2. Start Streamlit from the project root:

```bash
.venv/bin/streamlit run app.py
```

## Project Layout

### Backend (Python)
- `app.py` — Streamlit entrypoint, session state, police review flow, scoring, and custom component bridge.
- `game.py` — Core game loop: `deal()`, difficulty-scaled KirkBook `feed()`, progressive `hints()`, `score_game()`, `reveal()`, and `decide_arrest()`.
- `cases.py` — Scenario bank (10 `WHY`, 10 `WHEN`, 10 `HOW` Python dicts).
- `case_bank.py` — Scenario validator, placeholder substitution (`{culprit}`, `{looks}`, `{habit}`), and time helpers.
- `alibis.py` — Timeline/alibi reconciliation (`WHEN` overlaps, late-window cover stories, alibi breaks/vouches, and Clarisse's Freedom Wall awareness).
- `prompts.py` — Difficulty configs (`tambay`/`chismosa`/`marites`) and prompts for the Game Master, suspects, blind evidence checker, and Officer Santos.
- `personalities.py` — Randomized suspect personality bank + killer overlay.
- `story_templates.txt` — Story templates used by the Game Master to generate shared class context.
- `students.py` — Character sheets, avatar looks, alibis, secrets, and pre-incident KirkBook posts/comments.
- `scores.py` — Persistent server high-score tracker (`highscore.json`, gitignored).
- `llm.py` — LangChain chat model wrapper, Game Master story call, and resilient JSON evidence reviewer.

### Frontend (`frontend/` — Streamlit custom component)
- `frontend/index.html` — Start menu, difficulty picker, How-to-Play modal, KirkBook layout, and win/score overlay.
- `frontend/styles.css` — Pixel murder-mystery theme, responsive layout, typing dots, and 5-chat dock styling.
- `frontend/app.js` — Client state sync, menu music, feed/comment threads, hints, notepad, 100-char suspect counter, and up to 5 simultaneous chat windows.
- `frontend/game-confirmation.css`, `frontend/game-confirmation.js` — Custom in-game confirmation modal replacing browser prompts.
- `frontend/audio/`, `frontend/avatars/`, `frontend/posts/`, `frontend/stamps/`, `frontend/start_screen_bg_clear.webp` — Visual, stamp, music, and SFX assets.
