"""What every marketing agent is told about the business before it starts (the Observe step)."""

from uuid import UUID
from zoneinfo import ZoneInfo

from izip_engine.db import Tx
from izip_engine.untrusted import wrap

from .knowledge import any_word

LANGUAGES = {"en": "English", "fil": "Filipino", "taglish": "Taglish (a natural mix of Filipino and English)"}
FIELDS = [
    ("industry", "Industry"),
    ("description", "About"),
    ("products", "Products and services"),
    ("website", "Website"),
    ("location", "Location"),
    ("target_customers", "Target customers"),
    ("objectives", "Marketing objectives"),
    ("personality", "Brand personality"),
    ("content_preferences", "Content preferences"),
]


def observe(tx: Tx, org_id: UUID, objective: str) -> str:
    org = tx.execute("select name, timezone, now() as now from app.organizations where id = %s", (org_id,)).fetchone()
    brand = tx.execute("select * from app.brand_profiles where org_id = %s", (org_id,)).fetchone()
    assert org and brand  # noqa: S101
    zone = ZoneInfo(org["timezone"])
    lines = [
        f"Now: {org['now'].astimezone(zone):%A %Y-%m-%d %H:%M} ({org['timezone']})",
        f"Business: {org['name']}",
        f"Write in: {LANGUAGES[brand['language']]}",
    ]
    if brand["monthly_budget_php"] is not None:
        lines.append(f"Monthly marketing budget: PHP {brand['monthly_budget_php']:,}")
    if brand["prohibited_topics"]:
        lines.append(f"Never write about: {', '.join(brand['prohibited_topics'])}")

    rules = tx.execute(
        "select content from app.memories where org_id = %s and kind = 'instruction' order by created_at limit 30",
        (org_id,),
    ).fetchall()
    if rules:
        lines += ["", "Standing instructions from this business:", *(f"- {r['content']}" for r in rules)]

    profile = [f"{label}: {brand[key]}" for key, label in FIELDS if brand[key]]
    if brand["competitors"]:
        profile.append(f"Competitors: {', '.join(brand['competitors'])}")
    missing = [label for key, label in FIELDS if not brand[key]]
    if missing:
        profile.append(f"Not provided yet: {', '.join(missing)}. Say so when it matters; do not make it up.")
    lines += ["", wrap("business profile", "\n".join(profile))]

    notes = tx.execute(
        """select kind, content from app.memories where org_id = %s and kind <> 'instruction'
           order by ts_rank(fts, to_tsquery('simple', %s)) desc, updated_at desc limit 20""",
        (org_id, any_word(objective) or "zzz"),
    ).fetchall()
    if notes:
        lines += ["", wrap("business memory", "\n".join(f"- ({n['kind']}) {n['content']}" for n in notes))]

    strategy = tx.execute(
        "select title, summary, body from app.strategies where org_id = %s and status = 'active'", (org_id,)
    ).fetchone()
    lines.append("")
    lines.append(
        wrap("active strategy", f"{strategy['title']}\n{strategy['summary']}\n{strategy['body']}")
        if strategy
        else "There is no active marketing strategy."
    )

    recent = tx.execute(
        """select id, channel, title, status, scheduled_for from app.content_items
           where org_id = %s and status <> 'archived' order by created_at desc limit 15""",
        (org_id,),
    ).fetchall()
    if recent:
        entries = []
        for r in recent:
            when = f" at {r['scheduled_for'].astimezone(zone):%Y-%m-%d %H:%M}" if r["scheduled_for"] else ""
            entries.append(f"- {r['channel']} [{r['status']}{when}] {r['title']} (content_id {r['id']})")
        lines += ["", wrap("recent content", "\n".join(entries))]
    return "\n".join(lines)
