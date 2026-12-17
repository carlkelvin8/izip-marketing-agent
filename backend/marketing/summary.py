"""The daily activity summary. Plain counting, so it costs no AI credit and cannot invent numbers."""

from uuid import UUID

from izip_engine.db import Database

COUNTS = """
select
  (select count(*) from app.content_items where org_id = o.id and created_at > now() - interval '1 day') as drafted,
  (select count(*) from app.content_items where org_id = o.id and status = 'posted' and posted_at > now() - interval '1 day') as posted,
  (select count(*) from app.content_items where org_id = o.id and status = 'scheduled' and scheduled_for < now()) as overdue,
  (select count(*) from app.content_items where org_id = o.id and status = 'scheduled'
     and scheduled_for between now() and now() + interval '1 day') as next,
  (select count(*) from app.approvals where org_id = o.id and status = 'pending') as waiting,
  (select count(*) from app.agent_runs where org_id = o.id and status = 'failed' and finished_at > now() - interval '1 day') as failed,
  (select coalesce(sum(cost_micros), 0) from app.llm_calls where org_id = o.id and created_at > now() - interval '1 day') as cost
from app.organizations o where o.id = %s
"""


def run_daily_summary(db: Database, org_id: UUID, run_id: UUID) -> None:
    with db.as_agent(org_id) as tx:
        c = tx.execute(COUNTS, (org_id,)).fetchone()
        assert c  # noqa: S101
        lines = [
            "In the last 24 hours:",
            f"- {c['drafted']} content items drafted, {c['posted']} marked as posted",
            f"- {c['failed']} agent runs failed",
            f"- ${float(c['cost']) / 1_000_000:.2f} of AI usage",
            "",
            "Needs attention:",
            f"- {c['waiting']} approvals waiting for a decision",
            f"- {c['overdue']} scheduled items past their time and not marked as posted",
            f"- {c['next']} items scheduled for the next 24 hours",
        ]
        tx.execute(
            """update app.agent_runs set status = 'succeeded', reply = %s, started_at = coalesce(started_at, now()),
               finished_at = now() where id = %s and status in ('queued', 'running')""",
            ("\n".join(lines), run_id),
        )
