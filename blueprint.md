# 主題: 自費物理治療個案管理CRM
## 專案內容
### 1. 簡述
此系統主要功能包含協助客戶與治療師之間的治療課程預約、院所治療師管理、客戶管理、業績報表統計以及自動備份，預計使用Line messageAPI自動推送客戶預約提醒以及將查詢課程的功能一併整合進Line LIFF功能，讓客戶透過Line即可查詢他的預約日期時間。最後，將前端頁面透過Vite打包，後端api以docker容器化部署，資料庫backup後，部署上AWS雲端服務。
### 2. 主要使用工具
|功能|技術工具|
|---|---|
|網頁前端|React/Vite、Node.js| 
|後端API|Python FastAPI|
|資料庫|SQL server|
|容器化部署|Docker|
|Line推播通知與查詢預約|MessageAPI、LIFF|
### 3. 專案功能
#### 1. 個案管理CRM
   - 範例畫面
   - ![預約系統頁面](./images/booking.png)

|功能|技術|
|---|---|
|以日曆模式顯示預約狀況|fetch DB中的預約紀錄|
|買課/約課/報到/取消|以stored procedure寫入DB|
|業績統計數據|以views現算數據|

#### 2. 權限管理

|角色|login|user|role|權限|
|---|---|---|---|---|
|系統管理員|sysadmin|sysadmin|sysadmin|完整權限|
|員工|employee-api|employee-api|employee-api|可Read/insert/update/delete自己身份的資料|
|客戶|client-api|client-api|client-api|僅可Read自己的預約資料|

#### 3. 每日固定時段自動備份資料庫
#### 4. CI/CD: 更新專案後push Github，Action後自動進AWS
#### 5. AI agent: 以自然語言協助達成購課、入課、銷課...

## 資料庫設計
### mock data設計
1. 三家分院，各三位物理治療師

|分院|姓名|性別|年資|年紀|
|---|---|---|---|---|
|台北|Sam|male|3|28|
|台北|Mia|female|1|25|
|台北|Max|male|5|33|
|台中|Amy|female|8|39|
|台中|Ben|male|2|27|
|台中|Zoe|female|10|42|
|台南|Jay|male|6|32|
|台南|Eva|female|4|29|
|台南|Tom|male|6|31|

2. 治療項目
|治療項目|堂數|定價|抽成|
|---|---|---|---|
|徒手治療|1|2000|0.5|
|高階儀器|1|1500|0.4|
|徒手治療五堂|5|9500|0.5|

3. DB table設計
```mermaid
erDiagram

clinic ||--|{ employee : "院所"
position ||--|{ employee : "身份"
clinic ||--|{ client: ""
client ||--|| position: "身份是客戶"
therapy_list||--|{ client_purchased: "" 
client||--|{ client_purchased: "購買紀錄"
client_purchased ||--o{ booking: ""




clinic{
    INT clinic_id "PK"
    NVARCHAR(20) clinic_name
    DATE closed_on "該家分店是否還有營業" 
}

position{
    INT position_id "PK"
    NVARCHAR(10) position_name
}

employee{
    INT employee_id "PK"
    NVARCHAR(20) employee_name
    INT position_id "FK 職位"
    INT clinic_id "FK 待的分院"
    NVARCHAR(20) phone
    NVARCHAR(10) sex
    DATE birth "出生日"
    DATE on_board_date
    DATE resigned_on
}

client{
    INT client_id "PK"
    NVARCHAR(20) client_name
    INT clinic_visit "FK 去哪家院所"
    INT position_id "FK 身份是客戶"
    NVARCHAR(50) line_id "未來會綁定line_id"
    NVARCHAR(20) phone
    NVARCHAR(10) sex
    DATE birth "出生日"
    DATE first_visit_on "第一次治療日"
}

therapy_list{
    INT list_id "PK"
    NVARCHAR(20) list_name "產品名稱"
    DECIMAL(10,2) price "售價"
    DECIMAL(10,2) single_session_price "單堂課價格"
    DECIMAL(10,2) commission_rate "抽成多少"
    INT session_count "此療程有幾堂課"
    DATE resigned_on
}

client_purchased{
    BIGINT purchased_id "PK"
    INT client_id "FK 誰買的"
    INT list_id "FK 買哪一種課"
    DATETIME2(3) purchased_at
    DATETIME2(3) refund_at 
    NVARCHAR(100) refund_reseaon "退費原因"
}

booking{
    BIGINT booking_id "PK"
    INT purchased_id "FK 從購買紀錄找是誰預約和確定還有沒有課"
    INT employee_id "FK 上課老師是誰"
    DATETIME2(0) start_at "課程開始時間"
    DATETIME2(0) end_at
    NVARCHAR(10) status "課程狀態"
    DATETIME2(3) canceled_at
    INT operator "FK 操作者是誰"
    NVARCHAR(150) therapy_record "治療紀錄"
}


```
4. Views設計
   1. vw_booking_detail: 合併表格顯示預約、開課資訊
5. function設計
   1. fn_get_booking_table: 查看在特定時間區間下的預約狀況
   2. fn_get_client_purchased: 查看客戶療程、購課紀錄
   3. fn_get_employee_performance: 查員工業績
6. Stored procedure設計
   1. usp_open_booking: 開啟預約時段
   2. usp_booking: 預約寫入、刪除
   3. usp_add_client: 新增個案資料
   4. usp_purchase_course: 購買課程

## 整合AWS架構
[未定案]


## 專案架構圖
不包含AWS
```mermaid
graph LR
subgraph front["前端畫面"]
    CRM["CRM platform"]
end

subgraph back["後端"]
    API["Python FastAPI"]
    DB[("SQL server")]
end

subgraph Line["Line"]
    server["Line server"]
    user["Line user"]
end
CRM --> |request: 登入、預約、看報表...|API
API --> |select、insert、update...|DB
DB --> |send| API -->|response|CRM
API-->|MessageAPI: 推播通知|server-->user  
```
放上AWS後的架構
[未定案]

## 專案規劃進度