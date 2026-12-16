"""离线回归测试。使用临时数据库和本地模拟接口，不会调用真实模型。"""
import json
import sqlite3
import secrets
import tempfile
import threading
import time
from http.cookiejar import CookieJar
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import Request, build_opener, HTTPCookieProcessor
from urllib.error import HTTPError
from seed_demo_via_api import prepare, run_server

PORT=18089
BASE=f'http://127.0.0.1:{PORT}/api/'
trip=dict(mode='local',departure='绵阳',destination_id=2301,start_date='2027-04-03',
          end_date='2027-04-05',people_count=2,budget=3000,travel_pace='适中',preferences='美食,人文',
          transport_preference='高铁',special_requirements='',title='成都三日',status='准备中',expenses=[])


class Provider(BaseHTTPRequestHandler):
    reply = None
    def log_message(self,*args):
        pass

    def do_POST(self):
        self.rfile.read(int(self.headers["Content-Length"]))
        if self.reply=='slow':
            time.sleep(1.6)
            return
        self.send_response(429 if self.reply=='limit' else 200)
        self.end_headers()
        content=json.dumps(self.reply) if isinstance(self.reply,dict) else self.reply
        self.wfile.write(json.dumps({'choices':[{'message':{'content':content}}]}).encode())


def client():
    op=build_opener(HTTPCookieProcessor(CookieJar()))
    def call(path,data=None,expected=200):
        request=Request(BASE+path,None if data is None else json.dumps(data).encode(),
                        {'Content-Type':'application/json','X-TripMate':'1'})
        try:
            response=op.open(request,timeout=6)
        except HTTPError as e:
            response=e
        with response:
            raw=response.read()
            assert response.status==expected,(response.status,expected,raw[:200])
            return json.loads(raw) if expected!=413 else None
    return call


def check_community(call,admin,work):
    public=client()
    submit='community/submit'
    queue='community/queue'
    review='community/review'
    assess='community/assess'
    item=dict(province_id=23,city='绵阳市',description='涪江沿岸的城市，适合散步和参观文化场馆。',
              source='https://www.mianyang.gov.cn/',spots=[dict(name='越王楼',summary='登楼可眺望江畔风光')])
    public(submit,item,401)
    call(queue,expected=403)
    call(submit,dict(item,source='invalid'),400)
    call(submit,dict(item,description='扫码领返现并转账以购买特价车票'),400)
    with sqlite3.connect(work/'data/tripmate.db') as db:
        db.execute("INSERT INTO web_admins SELECT id FROM web_users WHERE username='other'")
    db.close()
    assert admin('account')['user']['admin']==1
    first=call(submit,item)
    call(submit,item,409)
    admin('community/withdraw',first,409)
    call('community/withdraw',first)
    second=call(submit,item)
    admin(assess,second,503)
    admin(review,dict(second,decision='rejected',note='请补充景区页面'))
    assert call('community/mine')[0]['note']=='请补充景区页面'
    assert not admin('community/mine')
    pending=call(submit,item)
    approve=dict(pending,decision='approved',verified=True)
    call(review,approve,403)
    admin(review,dict(approve,verified=False),400)
    assert not any(d['city_name']=='绵阳市' for d in public('catalog')['destinations'])
    result=admin(review,approve)
    admin(review,approve,409)
    call(submit,item,409)
    dest=result['destination_id']
    assert any(x['id']==dest for x in public('catalog')['destinations'])
    assert public('plan',dict(trip,destination_id=dest))['itinerary_items'][0]['name']=='越王楼'
    print('PASS submission access, withdrawal, duplicate check, rejection, manual confirmation and publication')


def check_accounts(call,saved,work):
    path='trips/'+str(saved['id'])
    credentials=dict(username='Traveler',password=secrets.token_hex(12))
    call('account/register',dict(username='invalid user',password=credentials['password']),400)
    call('account/register',dict(username='bad',password='short'),400)
    call('account/favorites',dict(place_id=2301,liked=True),401)
    result=call('account/register',dict(**credentials,merge=True,favorites=[2301,2302,2301]))
    assert result['user']['username']=='Traveler' and set(result['favorites'])=={2301,2302}
    assert call(path)==saved
    second=client()
    second('account/register',dict(credentials,username='traveler'),409)
    second('account/login',dict(credentials,password=secrets.token_hex(12)),401)
    assert second('account/login',dict(credentials,username='traveler'))==result
    assert second(path)==saved
    second('account/profile',dict(nickname='小满'))
    second('account/favorites',dict(place_id=2301,liked=False))
    assert call('account')['favorites']==[2302]
    assert call('account')['user']['nickname']=='小满'
    other=client()
    other('account/register',dict(username='other',password=secrets.token_hex(12)))
    other(path,expected=404)
    other('trips',saved,409)
    assert not other('account')['favorites'] and not other('trips')
    next_password=secrets.token_hex(12)
    call('account/password',dict(password=secrets.token_hex(12),new_password=next_password),401)
    call('account/password',dict(password=credentials['password'],new_password=next_password))
    assert not second('account')['user'] and not call('account')['user']
    call('account/login',credentials,401)
    call('account/login',dict(credentials,password=next_password))
    assert call(path)==saved
    call('account/logout',{})
    call(path,expected=404)
    assert not call('trips')
    with sqlite3.connect(work/'data/tripmate.db') as db:
        assert db.execute('SELECT count(*) FROM web_sessions').fetchone()[0]==1
        assert db.execute('SELECT count(*) FROM web_users').fetchone()[0]==2
        assert not db.execute('PRAGMA foreign_key_check').fetchall()
    db.close()
    call('account/login',dict(credentials,password=next_password))
    check_community(call,other,work)
    return other


def check(work,provider):
    options=dict(AI_KEY='test',AI_MODEL='fake',AI_URL=f'http://127.0.0.1:{provider.server_port}/',
                 AI_DAILY_LIMIT='6',AI_TIMEOUT_SECONDS='1')
    p=run_server(work, PORT, **options)
    try:
        call=client()
        cat=call('catalog')
        print('catalog',*[len(cat[x]) for x in ('provinces','destinations','attractions','local_foods','travel_tips')])
        assert not call('weather',trip)['forecast']
        generated=call('plan',trip)
        generated['packing_items'][0]['is_packed']=1
        saved=call('trips',{**trip,**generated,'expenses':[dict(amount=48.99,category='餐饮')]})
        path='trips/'+str(saved['id'])
        client()(path,expected=404)
        call('trips',{**saved,'itinerary_items':saved['itinerary_items']*2},400)
        call('trips',{**saved,'packing_items':[dict(saved['packing_items'][0],is_packed=3)]},400)
        assert call(path)==saved
        updated=call('trips',{**saved,'title':'修改后'})
        call('trips',saved,409)
        print('PASS isolation, overlap, rollback, revision')
        ai={**trip,'mode':'ai'}
        call('plan',{**ai,'special_requirements':'a'*16500},400)
        for reply,status in [('not-json',502),('limit',429),('slow',504)]:
            Provider.reply=reply
            call('plan',ai,status)
            assert call(path)==updated
        request=dict(trip={**trip,'itinerary_items':generated['itinerary_items']},history=[],day=1,message='只安排一个景点')
        items=[dict(x) for x in generated['itinerary_items'][:2]]
        Provider.reply=dict(reply='调整建议',day=1,items=items)
        assert len(call('assistant',request)['items'])==1
        Provider.reply=dict(reply='重复',day=1,items=[items[0]]*2)
        call('assistant',request,400)
        Provider.reply=dict(reply='错配',day=1,items=[dict(items[0],name='错误的景点名称')])
        call('assistant',request,400)
        call('plan',ai,429)
        assert call('plan',trip)['advice']['mode']=='local'
        assert call(path)==updated
        print('PASS malformed JSON, upstream 429, timeout, size, max stops, duplicate/place checks, daily cap, fallback')
        p.terminate()
        p.wait()
        prepare(work)
        p=run_server(work,PORT)
        assert call(path)==updated and not call('catalog')['ai']
        assert call(path)['expenses'][0]['amount']==48.99
        with sqlite3.connect(work/'data/tripmate.db') as db:
            assert not db.execute('PRAGMA foreign_key_check').fetchall()
        db.close()
        print('PASS restart and incremental import')
        mod=check_accounts(call,updated,work)
        print('PASS registration, guest transfer, login, favorites, account isolation, password rotation and logout')
        p.terminate()
        p.wait()
        p=run_server(work,PORT,**dict(options,AI_DAILY_LIMIT='12'))
        sample=dict(province_id=23,city='绵阳市',description='推荐在涪江边散步，参观当地博物馆。',source='https://www.mianyang.gov.cn/',
                    spots=[dict(name='绵阳市博物馆',summary='可以了解本地历史文化')])
        entry=mod('community/submit',sample)
        Provider.reply=dict(risk='high',reason='测试拦截')
        assert mod('community/assess',entry)['risk']=='high'
        mod('community/assess',entry,400)
        mod('community/review',dict(entry,decision='approved',verified=True),400)
        mod('community/review',dict(entry,decision='rejected',note='测试退回'))
        assert not any(a['name']=='绵阳市博物馆' for a in mod('catalog')['attractions'])
        print('PASS AI high-risk block')
    finally:
        p.terminate()
        p.wait()


if __name__=='__main__':
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(('127.0.0.1',0),Provider) as provider:
        threading.Thread(target=provider.serve_forever,daemon=True).start()
        prepare(Path(folder))
        try:
            check(Path(folder),provider)
        finally:
            provider.shutdown()
