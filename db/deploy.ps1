<#
.SYNOPSIS
	依部署順序建立 booking_sys：migration → functions → views → stored_procedures，可選擇灌 seed。

.DESCRIPTION
	本機（Windows PowerShell 5.1）與 GitHub Actions（Linux 上的 pwsh）共用。
	- 資料庫不存在就建立（定序 Chinese_Taiwan_Stroke_CI_AS，與本機相同）。
	- 每個檔案都用 sqlcmd -b -I -f 65001 -C 執行，任何錯誤立即中止：
	  -b 出錯時回傳非 0；-I 讓 QUOTED_IDENTIFIER 為 ON（client 有 filtered index）；
	  -f 65001 以 UTF-8 讀檔；-C 信任伺服器憑證（本機與 CI 都是自簽憑證）。
	- migration 依檔名（V###）排序。view 依檔名排序即可：vw_employee_performance_detail 引用
	  vw_booking_detail，字母順序在後；之後新增 view 若引用排在後面的 view，要調整這裡。
	- 已套用的 migration 會再跑一次：除 V001 外都寫成可重複執行，但 V001 會 DROP 重建所有表格，
	  所以對已有資料的資料庫不要加 -IncludeV001（預設只在資料庫是新建的時候才跑 V001）。

.EXAMPLE
	# 本機（Windows 驗證）：重建所有 view / function / SP
	./db/deploy.ps1 -SkipMigrations

.EXAMPLE
	# CI：SQL 驗證，密碼放在環境變數 SQLCMDPASSWORD（sqlcmd 會自己讀，不出現在命令列）
	./db/deploy.ps1 -Server localhost -User sa -Seed
#>
[CmdletBinding()]
param(
	[string]$Server = 'localhost',
	# 不給就用 Windows 驗證（-E）；給了就用 SQL 驗證，密碼從環境變數 SQLCMDPASSWORD 讀
	[string]$User,
	[switch]$SkipMigrations,
	[switch]$IncludeV001,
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

if (-not $SkipMigrations) {
	Write-Host '== migration'
	foreach ($f in Get-SqlFiles 'migration' 'V*.sql') {
		if ($f.Name -like 'V001_*' -and -not ($created -or $IncludeV001)) {
			Write-Host "  略過 $($f.Name)（會 DROP 重建所有表格；資料庫是新建的或加 -IncludeV001 才跑）"
			continue
		}
		Invoke-SqlFile $f.FullName
	}
}

Write-Host '== functions'
foreach ($f in Get-SqlFiles 'repeatable/functions' 'fn_*.sql') { Invoke-SqlFile $f.FullName }
Write-Host '== views'
foreach ($f in Get-SqlFiles 'repeatable/views' 'vw_*.sql') { Invoke-SqlFile $f.FullName }
Write-Host '== stored_procedures'
foreach ($f in Get-SqlFiles 'repeatable/stored_procedures' 'usp_*.sql') { Invoke-SqlFile $f.FullName }

if ($Seed) {
	Write-Host '== seed'
	Invoke-SqlFile (Join-Path $dbDir 'seed/seed_mock_data.sql')
}

Write-Host '== 完成'
