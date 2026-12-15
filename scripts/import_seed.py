#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
TripMate 种子数据导入与校验工具（仅使用 Python 标准库）

功能：
  1. 首次运行时按 database/schema.sql 创建 SQLite 数据库；
  2. 将 data/seed/*.json 按外键顺序以 UPSERT 方式导入，可重复执行，
     不会产生重复 ID 或重复记录（规划书阶段 2 验收要求）；
  3. 导入前后执行数据质量校验：
       - JSON 内部重复 ID / 必填字段缺失；
       - 数据库外键完整性（PRAGMA foreign_key_check）；
       - 关键字段空值统计、“待核验”字段清单；
       - 同层级重名检查（数据库 UNIQUE 约束兜底）；
  4. 在 data/reports/ 下生成带时间戳的 Markdown 导入报告。

用法：
  python scripts/import_seed.py                # 在现有库上建表/更新种子数据（不影响用户数据）
  python scripts/import_seed.py --reset      # 删除旧库后完全重建（会清空 trips 等用户数据，需确认）
  python scripts/import_seed.py --reset --yes
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from datetime import datetime
from pathlib import Path

# Windows 控制台中文输出保险
try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DB = ROOT / "data" / "tripmate.db"
SCHEMA_FILE = ROOT / "database" / "schema.sql"
SEED_DIR = ROOT / "data" / "seed"
REPORT_DIR = ROOT / "data" / "reports"

# 导入顺序必须满足外键依赖
# pattern 会匹配 seed 目录下所有批次文件，例如
# destinations.json、destinations_b2.json、destinations_20261220.json。
# 同表多文件按文件名排序后合并校验、统一 UPSERT。
DATASETS = [
    {
        "table": "provinces",
        "pattern": "provinces*.json",
        "required": ["id", "name", "region_type"],
        "quality_fields": ["code", "name", "region_type", "description"],
    },
    {
        "table": "destinations",
        "pattern": "destinations*.json",
        "required": ["id", "province_id", "city_name", "name"],
        "quality_fields": ["description", "travel_types", "best_seasons",
                           "recommended_days", "source", "verified_at"],
    },
    {
        "table": "attractions",
        "pattern": "attractions*.json",
        "required": ["id", "destination_id", "name"],
        "quality_fields": ["description", "category", "tags", "best_seasons",
                           "recommended_duration", "source", "verified_at"],
    },
    {
        "table": "local_foods",
        "pattern": "local_foods*.json",
        "required": ["id", "destination_id", "name"],
        "quality_fields": ["description", "tags", "source", "verified_at"],
    },
    {
        "table": "travel_tips",
        "pattern": "travel_tips*.json",
        "required": ["id", "destination_id", "category", "content"],
        "quality_fields": ["category", "content", "source", "verified_at"],
    },
]


def now_str() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def load_records(path: Path) -> list[dict]:
    """兼容两种 JSON 形态：直接数组，或 {"records": [...]} 包装对象。"""
    with path.open("r", encoding="utf-8") as f:
        data = json.load(f)
    if isinstance(data, list):
        return data
    if isinstance(data, dict) and isinstance(data.get("records"), list):
        return data["records"]
    raise ValueError(f"{path.name} 顶层必须是数组或包含 records 数组的对象")


def table_columns(conn: sqlite3.Connection, table: str) -> list[str]:
    return [row[1] for row in conn.execute(f'PRAGMA table_info("{table}")')]


def validate_json(records: list[dict], cfg: dict) -> list[str]:
    """导入前静态校验，返回错误信息列表。"""
    errors: list[str] = []
    seen_ids: set[int] = set()
    table = cfg["table"]

    for idx, rec in enumerate(records):
        loc = f"{table}[{idx}]"
        if not isinstance(rec, dict):
            errors.append(f"{loc} 不是对象")
            continue

        rid = rec.get("id")
        if rid is None:
            errors.append(f"{loc} 缺少 id")
        elif rid in seen_ids:
            errors.append(f"{loc} id={rid} 在 JSON 文件内重复")
        else:
            seen_ids.add(rid)

        for field in cfg["required"]:
            value = rec.get(field)
            if value is None or (isinstance(value, str) and not value.strip()):
                errors.append(f"{loc}(id={rid}) 必填字段 {field} 为空")

        # 同层级重名（与数据库 UNIQUE 约束一致，提前给出可读错误）
    name_groups: dict[tuple, list] = {}
    for rec in records:
        if not isinstance(rec, dict) or "name" not in rec:
            continue
        if table == "destinations":
            key = (rec.get("province_id"), str(rec.get("name", "")).strip())
        elif table in ("attractions", "local_foods"):
            key = (rec.get("destination_id"), str(rec.get("name", "")).strip())
        else:
            key = None
        if key and key[1]:
            name_groups.setdefault(key, []).append(rec.get("id"))
    for key, ids in name_groups.items():
        if len(ids) > 1:
            errors.append(f"{table} 同层级名称重复：{key}，ids={ids}")

    return errors


def upsert_records(conn: sqlite3.Connection, table: str, records: list[dict]) -> int:
    """按 id 执行 INSERT ... ON CONFLICT(id) DO UPDATE，返回写入条数。"""
    if not records:
        return 0

    db_cols = set(table_columns(conn, table))
    payload_keys: list[str] = []
    for rec in records:
        for k in rec.keys():
            if k in db_cols and k not in payload_keys:
                payload_keys.append(k)

    if "id" not in payload_keys:
        raise ValueError(f"{table} 数据缺少 id 列")

    insert_cols = payload_keys
    update_cols = [c for c in insert_cols if c not in ("id", "created_at")]

    col_sql = ", ".join(f'"{c}"' for c in insert_cols)
    val_sql = ", ".join(f":{c}" for c in insert_cols)
    if update_cols:
        update_sql = ", ".join(f'"{c}" = excluded."{c}"' for c in update_cols)
        sql = (
            f'INSERT INTO "{table}" ({col_sql}) VALUES ({val_sql}) '
            f"ON CONFLICT(id) DO UPDATE SET {update_sql}"
        )
    else:
        sql = f'INSERT OR IGNORE INTO "{table}" ({col_sql}) VALUES ({val_sql})'

    count = 0
    for rec in records:
        params = {c: rec.get(c) for c in insert_cols}
        conn.execute(sql, params)
        count += 1
    return count


def collect_quality(conn: sqlite3.Connection, cfg: dict) -> dict:
    """统计空值字段与待核验记录。"""
    table = cfg["table"]
    total = conn.execute(f'SELECT COUNT(*) FROM "{table}"').fetchone()[0]
    null_stats: dict[str, int] = {}
    pending: list[dict] = []

    for field in cfg["quality_fields"]:
        if field not in table_columns(conn, table):
            continue
        n = conn.execute(
            f'SELECT COUNT(*) FROM "{table}" '
            f'WHERE "{field}" IS NULL OR TRIM(CAST("{field}" AS TEXT)) = ""'
        ).fetchone()[0]
        if n:
            null_stats[field] = n

    # 扫描所有文本列中的“待核验”标记
    text_cols = [
        r[1] for r in conn.execute(f'PRAGMA table_info("{table}")')
        if r[2].upper() in ("TEXT", "")
    ]
    for col in text_cols:
        try:
            rows = conn.execute(
                f'SELECT id, name, "{col}" FROM "{table}" '
                f'WHERE "{col}" LIKE "%待核验%"'
            ).fetchall()
        except sqlite3.OperationalError:
            continue
        for rid, name, val in rows:
            pending.append({"id": rid, "name": name, "field": col, "value": val})

    return {"total": total, "null_stats": null_stats, "pending": pending}


def main() -> int:
    parser = argparse.ArgumentParser(description="TripMate 种子数据导入工具")
    parser.add_argument("--db", default=str(DEFAULT_DB), help="SQLite 数据库路径")
    parser.add_argument("--reset", action="store_true",
                        help="删除已有数据库后重建（会清空用户数据）")
    parser.add_argument("--yes", action="store_true", help="跳过 --reset 确认")
    args = parser.parse_args()

    db_path = Path(args.db)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    REPORT_DIR.mkdir(parents=True, exist_ok=True)

    if args.reset and db_path.exists():
        if not args.yes:
            ans = input(f"将删除 {db_path} 并完全重建，所有用户数据会丢失！输入 yes 继续: ")
            if ans.strip().lower() != "yes":
                print("已取消。")
                return 1
        db_path.unlink()
        print(f"[reset] 已删除旧库 {db_path}")

    if not SCHEMA_FILE.exists():
        print(f"[错误] 找不到建表脚本：{SCHEMA_FILE}", file=sys.stderr)
        return 1

    all_errors: list[str] = []
    import_summary: list[dict] = []
    quality: dict[str, dict] = {}

    conn = sqlite3.connect(db_path, timeout=10)
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 10000")

    try:
        # 1. 建表
        conn.executescript(SCHEMA_FILE.read_text(encoding="utf-8"))
        conn.commit()
        schema_version = conn.execute(
            "SELECT MAX(version) FROM schema_migrations"
        ).fetchone()[0]
        print(f"[schema] 建表完成，结构版本 v{schema_version}")

        # 2. 导入前 JSON 校验（合并同表所有批次文件，跨文件检查重复 ID/重名）
        loaded: list[tuple[dict, list[dict]]] = []
        for cfg in DATASETS:
            files = sorted(SEED_DIR.glob(cfg["pattern"]))
            if not files:
                all_errors.append(f"缺少种子文件：{SEED_DIR / cfg['pattern']}")
                continue
            records: list[dict] = []
            for path in files:
                batch = load_records(path)
                print(f"[load] {path.name}: {len(batch)} 条")
                records.extend(batch)
            errs = validate_json(records, cfg)
            if errs:
                all_errors.extend(errs)
            loaded.append((cfg, records))

        if all_errors:
            print("\n[校验失败] JSON 静态检查发现问题，已中止导入：", file=sys.stderr)
            for e in all_errors:
                print("  - " + e, file=sys.stderr)
            return 2

        # 3. 按外键顺序 UPSERT
        for cfg, records in loaded:
            n = upsert_records(conn, cfg["table"], records)
            conn.commit()
            import_summary.append({"table": cfg["table"], "written": n})
            print(f"[upsert] {cfg['table']}: 写入/更新 {n} 条")

        # 4. 数据库级校验
        fk_violations = conn.execute("PRAGMA foreign_key_check").fetchall()
        if fk_violations:
            for table, rowid, parent, fkid in fk_violations:
                all_errors.append(
                    f"外键违约：表 {table} rowid={rowid} 引用父表 {parent} (fk_id={fkid})"
                )

        for cfg in DATASETS:
            quality[cfg["table"]] = collect_quality(conn, cfg)

        # 用户业务表计数（确认未被破坏）
        user_tables = ["trips", "itinerary_items", "packing_items",
                       "expenses", "budget_estimates", "weather_cache"]
        user_counts = {
            t: conn.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0]
            for t in user_tables
        }

    finally:
        conn.close()

    # 5. 生成 Markdown 报告
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    report_path = REPORT_DIR / f"import_report_{ts}.md"
    lines: list[str] = []
    lines.append(f"# TripMate 数据导入报告")
    lines.append("")
    lines.append(f"- 生成时间：{now_str()}")
    lines.append(f"- 数据库：`{db_path}`")
    lines.append(f"- 结构版本：v{schema_version}")
    lines.append(f"- 执行方式：{'完全重建(--reset)' if args.reset else '增量 UPSERT'}")
    lines.append("")
    lines.append("## 1. 导入数量")
    lines.append("")
    lines.append("| 表 | 本次写入/更新 | 表内总数 |")
    lines.append("| --- | ---: | ---: |")
    for item in import_summary:
        total = quality[item["table"]]["total"]
        lines.append(f"| {item['table']} | {item['written']} | {total} |")
    lines.append("")
    lines.append("## 2. 用户业务表数据（不受种子导入影响）")
    lines.append("")
    lines.append("| 表 | 记录数 |")
    lines.append("| --- | ---: |")
    for t, c in user_counts.items():
        lines.append(f"| {t} | {c} |")
    lines.append("")

    lines.append("## 3. 关键字段缺失统计（允许为空的易变字段不计入错误）")
    lines.append("")
    any_null = False
    for table, q in quality.items():
        if q["null_stats"]:
            any_null = True
            lines.append(f"### {table}")
            lines.append("")
            lines.append("| 字段 | 空值数 |")
            lines.append("| --- | ---: |")
            for field, n in q["null_stats"].items():
                lines.append(f"| {field} | {n} |")
            lines.append("")
    if not any_null:
        lines.append("所有配置的重要字段均已填写。")
        lines.append("")

    lines.append("## 4. 待核验信息（门票/开放时间/预约政策等）")
    lines.append("")
    pending_total = 0
    for table, q in quality.items():
        for p in q["pending"]:
            pending_total += 1
            name = p["name"] or ""
            val = str(p["value"]).replace("\n", " ").replace("|", "\\|")
            lines.append(f"- **{table}** id={p['id']} {name} · `{p['field']}`：{val}")
    if pending_total == 0:
        lines.append("无")
    lines.append("")

    lines.append("## 5. 外键与重复检查")
    lines.append("")
    if fk_violations:
        lines.append(f"发现 **{len(fk_violations)}** 条外键违约：")
        lines.append("")
        for v in fk_violations:
            lines.append(f"- {v}")
    else:
        lines.append("- 外键完整性检查（PRAGMA foreign_key_check）：**通过**")
        lines.append("- JSON 内重复 ID / 同层级重名检查：**通过**")
    lines.append("")

    if all_errors:
        lines.append("## 6. 结论：存在错误")
        lines.append("")
        for e in all_errors:
            lines.append(f"- {e}")
        conclusion = "FAILED"
    else:
        lines.append("## 6. 结论")
        lines.append("")
        lines.append("导入成功，可重复执行；未发现重复 ID、无效关联或必填缺失。")
        conclusion = "SUCCESS"

    report_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    print("")
    print("=" * 60)
    for item in import_summary:
        print(f"  {item['table']:<16} 总数 {quality[item['table']]['total']}")
    print(f"  待核验字段条目：{pending_total}")
    print(f"  外键检查：{'失败 ' + str(len(fk_violations)) if fk_violations else '通过'}")
    print(f"  报告：{report_path}")
    print("=" * 60)

    if all_errors:
        print("\n[完成] 导入存在错误：", file=sys.stderr)
        for e in all_errors:
            print("  - " + e, file=sys.stderr)
        return 3

    print("[完成] 导入成功。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
