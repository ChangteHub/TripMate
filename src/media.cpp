#include "account.h"
#include <openssl/evp.h>
#include <webp/decode.h>
#include <webp/encode.h>
#include <algorithm>
#include <mutex>
#include <vector>

namespace {
using Bytes=std::vector<uint8_t>;
Json encode(const uint8_t* rgb,int width,int height,float quality){
    uint8_t* data=nullptr;
    auto size=WebPEncodeRGB(rgb,width,height,3*width,quality,&data);
    std::unique_ptr<uint8_t,decltype(&WebPFree)> guard(data,WebPFree);
    require(size && size<=1200000,"照片太复杂，请换一张较小的图片");
    return Json::binary(Bytes(data,data+size));
}

Json normalize(const string& base64){
    require(base64.size()>=32 && base64.size()%4==0,"图片数据有误");
    Bytes bytes(base64.size()/4*3);
    int n=EVP_DecodeBlock(bytes.data(),reinterpret_cast<const uint8_t*>(base64.data()),int(base64.size()));
    require(n>12,"图片内容无效");
    n-=(base64.back()=='=')+(base64[base64.size()-2]=='=');
    int w=0,h=0;
    require(WebPGetInfo(bytes.data(),n,&w,&h) && std::max(w,h)<=2560 && std::min(w,h)>=320 &&
            w*h<=3500000,"请使用清晰的静态照片，短边至少 320 像素");
    // Decode once on upload. Re-encoding strips metadata and discards any extra bytes.
    std::unique_ptr<uint8_t,decltype(&WebPFree)> pixels(WebPDecodeRGB(bytes.data(),n,&w,&h),WebPFree);
    require(pixels!=nullptr,"照片无法解码，请更换图片");
    int step=(std::max(w,h)+639)/640;
    int width=w/step,height=h/step;
    Bytes thumb(width*height*3);
    for(int y=0;y<height;y++)for(int x=0;x<width;x++){
        int sums[3]={};
        for(int i=0;i<step;i++)for(int j=0;j<step;j++){
            auto src=pixels.get()+((y*step+i)*w+x*step+j)*3;
            for(int k=0;k<3;k++)sums[k]+=src[k];
        }
        for(int k=0;k<3;k++)thumb[(y*width+x)*3+k]=uint8_t(sums[k]/(step*step));
    }
    return {{"full",encode(pixels.get(),w,h,84)},{"small",encode(thumb.data(),width,height,77)}};
}
}

Json preparePhotos(const Json& input){
    Json pictures=Json::array();
    if(!input.contains("photos"))return pictures;
    const auto& images=input.at("photos");
    require(images.is_array() && images.size()<=3,"每次最多上传 3 张照片");
    if(images.empty())return pictures;
    require(input.value("rights",false),"请确认照片来源及使用权");
    static std::mutex encoder;
    std::unique_lock<std::mutex> lock(encoder,std::try_to_lock);
    if(!lock)throw Problem("正在处理其他照片，请稍后重试",429);
    size_t total=0;
    for(const auto& image:images){
        const auto& data=image.get_ref<const string&>();
        total+=data.size();
        require(total<=960000,"照片总大小超出限制，请减少照片数量");
        pictures.push_back(normalize(data));
    }
    return pictures;
}

string readPhoto(Database& db,const Session& session,long long submission,int slot,bool small,bool& published){
    Json uid=nullptr;
    bool admin=false;
    if(!session.user.is_null()){
        uid=session.user.at("id");
        admin=session.user.at("admin")==1;
    }
    auto row=db.one(string("SELECT s.status,p.")+(small?"small":"full")+" AS image FROM web_submission_photos p "
        "JOIN web_submissions s ON s.id=p.submission WHERE p.submission=? AND p.slot=? "
        "AND (s.status='approved' OR (s.status='pending' AND (s.author=? OR ?)))",{submission,slot,uid,admin});
    published=row.at("status")=="approved";
    const auto& blob=row.at("image").get_binary();
    return string(blob.begin(),blob.end());
}
