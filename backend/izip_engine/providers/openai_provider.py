"""OpenAI through the official SDK (Responses API). Nothing is stored at the provider."""

import json
from typing import Any

import openai

from ..llm import LLMReply, LLMRequest, ProviderError, ToolCall, Turn, Usage
from .common import TIMEOUT_SECONDS, parse_object, retryable_status


class OpenAIProvider:
    name = "openai"

    def __init__(self, client: openai.OpenAI) -> None:
        self._client = client

    @classmethod
    def from_key(cls, api_key: str) -> "OpenAIProvider":
        return cls(openai.OpenAI(api_key=api_key, timeout=TIMEOUT_SECONDS, max_retries=1))

    def complete(self, request: LLMRequest, model: str) -> LLMReply:
        options: dict[str, Any] = {}
        if request.tools:
            options["tools"] = [
                {
                    "type": "function",
                    "name": t.name,
                    "description": t.description,
                    "parameters": t.json_schema,
                    "strict": False,
                }
                for t in request.tools
            ]
        if request.output_model:
            schema = openai.pydantic_function_tool(request.output_model)["function"]["parameters"]
            options["text"] = {
                "format": {
                    "type": "json_schema",
                    "name": request.output_model.__name__,
                    "schema": schema,
                    "strict": True,
                }
            }
        items: Any = [item for turn in request.turns for item in self._items(turn)]
        try:
            response = self._client.responses.create(
                model=model,
                instructions=request.system,
                input=items,
                max_output_tokens=request.max_output_tokens,
                store=False,
                include=["reasoning.encrypted_content"],
                reasoning={"effort": "low" if request.tier == "light" else "medium"},
                **options,
            )
        except openai.APIConnectionError as error:  # includes timeouts
            raise ProviderError(f"openai: {type(error).__name__}", retryable=True, maybe_billed=True) from error
        except openai.APIStatusError as error:
            raise ProviderError(
                f"openai: HTTP {error.status_code}", retryable=retryable_status(error.status_code)
            ) from error

        calls: list[ToolCall] = []
        text, refused = "", False
        for item in response.output:
            if item.type == "function_call":
                args = parse_object(item.arguments)
                calls.append(
                    ToolCall(
                        id=item.call_id,
                        name=item.name,
                        args=args if args is not None else {"invalid_json": item.arguments[:200]},
                    )
                )
            elif item.type == "message":
                for part in item.content:
                    if part.type == "output_text":
                        text += part.text
                    else:
                        refused = True
        stop: Any = (
            "refusal" if refused else "length" if response.status == "incomplete" else "tools" if calls else "end"
        )
        usage = Usage()
        if used := response.usage:
            cached = used.input_tokens_details.cached_tokens
            written = getattr(used.input_tokens_details, "cache_write_tokens", 0) or 0
            usage = Usage(
                input_tokens=max(0, used.input_tokens - cached - written),
                cached_input_tokens=cached,
                cache_write_tokens=written,
                output_tokens=used.output_tokens,
            )
        return LLMReply(
            turn=Turn(
                role="assistant",
                text=text,
                calls=calls,
                native=[i.to_dict() for i in response.output],
                native_provider=self.name,
            ),
            usage=usage,
            stop=stop,
            data=parse_object(text) if request.output_model and stop == "end" else None,
        )

    def _items(self, turn: Turn) -> list[dict[str, Any]]:
        if turn.role == "user":
            return [{"role": "user", "content": turn.text}]
        if turn.role == "tool":
            return [
                {
                    "type": "function_call_output",
                    "call_id": r.call_id,
                    "output": r.content if r.ok else f"ERROR: {r.content}",
                }
                for r in turn.results
            ]
        if turn.native is not None and turn.native_provider == self.name:
            return turn.native
        items: list[dict[str, Any]] = [{"role": "assistant", "content": turn.text}] if turn.text else []
        return items + [
            {"type": "function_call", "call_id": c.id, "name": c.name, "arguments": json.dumps(c.args)}
            for c in turn.calls
        ]
