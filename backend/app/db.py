"""資料庫存取。讀取只查 view / function，寫入只呼叫 SP；參數一律用 ? 綁定。"""

import logging
from collections.abc import Sequence
from typing import Any

import pyodbc

from .config import settings
from .errors import parse_db_error

logger = logging.getLogger(__name__)

pyodbc.pooling = True


class DatabaseError(Exception):
    """非業務錯誤的資料庫錯誤；訊息只寫 log，不回給前端。"""


def _connect() -> pyodbc.Connection:
    # autocommit：transaction 由 SP 自己管理
    return pyodbc.connect(settings.db_connection_string, autocommit=True)


def _rows(cursor: pyodbc.Cursor) -> list[dict[str, Any]]:
    columns = [c[0] for c in cursor.description]
    return [dict(zip(columns, row)) for row in cursor.fetchall()]


def run(sql: str, params: Sequence[Any] = ()) -> list[dict[str, Any]]:
    """執行一個 batch，回傳第一個結果集（沒有結果集時回傳空 list）。

    會讀完所有結果集：SP 的錯誤有時要讀到後面的結果集才會丟出來。
    SP 的自訂錯誤轉成 BusinessError，其他錯誤轉成 DatabaseError。
    """
    conn = _connect()
    try:
        cursor = conn.cursor()
        cursor.execute(sql, list(params))
        first: list[dict[str, Any]] | None = None
        while True:
            if cursor.description is not None and first is None:
                first = _rows(cursor)
            if not cursor.nextset():
                break
        return first or []
    except pyodbc.Error as exc:
        business = parse_db_error(exc)
        if business is not None:
            raise business from exc
        logger.exception("database error")
        raise DatabaseError() from exc
    finally:
        conn.close()


def call_procedure(
    name: str,
    params: dict[str, Any],
    outputs: dict[str, str] | None = None,
) -> dict[str, Any]:
    """呼叫 dbo.<name>。outputs 是 OUTPUT 參數名稱 → SQL 型別，回傳 {名稱: 值}。

    pyodbc 不支援 OUTPUT 參數，所以組成一個 batch：
        DECLARE @o_x BIGINT; EXEC dbo.sp @a = ?, @x = @o_x OUTPUT; SELECT @o_x AS x;
    """
    outputs = outputs or {}
    if not name.isidentifier():
        raise ValueError(name)
    for key in [*params, *outputs]:
        if not key.isidentifier():
            raise ValueError(key)

    declares = "".join(f"DECLARE @o_{k} {t}; " for k, t in outputs.items())
    args = [f"@{k} = ?" for k in params] + [f"@{k} = @o_{k} OUTPUT" for k in outputs]
    select = ""
    if outputs:
        select = " SELECT " + ", ".join(f"@o_{k} AS {k}" for k in outputs) + ";"
    sql = f"SET NOCOUNT ON; {declares}EXEC dbo.{name} {', '.join(args)};{select}"

    rows = run(sql, list(params.values()))
    return rows[0] if rows else {}


def like_pattern(text: str) -> str:
    """部分比對用的 LIKE 參數：%text%，text 裡的萬用字元（[ % _）當成一般字元。"""
    escaped = text.replace("[", "[[]").replace("%", "[%]").replace("_", "[_]")
    return f"%{escaped}%"


INT_MAX = 2_147_483_647


def as_id(text: str) -> int | None:
    """搜尋字串是純數字、且在 INT 範圍內時當成編號（例如病歷號 = client_id）；否則 None。
    超出範圍的數字（例如完整的手機號碼）不能拿去比對 INT 欄位，SQL Server 會轉型失敗。"""
    if not text.isascii() or not text.isdigit():
        return None
    value = int(text)
    return value if 0 < value <= INT_MAX else None
