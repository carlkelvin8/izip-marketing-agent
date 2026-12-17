"""Documents a business gives the agent: splitting and full text search.

Keyword search with the language neutral 'simple' configuration works for English,
Filipino and Taglish and costs nothing. Embeddings can be added next to it later."""

import re
from typing import Any

from izip_engine.db import Tx

CHUNK = 1500


def chunk(text: str) -> list[str]:
    parts: list[str] = []
    current = ""
    for block in re.split(r"(?<=\n\n)", text):
        while len(block) > CHUNK:
            if current:
                parts.append(current)
                current = ""
            space = block.rfind(" ", CHUNK // 2, CHUNK)
            cut = space + 1 if space > 0 else CHUNK
            parts.append(block[:cut])
            block = block[cut:]
        if len(current) + len(block) > CHUNK:
            parts.append(current)
            current = ""
        current += block
    parts.append(current)
    return [p for p in parts if p.strip()]


def any_word(query: str) -> str:
    """Words joined with OR. Only word characters survive, so this is always a valid tsquery."""
    words = [w for w in re.findall(r"[^\W_]+", query.lower()) if len(w) > 2]
    return " | ".join(list(dict.fromkeys(words))[:30])


def search(tx: Tx, query: str, limit: int = 5) -> list[dict[str, Any]]:
    q = any_word(query)
    if not q:
        return []
    return tx.execute(
        """select d.title, c.content from app.document_chunks c
           join app.documents d on d.org_id = c.org_id and d.id = c.document_id
           where c.org_id = (select app.current_org_id()) and c.fts @@ to_tsquery('simple', %s)
           order by ts_rank(c.fts, to_tsquery('simple', %s)) desc, c.document_id, c.seq limit %s""",
        (q, q, limit),
    ).fetchall()
