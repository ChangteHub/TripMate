#include "core.h"
#include <regex>
#include <set>
#include <map>
#include <cmath>

Database::Database() {
    sqlite3* connection = nullptr;
    int status = sqlite3_open_v2(env("TRIP_DB","data/tripmate.db").c_str(), &connection,
                                 SQLITE_OPEN_READWRITE, nullptr);
    db.reset(connection);
    if (status != SQLITE_OK) throw std::runtime_error("Cannot open TRIP_DB");
    sqlite3_busy_timeout(connection, 5000);
    query("PRAGMA foreign_keys=ON");
}

Json Database::query(const string& sql, const Json& params) {
    sqlite3_stmt* raw = nullptr;
    if (sqlite3_prepare_v2(db.get(), sql.c_str(), -1, &raw, nullptr) != SQLITE_OK)
        throw std::runtime_error(sqlite3_errmsg(db.get()));
    std::unique_ptr<sqlite3_stmt, decltype(&sqlite3_finalize)> statement(raw, sqlite3_finalize);
    int index = 1;
    for (const auto& value : params) {
        int rc;
        if (value.is_null()) rc = sqlite3_bind_null(raw,index);
        else if (value.is_boolean()) rc = sqlite3_bind_int(raw,index,value.get<bool>());
        else if (value.is_number_integer()) rc = sqlite3_bind_int64(raw,index,value.get<long long>());
        else if (value.is_number()) rc = sqlite3_bind_double(raw,index,value.get<double>());
        else if (value.is_binary()) {
            const auto& blob=value.get_binary();
            rc=sqlite3_bind_blob(raw,index,blob.data(),int(blob.size()),SQLITE_TRANSIENT);
        }
        else {
            const auto& text = value.get_ref<const string&>();
            rc = sqlite3_bind_text(raw,index,text.data(),int(text.size()),SQLITE_TRANSIENT);
        }
        if (rc != SQLITE_OK) throw std::runtime_error("SQL binding error");
        ++index;
    }
    Json result = Json::array();
    int rc;
    while ((rc = sqlite3_step(raw)) == SQLITE_ROW) {
        Json row = Json::object();
        for (int i = 0; i < sqlite3_column_count(raw); ++i) {
            auto& field = row[sqlite3_column_name(raw,i)];
            switch (sqlite3_column_type(raw,i)) {
                case SQLITE_INTEGER: field = sqlite3_column_int64(raw,i); break;
                case SQLITE_FLOAT: field = sqlite3_column_double(raw,i); break;
                case SQLITE_BLOB: {
                    auto data=static_cast<const unsigned char*>(sqlite3_column_blob(raw,i));
                    field=Json::binary(std::vector<unsigned char>(data,data+sqlite3_column_bytes(raw,i)));
                    break;
                }
                case SQLITE_TEXT: field = string(reinterpret_cast<const char*>(sqlite3_column_text(raw,i)),
                                                sqlite3_column_bytes(raw,i)); break;
            }
        }
        result.push_back(std::move(row));
    }
    if (rc == SQLITE_CONSTRAINT) throw Problem("内容重复或无效，请检查清单和旅行信息");
    if (rc != SQLITE_DONE) throw std::runtime_error(sqlite3_errmsg(db.get()));
    return result;
}

Json Database::one(const string& sql, const Json& params) {
    auto rows = query(sql,params);
    if (rows.empty()) throw Problem("找不到对应的记录",404);
    return rows.front();
}

Json catalog(Database& db) {
    Json data;
    data["community_photos"]=db.query("SELECT s.destination_id,p.submission,p.slot FROM web_submission_photos p "
        "JOIN web_submissions s ON s.id=p.submission WHERE s.status='approved' ORDER BY p.submission,p.slot");
    for (string table : {"provinces","destinations","attractions","travel_tips","local_foods"})
        data[table] = db.query("SELECT * FROM " + table + " ORDER BY id");
    return data;
}

static bool textOk(const Json& value) {
    return value.is_string() && value.get_ref<const string&>().find_first_not_of(" \n\t\r") != string::npos;
}
static bool money(const Json& value) {
    return value.is_number() && value >= 0 && value <= 100000000 &&
        std::abs(value.get<double>()*100 - std::round(value.get<double>()*100)) < 0.00001;
}
int checkRequest(Database& db, const Json& request) {
    const auto& start = request.at("start_date");
    const auto& end = request.at("end_date");
    require(start.is_string() && end.is_string() && start >= "1900-01-01", "请选择旅行日期");
    Json span = db.one("SELECT CASE WHEN date(?1,'+0 days')=?1 AND date(?2,'+0 days')=?2 "
                       "THEN julianday(?2)-julianday(?1)+1 ELSE 0 END AS days", {start,end});
    require(span.at("days") >= 1 && span.at("days") <= 60, "旅行日期需为连续的 1 至 60 天");
    require(request.at("people_count").is_number_integer() && request.at("people_count") >= 1 &&
            request.at("people_count") <= 100, "请检查出行人数");
    require(request.at("budget").is_null() || money(request.at("budget")), "预算金额有误");
    require(request.at("destination_id").is_number_integer(), "请选择目的地");
    require(textOk(request.at("departure")) && textOk(request.at("transport_preference")) &&
            request.at("preferences").is_string() && request.at("special_requirements").is_string(),
            "请检查出发地、交通方式和偏好");
    const auto& pace=request.at("travel_pace");
    require(pace=="轻松" || pace=="适中" || pace=="紧凑","请选择旅行节奏");
    db.one("SELECT id FROM destinations WHERE id=?", {request.at("destination_id")});
    return span.at("days").get<int>();
}

void validatePlan(Database& db, const Json& trip, int days, bool fromAi) {
    for (auto key : {"itinerary_items","packing_items","budget_estimates","expenses"})
        require(trip.at(key).is_array() && trip.at(key).size() <= 1000, "方案明细格式有误");
    auto places = db.query("SELECT id,name FROM attractions WHERE destination_id=?", {trip.at("destination_id")});
    std::set<int> covered;
    std::map<int,std::map<string,string>> intervals;
    static const std::regex clock("([01][0-9]|2[0-3]):[0-5][0-9]");
    for (const auto& item : trip.at("itinerary_items")) {
        require(item.at("day_number").is_number_integer() && item.at("day_number") >= 1 &&
                item.at("day_number") <= days && textOk(item.at("name")), "行程日期或活动名称无效");
        int day = item.at("day_number");
        covered.insert(day);
        if (item.contains("attraction_id") && !item.at("attraction_id").is_null()) {
            bool valid = false;
            for (auto& place : places)
                if (place["id"] == item["attraction_id"] && place["name"] == item["name"]) valid = true;
            require(valid, "景点与目的地资料不匹配");
        } else require(!fromAi,"AI 方案含资料库以外的景点");
        string start = item.at("start_time"), end = item.at("end_time");
        require(std::regex_match(start,clock) && std::regex_match(end,clock) && start < end, "活动时间有误");
        auto& schedule = intervals[day];
        auto next = schedule.lower_bound(start);
        require((next == schedule.end() || end <= next->first) &&
                (next == schedule.begin() || std::prev(next)->second <= start),
                "第 " + std::to_string(day) + " 天的活动时间重叠");
        schedule[start] = end;
        if (item.contains("estimated_cost") && !item["estimated_cost"].is_null())
            require(money(item["estimated_cost"]), "活动费用有误");
    }
    if (fromAi) require(int(covered.size()) == days && !trip.at("packing_items").empty() &&
                        !trip.at("budget_estimates").empty(), "AI 返回的天数、清单或预算不完整");
    std::set<std::pair<string,string>> packing;
    for (auto& item : trip.at("packing_items")) {
        require(textOk(item.at("category")) && textOk(item.at("name")) &&
                item.at("quantity").is_number_integer() && item["quantity"] >= 1 && item["quantity"] <= 999,
                "请检查行李名称和数量");
        require(packing.emplace(item["category"],item["name"]).second, "同一类别下有重复物品");
    }
    std::set<string> categories;
    for (auto& item : trip.at("budget_estimates"))
        require(textOk(item.at("category")) && categories.insert(item["category"]).second &&
                money(item.at("estimated_amount")), "请检查预算分类与金额");
    for (auto& item : trip.at("expenses"))
        require(textOk(item.at("category")) && money(item.at("amount")) && item.at("amount") > 0,
                "支出金额需大于零");
}

// Only these fixed columns can be written by the web client.
static const std::map<string,std::vector<string>> detailFields = {
    {"itinerary_items",{"day_number","activity_date","start_time","end_time","attraction_id","name",
                        "description","transport_info","notes","sort_order","source"}},
    {"packing_items",{"category","name","quantity","is_required","is_packed","note","sort_order","source"}},
    {"budget_estimates",{"category","estimated_amount","source"}},
    {"expenses",{"category","amount","expense_date","description"}}
};

Json getTrip(Database& db, const string& owner, long long id) {
    // A read outside saveTrip needs a consistent snapshot across all five tables.
    db.query("SAVEPOINT trip_snapshot");
    auto trip = db.one("SELECT t.*,revision FROM trips t JOIN web_owners w ON t.id=w.trip_id "
                       "WHERE t.id=? AND w.owner=?", {id,owner});
    for (auto& [table,fields] : detailFields)
        trip[table] = db.query("SELECT * FROM "+table+" WHERE trip_id=? ORDER BY id",{id});
    trip["advice"] = Json::parse(trip["plan_json"].get<string>());
    trip.erase("plan_json");
    db.query("RELEASE trip_snapshot");
    return trip;
}

Json saveTrip(Database& db, const string& owner, Json trip) {
    int days = checkRequest(db,trip);
    validatePlan(db,trip,days,false);
    require(textOk(trip.at("title")) && trip.at("advice").is_object(),"请填写旅行名称和方案");
    const auto& advice = trip.at("advice");
    for (auto key : {"summary","transport","hotel","tips","alternative"})
        require(advice.at(key).is_string(),"请检查方案建议");
    long long id = trip.value("id",0LL);
    auto dest = db.one("SELECT name FROM destinations WHERE id=?", {trip["destination_id"]});
    Json values = {trip.at("title"),trip.at("departure"),trip["destination_id"],dest["name"],
        trip["start_date"],trip["end_date"],trip["people_count"],trip["budget"],trip.at("preferences"),
        trip.at("transport_preference"),trip.at("travel_pace"),trip.at("special_requirements"),
        trip.at("status"),"已确认",advice.dump()};

    // One connection per request. Closing it rolls back the transaction on any exception.
    db.query("BEGIN IMMEDIATE");
    if (id) {
        db.query("UPDATE web_owners SET revision=revision+1 WHERE trip_id=? AND owner=? AND revision=?",
                 {id,owner,trip.at("revision")});
        if (!db.changed()) throw Problem("旅行已在其他页面更新或删除，请刷新后再编辑",409);
        values.push_back(id);
        db.query("UPDATE trips SET title=?,departure=?,destination_id=?,destination_name=?,start_date=?,"
                 "end_date=?,people_count=?,budget=?,preferences=?,transport_preference=?,travel_pace=?,"
                 "special_requirements=?,status=?,plan_status=?,plan_json=? WHERE id=?",values);
    } else {
        db.query("INSERT INTO trips(title,departure,destination_id,destination_name,start_date,end_date,"
                 "people_count,budget,preferences,transport_preference,travel_pace,special_requirements,"
                 "status,plan_status,plan_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",values);
        id = db.lastId();
        db.query("INSERT INTO web_owners VALUES(?,?,1)",{id,owner});
        if(trip.contains("chat"))importChat(db,id,trip.at("chat"));
    }
    for (auto& [table,fields] : detailFields) {
        db.query("DELETE FROM "+table+" WHERE trip_id=?",{id});
        string columns = "trip_id", placeholders = "?";
        for (auto& field : fields) {
            columns += ","+field;
            placeholders += ",?";
        }
        int order = 0;
        for (auto& row : trip[table]) {
            row["sort_order"] = order++;
            if (table == "itinerary_items")
                row["activity_date"] = db.one("SELECT date(?, (? - 1) || ' days') AS day",
                                             {trip["start_date"],row["day_number"]})["day"];
            if (!row.contains("source")) row["source"] = table=="budget_estimates" ? "user_adjusted" : "user";
            if (!row.contains("is_required")) row["is_required"] = 1;
            if (!row.contains("is_packed")) row["is_packed"] = 0;
            Json params = {id};
            for (auto& field : fields) params.push_back(row[field]);
            db.query("INSERT INTO "+table+"("+columns+") VALUES("+placeholders+")",params);
        }
    }
    auto saved = getTrip(db,owner,id);
    db.query("COMMIT");
    return saved;
}
