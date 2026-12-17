"""Tool definitions. A tool is a validated function plus a declared risk."""

from collections.abc import Callable, Iterable
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ValidationError

from .db import Tx
from .llm import ToolSpec
from .policy import Risk

__all__ = ["Registry", "Risk", "Target", "Tool", "ToolContext", "ToolError"]


class ToolError(Exception):
    """A problem the agent can read and act on. The message is shown to the model and to people."""


@dataclass(frozen=True)
class ToolContext:
    """org_id always comes from the job, never from the model."""

    tx: Tx
    org_id: UUID
    run_id: UUID | None
    agent: str


@dataclass(frozen=True)
class Target:
    """What a person is asked to approve, and the exact version they are shown."""

    title: str
    id: UUID | None = None
    version: int | None = None


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    args: type[BaseModel]
    risk: Risk
    run: Callable[[ToolContext, Any], str]
    describe: Callable[[ToolContext, Any], Target]

    def parse(self, raw: dict[str, Any]) -> BaseModel:
        try:
            return self.args.model_validate(raw)
        except ValidationError as error:
            problems = "; ".join(
                f"{'.'.join(map(str, e['loc'])) or 'input'}: {e['msg']}" for e in error.errors(include_input=False)[:5]
            )
            raise ToolError(f"Invalid input. {problems}") from None

    def spec(self) -> ToolSpec:
        return ToolSpec(name=self.name, description=self.description, json_schema=self.args.model_json_schema())


class Registry:
    def __init__(self, tools: Iterable[Tool]) -> None:
        self._tools = {t.name: t for t in tools}

    def __getitem__(self, name: str) -> Tool:
        return self._tools[name]

    def get(self, name: str) -> Tool | None:
        return self._tools.get(name)

    def __iter__(self):
        return iter(self._tools.values())
