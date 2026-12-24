# 後端 API 的 image：FastAPI + uvicorn + Microsoft ODBC Driver 18 for SQL Server。
# 只放執行期需要的東西；設定（連線字串、JWT_SECRET 等）一律在執行時以環境變數帶入，不進 image。
# 建置：docker build -t booking-api backend（或在專案根目錄 docker compose build）

# Debian 12：Microsoft 的 ODBC Driver 18 有正式支援的版本
FROM python:3.13-slim-bookworm

# ENV：後面的 RUN（建置時）與容器裡的程式（執行時）都讀得到；執行時可用 docker run -e / compose 的 environment 覆蓋。
# 值會寫進 image（docker inspect 看得到），這裡只放無害的預設值，機密一律在執行時才帶入。
ENV \
    # 不寫 __pycache__/*.pyc：容器每次都從同一個 image 啟動，寫了下次也不在；
    # /app 屬於 root、程式以 appuser 執行，本來也寫不進去。代價只是啟動時多編譯一次，感覺不到
    PYTHONDONTWRITEBYTECODE=1 \
    # stdout 不緩衝、馬上送出：容器裡的 stdout 不是終端機，Python 會累積一大塊才送，
    # docker logs / CloudWatch 很晚才看到，當掉時還沒送出的會遺失（請求紀錄寫在 stdout，見 app/request_log.py）
    PYTHONUNBUFFERED=1 \
    # pip 不留下載快取（~/.cache/pip）：留著會被包進 image 多出幾十 MB，容器執行時也用不到；
    # 等同 pip install --no-cache-dir，寫成 ENV 之後每次 pip install 都不會漏
    PIP_NO_CACHE_DIR=1 \
    # pip 不連網檢查自己有沒有新版、不印「A new release of pip is available」，build log 比較乾淨
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    # 容器預設 UTC：deps.py 以 date.today() 判斷員工是否在職，每天 0–8 點會差一天，log 時間也差 8 小時。
    # 只影響後端；SP 的 SYSDATETIME() 用資料庫主機的時區（RDS 要在建立時另設 Taipei Standard Time）
    TZ=Asia/Taipei \
    # uvicorn 的 worker（process）數，沒帶 --workers 時讀這個變數；寫成變數，換機器時以 -e 覆蓋、不用重建 image。
    # GIL 讓一個 process 同時只用一個 CPU 跑 Python，多開才用得到多核；等資料庫時不佔 CPU，每個 worker 內的執行緒池可同時處理多個請求。
    # 上限約等於 vCPU 數，但瓶頸通常在資料庫，加大前先做壓力測試（見 system_layout.md 4-5）。t3.small 有 2 vCPU
    WEB_CONCURRENCY=2

# ODBC Driver 18：pyodbc → unixODBC（驅動管理員，依連線字串的 Driver={...} 找驅動）→ msodbcsql18（驅動）→ SQL Server。
# msodbcsql18 是 Microsoft 的閉源軟體，Debian 官方套件庫沒有，要先加 Microsoft 的套件庫。
# 依 Microsoft Learn〈Install the Microsoft ODBC driver for SQL Server (Linux)〉的 Debian 步驟，為 Docker 調整：
# 不用 sudo（build 時就是 root）、版本固定 12（基底 image 是 bookworm）、不裝選配的 mssql-tools18 與 unixodbc-dev。
# 全部寫在同一個 RUN：每個 RUN 是 image 的一層，後面的層刪檔案，前面那層仍然留著，裝了又刪要在同一層才會變小；
# apt-get update 與 install 一起重跑，不會沿用快取裡過期的套件清單（下載時 404）；&& 讓任何一步失敗就停止 build。
RUN \
    # 下載套件清單：slim image 為了省空間沒有附，不先更新什麼都裝不了
    apt-get update \
    # curl：下載下一步的設定包；ca-certificates：curl 走 HTTPS 時驗證對方憑證用的 CA 名單（執行時連 Google 也要用，留著）。
    # -y：自動回答 yes（build 時沒人能按鍵）；--no-install-recommends：只裝必要的相依，image 比較小
    && apt-get install -y --no-install-recommends curl ca-certificates \
    # Microsoft 的「套件庫設定包」：裡面是 Microsoft 套件庫的網址與驗證套件簽章用的公鑰，不是驅動本身。
    # -f：HTTP 錯誤時失敗（不然會把錯誤頁存成 .deb）；-sS：不顯示進度但顯示錯誤；-L：跟著轉址。
    # 網址的 debian/12 要和基底 image 的 Debian 版本一致，換基底時一起改
    && curl -fsSL -o /tmp/packages-microsoft-prod.deb https://packages.microsoft.com/config/debian/12/packages-microsoft-prod.deb \
    # 安裝設定包（把 Microsoft 的套件庫加進 apt），裝完刪掉下載的檔案
    && dpkg -i /tmp/packages-microsoft-prod.deb \
    && rm /tmp/packages-microsoft-prod.deb \
    # 再更新一次：加了 Microsoft 的套件庫，清單裡才會有 msodbcsql18
    && apt-get update \
    # ACCEPT_EULA=Y：寫在指令前面，只對這個指令有效，自動同意 msodbcsql18 的授權條款（不留在 image 的環境變數裡）。
    # msodbcsql18 會一併裝 unixODBC，並把自己登記到 /etc/odbcinst.ini（連線字串的 Driver 名稱就是這樣找到的）。
    # libgssapi-krb5-2：Kerberos 函式庫，我們用帳號密碼登入用不到，但 driver 載入時就需要（沒裝會 Can't open lib）；
    # msodbcsql18 沒宣告這個相依，要自己裝，Microsoft 的安裝說明也標為 required。完整的 Debian 通常已經有，slim image 沒有
    && ACCEPT_EULA=Y apt-get install -y --no-install-recommends msodbcsql18 libgssapi-krb5-2 \
    # 移除 curl（連同只有它用到的相依）：執行時用不到，留著佔空間，被入侵時也多一個能下載東西的工具
    && apt-get purge -y --auto-remove curl \
    # 刪掉套件清單（幾十 MB，執行時用不到）
    && rm -rf /var/lib/apt/lists/*

# 連線池：db.py 的 pyodbc.pooling = True 在 Windows 直接生效，Linux 的 unixODBC 還要在 odbcinst.ini 打開，
# 否則每個請求都重新連線（TCP + TLS + 登入；本機實測每次查詢 198 ms → 1.3 ms）。
# CPTimeout：閒置超過 60 秒的連線關掉，不一直佔著資料庫的連線
RUN printf '[ODBC]\nPooling=Yes\n\n' | cat - /etc/odbcinst.ini > /tmp/odbcinst.ini \
    && mv /tmp/odbcinst.ini /etc/odbcinst.ini \
    && sed -i '/^\[ODBC Driver 18 for SQL Server\]/a CPTimeout=60' /etc/odbcinst.ini

# 執行程式用的帳號（USER 在最後才切換）。放在 COPY 之前：Docker 的快取是「某一層變了，後面每一層都重做」，
# 不會變的步驟放前面，改程式時才不會跟著重跑。
# --system：系統帳號，不能登入；--uid 10001：固定編號，檔案權限與 CI 檢查才有固定的值，
# 也避開主機上一般使用者常用的 1000；--no-create-home：程式不需要家目錄
RUN useradd --system --uid 10001 --no-create-home appuser

# 之後的 COPY 與 CMD 都以這裡為工作目錄（不存在會自動建立）
WORKDIR /app

# 為什麼要先 COPY：RUN 是在 image 的檔案系統裡執行，看不到電腦上的檔案（也看不到 build context）；
# COPY / ADD 是唯一能把 build context（docker build 指定的 backend/，扣掉 .dockerignore）的檔案放進 image 的指令。
# 不在 RUN 裡直接寫套件名稱：版本清單只留 requirements.txt 一份，本機、CI、image 裝到的版本才一致。
#
# 為什麼先只複製套件清單、裝完才複製程式（不用 COPY . .）：每一層的快取依「指令 + 複製進來的檔案內容」判斷，
# 某一層變了，後面每一層都重做。COPY . . 包含程式，改任何一行程式都會讓後面的 pip install 重跑、重裝全部套件；
# 分開寫的話，套件沒變時 pip install 直接沿用快取，只重做最後的 COPY app，build 幾秒就好。
# 程式改得比套件頻繁得多，之後 CI/CD 每次 push 都 build，差別更明顯。
# 另外只複製明確列出的檔案，不會因為 .dockerignore 漏排除而把多餘或機密的檔案帶進 image
COPY requirements.txt .
RUN pip install -r requirements.txt

# 程式放最後：最常改的一層，改了只重做這裡（與後面的 USER 等設定，都很快）
COPY app ./app

# 之後的 RUN 與容器執行時都用 appuser，不用 root（安裝套件要寫系統目錄，所以放在安裝之後）：
# - 程式（例如某個套件的漏洞）被入侵時，攻擊者只有 appuser 的權限：/app 與 /etc 屬於 root，改不了程式碼與設定
# - 容器裡的 root 與主機的 root 是同一個 UID 0；容器逃逸的漏洞多半要 root 才能利用，掛載進來的主機檔案也能被 root 改寫
# - 代價：不能聽 1024 以下的 port（所以用 8000，需要 80 時由 compose 對應 80:8000）
USER appuser

# 標示程式聽 8000（寫進 image 的資訊，docker inspect 看得到），本身不會開放任何 port。
# 真正讓外面連得到的是 docker run -p 主機port:8000 或 compose 的 ports；docker run -P 會依這裡自動對應一個隨機 port。
# 程式實際聽哪個 port 由最後的 CMD（uvicorn --port 8000）決定，兩邊要一致
EXPOSE 8000

# 健康檢查：Docker 定時在容器裡執行 CMD，exit code 0 = 健康、1 = 不健康，結果顯示在 docker ps 的 STATUS。
# - 打 /api/health：會查一次資料庫（SELECT 1），所以「API 活著而且連得到資料庫」才算健康
# - 用 python 不用 curl：curl 在安裝 ODBC 後已移除，python 本來就在；urlopen 遇到連不上、逾時、
#   或 HTTP 4xx / 5xx 都會丟例外，python 就以 1 結束
# - 連 127.0.0.1：檢查是在容器自己裡面執行的，不經過 compose 的 port 對應
# - 有設 ORIGIN_SECRET 時要帶同一個 header，否則會被來源檢查擋下回 403（見 app/main.py）
# - 參數：每 30 秒檢查一次；單次超過 5 秒算失敗（urlopen 設 4 秒，比 Docker 先放棄，錯誤比較清楚）；
#   啟動後 10 秒內的失敗不算（uvicorn 還在啟動）；連續失敗 3 次才標成 unhealthy（偶爾一次慢不誤報）
# - 注意：單純 docker / docker compose 只會標記 unhealthy，不會自動重啟容器（restart 只看程式有沒有結束）。
#   之後若改用 ECS：ECS 不讀 Dockerfile 的 HEALTHCHECK，要在 task definition 另外設定；
#   而且會重啟不健康的容器，資料庫故障時重啟也沒用，到時要另外做一個不查資料庫的檢查
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["python", "-c", "import os, urllib.request as u; u.urlopen(u.Request('http://127.0.0.1:8000/api/health', headers={'X-Origin-Verify': os.environ.get('ORIGIN_SECRET', '')}), timeout=4)"]

# --no-proxy-headers：uvicorn 不自己依 X-Forwarded-For 改寫連線的來源 IP，
# 要信任幾層代理只由 TRUSTED_PROXY_COUNT 決定（app/request_log.py）
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-server-header", "--no-proxy-headers"]
