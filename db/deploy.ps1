<#
.SYNOPSIS
	依部署順序建立 booking_sys：migration → functions → views → stored_procedures → rls，可選擇灌 seed。

.DESCRIPTION
	本機（Windows PowerShell 5.1）與 GitHub Actions（Linux 上的 pwsh）共用。
	- 資料庫不存在就建立（定序 Chinese_Taiwan_Stroke_CI_AS，與本機相同）。
	- 每個檔案都用 sqlcmd -b -I -f 65001 -C 執行，任何錯誤立即中止：
	  -b 出錯時回傳非 0；-I 讓 QUOTED_IDENTIFIER 為 ON（client 有 filtered index）；
	  -f 65001 以 UTF-8 讀檔；-C 信任伺服器憑證（本機與 CI 都是自簽憑證）。
	- migration 依檔名（V###）排序。view 依檔名排序即可：vw_employee_performance_detail 引用
	  vw_booking_detail，字母順序在後；之後新增 view 若引用排在後面的 view，要調整這裡。
	- 資料庫是新建的：依序跑全部 migration。
	  資料庫已存在：只跑 -Migrations 指定的檔案（通常是新加的那一版）。舊的 migration 不能整批重跑：
	  V001 會 DROP 重建所有表格，較早的版本也會引用後來被刪掉的欄位（例如 V002 的 booking.operator 在 V005 刪除）。

.EXAMPLE
	# 本機（Windows 驗證）：重建所有 function / view / SP
	./db/deploy.ps1

.EXAMPLE
	# 本機：套用新的 migration，再重建 function / view / SP
	./db/deploy.ps1 -Migrations V012_xxx.sql

.EXAMPLE
	# CI：SQL 驗證，密碼放在環境變數 SQLCMDPASSWORD（sqlcmd 會自己讀，不出現在命令列）
	./db/deploy.ps1 -Server localhost -User sa -Seed
#>
[CmdletBinding()]
param(
	[string]$Server = 'localhost',
	# 不給就用 Windows 驗證（-E）；給了就用 SQL 驗證，密碼從環境變數 SQLCMDPASSWORD 讀
	[string]$User,
	# 資料庫已存在時要跑的 migration 檔名（例如 V012_xxx.sql）；新建的資料庫一律跑全部
	[string[]]$Migrations = @(),
	[switch]$Seed
)

$ErrorActionPreference = 'Stop'
$dbDir = $PSScriptRoot
$database = 'booking_sys'

$auth = if ($User) { @('-U', $User) } else { @('-E') }
$common = @('-S', $Server) + $auth + @('-b', '-I', '-f', '65001', '-C')

function Invoke-SqlFile([string]$Path) {
	Write-Host "  $($Path.Substring($dbDir.Length + 1))"
	& sqlcmd @common -i $Path
	if ($LASTEXITCODE -ne 0) { throw "sqlcmd 執行失敗（exit $LASTEXITCODE）：$Path" }
}

function Invoke-SqlQuery([string]$Query) {
	$out = & sqlcmd @common -h -1 -W -Q "SET NOCOUNT ON; $Query"
	if ($LASTEXITCODE -ne 0) { throw "sqlcmd 執行失敗（exit $LASTEXITCODE）：$Query" }
	return ($out | Where-Object { $_ -ne '' }) -join "`n"
}

function Get-SqlFiles([string]$SubDir, [string]$Filter) {
	Get-ChildItem -Path (Join-Path $dbDir $SubDir) -Filter $Filter | Sort-Object Name
}

Write-Host "== 資料庫 $database @ $Server"
$created = $false
if ((Invoke-SqlQuery "SELECT CASE WHEN DB_ID(N'$database') IS NULL THEN 0 ELSE 1 END") -eq '0') {
	Invoke-SqlQuery "CREATE DATABASE [$database] COLLATE Chinese_Taiwan_Stroke_CI_AS" | Out-Null
	$created = $true
	Write-Host '  新建資料庫'
}

$names = @($Migrations | ForEach-Object { Split-Path $_ -Leaf })
if ($names | Where-Object { $_ -like 'V001_*' }) {
	throw 'V001 會 DROP 重建所有表格，不能用 -Migrations 對已存在的資料庫執行'
}
$all = @(Get-SqlFiles 'migration' 'V*.sql')
$missing = @($names | Where-Object { $all.Name -notcontains $_ })
if ($missing.Count -gt 0) { throw "找不到 migration：$($missing -join '、')" }
$toRun = if ($created) { $all } else { @($all | Where-Object { $names -contains $_.Name }) }

Write-Host '== migration'
if ($toRun.Count -eq 0) { Write-Host '  （資料庫已存在，沒有指定 -Migrations，略過）' }
foreach ($f in $toRun) { Invoke-SqlFile $f.FullName }

Write-Host '== functions'
foreach ($f in Get-SqlFiles 'repeatable/functions' 'fn_*.sql') { Invoke-SqlFile $f.FullName }
Write-Host '== views'
foreach ($f in Get-SqlFiles 'repeatable/views' 'vw_*.sql') { Invoke-SqlFile $f.FullName }
Write-Host '== stored_procedures'
foreach ($f in Get-SqlFiles 'repeatable/stored_procedures' 'usp_*.sql') { Invoke-SqlFile $f.FullName }
# RLS 原則放最後：述詞函式要 SCHEMABINDING，被原則使用時不能 ALTER，所以每個檔案自己先刪原則再重建。
# 原則存在時被它用到的欄位不能 ALTER（例如 client.line_id）；migration 要動時先 DROP SECURITY POLICY，跑完這裡會重建。
Write-Host '== rls'
foreach ($f in Get-SqlFiles 'repeatable/rls' 'rls_*.sql') { Invoke-SqlFile $f.FullName }

if ($Seed) {
	Write-Host '== seed'
	Invoke-SqlFile (Join-Path $dbDir 'seed/seed_mock_data.sql')
}

Write-Host '== 完成'
