# Warehouse Query Agent｜Windows 新电脑部署指南

本项目是面向仓管人员的智能仓储问数助手。部署完成后，可以在浏览器中用中文复核订单库存、追查冻结和预留记录、按仓库统计出入库量。项目使用本地 PostgreSQL 和模拟数据，不会创建预留或执行发货。

本文以 Windows 10/11 64 位、PowerShell 和 DeepSeek API 为例。示例项目目录为 `.\warehouse_query_agent`，可将项目解压到 `E:\弘毅杯\warehouse_query_agent` 或 `D:\warehouse_query_agent` 等目录，并将下文命令中的项目路径统一替换为实际路径。

**首次部署**依次完成第 1 至 6 节。**已部署过的电脑**可直接看[第 8 节](#8-停止和再次启动)。需要用其他电脑或手机演示时，按[第 6.4 节](#64-局域网访问)启动前端。

## 1. 运行架构和端口

| 服务 | 技术 | 默认地址 | 用途 |
| --- | --- | --- | --- |
| 前端 | React + Vite | [http://127.0.0.1:5175](http://127.0.0.1:5175) | 智能问数、查询历史、元数据、评测中心 |
| 后端 | FastAPI + Uvicorn | [http://127.0.0.1:8011/docs](http://127.0.0.1:8011/docs) | 接口文档、查询任务、实时进度、导出和评测 |
| 数据库 | PostgreSQL 16 | `127.0.0.1:5442` | 订单、库存、出入库流水、元数据、审计及评测记录 |
| 大模型 | DeepSeek API | `https://api.deepseek.com` | 生成查询计划和 SQL，审核计划、SQL 与结果 |

Docker Compose 只启动 PostgreSQL。前端和后端分别在两个 PowerShell 窗口运行。前端将 `/api` 请求代理到 `http://127.0.0.1:8011`，无需另配前端 API 地址。

## 2. 前置条件

首次安装需要联网下载 Docker 镜像、Python 依赖和 npm 包。完整问数还需要能访问模型服务，并持有可用的 API Key。

### 2.1 安装基础软件

准备 Docker Desktop、Python 3.12、uv、Node.js 和 npm。项目支持 Python 3.11 及以上版本，本文统一使用 3.12。使用源码压缩包部署时无需安装 Git。

如果电脑已安装这些软件，可直接执行本节末尾的版本检查。新电脑可在具备安装权限的 PowerShell 中按需执行以下命令。

```powershell
winget install --id Docker.DockerDesktop --exact --source winget
winget install --id Python.Python.3.12 --exact --source winget
winget install --id astral-sh.uv --exact --source winget
winget install --id OpenJS.NodeJS.LTS --exact --source winget
```

如果 Docker Desktop 提示缺少 WSL 2，在管理员 PowerShell 中执行以下命令，并按提示重启电脑。

```powershell
wsl --install
```

重新打开 PowerShell，检查各命令是否可用。

```powershell
docker --version
docker compose version
python --version
uv --version
node --version
npm.cmd --version
```

如果只有 `uv` 命令不可用，也可执行 `python -m pip install uv`，并将后文的 `uv sync` 换成 `python -m uv sync`。

### 2.2 启动 Docker Desktop

打开 Docker Desktop，等待引擎启动。在 PowerShell 中运行 `docker info`，确认能看到服务端信息。

若系统盘空间有限，且 Docker Desktop 提供 `Settings → Resources → Advanced → Disk image location` 选项，可在首次创建数据库前将磁盘镜像位置设到空间充足的盘，例如 `D:\DockerDesktop`。应用设置并等待 Docker 重启。

## 3. 获取项目和配置密钥

### 3.1 解压仓储项目

将收到的源码包完整解压，进入 `warehouse_query_agent` 目录。若交接包中还有同级的 `warehouse_agent`，该目录属于另一套 SQLite 原型。

```powershell
Set-Location -LiteralPath '.\warehouse_query_agent'
Get-ChildItem -Force -Name
```

根目录应包含 `backend`、`frontend`、`docker-compose.yml` 和 `.env.example`。安装依赖还需要 `backend\uv.lock` 和 `frontend\package-lock.json`。

### 3.2 创建并编辑 `.env`

在根目录执行以下命令。若已经存在 `.env`，会直接打开原有配置。

```powershell
if (-not (Test-Path -LiteralPath '.env')) {
    Copy-Item -LiteralPath '.env.example' -Destination '.env'
}
notepad.exe .env
```

使用项目自带的 PostgreSQL 容器时，保留模板中的数据库连接地址。将 `your_deepseek_api_key` 替换为自己的密钥，并确认账号支持所填模型。

```dotenv
APP_NAME=仓储智能问数助手
DATABASE_URL=postgresql+psycopg://warehouse_agent:warehouse_demo@127.0.0.1:5442/warehouse_agent

LLM_PROVIDER=deepseek
LLM_MODEL=deepseek-chat
LLM_BASE_URL=https://api.deepseek.com
DEEPSEEK_API_KEY=your_deepseek_api_key
OPENAI_API_KEY=
```

- 只有网络需要代理时才添加 `LLM_PROXY_URL`，填写本机实际使用的 HTTP 代理地址。
- 切换到 OpenAI 时，将 `LLM_PROVIDER` 改为 `openai`，同步设置 `LLM_BASE_URL=https://api.openai.com/v1`、可用的 `LLM_MODEL` 和 `OPENAI_API_KEY`。程序会自动追加 `/chat/completions`。
- 建议只维护根目录的 `.env`。同名系统环境变量会优先生效。保存后若后端已在运行，需要重启后端。

**交接提醒**　只随源码提供 `.env.example`。不要打包真实的 `.env`、`.venv`、`node_modules`、日志或私有导出文件。模型可能接收问题、元数据和结果片段，请使用模拟数据演示。问数和批量评测会消耗模型额度。

## 4. 初始化本地数据库和演示数据

### 4.1 启动 PostgreSQL

在项目根目录执行。

```powershell
Set-Location -LiteralPath '.\warehouse_query_agent'
docker compose up -d --wait postgres
docker compose ps
```

确认 `postgres` 服务显示 `healthy`。Windows 使用 `5442` 端口连接容器内部的 `5432` 端口。

### 4.2 安装后端依赖并初始化仓储库

继续在同一窗口执行。

```powershell
Set-Location .\backend
uv sync --frozen --python 3.12
.\.venv\Scripts\python.exe -m db.initialize
```

[初始化脚本](backend/db/initialize.py) 会创建表结构，按顺序执行 [数据库迁移](backend/db/migrations/)，再加载仓储视图、演示数据、元数据和评测案例。无需手动逐个导入 SQL 文件。

成功后应看到以下提示。

```text
仓储库初始化完成，已核对 11 个基准案例。
```

其中 9 个案例核对参考 SQL 的查询结果，另 2 个保存预期追问字段。此步骤没有调用大模型，完整问数请在第 6 节验证。

> 初始化前请确认 `DATABASE_URL` 指向独立的仓储演示库。脚本会写入数据并更新视图。若提示金融业务库或基准不符，请先检查库名与数据版本，保留原库供排查。

### 4.3 核对演示数据

回到项目根目录，执行只读查询。

```powershell
Set-Location -LiteralPath '.\warehouse_query_agent'
docker compose exec -T postgres psql -U warehouse_agent -d warehouse_agent -c "SELECT order_no, available_qty, shortage_qty, review_status FROM mart.current_order_stock WHERE order_no IN ('SO-1001','SO-1003','SO-1004') ORDER BY order_no;"
```

新建演示库包含 4 个仓库（南宁一仓、南宁二仓、柳州配送仓、桂林保税仓）、8 种商品、20 张出库订单（覆盖充足、缺货、数据缺失、数据冲突四类状态）与 29 条出入库流水。上面的查询应返回以下三行。

| 订单号 | 本单可用量 | 发货缺口 | 复核状态 |
| --- | ---: | ---: | --- |
| SO-1001 | 60 | 10 | `shortage` |
| SO-1003 | 0 | 40 | `shortage` |
| SO-1004 | 空 | 空 | `data_missing` |

SO-1003 的库存记录齐全，确实没有可用库存。SO-1004 的冻结数据完整性无法确认，可用量和缺口均为 `NULL`，在 `psql` 中通常显示为空白。

## 5. 安装前端依赖

另开一个 PowerShell 窗口，按锁文件安装依赖。

```powershell
Set-Location -LiteralPath '.\warehouse_query_agent\frontend'
npm.cmd ci
```

等待安装结束。后续正常启动可跳过第 4、5 节。更换电脑或依赖文件更新后，再重新安装对应依赖。

## 6. 启动系统

### 6.1 窗口 A 启动后端

```powershell
Set-Location -LiteralPath '.\warehouse_query_agent\backend'
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8011 --reload
```

看到 `Application startup complete` 后，保持窗口运行。可打开 [接口文档](http://127.0.0.1:8011/docs) 查看全部 API。

### 6.2 窗口 B 启动前端

本机使用时执行以下命令。若需要其他设备访问，请直接使用第 6.4 节的命令，同一端口只启动一个前端实例。

```powershell
Set-Location -LiteralPath '.\warehouse_query_agent\frontend'
npm.cmd run dev -- --host 127.0.0.1 --port 5175 --strictPort
```

打开 [智能问数工作台](http://127.0.0.1:5175)，保持两个 PowerShell 窗口运行。

### 6.3 检查服务并完成第一次问数

在第三个 PowerShell 窗口执行以下命令。

```powershell
Invoke-RestMethod 'http://127.0.0.1:8011/api/health'
Invoke-RestMethod 'http://127.0.0.1:5175/api/health'
Invoke-RestMethod 'http://127.0.0.1:8011/api/metadata/overview'
Invoke-RestMethod 'http://127.0.0.1:8011/api/llm/status'
```

前两项应分别通过后端和前端代理返回 `status = ok`。第三项的 `table_count` 与 `metric_count` 应大于 0。第四项的 `api_key_configured = True` 表示后端读到了密钥，仍需实际提问验证模型权限和额度。

在“智能问数”页面输入以下问题，点击“运行查询”。

```text
现在 SO-1001 本单可用库存和缺口分别是多少？
```

页面应显示元数据检索、查询计划、SQL 审核、执行和结果审核等阶段。预期结果为 **本单可用 60 件，发货缺口 10 件**，与第 4.3 节的直接查询一致。

这张订单需要 70 件。账面库存 100 件，扣除冻结 10 件和其他订单预留 30 件，剩余 60 件。本单已经预留的 15 件仍可用于本单，不重复扣减。

演示库将“现在”固定为 **北京时间 2026 年 12 月 8 日 10:00**。库存示例覆盖当天 09:00 至 12:00，含起点、不含终点。可继续用下列问题测试。

| 测试问题 | 预期结果 |
| --- | --- |
| 2026-12-08 09:59 时 SO-1001 的可用量和缺口是多少？ | 临时预留尚未生效，可用 70 件，缺口 0 件 |
| 列出2026-12-08 10:00订单 SO-1001 的冻结和预留记录编号及其逐笔扣减量，包含本单预留。 | F-01、F-02 分别扣 6、4 件，R-01、R-02、R-03 分别扣 0、20、10 件 |
| 请给出 SO-1004 当前可用量、缺口以及复核状态。 | 返回 `data_missing`，两项数量均为空 |
| 按仓库编码汇总12月2日至12月8日的出库件数，从高到低显示。 | WH-C 115 件、WH-D 68 件、WH-A 45 件、WH-B 20 件 |
| 请帮我复核本单能不能发齐。 | 追问订单号，可补充 `SO-1001` |
| 找出低库存商品。 | 追问低库存阈值 |

查询完成后可在“查询历史”重新查看结果。默认预览最多 100 行，导出支持 Excel、CSV 和 JSON。

### 6.4 局域网访问

若前后端运行在同一台电脑，窗口 A 保持原命令即可。若窗口 B 已运行前端，先按 `Ctrl+C`，再执行以下命令。

```powershell
Set-Location -LiteralPath '.\warehouse_query_agent\frontend'
npm.cmd run dev -- --host 0.0.0.0 --port 5175 --strictPort
```

在同一可信局域网的另一台设备上，打开 Vite 输出中与当前网卡对应的 `Network` 地址，例如 `http://192.168.1.100:5175/`。实际 IP 可在主机运行 `ipconfig` 核对。`0.0.0.0` 是监听地址，其他设备应填写主机的局域网 IP。

前端会代理 API 请求，因此只需让演示设备访问主机的 `5175` 端口。后端和数据库可继续只监听本机。浏览器客户端 ID 用于关联查询历史，不能代替登录认证。请勿将开发服务直接暴露到公网。

## 7. 可选质量检查

修改代码或数据后，可在停服状态下运行以下检查。后端测试和 Ruff 需要安装 `dev` 可选依赖。

```powershell
Set-Location -LiteralPath '.\warehouse_query_agent\backend'
uv sync --frozen --extra dev --python 3.12
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\ruff.exe check app tests

Set-Location -LiteralPath '.\warehouse_query_agent\frontend'
npm.cmd run lint
npm.cmd run build
```

**单元与代码检查**　所有后端单元测试均已统一为仓储业务场景并全部通过（含低库存澄清恢复、SQL 护栏与事件脱敏校验）。

**业务评测**　在“评测中心”先选择“简单案例冒烟”，再按需运行完整评测集。可对照 [11 个基准案例](backend/db/cases.json) 查看差异。若页面结果与第 4.3 节不同，先确认连接的是同一数据库，再核对查询计划、生成的 SQL 和业务时点。

**维护入口**　项目沿用了 [finance-agent](https://github.com/uuPK/finance-agent) 的部分架构。当前查询主流程由 [QueryService.run](backend/app/services/query_service.py) 调度。库存计算口径见 [warehouse.sql](backend/db/warehouse.sql)，模拟数据见 [demo_records.sql](backend/db/demo_records.sql)，业务指标定义见 [catalog.py](backend/db/catalog.py)。

## 8. 停止和再次启动

### 8.1 停止服务并保留数据

在窗口 B 和窗口 A 分别按 `Ctrl+C` 停止前后端，再从项目根目录停止数据库。

```powershell
Set-Location -LiteralPath '.\warehouse_query_agent'
docker compose stop postgres
```

数据库保存在 Docker 数据卷中。`docker compose down -v` 会删除数据卷，不要将它作为日常停止或排障命令。复制项目源码只能重建演示数据，迁移查询历史和人工评测记录需要单独备份数据库。

### 8.2 下次启动

打开 Docker Desktop，等待引擎就绪。无需重新生成配置、初始化数据库或安装依赖。

**窗口 A · 数据库和后端**

```powershell
Set-Location -LiteralPath '.\warehouse_query_agent'
docker compose up -d --wait postgres
Set-Location .\backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8011 --reload
```

**窗口 B · 前端**

```powershell
Set-Location -LiteralPath '.\warehouse_query_agent\frontend'
npm.cmd run dev -- --host 127.0.0.1 --port 5175 --strictPort
```

访问 [http://127.0.0.1:5175](http://127.0.0.1:5175)。需要局域网演示时，将窗口 B 命令中的 `127.0.0.1` 换成 `0.0.0.0`。

若已执行 `npm.cmd run build` 且 `frontend\dist\index.html` 存在，重启后端后也可只运行窗口 A，直接在主机打开 [http://127.0.0.1:8011/](http://127.0.0.1:8011/)。此方式加载构建后的页面，修改前端源码后需重新构建。

## 9. 常见问题

### Docker Desktop 未启动或 PostgreSQL 无法连接

先确认 Docker Desktop 引擎已启动，再查看容器状态和最近 100 行日志。

```powershell
Set-Location -LiteralPath '.\warehouse_query_agent'
docker compose ps
docker compose logs --tail 100 postgres
```

容器健康但数据库连接失败时，核对根目录 `.env` 的库名、用户名、密码和端口。若提示找不到表，确认已在目标库完成第 4.2 节。

### 找不到命令或 Python 模块

安装软件后关闭并重新打开 PowerShell。若仍找不到命令，检查系统 `PATH`。如果提示 `No module named app` 或 `No module named db`，先进入 `backend` 目录，再用 `.\.venv\Scripts\python.exe` 执行。不要直接复用其他电脑复制过来的虚拟环境。

### 页面能打开，但查询报错或一直等待

再次运行第 6.3 节的四条检查命令。根据第一个失败的检查定位问题。

| 现象 | 检查位置 |
| --- | --- |
| 后端健康检查失败 | 窗口 A 是否仍在运行，端口是否为 `8011` |
| 后端正常，前端代理检查失败 | 窗口 B 的实际端口和 [Vite 代理配置](frontend/vite.config.ts) |
| 元数据接口失败或计数为 0 | 数据库连接、初始化输出和第 4.3 节的查询结果 |
| 密钥未配置或模型返回 401、429、超时 | 服务商、密钥、模型名、接口地址、余额、速率限制和代理设置 |

没有可用密钥时，部分问题仍会触发条件澄清，但动态 SQL 生成无法完成。修改 `.env` 后重启窗口 A，排障截图中请遮盖密钥。

### 局域网打不开页面，或提示 `window.crypto.randomUUID is not a function`

确认窗口 B 使用 `--host 0.0.0.0`，访问地址是主机当前网卡的 IPv4 地址。检查主机专用网络的防火墙入站规则，以及无线网络是否启用了客户端隔离。

当前 [客户端 ID 生成代码](frontend/src/lib/clientId.ts) 已兼容局域网 HTTP。若仍出现旧报错，按 `Ctrl+F5` 刷新，构建版需重新构建并重启后端。浏览器按协议、地址和端口分别保存客户端 ID。更换浏览器、切换 IP 或清除站点数据后，查询历史列表可能不同。

### 端口被占用

```powershell
Get-NetTCPConnection -LocalPort 5442,8011,5175 -State Listen -ErrorAction SilentlyContinue |
    Select-Object LocalAddress, LocalPort, State, OwningProcess
```

先确认是否已有同一项目在运行。若需要改端口，数据库端口要同时修改 [Docker 映射](docker-compose.yml) 和 `DATABASE_URL`。后端端口要同步修改 Uvicorn 启动参数和 Vite 代理目标。前端端口要同步更新访问地址，若浏览器直接跨域请求后端，还要检查 `BACKEND_CORS_ORIGINS`。
