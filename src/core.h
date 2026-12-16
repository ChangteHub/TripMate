#pragma once
#include <json.hpp>
#include <sqlite3.h>
#include <memory>
#include <stdexcept>
#include <cstdlib>

using Json = nlohmann::json;
using std::string;
inline string env(const char* key, const string& fallback = "") {
    const char* value = std::getenv(key);
    return value && *value ? value : fallback;
}

struct Problem : std::runtime_error {
    int status;
    Problem(const string& message, int code = 400) : std::runtime_error(message), status(code) {}
};
inline void require(bool ok, const string& message) {
    if (!ok) throw Problem(message);
}

class Database {
    std::unique_ptr<sqlite3, decltype(&sqlite3_close)> db{nullptr, sqlite3_close};
public:
    Database();
    Json query(const string& sql, const Json& params = Json::array());
    Json one(const string& sql, const Json& params = Json::array());
    long long lastId() const { return sqlite3_last_insert_rowid(db.get()); }
    bool changed() const { return sqlite3_changes(db.get()) != 0; }
};
Json catalog(Database&);
Json saveTrip(Database&, const string& owner, Json trip);
Json getTrip(Database&, const string& owner, long long id);
int checkRequest(Database&, const Json& request);
void validatePlan(Database&, const Json& trip, int days, bool fromAi);
Json generate(Database&, const Json& request);
Json assist(Database&, const Json& request);
void initChat(Database&);
void importChat(Database&,long long id,const Json& turns);
Json chat(Database&,const string& owner,Json request);
Json chatPage(Database&,const string& owner,long long id,long long before);
Json updateTurn(Database&,const string& owner,long long id,const Json& input);
Json tripContext(Database&, const Json& request);
Json completion(Database&, const string& prompt, const Json& context, int tokens);
Json weather(Database&, const Json& request);
bool aiEnabled();
