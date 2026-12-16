# TripMate 数据库设计说明 V1.0

> 对应规划书第 5 章「全国旅游目的地数据库建设方案」、第 4 章方案面板字段、第 7.1 节天气缓存。
> 数据库：SQLite 3（开发期使用 3.53 验证），UTF-8 编码，外键约束开启。
> 建表脚本：[`database/schema.sql`](../database/schema.sql)；种子数据：[`data/seed/`](../data/seed/)；导入工具：[`scripts/import_seed.py`](../scripts/import_seed.py)。

---

## 1. 设计约定

Web 版运行时在基础脚本的 12 张表之外追加 9 张表。初始化代码见 [server.cpp](../src/server.cpp)、[account.cpp](../src/account.cpp)、[community.cpp](../src/community.cpp) 和 [chat.cpp](../src/chat.cpp)。

| 表名 | 用途 |
|---|---|
| web_owners | trip_id 外键关联旅行，随旅行删除。owner 区分访客令牌与账号归属，revision 用于并发更新检查。 |
| ai_usage | 按北京时间日期累计请求次数，不保存请求或回答。 |
| web_users | 用户名忽略大小写唯一。保存昵称、注册时间、随机盐、迭代次数和密码派生值。 |
| web_sessions | 登录令牌的 SHA-256 摘要作为主键，关联用户编号和过期时间，按过期时间建立索引。 |
| web_favorites | 用户编号与地点编号联合唯一，按插入顺序展示。地点来自目的地或景点表。 |
| web_admins | 管理员账号。 |
| web_submissions | 城市与景点投稿、审核记录和发布状态。 |
| web_submission_photos | 每份投稿最多三组 WebP 照片和缩略图。 |
| web_chat_turns | 旅行计划对应的助手对话与建议状态。 |

会话和收藏随用户删除而级联清理。合并访客数据时，旅行归属、收藏去重写入和会话创建处于同一事务中。

截至 2026 年 12 月 16 日，本地与线上均已导入 9 批资料，共 34 个省级行政区、40 个目的地、160 个景点、121 条美食和 83 条旅行提示。导入检查仍提示 7 个待核验字段。

| 约定 | 说明 |
| --- | --- |
| 主键 | 资料库表（provinces/destinations/attractions/local_foods/travel_tips）使用**显式稳定 ID**；用户业务表使用 `INTEGER PRIMARY KEY AUTOINCREMENT` |
| 日期时间 | 日期 `YYYY-MM-DD`，时间 `HH:MM`，时间戳 `YYYY-MM-DD HH:MM:SS`（本地时间，由 `datetime('now','localtime')` 生成） |
| 多值文本 | 标签、类型、偏好等短期不按标签表规范化的字段，使用英文/中文逗号分隔文本（如 `人文,美食,亲子`），与规划书字段保持一致 |
| 空值策略 | 门票、开放时间、预约政策等易变信息未知时为 `NULL` 或在文本中标注“待核验”，**禁止编造**；应用层提示“以官方最新公告为准” |
| 时间戳 | 所有主要表含 `created_at` / `updated_at`，`updated_at` 由触发器自动维护 |
| 外键删除 | 省份→目的地：`RESTRICT`（有目的地时禁止删省）；目的地→景点/美食/提示：`CASCADE`；删除旅行：行程/行李/消费/预算级联删除；删除景点：行程中的引用 `SET NULL`（保留活动名称） |

---

## 2. ER 关系图

```mermaid
erDiagram
    provinces ||--o{ destinations : "下辖"
    destinations ||--o{ attractions : "包含"
    destinations ||--o{ local_foods : "包含"
    destinations ||--o{ travel_tips : "包含"
    destinations ||--o{ trips : "被选为目的地(可空)"
    attractions ||--o{ itinerary_items : "被行程引用(可空)"
    trips ||--o{ itinerary_items : "包含每日活动"
    trips ||--o{ packing_items : "包含行李项"
    trips ||--o{ expenses : "包含实际消费"
    trips ||--o{ budget_estimates : "包含AI预算估算"

    provinces {
        int id PK
        text code "行政区划代码"
        text name
        text region_type
        text description
    }
    destinations {
        int id PK
        int province_id FK
        text city_name
        text name
        text travel_types
        text best_seasons
        int recommended_days
    }
    attractions {
        int id PK
        int destination_id FK
        text name
        text category
        text tags
        text best_seasons
        text recommended_duration
        text reservation_info
    }
    trips {
        int id PK
        text title
        text departure
        int destination_id FK
        text start_date
        text end_date
        int people_count
        real budget
        text preferences
        text transport_preference
        text travel_pace
        text special_requirements
        text status
        text plan_status
        text plan_json
    }
    itinerary_items {
        int id PK
        int trip_id FK
        int attraction_id FK
        int day_number
        text start_time
        text end_time
        text name
        int sort_order
    }
    packing_items {
        int id PK
        int trip_id FK
        text category
        text name
        int quantity
        int is_required
        int is_packed
    }
    expenses {
        int id PK
        int trip_id FK
        text category
        real amount
        text expense_date
    }
    budget_estimates {
        int id PK
        int trip_id FK
        text category
        real estimated_amount
        text source
    }
```

另有 `weather_cache`（天气查询缓存）与 `schema_migrations`（结构版本记录）两张支撑表，未画入主业务 ER 图。

---

## 3. 表清单与字段

### 3.1 旅游资料库（5 张，对应规划书 5.4）

#### provinces — 省级行政区（首批 34 条）

| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| id | INTEGER | PK，稳定 ID 1–34 |
| code | TEXT | 民政部 6 位行政区划代码，UNIQUE |
| name | TEXT | NOT NULL UNIQUE，名称 |
| region_type | TEXT | `省/自治区/直辖市/特别行政区`（CHECK） |
| description | TEXT | 简介 |
| cover_image | TEXT | 封面图相对路径，可空 |
| created_at / updated_at | TEXT | 自动维护 |

#### destinations — 目的地组

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | INTEGER | PK，建议 `province_id*100+序号`（如成都 2301） |
| province_id | INTEGER | FK→provinces，RESTRICT |
| city_name | TEXT | 城市/地区名（如“阿坝藏族羌族自治州”） |
| name | TEXT | 目的地组名；同省内 UNIQUE |
| description | TEXT | 介绍 |
| travel_types | TEXT | 类型标签，逗号分隔 |
| best_seasons | TEXT | 适合季节 |
| recommended_days | INTEGER | 建议天数，>0 |
| cover_image | TEXT | 封面路径 |
| source / verified_at | TEXT | 来源与核验日期 |
| created_at / updated_at | TEXT | 时间戳 |

#### attractions — 具体景点

字段：`id`、`destination_id`(FK CASCADE)、`name`、`city_name`、`description`、`category`、`tags`、`best_seasons`、`recommended_duration`（文本时长，如“3-4小时”）、`opening_hours`、`ticket_info`、`reservation_info`、`transport_info`、`tips`、`image_path`、`source`、`verified_at`、时间戳。

约束：同一目的地组内景点名 UNIQUE；`destination_id` 外键级联删除。

#### local_foods — 当地美食/特色体验

字段：`id`、`destination_id`(FK CASCADE)、`name`、`description`、`tags`、`image_path`、`source`、`verified_at`、时间戳；同组名称 UNIQUE。

#### travel_tips — 旅行提示

字段：`id`、`destination_id`(FK CASCADE)、`category`（气候/交通/安全/预约/消费/其他）、`content`、`season`（可空表示全年）、`source`、`verified_at`、时间戳。

### 3.2 用户业务表（4 张规划书表 + 2 张增补表）

#### trips — 旅行计划主表

| 字段 | 说明 | 依据 |
| --- | --- | --- |
| id | PK 自增 | 5.4 |
| title | 旅行名称，NOT NULL | 4.1 |
| departure | 出发地 | 3.2 |
| destination_id | FK→destinations，删除目的地时 SET NULL | 5.4 |
| destination_name | 目的地名称快照（允许 AI 推荐库外目的地） | 6.4 |
| start_date / end_date | 起止日期，CHECK 结束不早于开始 | 3.2 |
| people_count | 人数，默认 1，>0 | 3.2 |
| budget | 用户总预算，≥0 | 3.2/4.7 |
| preferences | 旅行偏好 | 3.2 |
| transport_preference | 交通偏好 | 3.2 |
| travel_pace | 节奏：轻松/适中/紧凑（CHECK） | 3.2 |
| special_requirements | 特殊要求 | 3.2 |
| status | 旅行状态：准备中/进行中/已完成 | 5.4 |
| plan_status | **方案状态**：未生成/生成中/待确认/已确认/生成失败 | 4.1 |
| plan_json | 最近一次 AI 结构化方案完整 JSON 快照 | 6.3/6.4 |
| weather_json | 最近天气上下文快照（含来源、更新时间） | 4.4/7.1 |
| created_at / updated_at | 时间戳 | — |

> **两个状态字段不要混淆**：`status` 是旅行实际执行状态；`plan_status` 是 AI 方案的确认流转状态。

#### itinerary_items — 每日行程

`id`、`trip_id`(FK CASCADE)、`day_number`（第几天，≥1）、`activity_date`（具体日期）、`start_time`、`end_time`（CHECK 结束不早于开始）、`attraction_id`(FK→attractions，删除景点 SET NULL)、`name`、`description`、`duration`、`transport_info`、`estimated_cost`（估算费用，≥0）、`notes`、`sort_order`、`source`（`user`/`ai`）、时间戳。

#### packing_items — 行李清单

`id`、`trip_id`(FK CASCADE)、`category`（证件类/衣物类/电子设备类/洗漱用品/药品及个人用品/其他用品）、`name`、`quantity`（默认 1，>0）、`is_required`、`is_packed`（0/1）、`note`、`sort_order`、`source`、时间戳；同一旅行内 `(category, name)` UNIQUE。

#### expenses — 实际消费

`id`、`trip_id`(FK CASCADE)、`category`（交通/住宿/餐饮/门票/当地交通/其他）、`amount`（NOT NULL，≥0）、`expense_date`、`description`、`note`、`created_at`。

#### budget_estimates — AI 预计预算（增补）

`id`、`trip_id`(FK CASCADE)、`category`、`estimated_amount`、`note`（估算依据，须标注为估算）、`source`（`ai`/`user_adjusted`）、时间戳；同一旅行同一分类 UNIQUE。

> 增补理由：规划书 4.7 要求“AI 预计预算”按分类展示并与用户实际消费分开统计，仅靠 `expenses` 无法承载估算值。

#### weather_cache — 天气缓存（增补）

`id`、`city_name`、`query_date`、`data_type`（`forecast` 预报 / `climate` 季节气候参考）、`data_json`、`source`、`fetched_at`；`(city_name, query_date, data_type)` UNIQUE。

> 增补理由：规划书 7.1 与阶段 5 要求天气服务具备错误处理与缓存，且远期日期只能存季节气候参考，不能伪装成预报。

#### schema_migrations — 结构版本

`version`、`name`、`applied_at`，当前版本 **v1**。

---

### 3.3 运行时扩展

C++ 服务启动时补建旅行归属、AI 用量、用户、会话、收藏、管理员、城市投稿、投稿照片和助手对话共 9 张表。基础脚本可独立运行，生产库共 21 张应用表、25 个显式索引和 9 个触发器。

- `web_chat_turns` 通过 `trip_id` 外键关联旅行，按轮保存用户提问、答复、天数、活动建议、处理状态和创建时间。`chat_trip_turn(trip_id,id)` 索引支持按旅行分页。读取和写入都以 `web_owners` 检查当前归属。删除旅行时由 SQLite 级联删除对应对话。

- `web_admins.user_id` 为主键，引用 `web_users.id`。权限绑定已核实的账号 ID。
- `web_submission_photos` 以 (submission, slot) 为联合主键，slot 取 0–2。submission 外键引用 web_submissions(id)，级联删除。full 和 small 为 WebP 二进制数据。待审照片仅作者和管理员可访问，发布后公开，撤回或退回时删除照片。
- `web_submissions` 以 `id` 为主键，保存作者、投稿 JSON、提交时间、状态、AI 风险与理由、审核人、审核时间、退回说明和发布后的目的地 ID。索引 `submission_owner` 和 `submission_state` 分别按作者、状态与编号检索。
- 新投稿进入 `pending`，作者可撤回为 `withdrawn`，管理员可退回为 `rejected` 或核实后发布为 `approved`。重投产生新记录。发布事务内再次检查重名，写入目的地、景点并更新投稿状态。已有城市保留原资料。

## 4. 索引

共 20 个业务索引，覆盖：

- 目的地浏览：`destinations(province_id/city_name/name)`；
- 景点搜索筛选：`attractions(destination_id/name/category/city_name)`；
- 美食、提示按目的地查询；
- 旅行列表：`trips(destination_id/status/updated_at)`；
- 行程按天排序：`itinerary_items(trip_id, day_number, sort_order)` 及 `attraction_id`；
- 行李、消费、预算、天气缓存的旅行/城市维度查询。

---

## 5. ID 规划与后续数据扩充

为支持按省份分批整理且不发生主键冲突，建议：

| 表 | ID 规则 | 示例 |
| --- | --- | --- |
| provinces | 固定 1–34，`code` 存区划代码 | 四川 id=23，code=510000 |
| destinations | `province_id * 100 + 省内序号` | 成都 2301、阿坝 2302 |
| attractions | `destination_id * 100 + 组内序号` | 大熊猫基地 230101 |
| local_foods / travel_tips | 同上（各表主键空间独立） | 成都火锅 230101 |
| 用户业务表 | 数据库自增，不与种子 ID 比较 | — |

社区发布在相应号段的 99 至 01 中倒序选取空号。后续扩充种子数据前须先核对运行库的已用编号，避免 UPSERT 覆盖投稿。

新增省份批次时：

1. 在 `data/seed/` 对应 JSON 中按号段追加记录（保持 UTF-8、`source`、`verified_at` 完整）；
2. 重新执行 `python scripts/import_seed.py`，脚本按 `id` 做 UPSERT，**可重复执行**；
3. 查看 `data/reports/` 下最新报告，处理空值与待核验项；
4. 不修改已有记录的稳定 ID；景点更名时保留同一 ID，避免行程引用失效。

---

## 6. 导入与校验

```powershell
# 在项目根目录执行
python scripts/import_seed.py            # 建表（若不存在）+ 增量导入，不影响 trips 等用户数据
python scripts/import_seed.py --reset    # 删库完全重建（会清空用户数据，需输入 yes 确认）
```

导入脚本仅依赖 Python 标准库，执行：

1. `database/schema.sql` 建表、索引、触发器；
2. JSON 静态校验（重复 ID、必填字段、同层级重名）；
3. 按外键顺序 UPSERT；
4. `PRAGMA foreign_key_check` 外键完整性检查；
5. 空值与“待核验”字段统计；
6. 生成 `data/reports/import_report_<时间戳>.md`。

当前首批数据：**34 个省级行政区、2 个目的地组、7 个景点、7 条美食、7 条提示**，外键检查通过，重复导入计数不变（幂等）。

---

## 7. 常用查询示例（C++ Repository 可直接使用）

```sql
-- 7.1 某省的目的地组
SELECT id, city_name, name, travel_types, best_seasons, recommended_days
FROM destinations WHERE province_id = ? ORDER BY id;

-- 7.2 目的地详情 + 景点列表
SELECT * FROM attractions WHERE destination_id = ? ORDER BY id;

-- 7.3 全局关键词搜索（名称/标签/城市/类型）
SELECT a.*, d.name AS destination_name, p.name AS province_name
FROM attractions a
JOIN destinations d ON a.destination_id = d.id
JOIN provinces p ON d.province_id = p.id
WHERE a.name LIKE ? OR a.tags LIKE ? OR a.category LIKE ? OR a.city_name LIKE ?
ORDER BY p.id, d.id, a.id;

-- 7.4 某旅行按天、按排序输出行程
SELECT * FROM itinerary_items
WHERE trip_id = ? ORDER BY day_number, sort_order, start_time;

-- 7.5 行李准备进度
SELECT COUNT(*) AS total,
       SUM(is_packed) AS packed,
       ROUND(100.0 * SUM(is_packed) / COUNT(*), 1) AS rate
FROM packing_items WHERE trip_id = ?;

-- 7.6 实际消费分类汇总
SELECT category, SUM(amount) AS total
FROM expenses WHERE trip_id = ? GROUP BY category ORDER BY total DESC;

-- 7.7 AI 预算 vs 实际消费
SELECT b.category,
       b.estimated_amount,
       COALESCE(e.spent, 0) AS actual_amount
FROM budget_estimates b
LEFT JOIN (
    SELECT category, SUM(amount) AS spent
    FROM expenses WHERE trip_id = ? GROUP BY category
) e ON e.category = b.category
WHERE b.trip_id = ?;
```

---

## 8. C++/Qt 接入说明

1. **推荐分发方式**：开发期用导入脚本生成 `data/tripmate.db`，随程序分发；程序首次启动时将模板库复制到用户可写目录（如 `QStandardPaths::AppDataLocation`），再用 `QSqlDatabase` 打开。避免把 `Program Files` 下的库设为只读导致写入失败。
2. 打开后立即执行：

   ```cpp
   QSqlQuery q(db);
   q.exec("PRAGMA foreign_keys = ON;");   // SQLite 外键默认按连接关闭，必须显式开启
   ```

3. 若需要在 C++ 端直接执行 `schema.sql` 做迁移，注意 `QSqlQuery::exec()` 一次只可靠执行单条语句；触发器体内含分号，不能简单按 `;` 切割。可使用 SQLite C 接口 `sqlite3_exec()` 执行整段脚本，或按 `schema_migrations` 版本逐语句迁移。
4. 所有用户输入使用**参数绑定**（`prepare` + `bindValue`），不要拼接 SQL；AI 返回的 `attraction_id` 必须查询 `attractions` 表验证存在，不存在则置空并标记“待核验”（规划书 6.4）。
5. 保存旅行方案时开启事务：更新 `trips` → 覆盖/更新 `itinerary_items`、`packing_items`、`budget_estimates`，任一失败 `rollback`，避免半写入。

---

## 9. 与规划书的字段差异登记

| 变更 | 依据 |
| --- | --- |
| provinces 增加 `code`、时间戳 | 行政区划代码是稳定公开编码，便于核验与去重；时间戳满足数据版本管理 |
| trips 增加 `transport_preference`、`special_requirements`、`plan_status`、`destination_name`、`plan_json`、`weather_json` | 3.2 输入项、4.1 方案状态、6.3 AI 结构化结果保存、4.4 天气快照 |
| itinerary_items 增加 `activity_date`、`estimated_cost`、`notes`、`source`、时间戳 | 4.2 活动字段、AI/人工来源区分与日期校验 |
| packing_items 增加 `sort_order`、`source`、时间戳 | 4.6 排序展示与 AI 重新生成场景 |
| expenses 增加 `expense_date`、`note` | 4.7 消费记录 |
| 新增 budget_estimates、weather_cache、schema_migrations | 4.7 预算估算、7.1 天气缓存、5.5 版本记录 |

以上变更均为**增补**，未删除或重命名规划书 5.4 中的任何字段。
