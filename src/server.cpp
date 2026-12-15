#include <httplib.h>
#include "core.h"
#include <curl/curl.h>
#include <iostream>
#include <regex>

using namespace httplib;

static void send(Response& response, const Json& value, int status = 200) {
    response.status = status;
    response.set_header("Cache-Control", "no-store");
    response.set_content(value.dump(), "application/json; charset=utf-8");
}

static string visitor(const Request& request, Response& response) {
    static const std::regex cookie(R"((?:^|;\s*)tripmate=([a-f0-9]{64})(?:;|$))");
    string cookies = request.get_header_value("Cookie");
    std::smatch match;
    if (std::regex_search(cookies, match, cookie)) return match[1];
    string token = Database().one("SELECT lower(hex(randomblob(32))) AS token").at("token");
    response.set_header("Set-Cookie", "tripmate=" + token +
        "; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000" +
        (env("TRIP_SECURE") == "1" ? "; Secure" : ""));
    return token;
}

static void api(const Request& request, Response& response) {
    try {
        Database db;
        const auto& path = request.path;
        if (path == "/api/health") {
            send(response, {{"ok", true}});
            return;
        }
        string owner = visitor(request, response);
        if (request.method != "GET" && request.get_header_value("X-TripMate") != "1")
            throw Problem("请从 TripMate 页面发起操作", 403);
        Json input = request.body.empty() ? Json::object() : Json::parse(request.body);
        require(input.is_object(), "请求格式有误");
        if (path == "/api/catalog") {
            auto result = catalog(db);
            result["ai"] = aiEnabled();
            send(response, result);
        } else if (path == "/api/plan") {
            send(response, generate(db, input));
        } else if (path == "/api/assistant") {
            send(response, assist(db, input));
        } else if (path == "/api/weather") {
            send(response, weather(db, input));
        } else if (path == "/api/trips" && request.method == "GET") {
            send(response, db.query("SELECT t.id,title,destination_id,start_date,end_date,people_count,"
                "destination_name,status,budget,updated_at,revision,"
                "(SELECT count(*) FROM packing_items WHERE trip_id=t.id) AS item_count,"
                "(SELECT count(*) FROM packing_items WHERE trip_id=t.id AND is_packed=1) AS packed "
                "FROM trips t JOIN web_owners w ON t.id=w.trip_id "
                "WHERE owner=? ORDER BY updated_at DESC,t.id DESC", {owner}));
        } else if (path == "/api/trips") {
            send(response, saveTrip(db, owner, input));
        } else {
            long long id = std::stoll(request.matches[1].str());
            if (request.method == "DELETE") {
                db.query("DELETE FROM trips WHERE id=? AND id IN "
                         "(SELECT trip_id FROM web_owners WHERE owner=? AND revision=?)",
                         {id, owner, input.at("revision")});
                if (!db.changed()) throw Problem("旅行已变更或已删除，请刷新", 409);
                send(response, {{"ok",true}});
            } else send(response, getTrip(db, owner, id));
        }
    } catch (const Problem& e) {
        send(response, {{"error",e.what()}}, e.status);
    } catch (const Json::exception&) {
        send(response, {{"error","请求缺少必要字段或数据格式有误"}}, 400);
    } catch (const std::exception& e) {
        std::cerr << e.what() << '\n';
        send(response, {{"error","服务暂时不可用，请稍后重试"}}, 500);
    }
}

int main() try {
    curl_global_init(CURL_GLOBAL_DEFAULT);
    Database db;
    db.query("SELECT id FROM destinations LIMIT 1");
    db.query("CREATE TABLE IF NOT EXISTS web_owners (trip_id INTEGER PRIMARY KEY "
             "REFERENCES trips(id) ON DELETE CASCADE,owner TEXT NOT NULL,revision INTEGER NOT NULL)");
    db.query("CREATE INDEX IF NOT EXISTS web_owners_by_owner ON web_owners(owner)");
    db.query("CREATE TABLE IF NOT EXISTS ai_usage (day TEXT PRIMARY KEY, calls INTEGER NOT NULL)");
    Server server;
    server.set_payload_max_length(1024 * 1024);
    server.set_default_headers({{"X-Content-Type-Options","nosniff"},
        {"Content-Security-Policy","default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"}});
    if (!server.set_mount_point("/", "web")) throw std::runtime_error("Missing web directory");
    server.Get("/api/(health|catalog|trips)", api);
    server.Get("/api/trips/([0-9]{1,18})", api);
    server.Delete("/api/trips/([0-9]{1,18})", api);
    server.Post("/api/(trips|plan|weather|assistant)", api);
    auto host = env("TRIP_HOST", "127.0.0.1");
    int port = std::stoi(env("PORT", "8080"));
    std::cout << "TripMate http://" << host << ":" << port << std::endl;
    if (!server.listen(host, port)) throw std::runtime_error("Cannot listen on configured host and port");
    return 0;
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
