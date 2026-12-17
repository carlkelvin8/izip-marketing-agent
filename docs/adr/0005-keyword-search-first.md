# ADR 5: Keyword search before embeddings

Accepted, 2026-12-17

**Context.** Agents need facts from a business's documents. The brief listed pgvector.

**Decision.** Postgres full text search with the `simple` configuration, matching any word.

**Why.** It costs nothing per search, treats English, Filipino and Taglish alike, and finds product names and prices
exactly. A typical customer has a few short documents.

**Not chosen.** Embeddings now: better with synonyms, but another paid call per document and search, without evidence yet
that it is needed.

**Consequences.** "Cost" does not find "price". Add a vector column beside the text index if pilot users miss results.
