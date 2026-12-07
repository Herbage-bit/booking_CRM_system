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
    # 簽 JWT 的金鑰，至少 32 字元；不進 git（本機放 .env，上 AWS 放 SSM Parameter Store）。
    # 沒設定時登入與驗證 token 會回 500，不會用預設值簽出可以被猜到的 token。
    jwt_secret: str = ""
    # token 有效時間：大約一個班。員工登記離職後，舊 token 最多再用這麼久
    # （寫入時各 SP 會檢查操作者是否在職；/auth/me 也會檢查）
    jwt_expire_hours: int = 8
    cors_origins: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
