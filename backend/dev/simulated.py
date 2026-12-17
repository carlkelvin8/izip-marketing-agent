"""Development only. Stands in for a paid AI provider so the whole product can run without a key.

It returns fixed, clearly labelled text. Settings refuse to start with it in production."""

import json
import re
import uuid
from datetime import datetime, timedelta
from typing import Any

from izip_engine.llm import LLMReply, LLMRequest, ToolCall, Turn, Usage

LABEL = "[Simulated]"


def _data(payload: dict[str, Any]) -> LLMReply:
    return LLMReply(turn=Turn(role="assistant", text=json.dumps(payload)), usage=Usage(), stop="end", data=payload)


def _calls(*items: tuple[str, dict[str, Any]]) -> LLMReply:
    calls = [ToolCall(id=uuid.uuid4().hex, name=n, args=a) for n, a in items]
    return LLMReply(turn=Turn(role="assistant", calls=calls), usage=Usage(), stop="tools")


class SimulatedProvider:
    name = "simulated"

    def complete(self, request: LLMRequest, model: str) -> LLMReply:
        if request.purpose == "plan":
            return self._plan(request.turns[0].text.rsplit("\n", 1)[-1])
        if request.purpose == "evaluate":
            return _data(
                {
                    "objective_met": True,
                    "issues": [],
                    "fixes": [],
                    "learnings": [],
                    "summary": f"{LABEL} The recorded steps really ran. The text inside them is canned.",
                }
            )

        turn = sum(1 for t in request.turns if t.role == "assistant")
        if turn == 0:
            return self._strategy() if request.agent == "strategist" else self._posts()
        ids = re.findall(r"_id ([0-9a-f-]{36})", " ".join(r.content for r in request.turns[-1].results))
        if turn == 1 and ids:
            if request.agent == "strategist":
                return _calls(("activate_strategy", {"strategy_id": ids[0]}))
            day = datetime.now() + timedelta(days=2)
            return _calls(
                *[
                    ("schedule_content", {"content_id": i, "local_time": f"{day + timedelta(days=n):%Y-%m-%d}T09:00"})
                    for n, i in enumerate(ids)
                ]
            )
        return LLMReply(
            turn=Turn(role="assistant", text=f"{LABEL} Finished the canned steps."), usage=Usage(), stop="end"
        )

    def _plan(self, objective: str) -> LLMReply:
        tasks = []
        if not objective.strip().endswith("?"):
            tasks = [{"agent": "strategist" if "strateg" in objective.lower() else "content", "objective": objective}]
        return _data(
            {
                "reply": f"{LABEL} No AI provider is connected, so this is a canned answer.",
                "rationale": f"{LABEL} Fixed plan used for development.",
                "remember": [],
                "tasks": tasks,
            }
        )

    def _strategy(self) -> LLMReply:
        return _calls(
            (
                "propose_strategy",
                {
                    "title": f"{LABEL} Sample strategy",
                    "summary": f"{LABEL} Canned text that shows the layout of a strategy.",
                    "segments": [{"name": "Sample segment", "need": "Sample need", "message": "Sample message"}],
                    "channels": [{"channel": "facebook", "purpose": "Sample purpose", "posts_per_week": 3}],
                    "pillars": ["Sample theme"],
                    "kpis": [{"name": "Sample KPI", "target": "Sample", "how_measured": "Sample"}],
                    "campaigns": [],
                    "assumptions": ["Everything here is simulated"],
                },
            )
        )

    def _posts(self) -> LLMReply:
        return _calls(
            *[
                (
                    "draft_content",
                    {
                        "channel": channel,
                        "title": f"{LABEL} Sample {channel} post {uuid.uuid4().hex[:4]}",
                        # Random words keep the duplicate check from rejecting the second run.
                        "body": f"{LABEL} Canned text. Connect an AI provider for real content. {' '.join(uuid.uuid4().hex for _ in range(5))}",
                        "hashtags": ["Simulated"],
                        "visual_brief": "No brief: simulated",
                        "language": "en",
                    },
                )
                for channel in ("facebook", "linkedin")
            ]
        )
