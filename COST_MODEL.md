# Cost model

## AI prices

US dollars per million tokens, checked on 2026-12-17 ([OpenAI](https://developers.openai.com/api/docs/pricing.md)) and
stored in `app.model_prices`. Update that table when they change.

| Tier | Used for | OpenAI | In / out | Anthropic | In / out |
|---|---|---|---|---|---|
| Light | Checking results | gpt-6-luna | 0.10 / 0.50 | claude-haiku-5-5 | 0.10 / 0.50 |
| Standard | Planning, writing | gpt-6.1-terra | 1 / 5 | claude-sonnet-5-5 | 2 / 10 |
| Deep | Strategy | gpt-6.2-sol | 2 / 10 | claude-opus-5-5 | 4 / 20 |

`claude-haiku-5-5` costs more for prompts above 100,000 tokens. Our prompts are far smaller; the ledger does not model it.

## Estimated cost per task

**Estimates, not measurements.** They assume about 6,000 input tokens per turn, no caching, and no extra reasoning tokens,
which can raise the output part noticeably. Replace them with real numbers from the usage page after the first week.

| Task | Assumed calls | OpenAI | Anthropic |
|---|---|---|---|
| Batch of about 5 posts | 1 plan, 4 writing turns (1,000 out each), 1 check | about $0.05 | about $0.10 |
| Strategy | 1 plan, 3 deep turns (2,000 out each), 1 check | about $0.10 | about $0.20 |
| Daily summary | none | $0 | $0 |

## Limits

Before each call the highest possible cost is reserved, and the call is refused if it would cross any limit. The real cost
replaces it afterwards. A call that timed out stays charged, because the provider may have billed it.

| Limit | Default | Who can change it |
|---|---|---|
| Per task | $0.25 | Admin |
| Per day | $0.50 | Admin |
| Per month | $5.00 | Admin |
| Plan cap per month | see below | Only Izipcore, in SQL |

With the Anthropic models a strategy can reach the $0.25 task limit. Raise it, or choose a cheaper deep model.

## Plans

The caps aim for AI costs of about a quarter of the price. The share uses an **assumed** 58 pesos per dollar.

| Plan | Price per month | AI cap | Share of price at most |
|---|---|---|---|
| Trial | free | $1 | |
| Starter | PHP 999 | $4 | 23% |
| Professional | PHP 2,499 | $11 | 26% |
| Business | PHP 5,999 | $27 | 26% |
| Enterprise | agreed | $100 | depends |

Change prices and caps in `app.plans`, without a release. Payment is not built: plans are assigned by hand.

## Fixed costs

One database project, one small server for three processes, mail delivery, a domain. Check current prices before choosing;
they are not listed here because they were not verified. Payment fees, taxes and support are not included either.

## What keeps it cheap

A queue in Postgres instead of another service, keyword search instead of embeddings, the cheapest model for checking,
summaries without AI, and no model call for questions the plan step can answer itself.
