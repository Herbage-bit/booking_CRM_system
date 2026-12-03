import pyodbc

from app.errors import BusinessError, parse_db_error


def _error(message: str) -> pyodbc.Error:
    return pyodbc.ProgrammingError("42000", message)


def test_parse_business_error():
    exc = _error("[42000] [Microsoft][ODBC Driver 18 for SQL Server][SQL Server]該時段與既有預約重疊 (50005) (SQLExecDirectW)")
    result = parse_db_error(exc)
    assert isinstance(result, BusinessError)
    assert result.code == 50005
    assert result.message == "該時段與既有預約重疊"
    assert result.status_code == 409


def test_operator_error_is_forbidden():
    exc = _error("[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]操作者不存在或已離職 (50001) (SQLExecDirectW)")
    assert parse_db_error(exc).status_code == 403


def test_missing_path_resource_is_not_found():
    exc = _error("[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]該時段不存在 (50101) (SQLExecDirectW)")
    assert parse_db_error(exc).status_code == 404


def test_system_error_is_not_business():
    # 系統錯誤（代碼 < 50000）不可以把原始訊息當成業務錯誤回給前端
    exc = _error("[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]Invalid object name 'dbo.x'. (208) (SQLExecDirectW)")
    assert parse_db_error(exc) is None
