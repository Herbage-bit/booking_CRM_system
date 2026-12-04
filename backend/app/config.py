from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", env_file_encoding="utf-8")

    db_connection_string: str = (
        "Driver={ODBC Driver 18 for SQL Server};Server=localhost;Database=booking_sys;"
        "Trusted_Connection=yes;TrustServerCertificate=yes;"
    )
    # 預設不是 dev：沒有設定 .env 時，開發用的操作者 header 不會生效
    auth_mode: str = "jwt"
    cors_origins: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
