#include "account.h"
#include <openssl/crypto.h>
#include <openssl/evp.h>
#include <openssl/rand.h>
#include <openssl/sha.h>
#include <algorithm>
#include <regex>

namespace {
constexpr int rounds = 600000;

string hex(const unsigned char* bytes, size_t size) {
    constexpr char digits[] = "0123456789abcdef";
    string result;
    result.reserve(size * 2);
    for (size_t i = 0; i < size; ++i) {
        result += digits[bytes[i] >> 4];
        result += digits[bytes[i] & 15];
    }
    return result;
}

string digest(const string& token) {
    unsigned char hash[SHA256_DIGEST_LENGTH];
    if (!SHA256(reinterpret_cast<const unsigned char*>(token.data()),token.size(),hash))
        throw std::runtime_error("Session hash failed");
    return hex(hash,sizeof(hash));
}

string derive(const string& password, const string& salt, int cost) {
    unsigned char key[32];
    if (PKCS5_PBKDF2_HMAC(password.data(),int(password.size()),
          reinterpret_cast<const unsigned char*>(salt.data()),int(salt.size()),
          cost,EVP_sha256(),sizeof(key),key) != 1)
        throw std::runtime_error("Password derivation failed");
    return hex(key,sizeof(key));
}

size_t characters(const string& value) {
    return std::count_if(value.begin(),value.end(),[](unsigned char c){return (c & 0xc0) != 0x80;});
}

void checkPassword(const string& password) {
    require(password.size()<=512 && characters(password)>=8 && characters(password)<=128 &&
            password.find_first_not_of(" \r\n\t")!=string::npos,"密码需为 8 到 128 个字符，不能全为空格");
}

string nickname(const Json& input) {
    string value=input.value("nickname","");
    require(!value.empty() && value.size()<=80 && characters(value)<=20 &&
        value.find_first_not_of(' ')!=string::npos &&
        std::none_of(value.begin(),value.end(),[](unsigned char c){return c<32;}),
        "昵称需为 1 到 20 个字符");
    return value;
}

void verify(const Json& users, const string& password) {
    // Do the same work for an unknown username.
    const bool found=!users.empty();
    string salt=found ? users[0].at("salt").get<string>() : string(64,'0');
    string expected=found ? users[0].at("password_hash").get<string>() : string(64,'0');
    int cost=found ? users[0].at("iterations").get<int>() : rounds;
    string actual=derive(password,salt,cost);
    if (expected.size()!=actual.size() || CRYPTO_memcmp(expected.data(),actual.data(),actual.size())!=0 || !found)
        throw Problem("用户名或密码不正确",401);
}

void addFavorite(Database& db,long long uid,const Json& id) {
    require(id.is_number_integer() && id>0 && id<10000000,"地点编号有误");
    db.query("INSERT INTO web_favorites(user_id,place_id) SELECT ?1,?2 "
             "WHERE EXISTS(SELECT 1 FROM destinations WHERE id=?2) "
             "OR EXISTS(SELECT 1 FROM attractions WHERE id=?2) "
             "ON CONFLICT(user_id,place_id) DO NOTHING",{uid,id});
}

Json favorites(Database& db,long long uid) {
    Json result=Json::array();
    for (const auto& row : db.query("SELECT place_id FROM web_favorites WHERE user_id=? ORDER BY id DESC",{uid}))
        result.push_back(row.at("place_id"));
    return result;
}
} // namespace

string randomToken() {
    unsigned char bytes[32];
    if (RAND_bytes(bytes,sizeof(bytes))!=1) throw std::runtime_error("Secure random failed");
    return hex(bytes,sizeof(bytes));
}

void initAccounts(Database& db) {
    db.query("CREATE TABLE IF NOT EXISTS web_users (id INTEGER PRIMARY KEY AUTOINCREMENT,"
             "username TEXT NOT NULL UNIQUE COLLATE NOCASE,nickname TEXT NOT NULL,"
             "salt TEXT NOT NULL,password_hash TEXT NOT NULL,iterations INTEGER NOT NULL,"
             "created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
    db.query("CREATE TABLE IF NOT EXISTS web_sessions (digest TEXT PRIMARY KEY,"
             "user_id INTEGER NOT NULL REFERENCES web_users(id) ON DELETE CASCADE,expires_at INTEGER NOT NULL)");
    db.query("CREATE INDEX IF NOT EXISTS session_expiry ON web_sessions(expires_at)");
    db.query("CREATE TABLE IF NOT EXISTS web_favorites (id INTEGER PRIMARY KEY,"
             "user_id INTEGER NOT NULL REFERENCES web_users(id) ON DELETE CASCADE,"
             "place_id INTEGER NOT NULL,UNIQUE(user_id,place_id))");
}

Session readSession(Database& db, const string& token) {
    Session session;
    if (token.empty()) return session;
    session.digest=digest(token);
    auto users=db.query("SELECT id,username,nickname,EXISTS(SELECT 1 FROM web_admins a WHERE a.user_id=web_users.id) AS admin "
                        "FROM web_users JOIN web_sessions ON user_id=id "
                        "WHERE digest=? AND expires_at>unixepoch()",{session.digest});
    if (!users.empty()) session.user=users[0];
    return session;
}

Json accountData(Database& db, const Session& session) {
    Json result={{"user",session.user}};
    if (!session.user.is_null()) result["favorites"]=favorites(db,session.user.at("id"));
    return result;
}

Json accountAction(Database& db, const string& action, const Json& input, const Session& session,
                   const string& guest, string& newToken) {
    if (action=="logout") {
        db.query("DELETE FROM web_sessions WHERE digest=?",{session.digest});
        return {{"ok",true}};
    }
    if (action=="favorites" || action=="profile" || action=="password") {
        if (session.user.is_null()) throw Problem("请先登录",401);
        long long uid=session.user.at("id");
        if (action=="profile") {
            string name=nickname(input);
            db.query("UPDATE web_users SET nickname=? WHERE id=?",{name,uid});
            return {{"nickname",name}};
        }
        if (action=="favorites") {
            const auto& id=input.at("place_id");
            require(id.is_number_integer() && input.at("liked").is_boolean(),"收藏信息有误");
            if (input.at("liked").get<bool>()) addFavorite(db,uid,id);
            else db.query("DELETE FROM web_favorites WHERE user_id=? AND place_id=?",{uid,id});
            return {{"favorites",favorites(db,uid)}};
        }
        string password=input.at("password"),next=input.at("new_password");
        checkPassword(next);
        require(password.size()<=512 && password!=next,"请使用与原密码不同的新密码");
        auto users=db.query("SELECT * FROM web_users WHERE id=?",{uid});
        verify(users,password);
        string salt=randomToken(),hash=derive(next,salt,rounds);
        db.query("BEGIN IMMEDIATE");
        db.query("UPDATE web_users SET salt=?,password_hash=?,iterations=? WHERE id=? AND salt=?",
                 {salt,hash,rounds,uid,users[0].at("salt")});
        if (!db.changed()) throw Problem("账号信息已更新，请重新登录",409);
        db.query("DELETE FROM web_sessions WHERE user_id=?",{uid});
        db.query("COMMIT");
        return {{"ok",true}};
    }

    if (!session.user.is_null()) throw Problem("请先退出当前账号",409);
    string username=input.at("username"),password=input.at("password");
    static const std::regex valid("^[A-Za-z0-9_]{3,24}$");
    require(username.size()<=24 && std::regex_match(username,valid),"用户名需为 3 到 24 位字母、数字或下划线");
    checkPassword(password);
    const bool merge=input.value("merge",false);
    const auto ids=input.value("favorites",Json::array());
    require(ids.is_array() && ids.size()<=1000,"收藏列表格式有误");
    long long uid;
    if (action=="register") {
        string name=input.value("nickname","").empty()?username:nickname(input);
        string salt=randomToken(),hash=derive(password,salt,rounds);
        db.query("BEGIN IMMEDIATE");
        db.query("INSERT INTO web_users(username,nickname,salt,password_hash,iterations) "
                 "VALUES(?,?,?,?,?) ON CONFLICT(username) DO NOTHING",{username,name,salt,hash,rounds});
        if (!db.changed()) throw Problem("用户名已经被使用，换一个试试",409);
        uid=db.lastId();
    } else {
        auto users=db.query("SELECT * FROM web_users WHERE username=?",{username});
        verify(users,password);
        uid=users[0].at("id");
        db.query("BEGIN IMMEDIATE");
        db.one("SELECT id FROM web_users WHERE id=? AND salt=?",{uid,users[0].at("salt")});
    }
    // The account owner namespace cannot collide with any 64-character guest cookie.
    if (merge) {
        db.query("UPDATE web_owners SET owner=? WHERE owner=?",{"user:"+std::to_string(uid),guest});
        for (auto it=ids.rbegin();it!=ids.rend();++it) addFavorite(db,uid,*it);
    }
    newToken=randomToken();
    db.query("DELETE FROM web_sessions WHERE expires_at<=unixepoch()");
    db.query("INSERT INTO web_sessions VALUES(?,?,unixepoch()+2592000)",{digest(newToken),uid});
    auto data=accountData(db,readSession(db,newToken));
    db.query("COMMIT");
    return data;
}
