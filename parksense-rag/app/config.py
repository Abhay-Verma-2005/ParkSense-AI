from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = "postgresql://postgres:postgres@localhost:5432/parksense"

    jwt_key: str = "aa18ij2h2a8abd78ac79i3393h98283i2j38hd8289a"
    jwt_issuer: str = "parksense-api"
    jwt_audience: str = "parksense-client"

    dotnet_base_url: str = "http://localhost:5050"
    cors_origins: str = "http://localhost:4200"

    gemini_api_key: str = ""
    llm_model: str = "gemini-3.5-flash-lite"
    embedding_model: str = "gemini-embedding-001"
    embedding_dim: int = 1536

    chunk_target_chars: int = 1100
    chunk_max_chars: int = 1500
    candidate_k: int = 20
    max_upload_mb: int = 5
    ask_rate_per_min: int = 20
    ingest_rate_per_min: int = 10

    @field_validator("jwt_key")
    @classmethod
    def _key_len(cls, v: str) -> str:
        if len(v) < 32:
            raise ValueError("JWT_KEY must be at least 32 characters (same value as Jwt:Key in the .NET service).")
        return v

    @property
    def origins(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def dsn(self) -> str:
        url = self.database_url.strip()
        return "postgresql://" + url[len("postgres://"):] if url.startswith("postgres://") else url


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
