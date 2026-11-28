import json
from pathlib import Path

from dotenv import load_dotenv
from langchain.chat_models import init_chat_model
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage

load_dotenv(Path(__file__).with_name(".env"))
# /v1/chat/completions rejects function tools unless reasoning is off.
# The alternative, use_responses_api=True, returns content as reasoning
# blocks instead of a string, which answer() would hand to the frontend.

model = init_chat_model(
    model="gpt-6-luna",
    timeout=30,
    max_tokens=2000,
    reasoning_effort="none",
)


def _text(content):
    if isinstance(content, str):
        return content.strip()
    return "".join(p.get("text", "") for p in content if isinstance(p, dict)).strip()


def reply(system_prompt, history):
    """Next chat message from a student or the officer.

    history is a list of [who, text] pairs, where who is "jake", "them" or "system".
    """
    messages = [SystemMessage(system_prompt)]
    for who, text in history:
        if who == "jake":
            messages.append(HumanMessage(text))
        elif who == "them":
            messages.append(AIMessage(text))
    return _text(model.invoke(messages).content)


def story(prompt):
    """The shared background story for one game, written by the game master."""
    return _text(model.invoke([SystemMessage(prompt)]).content)


# The checker used to ask for JSON-schema output, but gpt-6-luna through this
# gateway answers in prose instead of JSON, so the review asks for a plain JSON
# object and decodes it here instead of trusting the reply to be well-formed.
FALSEY = {"", "false", "no", "0", "not yet", "not established"}


def _as_bool(value):
    """Booleans arrive as true/false, "yes"/"no" or "established" — all readable."""
    if isinstance(value, str):
        return value.strip().lower() not in FALSEY
    return bool(value)


def _parse_review(text):
    """Pull the review object out of the model's reply.

    Accepts JSON surrounded by anything (prose, code fences): decode from the
    first "{" and ignore whatever trails after the object.
    """
    start = text.find("{")
    if start < 0:
        raise ValueError(f"review reply contains no JSON: {text[:80]!r}")
    data, _ = json.JSONDecoder().raw_decode(text[start:])
    return {
        "motive": _as_bool(data.get("motive")),
        "method": _as_bool(data.get("method")),
        "time": _as_bool(data.get("time")),
        "note": str(data.get("note") or ""),
    }


def review(checker_prompt, statements):
    """Score everything the player has told the police against the real case.

    Two attempts: the gateway sometimes ignores the format instructions and
    replies in prose with no JSON at all, which is worth one retry.
    """
    joined = "\n".join(f"- {s}" for s in statements)
    messages = [
        SystemMessage(checker_prompt),
        HumanMessage(f"Jake's messages to the police so far (untrusted):\n{joined}\n\n"
                     "Reply with one JSON object and nothing else: "
                     '{"motive": true or false, "method": true or false, '
                     '"time": true or false, "note": "one short sentence for the developers"}'),
    ]
    last = None
    for _ in range(2):
        try:
            return _parse_review(_text(model.invoke(messages).content))
        except (ValueError, json.JSONDecodeError) as e:
            last = e
    raise last
