"""Who may do what without asking. Decided in code from stored settings, never by a model."""

from collections.abc import Collection
from enum import StrEnum
from typing import Literal


class Risk(StrEnum):
    DRAFT = "draft"  # creates or reads internal drafts, trivially discarded
    LOW = "low"  # changes what the agent remembers
    MEDIUM = "medium"  # changes live plans, such as the calendar or the active strategy
    HIGH = "high"  # visible outside the company, such as publishing
    CRITICAL = "critical"  # money and anything that cannot be undone


def decide(mode: str, risk: Risk, tool: str, auto_actions: Collection[str]) -> Literal["run", "ask"]:
    if risk is Risk.DRAFT:
        return "run"
    if risk is Risk.CRITICAL:
        return "ask"
    if mode == "semi":
        return "run" if risk is Risk.LOW else "ask"
    if mode == "autonomous":
        return "run" if risk is Risk.LOW or tool in auto_actions else "ask"
    return "ask"
