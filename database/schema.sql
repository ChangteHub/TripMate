-- ============================================================================
-- TripMate 全国旅游目的地智能规划系统 - SQLite 数据库结构 V1.0
-- 对应规划书：第 5.4 节建议数据表 + 第 3.2/4.x/7.1 节必需字段
-- 编码：UTF-8
-- 说明：
--   1. 种子资料表（provinces/destinations/attractions/local_foods/travel_tips）
--      使用显式稳定 ID，由 data/seed/*.json 导入，可重复执行（UPSERT）。
--   2. 用户业务表（trips 及子表）使用 AUTOINCREMENT，删除旅行时级联清理。
--   3. 日期统一 TEXT：日期 'YYYY-MM-DD'，时间 'HH:MM'，时间戳
--      'YYYY-MM-DD HH:MM:SS'（本地时间）。
--   4. 易变信息（门票/开放时间/预约政策）允许 NULL，禁止编造；
--      应用层应提示“以官方最新公告为准”。
-- ============================================================================

PRAGMA foreign_keys = ON;

-- ----------------------------------------------------------------------------
-- 0. 结构版本记录（规划书 5.5 第 10 条：结构/数据更新保留版本记录）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS schema_migrations (
    version      INTEGER PRIMARY KEY,
    name         TEXT    NOT NULL,
    applied_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- ============================================================================
-- 一、旅游目的地资料库（只读种子数据为主）
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. provinces 省级行政区（34 条：23 省 / 5 自治区 / 4 直辖市 / 2 特别行政区）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS provinces (
    id           INTEGER PRIMARY KEY,                -- 稳定 ID（种子文件显式指定）
    code         TEXT    UNIQUE,                     -- 民政部行政区划代码（6 位）
    name         TEXT    NOT NULL UNIQUE,            -- 名称
    region_type  TEXT    NOT NULL
                 CHECK (region_type IN ('省','自治区','直辖市','特别行政区')),
    description  TEXT,                               -- 简介
    cover_image  TEXT,                               -- 封面图片相对路径
    created_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- ----------------------------------------------------------------------------
-- 2. destinations 目的地组（城市/地区下的旅游主题组，如“成都城市旅游”）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS destinations (
    id               INTEGER PRIMARY KEY,
    province_id      INTEGER NOT NULL
                     REFERENCES provinces(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    city_name        TEXT    NOT NULL,               -- 所属城市/地区（如 成都市、阿坝藏族羌族自治州）
    name             TEXT    NOT NULL,               -- 目的地组名称
    description      TEXT,                           -- 目的地介绍
    travel_types     TEXT,                           -- 旅游类型标签（逗号分隔：人文,美食,自然...）
    best_seasons     TEXT,                           -- 适合季节
    recommended_days INTEGER CHECK (recommended_days IS NULL OR recommended_days > 0),
    cover_image      TEXT,                           -- 封面图片相对路径
    source           TEXT,                           -- 主要资料来源
    verified_at      TEXT,                           -- 核验日期 YYYY-MM-DD
    created_at       TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at       TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    UNIQUE (province_id, name)
);

-- ----------------------------------------------------------------------------
-- 3. attractions 具体景点
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attractions (
    id                   INTEGER PRIMARY KEY,
    destination_id       INTEGER NOT NULL
                         REFERENCES destinations(id) ON DELETE CASCADE ON UPDATE CASCADE,
    name                 TEXT    NOT NULL,           -- 景点名称
    city_name            TEXT,                       -- 所属城市/地区（冗余便于检索展示）
    description          TEXT,                       -- 景点介绍
    category             TEXT,                       -- 景点类型（自然景观/历史人文/主题乐园...）
    tags                 TEXT,                       -- 标签（逗号分隔）
    best_seasons         TEXT,                       -- 适合季节
    recommended_duration TEXT,                       -- 建议游玩时长（文本，如“2-3小时”）
    opening_hours        TEXT,                       -- 开放时间；未知为 NULL
    ticket_info          TEXT,                       -- 门票信息；未知为 NULL
    reservation_info     TEXT,                       -- 预约信息；未知为 NULL 或注明“待核验”
    transport_info       TEXT,                       -- 交通说明
    tips                 TEXT,                       -- 注意事项
    image_path           TEXT,                       -- 图片相对路径（AI 示意图须另行标注）
    source               TEXT,                       -- 信息来源
    verified_at          TEXT,                       -- 核验日期
    created_at           TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at           TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    UNIQUE (destination_id, name)
);

-- ----------------------------------------------------------------------------
-- 4. local_foods 当地美食/特色体验
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS local_foods (
    id             INTEGER PRIMARY KEY,
    destination_id INTEGER NOT NULL
                   REFERENCES destinations(id) ON DELETE CASCADE ON UPDATE CASCADE,
    name           TEXT    NOT NULL,
    description    TEXT,
    tags           TEXT,
    image_path     TEXT,
    source         TEXT,
    verified_at    TEXT,
    created_at     TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at     TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    UNIQUE (destination_id, name)
);

-- ----------------------------------------------------------------------------
-- 5. travel_tips 旅行提示（气候/交通/安全/预约等）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS travel_tips (
    id             INTEGER PRIMARY KEY,
    destination_id INTEGER NOT NULL
                   REFERENCES destinations(id) ON DELETE CASCADE ON UPDATE CASCADE,
    category       TEXT    NOT NULL,                 -- 气候/交通/安全/预约/消费/其他
    content        TEXT    NOT NULL,                  -- 提示内容
    season         TEXT,                             -- 适用季节，可为空（全年通用）
    source         TEXT,
    verified_at    TEXT,
    created_at     TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at     TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- ============================================================================
-- 二、用户旅行计划业务数据
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 6. trips 旅行计划主表
--    status      ：旅行执行状态（规划书 5.4）准备中/进行中/已完成
--    plan_status ：AI 方案状态（规划书 4.1）未生成/生成中/待确认/已确认/生成失败
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS trips (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    title                TEXT    NOT NULL,           -- 旅行名称
    departure            TEXT,                       -- 出发地（3.2 建议必填）
    destination_id       INTEGER
                         REFERENCES destinations(id) ON DELETE SET NULL ON UPDATE CASCADE,
    destination_name     TEXT,                       -- 目的地名称快照（允许 AI 推荐库外目的地时留存）
    start_date           TEXT,                       -- 开始日期 YYYY-MM-DD
    end_date             TEXT,                       -- 结束日期 YYYY-MM-DD
    people_count         INTEGER NOT NULL DEFAULT 1
                         CHECK (people_count > 0),
    budget               REAL    CHECK (budget IS NULL OR budget >= 0),  -- 用户总预算（选填）
    preferences          TEXT,                       -- 旅行偏好（美食,自然,人文...）
    transport_preference TEXT,                       -- 交通偏好（高铁/飞机/自驾...，3.2）
    travel_pace          TEXT
                         CHECK (travel_pace IS NULL OR travel_pace IN ('轻松','适中','紧凑')),
    special_requirements TEXT,                       -- 特殊要求（少走路/带老人儿童/饮食禁忌，3.2）
    status               TEXT    NOT NULL DEFAULT '准备中'
                         CHECK (status IN ('准备中','进行中','已完成')),
    plan_status          TEXT    NOT NULL DEFAULT '未生成'
                         CHECK (plan_status IN ('未生成','生成中','待确认','已确认','生成失败')),
    plan_json            TEXT,                       -- 最近一次 AI 结构化方案完整快照（6.3 JSON）
    weather_json         TEXT,                       -- 最近天气上下文快照（含来源/更新时间）
    created_at           TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at           TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date)
);

-- ----------------------------------------------------------------------------
-- 7. itinerary_items 每日行程活动（规划书 4.2 / 5.4）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS itinerary_items (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    trip_id        INTEGER NOT NULL
                   REFERENCES trips(id) ON DELETE CASCADE ON UPDATE CASCADE,
    day_number     INTEGER NOT NULL CHECK (day_number >= 1),   -- 第几天（DAY 1...）
    activity_date  TEXT,                             -- 对应日期 YYYY-MM-DD（可由 start_date+day 推算，冗余便于校验）
    start_time     TEXT,                             -- 开始时间 HH:MM
    end_time       TEXT,                             -- 结束时间 HH:MM
    attraction_id  INTEGER
                   REFERENCES attractions(id) ON DELETE SET NULL ON UPDATE CASCADE, -- 对应库内景点 ID；库外为 NULL
    name           TEXT    NOT NULL,                 -- 景点/活动名称
    description    TEXT,                             -- 活动说明
    duration       TEXT,                             -- 建议停留时长
    transport_info TEXT,                             -- 交通建议
    estimated_cost REAL    CHECK (estimated_cost IS NULL OR estimated_cost >= 0), -- 预计费用（估算）
    notes          TEXT,                             -- 注意事项
    sort_order     INTEGER NOT NULL DEFAULT 0,       -- 当天/整体排序
    source         TEXT    NOT NULL DEFAULT 'user',  -- user / ai（区分人工与 AI 生成，便于校验）
    created_at     TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at     TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    CHECK (end_time IS NULL OR start_time IS NULL OR end_time >= start_time)
);

-- ----------------------------------------------------------------------------
-- 8. packing_items 行李清单（规划书 4.6 / 5.4）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS packing_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    trip_id     INTEGER NOT NULL
                REFERENCES trips(id) ON DELETE CASCADE ON UPDATE CASCADE,
    category    TEXT    NOT NULL,                    -- 证件类/衣物类/电子设备类/洗漱用品/药品及个人用品/其他用品
    name        TEXT    NOT NULL,                    -- 物品名称
    quantity    INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
    is_required INTEGER NOT NULL DEFAULT 1 CHECK (is_required IN (0,1)),  -- 是否必需
    is_packed   INTEGER NOT NULL DEFAULT 0 CHECK (is_packed IN (0,1)),    -- 是否已准备
    note        TEXT,                                -- 备注
    sort_order  INTEGER NOT NULL DEFAULT 0,
    source      TEXT    NOT NULL DEFAULT 'user',     -- user / ai
    created_at  TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at  TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    UNIQUE (trip_id, category, name)
);

-- ----------------------------------------------------------------------------
-- 9. expenses 实际消费记录（规划书 4.7 / 5.4）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS expenses (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    trip_id      INTEGER NOT NULL
                 REFERENCES trips(id) ON DELETE CASCADE ON UPDATE CASCADE,
    category     TEXT    NOT NULL,                   -- 交通/住宿/餐饮/门票/当地交通/其他
    amount       REAL    NOT NULL CHECK (amount >= 0),
    expense_date TEXT,                               -- 消费日期 YYYY-MM-DD
    description  TEXT,                               -- 消费说明
    note         TEXT,                               -- 备注
    created_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- ----------------------------------------------------------------------------
-- 10. budget_estimates AI 预计预算分类（规划书 4.7：AI 估算须与实际消费分开）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS budget_estimates (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    trip_id          INTEGER NOT NULL
                     REFERENCES trips(id) ON DELETE CASCADE ON UPDATE CASCADE,
    category         TEXT    NOT NULL,               -- 交通/住宿/餐饮/门票/当地交通/其他
    estimated_amount REAL    NOT NULL DEFAULT 0 CHECK (estimated_amount >= 0),
    note             TEXT,                           -- 估算依据说明（须标注为估算）
    source           TEXT    NOT NULL DEFAULT 'ai',  -- ai / user_adjusted
    created_at       TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at       TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    UNIQUE (trip_id, category)
);

-- ----------------------------------------------------------------------------
-- 11. weather_cache 天气查询缓存（规划书 7.1：错误处理与缓存；区分预报/气候参考）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS weather_cache (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    city_name    TEXT    NOT NULL,                   -- 查询城市
    query_date   TEXT    NOT NULL,                   -- 查询目标日期或日期范围标识
    data_type    TEXT    NOT NULL CHECK (data_type IN ('forecast','climate')), -- 预报 / 季节气候参考
    data_json    TEXT    NOT NULL,                   -- 原始/归一化天气 JSON
    source       TEXT,                               -- 天气服务来源
    fetched_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    UNIQUE (city_name, query_date, data_type)
);

-- ============================================================================
-- 三、索引（目的地浏览、搜索筛选、行程/清单/消费查询）
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_destinations_province ON destinations(province_id);
CREATE INDEX IF NOT EXISTS idx_destinations_city     ON destinations(city_name);
CREATE INDEX IF NOT EXISTS idx_destinations_name     ON destinations(name);

CREATE INDEX IF NOT EXISTS idx_attractions_destination ON attractions(destination_id);
CREATE INDEX IF NOT EXISTS idx_attractions_name        ON attractions(name);
CREATE INDEX IF NOT EXISTS idx_attractions_category   ON attractions(category);
CREATE INDEX IF NOT EXISTS idx_attractions_city        ON attractions(city_name);

CREATE INDEX IF NOT EXISTS idx_foods_destination ON local_foods(destination_id);
CREATE INDEX IF NOT EXISTS idx_tips_destination  ON travel_tips(destination_id);
CREATE INDEX IF NOT EXISTS idx_tips_category    ON travel_tips(category);

CREATE INDEX IF NOT EXISTS idx_trips_destination ON trips(destination_id);
CREATE INDEX IF NOT EXISTS idx_trips_status      ON trips(status);
CREATE INDEX IF NOT EXISTS idx_trips_updated    ON trips(updated_at);

CREATE INDEX IF NOT EXISTS idx_itinerary_trip    ON itinerary_items(trip_id);
CREATE INDEX IF NOT EXISTS idx_itinerary_day     ON itinerary_items(trip_id, day_number, sort_order);
CREATE INDEX IF NOT EXISTS idx_itinerary_attraction ON itinerary_items(attraction_id);

CREATE INDEX IF NOT EXISTS idx_packing_trip      ON packing_items(trip_id, category);
CREATE INDEX IF NOT EXISTS idx_expenses_trip     ON expenses(trip_id, category);
CREATE INDEX IF NOT EXISTS idx_budget_trip       ON budget_estimates(trip_id);
CREATE INDEX IF NOT EXISTS idx_weather_city_date ON weather_cache(city_name, query_date);

-- ============================================================================
-- 四、updated_at 自动更新触发器（SQLite 默认不开启递归触发器，不会自触发）
-- ============================================================================
CREATE TRIGGER IF NOT EXISTS trg_provinces_updated
    AFTER UPDATE ON provinces
BEGIN
    UPDATE provinces SET updated_at = datetime('now','localtime') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_destinations_updated
    AFTER UPDATE ON destinations
BEGIN
    UPDATE destinations SET updated_at = datetime('now','localtime') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_attractions_updated
    AFTER UPDATE ON attractions
BEGIN
    UPDATE attractions SET updated_at = datetime('now','localtime') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_local_foods_updated
    AFTER UPDATE ON local_foods
BEGIN
    UPDATE local_foods SET updated_at = datetime('now','localtime') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_travel_tips_updated
    AFTER UPDATE ON travel_tips
BEGIN
    UPDATE travel_tips SET updated_at = datetime('now','localtime') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_trips_updated
    AFTER UPDATE ON trips
BEGIN
    UPDATE trips SET updated_at = datetime('now','localtime') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_itinerary_updated
    AFTER UPDATE ON itinerary_items
BEGIN
    UPDATE itinerary_items SET updated_at = datetime('now','localtime') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_packing_updated
    AFTER UPDATE ON packing_items
BEGIN
    UPDATE packing_items SET updated_at = datetime('now','localtime') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_budget_updated
    AFTER UPDATE ON budget_estimates
BEGIN
    UPDATE budget_estimates SET updated_at = datetime('now','localtime') WHERE id = NEW.id;
END;

-- ============================================================================
-- 五、结构版本登记
-- ============================================================================
INSERT OR IGNORE INTO schema_migrations(version, name)
VALUES (1, 'initial_schema_trip_mate_v1');
