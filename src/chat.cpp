#include "core.h"
#include <algorithm>
#include <regex>

// Ownership follows web_owners, including when a visitor transfers a trip to an account.
void initChat(Database& db) {
    db.query(R"(CREATE TABLE IF NOT EXISTS web_chat_turns(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        day INTEGER NOT NULL CHECK(day BETWEEN 1 AND 60),
        question TEXT NOT NULL, answer TEXT NOT NULL,
        detail TEXT NOT NULL, status TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP))");
    db.query("CREATE INDEX IF NOT EXISTS chat_trip_turn ON web_chat_turns(trip_id,id)");
}

namespace {
Json owned(Database& db,const string& owner,long long id){
    return db.one("SELECT revision FROM web_owners WHERE owner=? AND trip_id=?",{owner,id});
}

string clip(string value,size_t bytes){
    if(value.size()<=bytes)return value;
    while(bytes && (static_cast<unsigned char>(value[bytes])&0xc0)==0x80)--bytes;
    return value.substr(0,bytes)+"…";
}

void insertTurn(Database& db,long long id,const Json& turn){
    auto day=turn.at("day");
    require(day.is_number_integer() && day>=1 && day<=60,"对话日期无效");
    for(auto key:{"question","answer","detail","status"})
        require(turn.at(key).is_string(),"对话格式有误");
    require(turn.at("question").get_ref<const string&>().size()<=2000 &&
            turn.at("answer").get_ref<const string&>().size()<=6400 &&
            turn.at("detail").get_ref<const string&>().size()<=16000 &&
            turn.at("status").get_ref<const string&>().size()<=240,"对话内容过长");
    db.query("INSERT INTO web_chat_turns(trip_id,day,question,answer,detail,status) VALUES(?,?,?,?,?,?)",
             {id,day,turn.at("question"),turn.at("answer"),turn.at("detail"),turn.at("status")});
}

// Keep recent exchanges in order. Reserve space for older preferences and
// questions about the selected day. Do not send database IDs or timestamps.
Json memory(const Json& turns,int day) {
    Json result=Json::array();
    static const std::regex preference("记住|记得|偏好|喜欢|不想|不要|过敏|忌口|恐高|孩子|老人|轮椅|预算|必须|只能|不能|尽量|一定");
    auto append=[&](const Json& t,bool older){
        Json item={{"day",t.at("day")},{"question",clip(t.at("question"),older?240:540)},
                   {"status",clip(t.value("status",""),140)}};
        if(!older){
            item["answer"]=clip(t.at("answer"),600);
            item["detail"]=clip(t.value("detail",""),360);
        }
        result.push_back(item);
    };
    auto split=turns.size()>8?turns.size()-8:0;
    std::vector<size_t> earlier;
    for(bool priority:{true,false}){
        for(size_t i=split;i>0 && earlier.size()<12;--i){
            const auto& t=turns[i-1];
            bool pref=std::regex_search(t.at("question").get_ref<const string&>(),preference);
            if(priority?pref:(!pref && t.at("day")==day))earlier.push_back(i-1);
        }
    }
    std::sort(earlier.begin(),earlier.end());
    for(auto i:earlier)append(turns[i],true);
    for(size_t i=split;i<turns.size();++i)append(turns[i],false);
    while(!result.empty()&&result.dump().size()>19000)result.erase(result.begin());
    return result;
}
}

void importChat(Database& db,long long id,const Json& turns){
    require(turns.is_array(),"草稿对话格式错误");
    for(auto t:turns){
        if(t.at("status").get_ref<const string&>().find("已应用到草稿")!=string::npos)
            t["status"]="已随方案保存";
        insertTurn(db,id,t);
    }
}

Json chatPage(Database& db,const string& owner,long long id,long long before){
    owned(db,owner,id);
    auto rows=db.query("SELECT id,day,question,answer,detail,status FROM web_chat_turns "
        "WHERE trip_id=? AND (?=0 OR id<?) AND EXISTS(SELECT 1 FROM web_owners WHERE trip_id=? AND owner=?) "
        "ORDER BY id DESC LIMIT 31",{id,before,before,id,owner});
    bool more=rows.size()>30;
    if(more)rows.erase(rows.end()-1);
    std::reverse(rows.begin(),rows.end());
    return {{"turns",rows},{"more",more}};
}

Json updateTurn(Database& db,const string& owner,long long id,const Json& input){
    auto turn=input.at("turn_id");
    auto status=input.at("status");
    require(turn.is_number_integer() && status.is_string() && status.get_ref<const string&>().size()<=240,"无效的对话状态");
    db.query("UPDATE web_chat_turns SET status=? WHERE trip_id=? AND id=? "
             "AND EXISTS(SELECT 1 FROM web_owners WHERE trip_id=? AND owner=?)",
             {status,id,turn,id,owner});
    if(!db.changed())throw Problem("找不到此计划的对话",404);
    return {{"ok",true}};
}

Json chat(Database& db,const string& owner,Json request){
    require(request.dump().size()<=256000,"请缩短对话或行程后再试");
    const auto plan=request.value("trip_id",Json(nullptr));
    long long id=0;
    if(!plan.is_null()){
        require(plan.is_number_integer() && plan>0,"旅行编号无效");
        id=plan.get<long long>();
        auto version=owned(db,owner,id);
        auto turns=db.query("SELECT day,question,answer,detail,status FROM web_chat_turns "
            "WHERE trip_id=? AND EXISTS(SELECT 1 FROM web_owners WHERE trip_id=? AND owner=?) "
            "ORDER BY id DESC LIMIT 256",{id,id,owner});
        std::reverse(turns.begin(),turns.end());
        request["history"]=memory(turns,request.at("day"));
        if(request.at("revision")!=version.at("revision"))throw Problem("此计划已更新，请重新打开后继续",409);
    }else if(request.contains("draft_turns")){
        auto turns=request.at("draft_turns");
        require(turns.is_array(),"草稿对话格式有误");
        request.erase("draft_turns");
        request["history"]=memory(turns,request.at("day"));
    }
    Json result=assist(db,request);
    string detail;
    if(result.contains("items")){
        if(result["items"].empty())detail="全天自由活动";
        for(const auto& x:result["items"]){
            if(!detail.empty())detail+="\n";
            detail+=x.at("start_time").get<string>()+" – "+x.at("end_time").get<string>()+"  "+x.at("name").get<string>();
            if(!x.value("description","").empty())detail+="\n"+x.at("description").get<string>();
        }
    }
    Json turn={{"day",result.contains("day")?result["day"]:request.at("day")},{"question",request.at("message")},
               {"answer",result.at("reply")},{"detail",clip(detail,15990)},{"status",detail.empty()?"":"仅预览，未应用"}};
    if(id){
        // Never hold a SQLite transaction across a model request.
        db.query("BEGIN IMMEDIATE");
        if(owned(db,owner,id).at("revision")!=request.at("revision"))
            throw Problem("此计划已更新，请重新打开后继续",409);
        insertTurn(db,id,turn);
        turn["id"]=db.lastId();
        db.query("COMMIT");
    }
    result["turn"]=turn;
    return result;
}
