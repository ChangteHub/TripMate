#include "account.h"
#include <algorithm>
#include <map>
#include <regex>
#include <set>

void initCommunity(Database& db) {
    db.query("CREATE TABLE IF NOT EXISTS web_admins(user_id INTEGER PRIMARY KEY REFERENCES web_users(id) ON DELETE CASCADE)");
    db.query(R"(CREATE TABLE IF NOT EXISTS web_submissions(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      author INTEGER NOT NULL REFERENCES web_users(id),
      content TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','approved','rejected','withdrawn')),
      created_at TEXT NOT NULL DEFAULT(datetime('now','+8 hours')),
      ai_risk TEXT,ai_reason TEXT,reviewer INTEGER REFERENCES web_users(id),
      reviewed_at TEXT,note TEXT,destination_id INTEGER REFERENCES destinations(id)))");
    db.query("CREATE INDEX IF NOT EXISTS submission_owner ON web_submissions(author,id)");
    db.query("CREATE INDEX IF NOT EXISTS submission_state ON web_submissions(status,id)");
    db.query("CREATE TABLE IF NOT EXISTS web_submission_photos("
             "submission INTEGER NOT NULL REFERENCES web_submissions(id) ON DELETE CASCADE,"
             "slot INTEGER NOT NULL CHECK(slot BETWEEN 0 AND 2),full BLOB NOT NULL,small BLOB NOT NULL,"
             "PRIMARY KEY(submission,slot)) WITHOUT ROWID");
}

namespace {
string textField(const Json& obj,const string& key,size_t least,size_t most) {
    auto s=obj.at(key).get<string>();
    require(s.size()<=most*4,"输入内容太长");
    size_t length=0;
    for (unsigned char ch:s) {
        require(ch>=32 && ch!=127 && ch!='<' && ch!='>',"请填写单行纯文本");
        if ((ch & 192)!=128) ++length;
    }
    require(length>=least && length<=most && s.front()!=' ' && s.back()!=' ',"请检查各项字数并去除首尾空格");
    static const std::regex promo(R"((https?:|www\.|扫码|加微|返现|代办证件|转账|联系电话|裸聊|1[3-9][0-9]{9}))",std::regex::icase);
    require(!std::regex_search(s,promo),"请去掉广告、联系方式、链接或不适宜内容");
    return s;
}

Json validateSubmission(Database& db,const Json& input) {
    const auto province=input.at("province_id");
    require(province.is_number_integer(),"请选择省份");
    const auto region=db.one("SELECT name FROM provinces WHERE id=?",{province});
    auto city=textField(input,"city",2,30);
    auto description=textField(input,"description",12,300);
    auto source=input.at("source").get<string>();
    static const std::regex url(R"(^https://[A-Za-z0-9][-A-Za-z0-9.]*\.[A-Za-z]{2,16}(/[^\s<>"\\]*)?$)");
    require(source.size()<=500 && std::regex_match(source,url),"请填写公开的 HTTPS 资料来源链接");
    const auto& spots=input.at("spots");
    require(spots.is_array() && spots.size()>=1 && spots.size()<=8,"请填写 1 至 8 个景点");
    std::set<string> names;
    Json list=Json::array();
    for(const auto& spot:spots){
        auto name=textField(spot,"name",2,32);
        auto summary=textField(spot,"summary",6,180);
        require(names.insert(name).second,"同一投稿内的景点名称不能重复");
        list.push_back({{"name",name},{"summary",summary}});
    }
    return {{"province_id",province},{"province",region.at("name")},{"city",city},
            {"description",description},{"source",source},{"spots",list}};
}

long long matchingCity(Database& db,const Json& item) {
    auto found=db.query("SELECT id FROM destinations WHERE province_id=? AND "
                        "(rtrim(city_name,'市')=rtrim(?,'市') OR name=?) ORDER BY id LIMIT 1",
                        {item.at("province_id"),item.at("city"),item.at("city")});
    if(found.empty())return 0;
    auto id=found[0].at("id").get<long long>();
    for(const auto& spot:item.at("spots"))
        if(!db.query("SELECT 1 FROM attractions WHERE destination_id=? AND name=? COLLATE NOCASE",{id,spot.at("name")}).empty())
            throw Problem("该城市已有同名景点，请只提交尚未收录的景点",409);
    return id;
}

// Use the high end of each province/city range to leave room for seed imports.
long long nextId(Database& db,long long parent,bool city) {
    const auto used=db.query(city?"SELECT id FROM destinations WHERE id BETWEEN ? AND ?":
                                  "SELECT id FROM attractions WHERE id BETWEEN ? AND ?",
                             {parent*100+1,parent*100+99});
    std::set<long long> ids;
    for(const auto& row:used)ids.insert(row.at("id").get<long long>());
    for(int i=99;i>=1;--i)if(!ids.count(parent*100+i))return parent*100+i;
    throw Problem("该地区编号已满，需管理员扩容",409);
}

long long publish(Database& db,const Json& item){
    auto id=matchingCity(db,item);
    auto province=item.at("province_id").get<long long>();
    auto city=item.at("city");
    const string source="社区投稿 · "+item.at("source").get<string>();
    if(!id){
        id=nextId(db,province,true);
        db.query("INSERT INTO destinations(id,province_id,city_name,name,description,travel_types,"
                 "best_seasons,recommended_days,source,verified_at) VALUES(?,?,?,?,?,'城市漫游','待补充',?,?,date('now','+8 hours'))",
                 {id,province,city,city,item.at("description"),(item.at("spots").size()+1)/2,source});
    }
    for(const auto& spot:item.at("spots")) {
        db.query("INSERT INTO attractions(id,destination_id,name,city_name,description,category,tags,best_seasons,"
                 "source,verified_at) VALUES(?,?,?,?,?,'城市漫游','社区推荐','待补充',?,date('now','+8 hours'))",
                 {nextId(db,id,false),id,spot.at("name"),city,spot.at("summary"),source});
    }
    return id;
}
}

Json community(Database& db,const Session& session,const string& action,const Json& input,bool post){
    if(session.user.is_null())throw Problem("请先登录",401);
    const auto uid=session.user.at("id");
    const bool admin=session.user.at("admin")==1;
    if(action!="submit" && action!="mine" && action!="withdraw" && !admin)
        throw Problem("仅管理员可访问",403);
    if(!post) {
        auto rows=action=="mine"?
            db.query("SELECT id,content,status,note,created_at,reviewed_at,destination_id FROM web_submissions WHERE author=? ORDER BY id DESC",{uid}):
            db.query("SELECT s.*,u.username FROM web_submissions s JOIN web_users u ON s.author=u.id "
                     "ORDER BY (s.status='pending') DESC,s.id DESC");
        auto counts=db.query("SELECT submission,count(*) AS n FROM web_submission_photos GROUP BY submission");
        std::map<long long,int> photos;
        for(auto& r:counts)photos[r.at("submission").get<long long>()]=r.at("n");
        for(auto& row:rows){
            row["content"]=Json::parse(row.at("content").get<string>());
            row["photo_count"]=photos[row.at("id").get<long long>()];
        }
        return rows;
    }
    if(action=="submit"){
        auto data=validateSubmission(db,input);
        if(input.contains("photos")&&!input.at("photos").empty()){
            if(db.one("SELECT count(*) AS n FROM web_submissions WHERE author=? AND status='pending'",{uid}).at("n")>=10)
                throw Problem("你已有 10 条待审投稿，请等审核完成后继续",429);
        }
        auto photos=preparePhotos(input);
        db.query("BEGIN IMMEDIATE");
        matchingCity(db,data);
        if(db.one("SELECT count(*) AS n FROM web_submissions WHERE author=? AND status='pending'",{uid}).at("n")>=10)
            throw Problem("你已有 10 条待审投稿，请等审核完成后继续",429);
        if(!db.query("SELECT 1 FROM web_submissions WHERE status='pending' AND content=?",{data.dump()}).empty())
            throw Problem("相同资料正在审核，请勿重复提交",409);
        db.query("INSERT INTO web_submissions(author,content) VALUES(?,?)",{uid,data.dump()});
        auto id=db.lastId();
        int slot=0;
        for(auto& photo:photos)db.query("INSERT INTO web_submission_photos VALUES(?,?,?,?)",
            {id,slot++,photo["full"],photo["small"]});
        db.query("COMMIT");
        return {{"id",id},{"status","pending"}};
    }
    const auto id=input.at("id");
    require(id.is_number_integer() && id>0,"投稿编号错误");
    if(action=="withdraw"){
        db.query("BEGIN IMMEDIATE");
        db.query("UPDATE web_submissions SET status='withdrawn' WHERE id=? AND author=? AND status='pending'",{id,uid});
        if(!db.changed())throw Problem("仅能撤回自己待审核的投稿",409);
        db.query("DELETE FROM web_submission_photos WHERE submission=?",{id});
        db.query("COMMIT");
        return {{"ok",true}};
    }
    if(action=="review")db.query("BEGIN IMMEDIATE");
    auto row=db.one("SELECT * FROM web_submissions WHERE id=?",{id});
    if(row.at("status")!="pending")throw Problem("该投稿已处理，请刷新",409);
    auto data=Json::parse(row.at("content").get<string>());
    if(action=="assess"){
        require(row.at("ai_risk")!="high","高风险投稿请退回修改");
        auto result=assessCity(db,data);
        db.query("UPDATE web_submissions SET ai_risk=?,ai_reason=? WHERE id=? AND status='pending' AND ai_risk IS NOT 'high'",
                 {result.at("risk"),result.at("reason"),id});
        if(!db.changed())throw Problem("投稿状态已更新",409);
        return result;
    }
    const string decision=input.at("decision");
    require(decision=="approved" || decision=="rejected","审核操作错误");
    Json destination=nullptr;
    string note;
    if(decision=="approved"){
        require(input.value("verified",false),"请人工核验来源、真实性和内容合规性");
        if(!db.query("SELECT 1 FROM web_submission_photos WHERE submission=?",{id}).empty())
            require(input.value("photos_verified",false),"请逐张核实照片内容、地点及使用授权");
        require(row.at("ai_risk")!="high","高风险投稿不能发布，请退回修改");
        destination=publish(db,validateSubmission(db,data));
    }else{
        note=textField(input,"note",2,180);
        db.query("DELETE FROM web_submission_photos WHERE submission=?",{id});
    }
    db.query("UPDATE web_submissions SET reviewer=?,status=?,note=?,destination_id=?,reviewed_at=datetime('now','+8 hours') WHERE id=?",
             {uid,decision,note,destination,id});
    db.query("COMMIT");
    return {{"status",decision},{"destination_id",destination}};
}
