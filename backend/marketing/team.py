"""The marketing product on top of the engine: its agents and their tools."""

from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any, Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field

from izip_engine.runner import AgentSpec, Team
from izip_engine.tools import Registry, Risk, Target, Tool, ToolContext, ToolError
from izip_engine.untrusted import wrap

from .context import observe
from .knowledge import search
from .quality import check, clean_tags

Channel = Literal["facebook", "instagram", "linkedin", "x", "tiktok", "email", "blog"]


class Args(BaseModel):
    # Unknown fields are refused, so a model cannot smuggle in something like an org_id.
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


# ---------------------------------------------------------------- knowledge and memory
class SearchArgs(Args):
    query: str = Field(min_length=1, max_length=300, description="Key words to look for")


def search_knowledge(ctx: ToolContext, args: SearchArgs) -> str:
    found = search(ctx.tx, args.query)
    if not found:
        return "Nothing in the knowledge base matches. Do not guess the missing facts."
    return "\n\n".join(wrap(f"document {f['title']}", f["content"]) for f in found)


class RememberArgs(Args):
    text: str = Field(min_length=3, max_length=500)


def remember(ctx: ToolContext, args: RememberArgs) -> str:
    row = ctx.tx.execute(
        """insert into app.memories (org_id, run_id, kind, content, source) select %s, %s, 'learning', %s, 'agent'
           where not exists (select 1 from app.memories where org_id = %s and lower(content) = lower(%s)) returning id""",
        (ctx.org_id, ctx.run_id, args.text, ctx.org_id, args.text),
    ).fetchone()
    return "Remembered." if row else "Already known."


# ---------------------------------------------------------------- strategy
class Segment(Args):
    name: str
    need: str
    message: str


class ChannelPlan(Args):
    channel: Channel
    purpose: str
    posts_per_week: int = Field(ge=0, le=21)


class Kpi(Args):
    name: str
    target: str
    how_measured: str = Field(description="How a person can really check this number")


class Campaign(Args):
    name: str
    objective: str
    weeks: int = Field(ge=1, le=52)


class StrategyArgs(Args):
    title: str = Field(min_length=3, max_length=150)
    summary: str = Field(min_length=3, max_length=2000)
    segments: list[Segment] = Field(min_length=1, max_length=6)
    channels: list[ChannelPlan] = Field(min_length=1, max_length=7)
    pillars: list[str] = Field(min_length=1, max_length=8, description="Recurring content themes")
    kpis: list[Kpi] = Field(min_length=1, max_length=8)
    campaigns: list[Campaign] = Field(max_length=6)
    assumptions: list[str] = Field(max_length=10, description="Everything that was assumed rather than known")


def propose_strategy(ctx: ToolContext, args: StrategyArgs) -> str:
    body = args.model_dump(mode="json", exclude={"title", "summary"})
    row = ctx.tx.execute(
        "insert into app.strategies (org_id, run_id, title, summary, body) values (%s, %s, %s, %s, %s) returning id",
        (ctx.org_id, ctx.run_id, args.title, args.summary, Jsonb(body)),
    ).fetchone()
    assert row  # noqa: S101
    return f"Saved as a proposal with strategy_id {row['id']}. It is not active yet."


class ActivateArgs(Args):
    strategy_id: UUID


def describe_activation(ctx: ToolContext, args: ActivateArgs) -> Target:
    row = ctx.tx.execute(
        "select title from app.strategies where org_id = %s and id = %s and status <> 'active'",
        (ctx.org_id, args.strategy_id),
    ).fetchone()
    if row is None:
        raise ToolError("That strategy was not found or is already active.")
    return Target(f"Make “{row['title']}” the active strategy", args.strategy_id)


def activate_strategy(ctx: ToolContext, args: ActivateArgs) -> str:
    ctx.tx.execute(
        "update app.strategies set status = 'archived' where org_id = %s and status = 'active'", (ctx.org_id,)
    )
    ctx.tx.execute(
        "update app.strategies set status = 'active', activated_at = now() where org_id = %s and id = %s",
        (ctx.org_id, args.strategy_id),
    )
    return "The strategy is now active."


# ---------------------------------------------------------------- content
class ContentArgs(Args):
    channel: Channel
    title: str = Field(min_length=3, max_length=150, description="Internal name that tells items apart")
    body: str = Field(min_length=10, max_length=20000, description="The finished text without hashtags")
    hashtags: list[str] = Field(default_factory=list, max_length=15)
    visual_brief: str | None = Field(default=None, max_length=1000, description="What the picture or video should show")
    language: Literal["en", "fil", "taglish"]


def draft_content(ctx: ToolContext, args: ContentArgs) -> str:
    tags = clean_tags(args.hashtags)
    brand = ctx.tx.execute(
        "select prohibited_topics from app.brand_profiles where org_id = %s", (ctx.org_id,)
    ).fetchone()
    recent = ctx.tx.execute(
        "select body from app.content_items where org_id = %s and channel = %s order by created_at desc limit 50",
        (ctx.org_id, args.channel),
    ).fetchall()
    check(
        args.channel,
        args.title,
        args.body,
        tags,
        brand["prohibited_topics"] if brand else [],
        [r["body"] for r in recent],
    )
    row = ctx.tx.execute(
        """insert into app.content_items (org_id, run_id, channel, title, body, hashtags, visual_brief, language)
           values (%s, %s, %s, %s, %s, %s, %s, %s) returning id""",
        (ctx.org_id, ctx.run_id, args.channel, args.title, args.body, tags, args.visual_brief, args.language),
    ).fetchone()
    assert row  # noqa: S101
    return f"Draft saved with content_id {row['id']}."


class ScheduleArgs(Args):
    content_id: UUID
    local_time: datetime = Field(description="Local time of the business, for example 2026-12-20T09:00")


def _schedule_target(ctx: ToolContext, args: ScheduleArgs) -> tuple[dict[str, Any], datetime]:
    row = ctx.tx.execute(
        """select c.title, c.channel, c.version, o.timezone from app.content_items c
           join app.organizations o on o.id = c.org_id
           where c.org_id = %s and c.id = %s and c.status in ('draft', 'scheduled')""",
        (ctx.org_id, args.content_id),
    ).fetchone()
    if row is None:
        raise ToolError("That content item was not found, or it is already posted or archived.")
    when = args.local_time if args.local_time.tzinfo else args.local_time.replace(tzinfo=ZoneInfo(row["timezone"]))
    if when <= datetime.now(UTC):
        raise ToolError("The time must be in the future.")
    return row, when


def describe_schedule(ctx: ToolContext, args: ScheduleArgs) -> Target:
    row, when = _schedule_target(ctx, args)
    local = when.astimezone(ZoneInfo(row["timezone"]))
    return Target(
        f"Schedule “{row['title']}” on {row['channel']} for {local:%b} {local.day}, {local.year} at {local:%H:%M}",
        args.content_id,
        row["version"],
    )


def schedule_content(ctx: ToolContext, args: ScheduleArgs) -> str:
    _, when = _schedule_target(ctx, args)
    ctx.tx.execute(
        "update app.content_items set status = 'scheduled', scheduled_for = %s where org_id = %s and id = %s",
        (when, ctx.org_id, args.content_id),
    )
    return "Placed on the calendar. A person still has to post it: no social account is connected yet."


def titled(text: str) -> Callable[[ToolContext, Any], Target]:
    return lambda ctx, args: Target(text.format(args=args)[:300])


TOOLS = [
    Tool(
        "search_knowledge",
        "Search the documents this business uploaded (prices, products, guidelines).",
        SearchArgs,
        Risk.DRAFT,
        search_knowledge,
        titled("Searched documents for “{args.query}”"),
    ),
    Tool(
        "remember",
        "Keep a lasting lesson or fact for future work.",
        RememberArgs,
        Risk.LOW,
        remember,
        titled("Remember: {args.text}"),
    ),
    Tool(
        "propose_strategy",
        "Save a complete marketing strategy as a proposal. Returns its strategy_id.",
        StrategyArgs,
        Risk.DRAFT,
        propose_strategy,
        titled("Wrote strategy “{args.title}”"),
    ),
    Tool(
        "activate_strategy",
        "Make a proposed strategy the active one, replacing the current one.",
        ActivateArgs,
        Risk.MEDIUM,
        activate_strategy,
        describe_activation,
    ),
    Tool(
        "draft_content",
        "Save one finished piece of content as a draft. Returns its content_id.",
        ContentArgs,
        Risk.DRAFT,
        draft_content,
        titled("Drafted “{args.title}” for {args.channel}"),
    ),
    Tool(
        "schedule_content",
        "Place a draft on the content calendar.",
        ScheduleArgs,
        Risk.MEDIUM,
        schedule_content,
        describe_schedule,
    ),
]
# What an administrator may pre-authorize in autonomous mode.
AUTHORIZABLE = {t.name: t.description for t in TOOLS if t.risk in (Risk.MEDIUM, Risk.HIGH)}

HONESTY = (
    "Use only facts from the business profile, memory and knowledge base. Never invent prices, promotions, statistics, "
    "reviews, awards, certifications or results. If an important fact is missing, work around it and name it in your "
    "final account."
)

AGENTS = [
    AgentSpec(
        "strategist",
        "Sets marketing strategy: customer segments, channels, themes, campaigns and measurable goals. Does not write posts.",
        "deep",
        "You are a senior marketing strategist for small and medium businesses, mostly in the Philippines. Make a strategy "
        "that a team of one or two people can really carry out with the stated budget. Choose few channels and say what each "
        "is for. Every KPI must be something this business can measure itself. List every assumption. Save the strategy with "
        "propose_strategy, then request activate_strategy for it. " + HONESTY,
        ("search_knowledge", "propose_strategy", "activate_strategy"),
    ),
    AgentSpec(
        "content",
        "Writes finished content (social posts, emails, articles, video scripts) and places it on the content calendar.",
        "standard",
        "You are a marketing copywriter who sounds like the brand, not like an AI. Open with something specific to this "
        "business and its customers. Plain, concrete words; one idea and one clear next step per item; no empty hype, no "
        "emoji unless the brand preferences ask for them. Adapt each item to its channel instead of reposting one text "
        "everywhere. Filipino and Taglish must read the way people really talk. Check the knowledge base before naming "
        "prices or product details. Save each item with draft_content. If a calendar or times are wanted, also call "
        "schedule_content with sensible, spread-out times. " + HONESTY,
        ("search_knowledge", "draft_content", "schedule_content"),
    ),
]


def marketing_team() -> Team:
    return Team(
        agents=AGENTS,
        tools=Registry(TOOLS),
        observe=observe,
        product="Izip Marketing Agent, a digital marketing employee for one business",
    )
