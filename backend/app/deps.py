"""目前操作者。登入功能完成前，開發模式從 header 讀；之後換成驗證 JWT，router 不用改。"""

from typing import Annotated

from fastapi import Depends, Header, HTTPException

from .config import settings


def get_current_employee(
    x_dev_employee_id: Annotated[int | None, Header()] = None,
) -> int:
    if settings.auth_mode != "dev":
        raise HTTPException(status_code=401, detail="尚未登入")
    if x_dev_employee_id is None:
        raise HTTPException(status_code=401, detail="請先選擇目前操作者")
    # 員工是否存在、是否在職由各 SP 檢查（錯誤代碼 50001、50108 等）
    return x_dev_employee_id


CurrentEmployee = Annotated[int, Depends(get_current_employee)]
