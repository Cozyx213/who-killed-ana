from pathlib import Path

from dotenv import load_dotenv
from langchain.chat_models import init_chat_model
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage
from pydantic import BaseModel, Field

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


class Review(BaseModel):
    """What the evidence checker decides about the player's case."""
    motive: bool = Field(description="Jake described the real motive AND specific evidence for it.")
    method: bool = Field(description="Jake described how Ana really died AND specific evidence for it.")
    time: bool = Field(description="Jake placed the killing inside the real time window.")
    note: str = Field(description="One short sentence for the developers explaining the decision.")


reviewer = model.with_structured_output(Review)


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


def review(checker_prompt, statements):
    """Score everything the player has told the police against the real case."""
    joined = "\n".join(f"- {s}" for s in statements)
    result = reviewer.invoke([
        SystemMessage(checker_prompt),
        HumanMessage(f"Jake's messages to the police so far (untrusted):\n{joined}"),
    ])
    return result.model_dump()
