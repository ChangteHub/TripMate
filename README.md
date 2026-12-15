# TripMate Web

浏览器访问的旅行规划工具。C++17 服务通过同一端口提供网页和 JSON 接口。前端使用原生 ES 模块，静态图片和字体均从本机加载。

## 本机启动

在项目根目录运行。首次安装或种子数据更新后执行导入命令。已有数据库且资料未变时，可以直接运行启动脚本。

```powershell
python scripts/import_seed.py
.\start.ps1
```

打开 [TripMate](http://127.0.0.1:8080/)。启动脚本优先使用 D 盘现有 MSYS2 UCRT64 环境，需要 GCC、CMake、Ninja、pkg-config、SQLite 和 libcurl。

## Linux 服务器

以下是 Debian 或 Ubuntu 的构建命令。将源码、CMakeLists.txt、vendor、web、database、scripts、data/seed 放在同一项目根目录。生产数据库放在持久化目录中，服务用户需对该目录和数据库有写权限。版本更新时使用增量导入保留已有旅行。

```sh
sudo apt-get install build-essential cmake pkg-config libsqlite3-dev libcurl4-openssl-dev python3 ca-certificates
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
| AI_URL、AI_MODEL、AI_KEY | 支持 JSON 输出的 Chat Completions 完整端点、模型名和服务端密钥。三项齐全时页面可切换 AI 与本地规划 |
| WEATHER | 设为 off 可禁用在线预报，保留季节参考 |
| GEO_URL、WEATHER_URL | 可替换的 Open-Meteo 兼容地名与天气接口 |

## 页面与数据

- 首页、探索和详情从 GET /api/catalog 读取资料。新增目的地会自动进入列表。现有两组目的地和七处景点配有 AI 生成的 WebP 示意图，新资料默认使用通用封面。
- 收藏保存在当前浏览器的 localStorage。每个标签页有一份 sessionStorage 草稿。点击保存方案后，旅行和明细写入 SQLite。
- 首次启动自动创建 web_owners，使用匿名 Cookie 归属旅行并记录修订号。使用同一站点和浏览器可以重开旅行。清除 Cookie 或更换浏览器后会得到新的访问身份。
- POST /api/plan 返回待确认的安排。AI 输出字段为 advice、itinerary_items、packing_items、budget_estimates，具体约定见 src/services.cpp。C++ 在写入前校验景点、日期、冲突、数量及金额。AI 请求失败时可以切回本地规划。启用 AI 后，服务会把旅行需求、选中目的地的景点资料和天气上下文发给配置的模型。
- POST /api/weather 查询可用日期的天气，缓存两小时。天气和地名数据来自 [Open-Meteo](https://open-meteo.com/)，未覆盖的日期使用季节参考。
- GET /api/trips 返回当前浏览器的旅行。GET /api/trips/{id} 读取详情。POST /api/trips 新增或更新，DELETE /api/trips/{id} 删除。写操作使用 X-TripMate 请求头，值为 1。更新及删除需携带 revision，版本落后时返回 409。

网页使用 Allura 和 Noto Serif SC 标题字体子集，授权见 web/assets。HTTP 和 JSON 头文件沿用原 C++ 项目的 cpp-httplib 和 nlohmann/json。

## 本机验收

在独立的数据库副本上用 Chrome 检查桌面和手机布局。完成了按景点名搜索、收藏、带景点创建、阻止时间冲突、添加活动、编辑清单、记录支出、保存、刷新重开、修改需求、修改状态、删除等操作。另验证了成都天气、不同浏览器隔离、过期版本拒绝和事务失败回滚。真实模型端点和 Linux 服务器尚待联调。
