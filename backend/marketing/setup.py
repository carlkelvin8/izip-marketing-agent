"""Wires the configured AI provider to the marketing team."""

from api.settings import Settings
from izip_engine.db import Database
from izip_engine.llm import LLMReply, LLMRequest, Provider, ProviderError
from izip_engine.runner import Runner

from .team import marketing_team


class NoProvider:
    """Approvals and daily summaries still work without AI; agent runs end with a clear error."""

    name = "none"

    def complete(self, request: LLMRequest, model: str) -> LLMReply:
        raise ProviderError("no AI provider is configured", retryable=False)


def build_provider(settings: Settings) -> Provider:
    if settings.llm_provider in ("openai", "anthropic") and not getattr(settings, f"{settings.llm_provider}_api_key"):
        raise ValueError(f"{settings.llm_provider}_api_key is required for this provider")
    if settings.llm_provider == "openai" and settings.openai_api_key:
        from izip_engine.providers.openai_provider import OpenAIProvider

        return OpenAIProvider.from_key(settings.openai_api_key.get_secret_value())
    if settings.llm_provider == "anthropic" and settings.anthropic_api_key:
        from izip_engine.providers.anthropic_provider import AnthropicProvider

        return AnthropicProvider.from_key(settings.anthropic_api_key.get_secret_value())
    if settings.llm_provider == "simulated":
        from dev.simulated import SimulatedProvider

        return SimulatedProvider()
    return NoProvider()


def build_runner(db: Database, settings: Settings) -> Runner:
    return Runner(db, build_provider(settings), settings.models(), marketing_team())
