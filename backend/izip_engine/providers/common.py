import json
from typing import Any

# The SDK may retry once, so one call takes at most twice this. The worker lease is longer.
TIMEOUT_SECONDS = 240.0


def retryable_status(status: int) -> bool:
    return status in (408, 409, 429) or status >= 500


def parse_object(text: str) -> dict[str, Any] | None:
    try:
        value = json.loads(text)
    except ValueError:
        return None
    return value if isinstance(value, dict) else None
