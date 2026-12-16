# TripMate Web

浏览器访问的旅行规划工具。C++17 服务通过同一端口提供网页和 JSON 接口。前端使用原生 ES 模块，静态图片和字体均从本机加载。

[项目架构、技术栈与 C++ 旅行助手](docs/项目架构与技术栈.md) · [测试用例与结果](docs/测试用例与结果.md)

## 本机启动

在项目根目录运行。首次安装或种子数据更新后执行导入命令。已有数据库且资料未变时，可以直接运行启动脚本。

```powershell
python scripts/import_seed.py
.\start.ps1
```

打开 [TripMate](http://127.0.0.1:8080/)。启动脚本优先使用 D 盘现有 MSYS2 UCRT64 环境，需要 GCC、CMake、Ninja、pkg-config、SQLite、OpenSSL、libcurl 和 libwebp。可在 UCRT64 终端执行 `pacman -S --needed mingw-w64-ucrt-x86_64-libwebp`，或在 CMake 中指定 `-DWEBP_ROOT=路径`，指向含头文件及 WebP、SharpYUV 静态库的目录。

## Linux 服务器

发布前端改动时，在项目根目录运行 `python scripts/version_web.py`，再同步 `web/` 文件夹。脚本会按文件内容更新 HTML 和模块引用中的版本号，避免手机浏览器混用新旧脚本。可用 `python scripts/version_web.py --check` 检查是否有遗漏。

以下是 Debian 或 Ubuntu 的构建命令。将源码、CMakeLists.txt、vendor、web、database、scripts、data/seed 放在同一项目根目录。生产数据库放在持久化目录中，服务用户需对该目录和数据库有写权限。版本更新时使用增量导入保留已有旅行。

```sh
sudo apt-get install build-essential cmake pkg-config libsqlite3-dev libssl-dev libcurl4-openssl-dev libwebp-dev python3 ca-certificates
python3 scripts/import_seed.py
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --parallel 2
./build/tripmate
```

服务的工作目录为项目根目录。默认监听本机 8080，反向代理将站点根路径转发到 http://127.0.0.1:8080/，覆盖静态资源和 /api/。启用 HTTPS 后设置 TRIP_SECURE=1。代理读取超时建议 120 秒。可通过 GET /api/health 做存活检查。

| 服务端环境变量 | 用途 |
| --- | --- |
| TRIP_HOST、PORT | 监听地址与端口，默认 127.0.0.1 和 8080 |
| TRIP_DB | SQLite 文件，默认 data/tripmate.db。自定义路径时导入命令也需传入 --db 和同一路径 |
| AI_URL、AI_MODEL、AI_KEY | 支持 JSON 输出的 Chat Completions 完整端点、模型名和服务端密钥。三项齐全时页面可切换 AI 与规则规划 |
| AI_DAILY_LIMIT | 全站每天的模型请求上限，默认 200。按北京时间计数，已发送的失败请求也占用次数 |
| AI_TIMEOUT_SECONDS | 单次模型请求超时，默认 75 秒，可设为 1 至 90 秒 |
| WEATHER | 设为 off 可禁用在线预报，保留季节参考 |
| GEO_URL、WEATHER_URL | 可替换的 Open-Meteo 兼容地名与天气接口 |

## 页面与数据

- 首页、探索和详情从 GET /api/catalog 读取资料。种子数据包含 34 个省级行政区、40 组目的地、160 个景点、121 条美食、83 条提示。200 个地点均有独立封面，其中 199 张为实景照片，鸽子窝公园使用 AI 示意图。7 项预约或营业信息仍需核实。
- 200 张地点大图和 6 张背景的长边至少 1920 像素，短边至少 1080 像素。其中 `train`、`planning`、鸽子窝公园和张家界黄龙洞由较小的原图放大。地点卡片按显示尺寸和屏幕像素密度选择图源，手机使用较小的背景。署名页按需取缩略图，在站内打开大图，可点「关闭」、点图片或按 Esc 返回。社区新增地点未配实景时使用通用示意图。
- 手机端可在探索页底部翻页，在省份和排序旁跳页。长行程可在日期菜单直接选天。发布网页前运行 `python scripts/version_web.py` 并用 `--check` 核对版本。微信内切回旧页面时会检查是否有新版本。
- [图片署名](web/credits.html)按地点列出来源、作者和许可。新增照片时，在 `web/assets/places/` 和子目录 `small/` 分别放入以地点编号命名的 WebP 大图和 640 像素宽的缩略图，同步更新 `web/photos.js` 与署名页。照片沿用各自许可。
- POST /api/assistant 接收旅行需求、活动、当前日期和消息。明确输入「放弃第一天的行程」或点「清空当天行程」会直接修改可撤销的草稿。点「保留原安排」只丢弃调整建议。模型生成的修改须确认，「保存方案」才写入行程。导出 PDF 通过浏览器打印当前草稿。
- 每份计划有独立的助手对话。新草稿的对话随草稿保存在当前标签页，首次保存方案后随计划同步到服务端。已保存计划的问答独立写入数据库，无需再次保存方案。GET /api/trips/{id}/chat 按页读取对话，POST 更新建议处理状态。删除计划时会删除关联聊天。
- 访客旅行关联当前浏览器的 Cookie，访客收藏保存在 localStorage。通过右上角「我的」注册或登录，可选择合并访客旅行和收藏。合并会转移归属，退出后访客无法再打开这些旅行。草稿按身份和标签页分开存放，跨设备查看前请先保存。
- 用户名为 3–24 位字母、数字或下划线，忽略大小写。密码为 8–128 个字符。账号页支持修改昵称和密码，暂未提供忘记密码找回。会话有效期 30 天，退出注销本次会话，修改密码注销全部会话。
- 登录后在「探索目的地」或「我的」添加旅游城市，填写 1–8 个景点和公开 HTTPS 资料来源。「我的投稿」支持查看进度、撤回待审稿件、修改后重投。每人最多同时有 10 条待审记录。
- 可选传 1–3 张 JPG、PNG 或 WebP 实拍图，每张不超过 15 MB。浏览器压缩，服务端解码并重新生成 WebP 大图和缩略图。待审时仅作者和管理员可见，AI 辅审只处理文字和链接。管理员核实照片及授权后才能发布，首张可作为新城市封面。撤回或退回时删除照片。
- 管理员从「我的 → 管理员面板」进入 `#admin`。服务器运维核实账号后，将已有用户的数字 ID 写入 `web_admins(user_id)`，删除该行可撤销权限。注册时不会自动授予权限。
- 管理员可点击「AI 辅审」，将投稿内容和来源链接发送给已配置的模型。模型不访问链接，不能验证事实。高风险稿件必须退回，其余稿件也须人工核对来源、地点、真实性和内容规范后方可发布。通过审核的新地点会进入公共资料库，已有城市只追加新景点。
- GET /api/account 返回当前身份及账号收藏。POST /api/account/ 下提供 register、login、logout、profile、password 和 favorites。生产环境须启用 HTTPS、TRIP_SECURE=1 和站点配置中的登录限流。
- 新建旅行可输入城市、地区或景点，从候选列表选择。选中景点会优先安排，未收录的地点可转到投稿页。规则规划由服务器按偏好和节奏每天安排 1–3 个景点，景点不足时留出自由活动，不调用大模型。
- POST /api/plan 返回待确认的安排。AI 输出字段为 advice、itinerary_items、packing_items、budget_estimates，具体约定见 src/services.cpp。C++ 在写入前校验景点、日期、冲突、数量及金额。AI 请求失败时可以切回规则规划。启用 AI 后，服务会把旅行需求、选中目的地的景点资料和天气上下文发给配置的模型。
- POST /api/weather 查询可用日期的天气，缓存两小时。天气和地名数据来自 [Open-Meteo](https://open-meteo.com/)，未覆盖的日期使用季节参考。
- GET /api/trips 返回当前身份的旅行。GET /api/trips/{id} 读取详情。POST /api/trips 新增或更新，DELETE /api/trips/{id} 删除。写操作使用 X-TripMate 请求头，值为 1。更新及删除需携带 revision，版本落后时返回 409。

网页使用 Allura 和 Noto Serif SC 标题字体子集，授权见 web/assets。HTTP 和 JSON 头文件沿用原 C++ 项目的 cpp-httplib 和 nlohmann/json。

## 部署和演示

已在 [线上站点](https://tripmate.swustmarket.xyz/) 验证 Agnes 3.0 Flash 生成、单日调整、保存重开与天气查询。服务由 systemd 管理，监听 127.0.0.1:18087。Nginx 配置和服务文件在 deploy/。服务目录 /opt/tripmate，运行库 /var/lib/tripmate/tripmate.db。密钥从 root 专用的 /etc/tripmate/service.env 读取，权限为 600。更新后执行 sudo systemctl restart tripmate。更改站点配置后先用 sudo nginx -t 检查。

本机 Windows 启动脚本在没有 AI_KEY 时读取当前用户的 DPAPI 文件。更新密钥时使用 PowerShell 的安全输入，重启本机服务后生效。

```powershell
$dir = New-Item -ItemType Directory -Force -Path "$env:LOCALAPPDATA\TripMate"
Read-Host 'Agnes Key' -AsSecureString | ConvertFrom-SecureString | Set-Content -LiteralPath "$dir\agnes.dpapi" -NoNewline -Encoding ascii
```

完成本机编译后运行 `python scripts/seed_demo_via_api.py`。打开的演示页在 18088 端口使用独立的 build/demo 数据库，禁用天气和 AI 联网。使用同一浏览器再次访问演示入口可打开已保存的同名旅行。按 Ctrl+C 停止。运行 `python scripts/check_api.py` 可用临时库和模拟模型检查异常处理，详见[测试用例与结果](docs/测试用例与结果.md)。
