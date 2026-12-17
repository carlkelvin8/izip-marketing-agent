"""Vendor adapters, checked against the real SDK clients with only HTTP replaced."""

import json

import anthropic
import httpx
import openai
import pytest
from pydantic import BaseModel

from izip_engine.llm import LLMRequest, ProviderError, ToolResult, ToolSpec, Turn
from izip_engine.providers.anthropic_provider import AnthropicProvider
from izip_engine.providers.openai_provider import OpenAIProvider


class Out(BaseModel):
    answer: str


TOOL = ToolSpec(
    name="note", description="d", json_schema={"type": "object", "properties": {"text": {"type": "string"}}}
)


def request(**kw):
    return LLMRequest(
        **{
            "agent": "a",
            "purpose": "p",
            "tier": "light",
            "system": "sys",
            "turns": [Turn(role="user", text="hi")],
            "tools": [TOOL],
            **kw,
        }
    )


def anthropic_with(handler):
    module = __import__(anthropic.DefaultHttpxClient.__mro__[1].__module__.split(".")[0])
    transport = module.MockTransport(lambda r: handler(r, module))
    return AnthropicProvider(
        anthropic.Anthropic(api_key="test", http_client=module.Client(transport=transport), max_retries=0)
    )


def openai_with(handler):
    module = __import__(openai.DefaultHttpxClient.__mro__[1].__module__.split(".")[0])
    transport = module.MockTransport(lambda r: handler(r, module))
    return OpenAIProvider(openai.OpenAI(api_key="test", http_client=module.Client(transport=transport), max_retries=0))


def a_message(content, stop="end_turn"):
    return {
        "id": "m",
        "type": "message",
        "role": "assistant",
        "model": "claude-haiku-5-5",
        "content": content,
        "stop_reason": stop,
        "stop_sequence": None,
        "usage": {
            "input_tokens": 10,
            "output_tokens": 5,
            "cache_read_input_tokens": 7,
            "cache_creation_input_tokens": 3,
        },
    }


def o_response(output, status="completed"):
    return {
        "id": "r",
        "object": "response",
        "created_at": 1,
        "model": "gpt-6-luna",
        "status": status,
        "output": output,
        "parallel_tool_calls": True,
        "tool_choice": "auto",
        "tools": [],
        "incomplete_details": {"reason": "max_output_tokens"} if status == "incomplete" else None,
        "usage": {
            "input_tokens": 20,
            "output_tokens": 5,
            "total_tokens": 25,
            "input_tokens_details": {"cached_tokens": 7, "cache_write_tokens": 3},
            "output_tokens_details": {"reasoning_tokens": 0},
        },
    }


def test_anthropic_tool_loop_replays_native_blocks_unchanged():
    sent = []
    blocks = [
        {"type": "thinking", "thinking": "", "signature": "sig"},
        {"type": "tool_use", "id": "t1", "name": "note", "input": {"text": "x"}},
    ]

    def handler(r, m):
        sent.append(json.loads(r.content))
        return m.Response(
            200, json=a_message(blocks, "tool_use") if len(sent) == 1 else a_message([{"type": "text", "text": "done"}])
        )

    provider = anthropic_with(handler)
    first = provider.complete(request(), "claude-haiku-5-5")
    assert first.stop == "tools" and first.turn.calls[0].args == {"text": "x"}
    assert (first.usage.input_tokens, first.usage.cached_input_tokens, first.usage.cache_write_tokens) == (10, 7, 3)
    saved = Turn.model_validate_json(first.turn.model_dump_json())
    turns = [
        Turn(role="user", text="hi"),
        saved,
        Turn(role="tool", results=[ToolResult(call_id="t1", content="no", ok=False)]),
    ]
    assert provider.complete(request(turns=turns), "claude-haiku-5-5").turn.text == "done"
    replay = sent[1]["messages"]
    assert [b["type"] for b in replay[1]["content"]] == ["thinking", "tool_use"] and replay[1]["content"][0][
        "signature"
    ] == "sig"
    assert replay[2]["content"][0]["is_error"] is True
    assert "tool_choice" not in sent[0] and "temperature" not in sent[0]


def test_openai_tool_loop_replays_native_items():
    sent = []
    call = {
        "type": "function_call",
        "id": "fc",
        "call_id": "t1",
        "name": "note",
        "arguments": '{"text":"x"}',
        "status": "completed",
    }
    text = {
        "type": "message",
        "id": "m",
        "role": "assistant",
        "status": "completed",
        "content": [{"type": "output_text", "text": "done", "annotations": []}],
    }

    def handler(r, m):
        sent.append(json.loads(r.content))
        return m.Response(200, json=o_response([call] if len(sent) == 1 else [text]))

    provider = openai_with(handler)
    first = provider.complete(request(), "gpt-6-luna")
    assert first.stop == "tools" and first.turn.calls[0].id == "t1"
    assert (first.usage.input_tokens, first.usage.cached_input_tokens, first.usage.cache_write_tokens) == (10, 7, 3)
    saved = Turn.model_validate_json(first.turn.model_dump_json())
    turns = [Turn(role="user", text="hi"), saved, Turn(role="tool", results=[ToolResult(call_id="t1", content="ok")])]
    assert provider.complete(request(turns=turns), "gpt-6-luna").turn.text == "done"
    assert [i.get("type", i.get("role")) for i in sent[1]["input"]] == ["user", "function_call", "function_call_output"]
    assert sent[0]["store"] is False


def test_structured_output_is_returned_as_data():
    body = '{"answer": "yes"}'
    a = anthropic_with(lambda r, m: m.Response(200, json=a_message([{"type": "text", "text": body}])))
    assert a.complete(request(tools=[], output_model=Out), "claude-haiku-5-5").data == {"answer": "yes"}
    msg = {
        "type": "message",
        "id": "m",
        "role": "assistant",
        "status": "completed",
        "content": [{"type": "output_text", "text": body, "annotations": []}],
    }
    o = openai_with(lambda r, m: m.Response(200, json=o_response([msg])))
    assert o.complete(request(tools=[], output_model=Out), "gpt-6-luna").data == {"answer": "yes"}


def test_malformed_tool_arguments_do_not_crash_the_run():
    call = {
        "type": "function_call",
        "id": "fc",
        "call_id": "t1",
        "name": "note",
        "arguments": '{"text":',
        "status": "completed",
    }
    reply = openai_with(lambda r, m: m.Response(200, json=o_response([call]))).complete(request(), "gpt-6-luna")
    assert "text" not in reply.turn.calls[0].args


def test_a_cut_off_answer_is_reported_as_such():
    a = anthropic_with(lambda r, m: m.Response(200, json=a_message([{"type": "text", "text": "{"}], "max_tokens")))
    reply = a.complete(request(tools=[], output_model=Out), "claude-haiku-5-5")
    assert reply.stop == "length" and reply.data is None
    o = openai_with(lambda r, m: m.Response(200, json=o_response([], "incomplete")))
    assert o.complete(request(), "gpt-6-luna").stop == "length"


@pytest.mark.parametrize("make,model", [(anthropic_with, "claude-haiku-5-5"), (openai_with, "gpt-6-luna")])
@pytest.mark.parametrize("status,retryable", [(400, False), (401, False), (429, True), (500, True), (529, True)])
def test_http_errors_are_classified(make, model, status, retryable):
    provider = make(lambda r, m: m.Response(status, json={"error": {"type": "e", "message": "m"}}))
    with pytest.raises(ProviderError) as caught:
        provider.complete(request(), model)
    assert (caught.value.retryable, caught.value.maybe_billed) == (retryable, False)


@pytest.mark.parametrize("make,model", [(anthropic_with, "claude-haiku-5-5"), (openai_with, "gpt-6-luna")])
def test_a_timeout_may_have_been_billed(make, model):
    def handler(r, m):
        raise m.ReadTimeout("slow", request=r)

    with pytest.raises(ProviderError) as caught:
        make(handler).complete(request(), model)
    assert caught.value.retryable and caught.value.maybe_billed
    assert httpx
