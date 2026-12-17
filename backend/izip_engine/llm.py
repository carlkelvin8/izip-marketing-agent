"""Provider neutral message types. Nothing outside izip_engine.providers knows a vendor SDK."""

from typing import Any, Literal, Protocol

from pydantic import BaseModel, Field

Tier = Literal["light", "standard", "deep"]


class ToolCall(BaseModel):
    id: str
    name: str
    args: dict[str, Any]


class ToolResult(BaseModel):
    call_id: str
    content: str
    ok: bool = True


class Turn(BaseModel):
    role: Literal["user", "assistant", "tool"]
    text: str = ""
    calls: list[ToolCall] = Field(default_factory=list)
    results: list[ToolResult] = Field(default_factory=list)
    # The vendor's own content blocks, replayed unchanged to the same vendor because
    # reasoning models reject or lose edited history.
    native: list[dict[str, Any]] | None = None
    native_provider: str | None = None


class ToolSpec(BaseModel):
    name: str
    description: str
    json_schema: dict[str, Any]


class LLMRequest(BaseModel):
    agent: str
    purpose: str
    tier: Tier
    system: str
    turns: list[Turn]
    tools: list[ToolSpec] = Field(default_factory=list)
    output_model: type[BaseModel] | None = None
    max_output_tokens: int = 8000

    def estimated_input_tokens(self) -> int:
        """Deliberately high (3 characters per token) so a reservation is rarely exceeded."""
        size = len(self.system) + sum(len(t.model_dump_json()) for t in self.turns)
        size += sum(len(t.model_dump_json()) for t in self.tools)
        if self.output_model:
            size += len(str(self.output_model.model_json_schema()))
        return size // 3 + 100


class Usage(BaseModel):
    input_tokens: int = 0  # uncached only
    cached_input_tokens: int = 0
    cache_write_tokens: int = 0
    output_tokens: int = 0


class LLMReply(BaseModel):
    turn: Turn
    usage: Usage
    stop: Literal["end", "tools", "length", "refusal"]
    data: dict[str, Any] | None = None  # set when the request had an output_model


class ProviderError(Exception):
    """retryable: worth trying again later. maybe_billed: the outcome is unknown (a timeout,
    a dropped connection), so the reservation must stay on the ledger."""

    def __init__(self, message: str, *, retryable: bool, maybe_billed: bool = False) -> None:
        super().__init__(message)
        self.retryable = retryable
        self.maybe_billed = maybe_billed


class Provider(Protocol):
    name: str

    def complete(self, request: LLMRequest, model: str) -> LLMReply: ...
