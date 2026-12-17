"""Checks on generated content that do not rely on a model's judgement."""

import re
from collections.abc import Iterable
from difflib import SequenceMatcher

from izip_engine.tools import ToolError

LIMITS = {
    "x": 280,
    "instagram": 2200,
    "tiktok": 2200,
    "linkedin": 3000,
    "facebook": 5000,
    "email": 20000,
    "blog": 20000,
}


def normal(text: str) -> str:
    return " ".join(re.findall(r"\w+", text.lower()))


def full_text(body: str, hashtags: Iterable[str]) -> str:
    tags = " ".join(f"#{t}" for t in hashtags)
    return f"{body}\n\n{tags}" if tags else body


def clean_tags(tags: Iterable[str]) -> list[str]:
    return [t for raw in tags if (t := raw.strip().lstrip("#").replace(" ", ""))]


def check(channel: str, title: str, body: str, hashtags: list[str], prohibited: list[str], recent: list[str]) -> None:
    length, limit = len(full_text(body, hashtags)), LIMITS[channel]
    if length > limit:
        raise ToolError(f"This is {length} characters with hashtags. The limit for {channel} is {limit}.")
    words = f" {normal(' '.join([title, body, *hashtags]))} "
    for topic in prohibited:
        if normal(topic) and f" {normal(topic)} " in words:
            raise ToolError(f'This business does not allow content about "{topic}".')
    candidate = normal(body)
    for old in recent:
        if SequenceMatcher(None, candidate, normal(old), autojunk=False).ratio() > 0.85:
            raise ToolError("This is too similar to content that already exists. Take a different angle.")
