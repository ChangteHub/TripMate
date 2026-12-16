#include <httplib.h>
#include "core.h"
#include "account.h"
#include <curl/curl.h>
#include <iostream>
#include <regex>

using namespace httplib;

static void send(Response& response, const Json& value, int status = 200) {
    response.status = status;
    response.set_header("Cache-Control", "no-store");
    response.set_content(value.dump(), "application/json; charset=utf-8");
}

static string cookieToken(const Request& request, const string& name) {
    const std::regex cookie("(?:^|;\\s*)"+name+"=([a-f0-9]{64})(?:;|$)");
    string cookies = request.get_header_value("Cookie");
    std::smatch match;
    if (std::regex_search(cookies, match, cookie)) return match[1];
    return "";
}

static void setCookie(Response& response,const string& name,const string& token,int age) {
    response.set_header("Set-Cookie",name+"="+token+
        "; Path=/; HttpOnly; SameSite=Lax; Max-Age="+std::to_string(age)+
        (env("TRIP_SECURE") == "1" ? "; Secure" : ""));
}

static void api(const Request& request, Response& response) {
    try {
        Database db;
        const auto& path = request.path;
        if (path == "/api/health") {
            send(response, {{"ok", true}});
            return;
        }
        if (request.method != "GET" && request.get_header_value("X-TripMate") != "1")
            throw Problem("请从 TripMate 页面发起操作", 403);
        const string key=env("TRIP_SECURE")=="1"?"__Host-tripmate_session":"tripmate_session";
        auto session=readSession(db,cookieToken(request,key));
        const string expected=request.get_header_value("X-TripMate-Account");
        if (!expected.empty() && expected!=(session.user.is_null()?"guest":session.user.at("id").dump())) {
            send(response,{{"error","登录状态已变更，请重新打开页面"},{"accountChanged",true}},401);
            return;
        }
        if(path.find("/media/")==0){
            bool published=false;
            auto bytes=readPhoto(db,session,std::stoll(request.matches[1].str()),std::stoi(request.matches[2].str()),
                                 request.matches[3].str()=="small",published);
            response.set_header("Cache-Control",published?"public, max-age=2592000, immutable":"private, no-store");
            response.set_content(std::move(bytes),"image/webp");
            return;
        }
        string guest=cookieToken(request,"tripmate");
        if (guest.empty()) {
            guest=randomToken();
            setCookie(response,"tripmate",guest,31536000);
        }
        string owner=session.owner(guest);
        if (path=="/api/community/submit" && session.user.is_null())throw Problem("请先登录",401);
        if ((path.find("/api/account/")==0 || (path.find("/api/community/")==0 && path!="/api/community/submit")) && request.body.size()>16384)
            throw Problem("请求内容过长",413);
        Json input = request.body.empty() ? Json::object() : Json::parse(request.body);
        require(input.is_object(), "请求格式有误");
        if (path == "/api/catalog") {
            auto result = catalog(db);
            result["ai"] = aiEnabled();
            result.update(accountData(db,session));
            send(response, result);
        } else if (path=="/api/account") {
            send(response,accountData(db,session));
        } else if (path.find("/api/account/")==0) {
            string action=path.substr(13),token;
            auto result=accountAction(db,action,input,session,guest,token);
            if (!token.empty()) setCookie(response,key,token,2592000);
            else if (action=="logout" || action=="password") setCookie(response,key,"",0);
            send(response,result);
        } else if (path.find("/api/community/")==0) {
            send(response,community(db,session,path.substr(15),input,request.method=="POST"));
        } else if (path == "/api/plan") {
            send(response, generate(db, input));
        } else if (path == "/api/assistant") {
            send(response, chat(db,owner,std::move(input)));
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
            if(path.find("/chat")!=string::npos){
                if(request.method=="GET"){
                    auto before=request.has_param("before")?request.get_param_value("before"):"0";
                    require(std::regex_match(before,std::regex("[0-9]{1,18}")),"无效的对话页码");
                    send(response,chatPage(db,owner,id,std::stoll(before)));
                }else send(response,updateTurn(db,owner,id,input));
            } else if (request.method == "DELETE") {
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
    initAccounts(db);
    initCommunity(db);
    initChat(db);
    Server server;
    server.set_payload_max_length(1024 * 1024);
    server.set_default_headers({{"X-Content-Type-Options","nosniff"},
        {"Content-Security-Policy","default-src 'self'; img-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"}});
    server.set_file_request_handler([](const Request& req,Response& res){
        if(req.path.find("/assets/")==0 && req.has_param("v"))
            res.set_header("Cache-Control","public, max-age=2592000, immutable");
    });
    if (!server.set_mount_point("/", "web")) throw std::runtime_error("Missing web directory");
    server.Get("/api/(health|catalog|trips|account)", api);
    server.Get(R"(/media/([0-9]{1,18})/([0-2])/(full|small)\.webp)",api);
    server.Get("/api/community/(mine|queue)",api);
    server.Post("/api/community/(submit|assess|review|withdraw)",api);
    server.Post("/api/account/(register|login|logout|profile|password|favorites)", api);
    server.Get("/api/trips/([0-9]{1,18})", api);
    server.Get("/api/trips/([0-9]{1,18})/chat",api);
    server.Post("/api/trips/([0-9]{1,18})/chat",api);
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
