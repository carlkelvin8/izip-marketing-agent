"""Spending control. The worst case cost is reserved before a call and corrected after it,
so parallel runs cannot overshoot a limit together."""

from dataclasses import dataclass
from uuid import UUID

from .db import Database, Tx
from .llm import LLMRequest, Usage

PER = 1_000_000


class BudgetExceeded(Exception):
    pass


@dataclass(frozen=True)
class ModelPrice:
    model: str
    input_micros: int
    cached_input_micros: int
    cache_write_micros: int
    output_micros: int


def cost_micros(price: ModelPrice, usage: Usage) -> int:
    total = (
        usage.input_tokens * price.input_micros
        + usage.cached_input_tokens * price.cached_input_micros
        + usage.cache_write_tokens * price.cache_write_micros
        + usage.output_tokens * price.output_micros
    )
    return -(-total // PER)


def load_price(tx: Tx, model: str) -> ModelPrice:
    row = tx.execute(
        """select model, input_micros, cached_input_micros, cache_write_micros, output_micros
           from app.model_prices where model = %s""",
        (model,),
    ).fetchone()
    if row is None:
        # A model we cannot price is a model we cannot limit, so it is never called.
        raise BudgetExceeded(f"The model {model} has no price configured, so it cannot be used.")
    return ModelPrice(**row)


SPENT = """
select o.run_limit_micros, o.daily_limit_micros, o.monthly_limit_micros, p.ai_monthly_cap_micros, p.name as plan_name,
  coalesce(sum(c.cost_micros) filter (
    where c.created_at >= date_trunc('day', now() at time zone o.timezone) at time zone o.timezone), 0)::bigint as today,
  coalesce(sum(c.cost_micros), 0)::bigint as month
from app.organizations o
join app.plans p on p.code = o.plan_code
left join app.llm_calls c on c.org_id = o.id
  and c.created_at >= date_trunc('month', now() at time zone o.timezone) at time zone o.timezone
where o.id = %s group by o.id, p.code
"""


class Budget:
    def __init__(self, db: Database) -> None:
        self._db = db

    def reserve(self, org_id: UUID, run_id: UUID, request: LLMRequest, model: str) -> tuple[UUID, ModelPrice]:
        with self._db.as_agent(org_id) as tx:
            # One reservation at a time per organization, otherwise two runs could both see room.
            tx.execute("select pg_advisory_xact_lock(hashtextextended(%s, 2))", (str(org_id),))
            price = load_price(tx, model)
            worst = cost_micros(
                ModelPrice(model, max(price.input_micros, price.cache_write_micros), 0, 0, price.output_micros),
                Usage(input_tokens=request.estimated_input_tokens(), output_tokens=request.max_output_tokens),
            )
            spent = tx.execute(SPENT, (org_id,)).fetchone()
            run = tx.execute(
                """select r.budget_micros, coalesce(sum(c.cost_micros), 0)::bigint as spent from app.agent_runs r
                   left join app.llm_calls c on c.org_id = r.org_id and c.run_id = r.id
                   where r.org_id = %s and r.id = %s group by r.id""",
                (org_id, run_id),
            ).fetchone()
            assert spent and run  # noqa: S101 - both rows exist while the run does
            for used, limit, message in (
                (run["spent"], run["budget_micros"], "This run reached its own AI budget."),
                (spent["today"], spent["daily_limit_micros"], "The daily AI spending limit has been reached."),
                (spent["month"], spent["monthly_limit_micros"], "The monthly AI spending limit has been reached."),
                (
                    spent["month"],
                    spent["ai_monthly_cap_micros"],
                    f"The AI allowance of the {spent['plan_name']} plan is used up for this month.",
                ),
            ):
                if used + worst > limit:
                    raise BudgetExceeded(message)
            row = tx.execute(
                """insert into app.llm_calls (org_id, run_id, agent, purpose, model, cost_micros)
                   values (%s, %s, %s, %s, %s, %s) returning id""",
                (org_id, run_id, request.agent, request.purpose, model, worst),
            ).fetchone()
            assert row  # noqa: S101
            return row["id"], price

    def settle(self, org_id: UUID, call_id: UUID, price: ModelPrice, usage: Usage) -> None:
        with self._db.as_agent(org_id) as tx:
            tx.execute(
                """update app.llm_calls set status = 'settled', settled_at = now(), cost_micros = %s, input_tokens = %s,
                   cached_input_tokens = %s, cache_write_tokens = %s, output_tokens = %s where id = %s""",
                (
                    cost_micros(price, usage),
                    usage.input_tokens,
                    usage.cached_input_tokens,
                    usage.cache_write_tokens,
                    usage.output_tokens,
                    call_id,
                ),
            )

    def fail(self, org_id: UUID, call_id: UUID, *, maybe_billed: bool) -> None:
        with self._db.as_agent(org_id) as tx:
            tx.execute(
                """update app.llm_calls set status = 'failed', settled_at = now(),
                   cost_micros = case when %s then cost_micros else 0 end where id = %s""",
                (maybe_billed, call_id),
            )
