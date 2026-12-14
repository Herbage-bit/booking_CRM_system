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
    # Google 登入（白名單：Google 帳號的 email = 在職員工的 email 才能登入）。
    # client ID 留白 = 不啟用：登入頁不顯示 Google 按鈕，POST /auth/google 回 404。
    google_client_id: str = ""
    # 接受哪些網域的 Google 帳號（逗號分隔）。Google Workspace 帳號看 ID token 的 hd；
    # 一般帳號（沒有 hd）只接受 gmail.com，其他信箱的歸屬不由 Google 管理
    google_allowed_domains: str = "gmail.com"
    # CloudFront 轉給後端時帶的密碼 header（X-Origin-Verify）。有設定時，沒帶或不符的請求一律 403，
    # 擋掉繞過 CloudFront 直接連 EC2 的請求（CloudFront 的 IP 範圍所有 distribution 共用，只限 IP 不夠）。
    # 留白 = 不檢查（本機開發）。上 AWS 放 SSM Parameter Store，與 CloudFront origin 的自訂 header 相同
    origin_secret: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def google_allowed_domain_list(self) -> list[str]:
        return [d.strip().lower() for d in self.google_allowed_domains.split(",") if d.strip()]


settings = Settings()
