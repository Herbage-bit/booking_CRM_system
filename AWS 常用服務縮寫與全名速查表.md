# AWS 常用服務縮寫與全名速查表

Nov 27, 2026 · @Herbage

## 運算（跑程式的地方）

| 縮寫／名稱 | 全名 | 中文意思 | 用途（以預約系統為例） |
| --- | --- | --- | --- |
| EC2 | Amazon Elastic Compute Cloud | 彈性運算雲 | 租一台虛擬主機，自己裝環境跑 API 或資料庫 |
| ASG | Auto Scaling Group（Amazon EC2 Auto Scaling） | 自動擴展群組 | 自動維持 EC2 台數：主機故障自動換新的，流量變大時自動加開 |
| Lambda | AWS Lambda | 無伺服器運算 | 有請求才執行程式，例如寄預約提醒 |
| ECS | Amazon Elastic Container Service | 彈性容器服務 | 管理、執行 Docker 容器，跑後端 API |
| EKS | Amazon Elastic Kubernetes Service | 彈性 Kubernetes 服務 | 用 Kubernetes 管理大量容器，適合大型系統 |
| Fargate | AWS Fargate | 無伺服器容器引擎 | 搭配 ECS 使用，不用管底層主機就能跑容器 |
| ECR | Amazon Elastic Container Registry | 彈性容器映像倉庫 | 存放 Docker image，像 AWS 版的 Docker Hub |
| Elastic Beanstalk | AWS Elastic Beanstalk | 應用程式部署平台 | 上傳程式碼，AWS 幫你建 EC2 與負載平衡 |
| Amplify | AWS Amplify | 前端開發與託管平台 | 連 GitHub 自動部署前端網站 |

## 儲存與資料庫

| 縮寫／名稱 | 全名 | 中文意思 | 用途 |
| --- | --- | --- | --- |
| S3 | Amazon Simple Storage Service | 簡易儲存服務 | 放檔案，例如前端網頁、圖片、備份 |
| EBS | Amazon Elastic Block Store | 彈性區塊儲存 | EC2 的硬碟 |
| RDS | Amazon Relational Database Service | 關聯式資料庫服務 | 託管 PostgreSQL、MySQL、SQL Server |
| Aurora | Amazon Aurora | AWS 自研關聯式資料庫 | 相容 MySQL／PostgreSQL，效能較好、價格較高 |
| DynamoDB | Amazon DynamoDB | NoSQL 資料庫 | 鍵值型資料庫，常和 Lambda 搭配 |

## 網路與內容傳遞

| 縮寫／名稱 | 全名 | 中文意思 | 用途 |
| --- | --- | --- | --- |
| VPC | Amazon Virtual Private Cloud | 虛擬私有雲 | 你在 AWS 上的專屬網路，所有資源都放在裡面 |
| NAT Gateway | Network Address Translation Gateway | 網路位址轉換閘道 | 讓私有子網路的服務連外網（固定月費高，要注意） |
| ELB | Elastic Load Balancing | 彈性負載平衡 | 負載平衡器的總稱 |
| ALB | Application Load Balancer | 應用程式負載平衡器 | 依網址路徑把請求分給不同服務 |
| NLB | Network Load Balancer | 網路負載平衡器 | 處理 TCP／UDP 層級的流量 |
| CloudFront | Amazon CloudFront | 內容傳遞網路（CDN） | 把前端網頁快取到全球節點，加速載入 |
| Route 53 | Amazon Route 53 | DNS 服務 | 管理網域名稱（53 是 DNS 使用的埠號） |
| API Gateway | Amazon API Gateway | API 閘道 | 對外提供 API 入口，常和 Lambda 搭配 |

## 安全與權限

| 縮寫／名稱 | 全名 | 中文意思 | 用途 |
| --- | --- | --- | --- |
| IAM | AWS Identity and Access Management | 身分與存取管理 | 設定誰能做什麼，例如 GitHub 只能上傳到某個 S3 |
| ACM | AWS Certificate Manager | 憑證管理員 | 免費申請 SSL 憑證，讓網站有 HTTPS |
| Secrets Manager | AWS Secrets Manager | 機密管理員 | 存放資料庫密碼、API key |
| KMS | AWS Key Management Service | 金鑰管理服務 | 管理加密用的金鑰 |
| OAC | Origin Access Control | 來源存取控制 | CloudFront 的功能，讓 S3 只允許 CloudFront 讀取 |

## 訊息與服務串接

| 縮寫／名稱 | 全名 | 中文意思 | 用途 |
| --- | --- | --- | --- |
| SQS | Amazon Simple Queue Service | 簡易佇列服務 | 訊息排隊，例如預約成功後排隊等待發通知 |
| SNS | Amazon Simple Notification Service | 簡易通知服務 | 一則訊息同時推播給多個接收者 |
| EventBridge | Amazon EventBridge | 事件匯流排 | 依事件觸發動作，也能設定排程 |
| Cloud Map | AWS Cloud Map | 服務探索 | 讓微服務彼此找得到對方 |

## CI/CD 與基礎設施

| 名稱 | 全名 | 用途 |
| --- | --- | --- |
| CodePipeline | AWS CodePipeline | 串接整個自動化部署流程 |
| CodeBuild | AWS CodeBuild | 執行測試、build 程式、建 Docker image |
| CodeDeploy | AWS CodeDeploy | 部署到 EC2、ECS、Lambda |
| CodeConnections | AWS CodeConnections | 連接 GitHub 等外部程式碼平台 |
| CloudFormation | AWS CloudFormation | AWS 官方的 IaC 工具，用 YAML／JSON 描述架構 |

## 監控與費用

| 名稱 | 全名 | 用途 |
| --- | --- | --- |
| CloudWatch | Amazon CloudWatch | 看 log、監控指標、設警示 |
| Budgets | AWS Budgets | 設定預算，費用超過就通知你 |
| Systems Manager | AWS Systems Manager | 管理一群 EC2，例如批次更新、遠端連線 |

## 常見的非服務縮寫

| 縮寫 | 全名 | 意思 |
| --- | --- | --- |
| Region | 區域 | AWS 機房所在的地理區，例如東京 ap-northeast-1 |
| AZ | Availability Zone | 可用區域，一個 Region 裡有多個獨立機房 |
| Multi-AZ | Multi-Availability Zone | 跨多個 AZ 部署，一個機房掛了另一個接手 |
| ARN | Amazon Resource Name | 每個 AWS 資源的唯一識別碼 |
| IaC | Infrastructure as Code | 基礎設施即程式碼 |
| CDN | Content Delivery Network | 內容傳遞網路 |
| OIDC | OpenID Connect | 身分驗證標準，GitHub Actions 用它向 AWS 換臨時權限 |
| LCU | Load Balancer Capacity Unit | 負載平衡器的流量計費單位 |
| CLI | Command Line Interface | 用指令操作 AWS |
| SDK | Software Development Kit | 用程式碼操作 AWS |

## 看懂命名的小技巧

- **Elastic（彈性）**：可以依需求放大縮小，例如 EC2、EBS、ECS。
- **Simple（簡易）**：AWS 早期的基礎服務，例如 S3、SQS、SNS。
- **Amazon 開頭**：多半是可以獨立使用的服務，例如 EC2、S3、RDS。
- **AWS 開頭**：多半是輔助、管理其他服務的工具，例如 IAM、CodePipeline、CloudFormation。

Amazon 與 AWS 開頭的區分只是大致規律，有不少例外。
