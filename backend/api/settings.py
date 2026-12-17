"""Configuration from the environment. Unsafe combinations stop the process at startup."""

from typing import Literal, Self

from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

MODELS = {
    "openai": {"light": "gpt-6-luna", "standard": "gpt-6.1-terra", "deep": "gpt-6.2-sol"},
    "anthropic": {"light": "claude-haiku-5-5", "standard": "claude-sonnet-5-5", "deep": "claude-opus-5-5"},
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="IZIP_", env_file="../.env", extra="ignore")

    environment: Literal["development", "production"] = "production"
    database_url: SecretStr

    # Supabase: https://<project>.supabase.co/auth/v1
    auth_issuer: str
    auth_jwks_url: str | None = None  # asymmetric signing keys, the Supabase default
    auth_jwt_secret: SecretStr | None = None  # legacy shared secret, and local development

    llm_provider: Literal["openai", "anthropic", "simulated", "none"] = "none"
    openai_api_key: SecretStr | None = None
    anthropic_api_key: SecretStr | None = None
    # Optional overrides. Each model also needs a row in app.model_prices.
    model_light: str | None = None
    model_standard: str | None = None
    model_deep: str | None = None

    @model_validator(mode="after")
    def _safe(self) -> Self:
        if bool(self.auth_jwks_url) == bool(self.auth_jwt_secret):
            raise ValueError("set exactly one of auth_jwks_url or auth_jwt_secret")
        if self.auth_jwt_secret and len(self.auth_jwt_secret.get_secret_value()) < 32:
            raise ValueError("auth_jwt_secret must have at least 32 characters")
        if self.environment == "production" and self.llm_provider == "simulated":
            raise ValueError("the simulated provider is for development only")
        if self.llm_provider in ("openai", "anthropic") and not getattr(self, f"{self.llm_provider}_api_key"):
            raise ValueError(f"{self.llm_provider}_api_key is required for this provider")
        return self

    def models(self) -> dict[str, str]:
        defaults = MODELS.get(self.llm_provider, dict.fromkeys(("light", "standard", "deep"), "simulated"))
        chosen = {"light": self.model_light, "standard": self.model_standard, "deep": self.model_deep}
        return {tier: chosen[tier] or default for tier, default in defaults.items()}
