#pragma once
#include "core.h"

struct Session {
    Json user = nullptr;
    string digest;
    string owner(const string& guest) const {
        return user.is_null() ? guest : "user:" + user.at("id").dump();
    }
};

void initAccounts(Database&);
string randomToken();
Session readSession(Database&, const string& token);
Json accountData(Database&, const Session&);
Json accountAction(Database&, const string& action, const Json& input, const Session& session,
                   const string& guest, string& newToken);
