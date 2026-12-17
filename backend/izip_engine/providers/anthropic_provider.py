"""Claude through the official SDK (Messages API)."""

from typing import Any

import anthropic

from ..llm import LLMReply, LLMRequest, ProviderError, ToolCall, Turn, Usage
from .common import TIMEOUT_SECONDS, parse_object, retryable_status

STOPS = {
    "end_turn": "end",
    "stop_sequence": "end",
    "tool_use": "tools",
    "max_tokens": "length",
    "model_context_window_exceeded": "length",
    "refusal": "refusal",
}


class AnthropicProvider:
    name = "anthropic"

    def __init__(self, client: anthropic.Anthropic) -> None:
        self._client = client

    @classmethod
    def from_key(cls, api_key: str) -> "AnthropicProvider":
        return cls(anthropic.Anthropic(api_key=api_key, timeout=TIMEOUT_SECONDS, max_retries=1))

    def complete(self, request: LLMRequest, model: str) -> LLMReply:
        output: dict[str, Any] = {"effort": "low" if request.tier == "light" else "medium"}
        if request.output_model:
            output["format"] = {"type": "json_schema", "schema": anthropic.transform_schema(request.output_model)}
        options: dict[str, Any] = {
            "output_config": output,
            "cache_control": {"type": "ephemeral"},  # a growing tool loop re-reads its prefix at a discount
        }
        if request.tools:
            options["tools"] = [
                {"name": t.name, "description": t.description, "input_schema": t.json_schema} for t in request.tools
            ]
        try:
            message = self._client.messages.create(
                model=model,
                max_tokens=request.max_output_tokens,
                system=request.system,
                messages=[self._message(t) for t in request.turns],
                **options,
            )
        except anthropic.APIConnectionError as error:  # includes timeouts
            raise ProviderError(f"anthropic: {type(error).__name__}", retryable=True, maybe_billed=True) from error
        except anthropic.APIStatusError as error:
            raise ProviderError(
                f"anthropic: HTTP {error.status_code}", retryable=retryable_status(error.status_code)
            ) from error

        text = "".join(b.text for b in message.content if b.type == "text")
        calls = [ToolCall(id=b.id, name=b.name, args=dict(b.input)) for b in message.content if b.type == "tool_use"]
        stop: Any = STOPS.get(message.stop_reason or "", "end")
        used = message.usage
        return LLMReply(
            turn=Turn(
                role="assistant",
                text=text,
                calls=calls,
                native=[b.to_dict() for b in message.content],
                native_provider=self.name,
            ),
            usage=Usage(
                input_tokens=used.input_tokens,
                cached_input_tokens=used.cache_read_input_tokens or 0,
                cache_write_tokens=used.cache_creation_input_tokens or 0,
                output_tokens=used.output_tokens,
            ),
            stop=stop,
            data=parse_object(text) if request.output_model and stop == "end" else None,
        )

    def _message(self, turn: Turn) -> Any:
        if turn.role == "user":
            return {"role": "user", "content": turn.text}
        if turn.role == "tool":
            return {
                "role": "user",
                "content": [
                    {"type": "tool_result", "tool_use_id": r.call_id, "content": r.content, "is_error": not r.ok}
                    for r in turn.results
                ],
            }
        if turn.native is not None and turn.native_provider == self.name:
            return {"role": "assistant", "content": turn.native}
        blocks: list[dict[str, Any]] = [{"type": "text", "text": turn.text}] if turn.text else []
        blocks += [{"type": "tool_use", "id": c.id, "name": c.name, "input": c.args} for c in turn.calls]
        return {"role": "assistant", "content": blocks}
