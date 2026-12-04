"""請求的 Pydantic 模型。回應直接回傳 view 的欄位（dict），欄位定義見 db/schema.md 與各 view。"""

from datetime import datetime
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
