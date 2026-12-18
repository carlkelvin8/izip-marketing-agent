"""All product endpoints. Each one opens a transaction as the signed in user, checks the role,
and lets row level security enforce the tenant a second time."""

from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from uuid import UUID
from zoneinfo import available_timezones

from fastapi import APIRouter, Header, Query, Response
from psycopg import sql
from psycopg.types.json import Jsonb
from pydantic import AfterValidator, AwareDatetime, Field, HttpUrl, field_validator

from izip_engine.budget import SPENT
from izip_engine.db import Tx
from izip_engine.tools import ToolError
from marketing.knowledge import chunk
from marketing.quality import check, clean_tags
from marketing.team import AUTHORIZABLE, Channel

from .core import ROLES, ApiError, Body, Config, Db, Paging, User, camel, no_control_characters, require

router = APIRouter()
Json = dict[str, Any]

RUNS_PER_HOUR = 30
MAX_DOCUMENTS = 200
MAX_MEMORIES = 1000

Text = Annotated[str, AfterValidator(no_control_characters)]
Short = Annotated[Text, Field(max_length=200)]
Long = Annotated[Text, Field(max_length=4000)]
Items = Annotated[list[Annotated[Text, Field(min_length=1, max_length=120)]], Field(max_length=30)]
Language = Literal["en", "fil", "taglish"]
Micros = Annotated[int, Field(ge=0, le=1_000_000_000)]


def audit(tx: Tx, org_id: UUID, user: UUID, action: str, target: UUID | None = None, **detail: Any) -> None:
    tx.execute(
        "insert into app.audit_log (org_id, actor_type, actor_id, action, target_id, detail) values (%s, 'user', %s, %s, %s, %s)",
        (org_id, str(user), action, target, Jsonb(detail)),
    )


def update(tx: Tx, table: str, changes: Json, where: Json) -> Json | None:
    """Partial update. Names come from our own models and are quoted; values are parameters."""
    if not changes:
        raise ApiError(422, "nothing_to_change", "Send at least one field to change.")
    query = sql.SQL("update app.{} set {} where {} returning *").format(
        sql.Identifier(table),
        sql.SQL(", ").join(sql.SQL("{} = %s").format(sql.Identifier(k)) for k in changes),
        sql.SQL(" and ").join(sql.SQL("{} = %s").format(sql.Identifier(k)) for k in where),
    )
    return tx.execute(query, (*changes.values(), *where.values())).fetchone()


# ================================================================ account and organizations
@router.get("/me")
def me(user: User, db: Db) -> Json:
    with db.as_user(user) as tx:
        rows = tx.execute(
            """select o.id, o.name, m.role, b.onboarding_completed_at is not null as is_onboarded
               from app.memberships m join app.organizations o on o.id = m.org_id
               join app.brand_profiles b on b.org_id = o.id where m.user_id = %s order by o.created_at""",
            (user,),
        ).fetchall()
    return {"id": user, "organizations": [camel(r) for r in rows]}


class NewOrg(Body):
    name: Annotated[Text, Field(min_length=1, max_length=120)]
    timezone: str = "Asia/Manila"

    @field_validator("timezone")
    @classmethod
    def _known(cls, value: str) -> str:
        if value not in available_timezones():
            raise ValueError("unknown time zone")
        return value


@router.post("/orgs", status_code=201)
def create_org(body: NewOrg, user: User, db: Db) -> Json:
    with db.as_user(user) as tx:
        owned = tx.execute("select count(*) as n from app.organizations where created_by = %s", (user,)).fetchone()
        if owned and owned["n"] >= 3:
            raise ApiError(409, "organization_limit", "You can create up to 3 organizations.")
        row = tx.execute("select app.create_organization(%s, %s) as id", (body.name, body.timezone)).fetchone()
        return {"id": row["id"] if row else None, "name": body.name}


def usage(tx: Tx, org_id: UUID) -> Json:
    row = tx.execute(SPENT, (org_id,)).fetchone()
    assert row  # noqa: S101
    return {
        "todayMicros": row["today"],
        "dailyLimitMicros": row["daily_limit_micros"],
        "monthMicros": row["month"],
        "monthLimitMicros": min(row["monthly_limit_micros"], row["ai_monthly_cap_micros"]),
        "planCapMicros": row["ai_monthly_cap_micros"],
        "planName": row["plan_name"],
    }


@router.get("/orgs/{org_id}")
def get_org(org_id: UUID, user: User, db: Db, config: Config) -> Json:
    with db.as_user(user) as tx:
        role = require(tx, org_id, user)
        org = tx.execute(
            """select id, name, timezone, autonomy_mode, auto_actions, automation_paused, run_limit_micros, daily_limit_micros,
                 monthly_limit_micros, created_at from app.organizations where id = %s""",
            (org_id,),
        ).fetchone()
        counts = tx.execute(
            """select (select count(*) from app.approvals where org_id = %(o)s and status = 'pending') as pending_approvals,
                 (select count(*) from app.agent_runs where org_id = %(o)s and status in ('queued', 'running')) as active_runs,
                 (select count(*) from app.content_items where org_id = %(o)s and status = 'scheduled' and scheduled_for < now())
                   as overdue_content,
                 (select count(*) from app.content_items where org_id = %(o)s and status = 'scheduled'
                   and scheduled_for between now() and now() + interval '7 days') as upcoming_content""",
            {"o": org_id},
        ).fetchone()
        seen = tx.execute("select app.worker_last_seen() > now() - interval '90 seconds' as ok").fetchone()
        strategy = tx.execute(
            "select id, title from app.strategies where org_id = %s and status = 'active'", (org_id,)
        ).fetchone()
        assert org and counts  # noqa: S101
        modes = {"none": "not_configured", "simulated": "simulated"}
        return {
            **camel(org),
            "role": role,
            "counts": camel(counts),
            "usage": usage(tx, org_id),
            "isWorkerOnline": bool(seen and seen["ok"]),
            "aiMode": modes.get(config.llm_provider, "ready"),
            "activeStrategy": camel(strategy) if strategy else None,
            "authorizableActions": [{"name": k, "description": v} for k, v in AUTHORIZABLE.items()],
        }


class OrgChanges(Body):
    name: Annotated[Text, Field(min_length=1, max_length=120)] | None = None
    autonomy_mode: Literal["manual", "semi", "autonomous"] | None = None
    auto_actions: list[str] | None = None
    run_limit_micros: Annotated[int, Field(ge=10_000, le=20_000_000)] | None = None
    daily_limit_micros: Micros | None = None
    monthly_limit_micros: Micros | None = None

    @field_validator("auto_actions")
    @classmethod
    def _authorizable(cls, value: list[str] | None) -> list[str] | None:
        if value and set(value) - set(AUTHORIZABLE):
            raise ValueError("contains an action that cannot be authorized in advance")
        return value


@router.patch("/orgs/{org_id}")
def change_org(org_id: UUID, body: OrgChanges, user: User, db: Db) -> Json:
    changes = body.model_dump(exclude_unset=True, exclude_none=True)
    with db.as_user(user) as tx:
        require(tx, org_id, user, "admin")
        update(tx, "organizations", changes, {"id": org_id})
        audit(tx, org_id, user, "settings.changed", org_id, **changes)
    return {"id": org_id, **body.model_dump(exclude_unset=True, exclude_none=True, by_alias=True)}


class Pause(Body):
    is_paused: bool


@router.put("/orgs/{org_id}/pause")
def pause(org_id: UUID, body: Pause, user: User, db: Db) -> Json:
    """Emergency stop. Running work stops before its next step and can be resumed."""
    with db.as_user(user) as tx:
        require(tx, org_id, user, "manager")
        tx.execute("select app.set_automation_paused(%s, %s)", (org_id, body.is_paused))
        audit(tx, org_id, user, "automation.paused" if body.is_paused else "automation.resumed", org_id)
    return {"isPaused": body.is_paused}


class DeleteOrg(Body):
    confirm_name: str


@router.delete("/orgs/{org_id}", status_code=204)
def delete_org(org_id: UUID, body: DeleteOrg, user: User, db: Db) -> None:
    with db.as_user(user) as tx:
        require(tx, org_id, user, "owner")
        row = tx.execute("select name from app.organizations where id = %s", (org_id,)).fetchone()
        if row is None or row["name"] != body.confirm_name:
            raise ApiError(422, "name_mismatch", "Type the organization name exactly to delete it.")
        tx.execute("delete from app.organizations where id = %s", (org_id,))


@router.get("/orgs/{org_id}/export")
def export(org_id: UUID, user: User, db: Db) -> Json:
    tables = {
        "memories": "id, kind, content, source, created_at",
        "documents": "id, title, content, created_at",
        "strategies": "*",
        "content_items": "*",
        "approvals": "*",
        "schedules": "*",
        "audit_log": "*",
        "agent_runs": "id, kind, trigger, objective, status, reply, error_message, created_at, finished_at",
        "agent_steps": "run_id, seq, agent, kind, tool, title, detail, ok, created_at",
    }
    with db.as_user(user) as tx:
        require(tx, org_id, user, "admin")
        result: Json = {
            "organization": tx.execute("select * from app.organizations where id = %s", (org_id,)).fetchone(),
            "brandProfile": tx.execute("select * from app.brand_profiles where org_id = %s", (org_id,)).fetchone(),
        }
        for table, columns in tables.items():
            rows = tx.execute(f"select {columns} from app.{table} where org_id = %s", (org_id,)).fetchall()
            result[next(iter(camel({table: 0})))] = rows
        audit(tx, org_id, user, "data.exported", org_id)
        return result


# ================================================================ business profile
class Profile(Body):
    industry: Short | None = None
    description: Long | None = None
    products: Long | None = None
    website: HttpUrl | None = None
    target_customers: Long | None = None
    location: Short | None = None
    objectives: Long | None = None
    monthly_budget_php: Annotated[int, Field(ge=0, le=1_000_000_000)] | None = None
    personality: Long | None = None
    colors: Annotated[list[Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")]], Field(max_length=8)] = []
    typography: Short | None = None
    language: Language = "en"
    competitors: Items = []
    prohibited_topics: Items = []
    social_accounts: Items = []
    content_preferences: Long | None = None
    is_onboarded: Literal[True] | None = None


@router.get("/orgs/{org_id}/profile")
def get_profile(org_id: UUID, user: User, db: Db) -> Json:
    with db.as_user(user) as tx:
        require(tx, org_id, user)
        row = tx.execute("select * from app.brand_profiles where org_id = %s", (org_id,)).fetchone()
        assert row  # noqa: S101
        return camel(row)


@router.patch("/orgs/{org_id}/profile")
def change_profile(org_id: UUID, body: Profile, user: User, db: Db) -> Json:
    changes = body.model_dump(exclude_unset=True)
    if changes.get("website"):
        changes["website"] = str(changes["website"])
    if changes.pop("is_onboarded", None):
        changes["onboarding_completed_at"] = datetime.now(UTC)
    with db.as_user(user) as tx:
        require(tx, org_id, user, "manager")
        row = update(tx, "brand_profiles", changes, {"org_id": org_id})
        audit(tx, org_id, user, "profile.changed", org_id, fields=sorted(changes))
        assert row  # noqa: S101
        return camel(row)


# ================================================================ agent runs
RUN = """r.id, r.kind, r.trigger, r.objective, r.status, r.reply, r.error_code, r.error_message, r.budget_micros, r.cancel_requested,
  r.created_at, r.started_at, r.finished_at, (r.state->>'objective_met')::boolean as is_objective_met,
  (select coalesce(sum(cost_micros), 0)::bigint from app.llm_calls c where c.org_id = r.org_id and c.run_id = r.id) as cost_micros"""


class NewRun(Body):
    objective: Annotated[Text, Field(min_length=1, max_length=4000)]


@router.post("/orgs/{org_id}/runs", status_code=201)
def start_run(
    org_id: UUID,
    body: NewRun,
    user: User,
    db: Db,
    config: Config,
    response: Response,
    idempotency_key: Annotated[str | None, Header(max_length=100)] = None,
) -> Json:
    with db.as_user(user) as tx:
        require(tx, org_id, user, "editor")
        if config.llm_provider == "none":
            raise ApiError(503, "ai_not_configured", "No AI provider is connected yet, so the agent cannot work.")
        recent = tx.execute(
            """select count(*) as n from app.agent_runs where org_id = %s and trigger = 'user'
               and created_at > now() - interval '1 hour'""",
            (org_id,),
        ).fetchone()
        if recent and recent["n"] >= RUNS_PER_HOUR:
            raise ApiError(429, "rate_limited", f"At most {RUNS_PER_HOUR} requests per hour. Please try again later.")
        key = f"user:{idempotency_key}" if idempotency_key else None
        row = tx.execute(
            """insert into app.agent_runs (org_id, trigger, objective, budget_micros, idempotency_key, created_by)
               select id, 'user', %s, run_limit_micros, %s, %s from app.organizations where id = %s
               on conflict (org_id, idempotency_key) do nothing returning id, objective, status""",
            (body.objective, key, user, org_id),
        ).fetchone()
        if row is None:
            row = tx.execute(
                "select id, objective, status from app.agent_runs where org_id = %s and idempotency_key = %s",
                (org_id, key),
            ).fetchone()
            if row is None or row["objective"] != body.objective:
                raise ApiError(422, "idempotency_key_reused", "This key was already used for a different request.")
            response.status_code = 200
            return camel(row)
        tx.execute("select app.enqueue_job(%s, 'run', %s)", (org_id, row["id"]))
        audit(tx, org_id, user, "run.requested", row["id"])
        return camel(row)


RUN_STATES = {"active": ["queued", "running"], "done": ["succeeded"], "stopped": ["failed", "cancelled"]}


@router.get("/orgs/{org_id}/runs")
def list_runs(
    org_id: UUID, user: User, db: Db, page: Paging, state: Literal["active", "done", "stopped"] | None = None
) -> Json:
    """state narrows the list: active is queued or running, stopped is failed or cancelled."""
    statuses = RUN_STATES[state] if state else None
    with db.as_user(user) as tx:
        require(tx, org_id, user)
        return page.of(
            tx,
            RUN,
            "app.agent_runs r where r.org_id = %s and (%s::text[] is null or r.status::text = any(%s::text[]))",
            (org_id, statuses, statuses),
            "r.created_at desc, r.id",
        )


@router.get("/orgs/{org_id}/runs/{run_id}")
def get_run(org_id: UUID, run_id: UUID, user: User, db: Db) -> Json:
    with db.as_user(user) as tx:
        require(tx, org_id, user)
        key = (org_id, run_id)
        run = tx.execute(f"select {RUN} from app.agent_runs r where r.org_id = %s and r.id = %s", key).fetchone()
        if run is None:
            raise ApiError(404, "not_found", "That run was not found.")
        steps = tx.execute(
            """select seq, agent, kind, tool, title, detail, ok, created_at from app.agent_steps
                              where org_id = %s and run_id = %s order by seq""",
            key,
        ).fetchall()
        content = tx.execute(
            """select id, channel, title, status, scheduled_for from app.content_items
                                where org_id = %s and run_id = %s order by created_at""",
            key,
        ).fetchall()
        strategies = tx.execute(
            "select id, title, status from app.strategies where org_id = %s and run_id = %s", key
        ).fetchall()
        approvals = tx.execute(
            """select id, title, status from app.approvals where org_id = %s and run_id = %s
                                  order by created_at""",
            key,
        ).fetchall()
        return {
            **camel(run),
            "steps": [camel(s) for s in steps],
            "content": [camel(c) for c in content],
            "strategies": [camel(s) for s in strategies],
            "approvals": [camel(a) for a in approvals],
        }


class CancelRun(Body):
    is_cancelled: Literal[True]


@router.patch("/orgs/{org_id}/runs/{run_id}")
def cancel_run(org_id: UUID, run_id: UUID, body: CancelRun, user: User, db: Db) -> Json:
    with db.as_user(user) as tx:
        require(tx, org_id, user, "editor")
        # A queued run ends now; a running one ends before its next step.
        row = tx.execute(
            """update app.agent_runs set cancel_requested = true,
                 status = case when status = 'queued' then 'cancelled' else status end,
                 finished_at = case when status = 'queued' then now() end
               where org_id = %s and id = %s and status in ('queued', 'running') returning id, status, cancel_requested""",
            (org_id, run_id),
        ).fetchone()
        if row is None:
            raise ApiError(409, "already_finished", "That run has already finished.")
        audit(tx, org_id, user, "run.cancelled", run_id)
        return camel(row)


# ================================================================ approvals
APPROVAL = """a.id, a.run_id, a.agent, a.tool, a.args, a.risk, a.title, a.status, a.decided_at, a.decision_note, a.result, a.created_at,
  case a.tool
    when 'schedule_content' then (select to_jsonb(p) from (select c.channel, c.title, c.body, c.hashtags, c.visual_brief as "visualBrief"
      from app.content_items c where c.org_id = a.org_id and c.id = a.target_id) p)
    when 'activate_strategy' then (select to_jsonb(p) from (select s.title, s.summary, s.body as plan
      from app.strategies s where s.org_id = a.org_id and s.id = a.target_id) p) end as preview"""


@router.get("/orgs/{org_id}/approvals")
def list_approvals(
    org_id: UUID,
    user: User,
    db: Db,
    page: Paging,
    status: Literal["pending", "approved", "rejected", "executed", "failed", "superseded"] | None = None,
) -> Json:
    with db.as_user(user) as tx:
        require(tx, org_id, user)
        return page.of(
            tx,
            APPROVAL,
            "app.approvals a where a.org_id = %s and (%s::text is null or a.status::text = %s)",
            (org_id, status, status),
            "a.created_at desc, a.id",
        )


class Decision(Body):
    decision: Literal["approve", "reject"]
    note: Long | None = None


@router.patch("/orgs/{org_id}/approvals/{approval_id}")
def decide(org_id: UUID, approval_id: UUID, body: Decision, user: User, db: Db) -> Json:
    status = "approved" if body.decision == "approve" else "rejected"
    with db.as_user(user) as tx:
        require(tx, org_id, user, "manager")
        row = tx.execute(
            """update app.approvals set status = %s, decided_by = %s, decided_at = now(), decision_note = %s
               where org_id = %s and id = %s and status = 'pending' returning id, title, status, decision_note""",
            (status, user, body.note, org_id, approval_id),
        ).fetchone()
        if row is None:
            raise ApiError(409, "already_decided", "This request was already decided or is no longer valid.")
        if status == "approved":
            tx.execute("select app.enqueue_job(%s, 'approval', %s)", (org_id, approval_id))
        audit(tx, org_id, user, f"approval.{status}", approval_id, title=row["title"])
        return camel(row)


# ================================================================ content
CONTENT = """id, run_id, channel, title, body, hashtags, visual_brief, language, status, scheduled_for, posted_at, posted_url, version,
  created_at, updated_at"""


@router.get("/orgs/{org_id}/content")
def list_content(
    org_id: UUID,
    user: User,
    db: Db,
    page: Paging,
    status: Literal["draft", "scheduled", "posted", "archived"] | None = None,
    start: Annotated[AwareDatetime | None, Query(alias="from")] = None,
    end: Annotated[AwareDatetime | None, Query(alias="to")] = None,
) -> Json:
    """With from and to this is the calendar: items planned in that window."""
    with db.as_user(user) as tx:
        require(tx, org_id, user)
        return page.of(
            tx,
            CONTENT,
            """app.content_items where org_id = %s and (%s::text is null or status = %s)
              and (%s::timestamptz is null or scheduled_for >= %s) and (%s::timestamptz is null or scheduled_for < %s)""",
            (org_id, status, status, start, start, end, end),
            "created_at desc, id" if start is None else "scheduled_for, id",
        )


class ContentChanges(Body):
    channel: Channel | None = None
    title: Annotated[Text, Field(min_length=1, max_length=200)] | None = None
    body: Annotated[Text, Field(min_length=1, max_length=20_000)] | None = None
    hashtags: Annotated[list[Annotated[str, Field(min_length=1, max_length=60)]], Field(max_length=30)] | None = None
    visual_brief: Long | None = None
    status: Literal["draft", "scheduled", "posted", "archived"] | None = None
    scheduled_for: AwareDatetime | None = None
    posted_url: HttpUrl | None = None


# Posted is a record of what happened, so nothing leaves it.
NEXT_STATUS = {
    "draft": {"scheduled", "posted", "archived"},
    "scheduled": {"draft", "posted", "archived"},
    "archived": {"draft"},
    "posted": set(),
}


@router.patch("/orgs/{org_id}/content/{content_id}")
def change_content(org_id: UUID, content_id: UUID, body: ContentChanges, user: User, db: Db) -> Json:
    changes = body.model_dump(exclude_unset=True)
    with db.as_user(user) as tx:
        role = require(tx, org_id, user, "editor")
        item = tx.execute(
            "select * from app.content_items where org_id = %s and id = %s for update", (org_id, content_id)
        ).fetchone()
        if item is None:
            raise ApiError(404, "not_found", "That content item was not found.")
        is_manager = ROLES.index(role) >= ROLES.index("manager")
        edits = {k: v for k, v in changes.items() if k in ("channel", "title", "body", "hashtags", "visual_brief")}
        target = changes.get("status") or item["status"]
        if target != item["status"] and target not in NEXT_STATUS[item["status"]]:
            raise ApiError(409, "not_allowed", f"An item that is {item['status']} cannot become {target}.")
        if changes.get("scheduled_for") and target != "scheduled":
            raise ApiError(422, "not_scheduled", "A time can only be set together with the scheduled status.")

        if edits:
            if item["status"] in ("posted", "archived"):
                raise ApiError(409, "not_editable", f"This item is {item['status']}, so its text cannot change.")
            if "hashtags" in edits:
                edits["hashtags"] = clean_tags(edits["hashtags"] or [])
            merged = {**item, **edits}
            brand = tx.execute(
                "select prohibited_topics from app.brand_profiles where org_id = %s", (org_id,)
            ).fetchone()
            try:
                check(
                    merged["channel"],
                    merged["title"],
                    merged["body"],
                    merged["hashtags"],
                    brand["prohibited_topics"] if brand else [],
                    [],
                )
            except ToolError as error:
                raise ApiError(422, "content_rejected", str(error)) from None
            if item["status"] == "scheduled" and not is_manager:
                target = "draft"  # what was approved is no longer what would go out
        result: Json = {**edits, "status": target}

        if target == "scheduled" and (item["status"] != "scheduled" or "scheduled_for" in changes):
            if not is_manager:
                raise ApiError(403, "forbidden", "Scheduling needs the manager role or higher.")
            when = changes.get("scheduled_for") or item["scheduled_for"]
            if when is None or when <= datetime.now(UTC):
                raise ApiError(422, "invalid_time", "Choose a time in the future.")
            result["scheduled_for"] = when
        elif target == "posted" and item["status"] != "posted":
            if not is_manager:
                raise ApiError(403, "forbidden", "Marking as posted needs the manager role or higher.")
            result["posted_at"] = datetime.now(UTC)
            if body.posted_url:
                result["posted_url"] = str(body.posted_url)
        elif target == "draft":
            result["scheduled_for"] = None

        row = update(tx, "content_items", result, {"org_id": org_id, "id": content_id})
        assert row  # noqa: S101
        audit(
            tx,
            org_id,
            user,
            "content.changed",
            content_id,
            title=row["title"],
            status=row["status"],
            fields=sorted(edits),
        )
        return camel(row)


@router.get("/orgs/{org_id}/strategies")
def list_strategies(org_id: UUID, user: User, db: Db, page: Paging) -> Json:
    with db.as_user(user) as tx:
        require(tx, org_id, user)
        return page.of(
            tx,
            "id, run_id, title, summary, body, status, created_at, activated_at",
            "app.strategies where org_id = %s",
            (org_id,),
            "(status = 'active') desc, created_at desc, id",
        )


# ================================================================ memory and knowledge
Kind = Literal["fact", "preference", "instruction", "learning"]
MEMORY = "id, kind, content, source, run_id, created_at, updated_at"


class NewMemory(Body):
    kind: Literal["fact", "preference", "instruction"]
    content: Annotated[Text, Field(min_length=1, max_length=2000)]


class MemoryChanges(Body):
    content: Annotated[Text, Field(min_length=1, max_length=2000)]


@router.get("/orgs/{org_id}/memories")
def list_memories(org_id: UUID, user: User, db: Db, page: Paging, kind: Kind | None = None) -> Json:
    with db.as_user(user) as tx:
        require(tx, org_id, user)
        return page.of(
            tx,
            MEMORY,
            "app.memories where org_id = %s and (%s::text is null or kind = %s)",
            (org_id, kind, kind),
            "updated_at desc, id",
        )


@router.post("/orgs/{org_id}/memories", status_code=201)
def add_memory(org_id: UUID, body: NewMemory, user: User, db: Db) -> Json:
    with db.as_user(user) as tx:
        require(tx, org_id, user, "editor")
        limit(tx, "memories", org_id, MAX_MEMORIES)
        row = tx.execute(
            f"insert into app.memories (org_id, kind, content, source) values (%s, %s, %s, 'user') returning {MEMORY}",
            (org_id, body.kind, body.content),
        ).fetchone()
        assert row  # noqa: S101
        audit(tx, org_id, user, "memory.added", row["id"], kind=body.kind)
        return camel(row)


@router.patch("/orgs/{org_id}/memories/{memory_id}")
def change_memory(org_id: UUID, memory_id: UUID, body: MemoryChanges, user: User, db: Db) -> Json:
    with db.as_user(user) as tx:
        require(tx, org_id, user, "editor")
        row = tx.execute(
            f"update app.memories set content = %s, source = 'user' where org_id = %s and id = %s returning {MEMORY}",
            (body.content, org_id, memory_id),
        ).fetchone()
        if row is None:
            raise ApiError(404, "not_found", "That memory was not found.")
        audit(tx, org_id, user, "memory.changed", memory_id)
        return camel(row)


@router.delete("/orgs/{org_id}/memories/{memory_id}", status_code=204)
def delete_memory(org_id: UUID, memory_id: UUID, user: User, db: Db) -> None:
    with db.as_user(user) as tx:
        require(tx, org_id, user, "editor")
        remove(tx, "memories", org_id, memory_id)
        audit(tx, org_id, user, "memory.deleted", memory_id)


class NewDocument(Body):
    title: Annotated[Text, Field(min_length=1, max_length=200)]
    content: Annotated[Text, Field(min_length=1, max_length=200_000)]


@router.get("/orgs/{org_id}/documents")
def list_documents(org_id: UUID, user: User, db: Db, page: Paging) -> Json:
    with db.as_user(user) as tx:
        require(tx, org_id, user)
        return page.of(
            tx,
            "id, title, length(content) as characters, left(content, 240) as excerpt, created_at",
            "app.documents where org_id = %s",
            (org_id,),
            "created_at desc, id",
        )


@router.post("/orgs/{org_id}/documents", status_code=201)
def add_document(org_id: UUID, body: NewDocument, user: User, db: Db) -> Json:
    with db.as_user(user) as tx:
        require(tx, org_id, user, "editor")
        limit(tx, "documents", org_id, MAX_DOCUMENTS)
        row = tx.execute(
            """insert into app.documents (org_id, title, content, created_by) values (%s, %s, %s, %s)
                            returning id, title, created_at""",
            (org_id, body.title, body.content, user),
        ).fetchone()
        assert row  # noqa: S101
        with tx.cursor() as cursor:
            cursor.executemany(
                "insert into app.document_chunks (org_id, document_id, seq, content) values (%s, %s, %s, %s)",
                [(org_id, row["id"], i, part) for i, part in enumerate(chunk(body.content))],
            )
        audit(tx, org_id, user, "document.added", row["id"], title=body.title)
        return camel(row)


@router.delete("/orgs/{org_id}/documents/{document_id}", status_code=204)
def delete_document(org_id: UUID, document_id: UUID, user: User, db: Db) -> None:
    with db.as_user(user) as tx:
        require(tx, org_id, user, "editor")
        remove(tx, "documents", org_id, document_id)
        audit(tx, org_id, user, "document.deleted", document_id)


def limit(tx: Tx, table: str, org_id: UUID, most: int) -> None:
    row = tx.execute(
        sql.SQL("select count(*) as n from app.{} where org_id = %s").format(sql.Identifier(table)), (org_id,)
    ).fetchone()
    if row and row["n"] >= most:
        raise ApiError(409, "limit_reached", f"At most {most} {table} can be stored. Delete some first.")


def remove(tx: Tx, table: str, org_id: UUID, item: UUID) -> None:
    query = sql.SQL("delete from app.{} where org_id = %s and id = %s returning id").format(sql.Identifier(table))
    if tx.execute(query, (org_id, item)).fetchone() is None:
        raise ApiError(404, "not_found", "That was not found. It may already be deleted.")


# ================================================================ schedules, activity, usage
SCHEDULE = "kind, enabled as is_enabled, hour, next_run_at, last_run_at"


@router.get("/orgs/{org_id}/schedules")
def list_schedules(org_id: UUID, user: User, db: Db) -> Json:
    with db.as_user(user) as tx:
        require(tx, org_id, user)
        rows = tx.execute(f"select {SCHEDULE} from app.schedules where org_id = %s order by kind", (org_id,)).fetchall()
        return {"data": [camel(r) for r in rows]}


class ScheduleChanges(Body):
    is_enabled: bool | None = None
    hour: Annotated[int, Field(ge=0, le=23)] | None = None


@router.patch("/orgs/{org_id}/schedules/{kind}")
def change_schedule(
    org_id: UUID,
    kind: Literal["daily_summary", "weekly_plan", "monthly_review"],
    body: ScheduleChanges,
    user: User,
    db: Db,
) -> Json:
    changes: Json = {}
    if body.is_enabled is not None:
        changes["enabled"] = body.is_enabled
    if body.hour is not None:
        changes["hour"] = body.hour
    with db.as_user(user) as tx:
        require(tx, org_id, user, "manager")
        update(tx, "schedules", changes, {"org_id": org_id, "kind": kind})
        row = tx.execute(
            f"select {SCHEDULE} from app.schedules where org_id = %s and kind = %s",
            (org_id, kind),
        ).fetchone()
        audit(tx, org_id, user, "schedule.changed", None, kind=kind, **changes)
        assert row  # noqa: S101
        return camel(row)


@router.get("/orgs/{org_id}/activity")
def activity(org_id: UUID, user: User, db: Db, page: Paging, actor: Literal["people", "agent"] | None = None) -> Json:
    """actor narrows the record: people is what users did, agent is what the agent and the system did."""
    types = {"people": ["user"], "agent": ["agent", "system"]}[actor] if actor else None
    with db.as_user(user) as tx:
        require(tx, org_id, user)
        return page.of(
            tx,
            "id, actor_type, actor_id, action, target_id, detail, created_at",
            "app.audit_log where org_id = %s and (%s::text[] is null or actor_type::text = any(%s::text[]))",
            (org_id, types, types),
            "id desc",
        )


@router.get("/orgs/{org_id}/usage")
def get_usage(org_id: UUID, user: User, db: Db) -> Json:
    with db.as_user(user) as tx:
        require(tx, org_id, user)
        by_agent = tx.execute(
            """select agent, model, count(*) as calls, sum(input_tokens + cached_input_tokens + cache_write_tokens)::bigint as input_tokens,
                 sum(output_tokens)::bigint as output_tokens, sum(cost_micros)::bigint as cost_micros
               from app.llm_calls where org_id = %s and created_at > now() - interval '30 days'
               group by agent, model order by cost_micros desc, agent""",
            (org_id,),
        ).fetchall()
        return {**usage(tx, org_id), "last30Days": [camel(r) for r in by_agent]}
