"""請求的 Pydantic 模型。回應直接回傳 view 的欄位（dict），欄位定義見 db/schema.md 與各 view。"""

from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, Field, model_validator


def _local_minute(value: datetime) -> datetime:
    # DB 存的是本地時間（SYSDATETIME），不接受帶時區的時間，避免前端送 UTC 造成 8 小時誤差
    if value.tzinfo is not None:
        raise ValueError("請傳本地時間，不要帶時區")
    # 預約起訖是 DATETIME2(0)，而且時段以分鐘為單位
    return value.replace(second=0, microsecond=0)


LocalDateTime = Annotated[datetime, AfterValidator(_local_minute)]
Reason = Annotated[str | None, Field(default=None, max_length=200)]


class SlotTime(BaseModel):
    employee_id: int
    started_at: LocalDateTime
    ended_at: LocalDateTime

    @model_validator(mode="after")
    def _check_order(self) -> "SlotTime":
        if self.ended_at <= self.started_at:
            raise ValueError("結束時間必須晚於開始時間")
        return self


class CreateBooking(SlotTime):
    pass


class CreateBookingBatch(BaseModel):
    items: list[SlotTime] = Field(min_length=1, max_length=100)


class BookClient(BaseModel):
    client_id: int
    purchased_id: int


class Reschedule(SlotTime):
    reason: Reason = None


class ChangePurchase(BaseModel):
    purchased_id: int
    reason: Reason = None


class ChangeStatus(BaseModel):
    status: Literal["completed", "no_show", "canceled"]
    canceled_by: Literal["client", "employee"] | None = None
    reason: Reason = None


class TherapyRecord(BaseModel):
    """這次要補的內容，SP 會接在原本的紀錄後面。空白由 SP 擋（50902）；
    限 2000 字是避免 SQL Server 把過長的參數靜默截斷，接上去後的總長度由 SP 檢查（50905）"""

    therapy_record: str = Field(max_length=2000)


# ---------- 客戶 ----------
# 長度對應 client 表的欄位；格式與重複由 SP 檢查（50509 / 50510 等），這裡只擋超過欄位長度，
# 避免 SQL Server 把過長的參數靜默截斷
Phone = Annotated[str | None, Field(default=None, max_length=20)]
Email = Annotated[str | None, Field(default=None, max_length=254)]
Sex = Literal["male", "female", "unknown"]


class ClientCreate(BaseModel):
    client_name: str = Field(max_length=20)
    clinic_visit: int
    phone: Phone = None
    email: Email = None
    sex: Sex
    birth_on: date
    first_visit_on: date | None = None  # 不給 = 今天


class ClientUpdate(BaseModel):
    """整筆覆蓋：每個欄位都要傳目前的值；phone、email 傳 null 就是清掉。所屬分院不能改。"""

    client_name: str = Field(max_length=20)
    phone: Phone = None
    email: Email = None
    sex: Sex
    birth_on: date
    first_visit_on: date


class PurchaseCourse(BaseModel):
    purchased_list_id: int


class Refund(BaseModel):
    refund_reason: Annotated[str | None, Field(default=None, max_length=100)] = None


class LoginRequest(BaseModel):
    # 只限制長度上限，不檢查密碼強度（強度在設定密碼時檢查）；超過 bcrypt 72 bytes 的一律登入失敗
    username: str = Field(min_length=1, max_length=50)
    password: str = Field(min_length=1, max_length=200)
