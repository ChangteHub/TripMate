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
void initCommunity(Database&);
Json preparePhotos(const Json& input);
string readPhoto(Database&,const Session&,long long submission,int slot,bool small,bool& published);
Json community(Database&,const Session&,const string&,const Json&,bool);
Json assessCity(Database&,const Json&);
string randomToken();
Session readSession(Database&, const string& token);
Json accountData(Database&, const Session&);
Json accountAction(Database&, const string& action, const Json& input, const Session& session,
                   const string& guest, string& newToken);
