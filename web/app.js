import { $,app,api,state,escape as h,icon,flight,photo,bannerPhoto,place,heart,cards,banner,tabs,options,empty,toast,dialog } from './ui.js?v=c3967e1b26ef'
import { newTrip,myTrips,showPlan,preview } from './planner.js?v=d1bf4dc42006'
import { photoIds } from './photos.js?v=91667d852b93'
import { accountPage,guestFavorites } from './account.js?v=7273440ffbbb'
import { community } from './community.js?v=0262bc3bf689'

const nav = [['home','首页'],['explore','探索目的地'],['trips','我的旅行'],['favorites','收藏夹']]
const categories=['全部','自然风光','历史人文','城市漫游','亲子旅行','美食街区']
const featuredIds=[2302,2301,200101,220101,120102,210104,230202,230101,230102,230103,230104,230105,230201]
const coverFor=id=>photoIds.has(id)?`places/${id}`:null
const scripts={2301:'Chengdu',2302:'Jiuzhaigou',230201:'Jiuzhaigou',230202:'Huanglong',
    230101:'Giant Panda',230102:'Wuhou Shrine',230103:'Jinli',230104:'Du Fu Cottage',230105:'Kuanzhai Alley'}

function prepare(data) {
    Object.assign(state,data)
    if(!state.user)state.favorites=guestFavorites()
    const submitted=new Map()
    for(const image of data.community_photos||[]){
        if(!submitted.has(image.destination_id))submitted.set(image.destination_id,[])
        submitted.get(image.destination_id).push(`community/${image.submission}/${image.slot}`)
    }
    state.places=[...data.destinations,...data.attractions].map(p=>{
        const dest = data.destinations.find(d=>d.id===p.destination_id) || p
        const province = data.provinces.find(x=>x.id===dest.province_id)?.name || ''
        const city = dest.city_name.replace(/市$|藏族羌族自治州$/,'')
        const area=province.replace(/(省|市|特别行政区|(?:壮族|回族|维吾尔)?自治区)$/,'')
        const region=area===city?city:area+' · '+city
        const label=({2301:'成都',2302:'九寨沟',230201:'九寨沟景区',230202:'黄龙',230101:'成都大熊猫基地'})[p.id]||p.name
        const tags = [p.travel_types,p.category,p.tags].join(',')
        const kind=/城市漫游/.test(tags)?'城市漫游':/亲子/.test(tags)&&p.destination_id?'亲子旅行':/自然/.test(tags)?'自然风光':
            !p.destination_id?'城市漫游':/美食/.test(tags)?'美食街区':'历史人文'
        const rank=featuredIds.indexOf(p.id)
        const photos=submitted.get(p.id)||[]
        const art=coverFor(p.id)||photos[0]||(p.destination_id?'planning':'train')
        const illustration=(!photoIds.has(p.id)&&!photos.length)||p.id===30103
        return {...p,dest,region,province,city,label,kind,art,photos,illustration,rank:rank<0?100:rank,
            search:[label,province,city,p.name,p.city_name,p.category,tags,kind,dest.name].join(' ').toLowerCase()}
    }).sort((a,b)=>a.rank-b.rank)
}

function header(page) {
    const active=({place:'explore',plan:'trips',draft:'trips'})[page]||page
    $('header').innerHTML=`<a class="brand" href="#home">${icon('plane')}TripMate</a>
        <nav>${nav.map(([path,label])=>`<a class="${active===path?'current':''}" href="#${path}">${label}</a>`).join('')}
            <a class="mobile-extra" href="#submit">添加旅游城市</a>${state.user?.admin?'<a class="mobile-extra" href="#admin">管理员面板</a>':''}</nav>
        <div class="header-actions"><a class="create" href="#new" aria-label="新建旅行">${icon('plus')}<span>新建旅行</span></a>
        <a href="#me" class="me-link" aria-label="我的" ${['me','login','register'].includes(page)?'aria-current="page"':''}>
            <span>${state.user?h(Array.from(state.user.nickname)[0]):icon('person')}</span>我的</a></div>
        <button id="menu" aria-label="切换导航">${icon('menu')}</button>`
    $('#menu').onclick=()=>$('nav').classList.toggle('open')
    $('header').onclick=e=>{
        const link=e.target.closest('a')
        if(!link)return
        $('nav').classList.remove('open')
        if(link.hash==='#home' && location.hash==='#home'){
            $('.home .dot[data-index="0"]')?.click()
            window.scrollTo(0,0)
        }
    }
}

function search(value='') {
    return `<form class="search">${icon('pin')}<input aria-label="搜索目的地" type="search" name="q"
        placeholder="搜索城市、景点或旅行灵感" value="${h(value)}"><button aria-label="搜索">${icon('search')}</button></form>`
}
function slider(images,setupViewer) {
    let index=0
    const hero=$('.banner')
    const controls=document.createElement('div')
    controls.className='slider'
    controls.innerHTML=`<button data-next="-1" aria-label="上一张">${icon('left')}</button>
        ${images.map((_,i)=>`<button class="dot ${i===0?'on':''}" data-index="${i}" aria-label="第${i+1}张"></button>`).join('')}
        <button data-next="1" aria-label="下一张">${icon('right')}</button>`
    hero.append(controls)
    const update=setupViewer?.(controls)
    update?.(0)
    controls.onclick=e=>{
        const button=e.target.closest('button')
        if(!button || button.classList.contains('expand')) return
        index=button.dataset.index!==undefined?+button.dataset.index:(index+Number(button.dataset.next)+images.length)%images.length
        hero.style.setProperty('--pic',`url('${bannerPhoto(images[index])}')`)
        hero.dataset.slide=String(index)
        update?.(index)
        controls.querySelectorAll('.dot').forEach((b,i)=>b.classList.toggle('on',i===index))
    }
}
function home() {
    const featured=[2302,2301,230102,230103].map(place).filter(Boolean)
    for (const p of state.places) if(featured.length<4 && !featured.includes(p)) featured.push(p)
    app.innerHTML=banner('train',`<div class="intro">
        <em>Summer escape ${icon('sun')}</em><h1>下一站，山海之间</h1>${search()}
        <div class="hot"><b>热门搜索</b>${['成都','九寨沟','黄龙','宽窄巷子'].map(t=>`<a href="#explore/${t}">${t}</a>`).join('')}</div>
    </div>`,'home')+
    `<section class="wrap inspiration">
        <div class="between"><h2>旅行灵感 <em>Inspiration</em></h2><div class="actions"><button id="shuffle" class="link">换一组</button><a class="link" href="#explore">探索全部 ${icon('northeast')}</a></div></div>
        <div class="gallery">${cards(featured,'inspo')}</div>
    </section>`
    slider(['train','sail','lake'])
    const other=state.places.filter(p=>!featured.includes(p)&&!p.destination_id)
    let start=0
    $('#shuffle').hidden=!other.length
    $('#shuffle').onclick=()=>{
        if(!other.length)return
        const next=Array.from({length:4},(_,i)=>other[(start+i)%other.length])
        $('.gallery').innerHTML=cards(next,'inspo')
        start=(start+4)%other.length
    }
    $('.search').onsubmit=e=>{
        e.preventDefault()
        location.hash='explore/'+encodeURIComponent(e.target.q.value.trim())
    }
    const tripsLink=$('nav [href="#trips"]')
    const recent=document.createElement('div')
    recent.className='trip-links'
    tripsLink.replaceWith(recent)
    recent.append(tripsLink)
    api('trips').then(trips=>{
        if(trips.length)recent.insertAdjacentHTML('beforeend',`<div id="recent"><b>最近旅行</b>
            ${trips.slice(0,3).map(t=>`<a class="recent between" href="#plan/${t.id}">${h(t.title)} <span>${t.start_date} ${icon('arrow')}</span></a>`).join('')}</div>`)
    }).catch(e=>toast(e.message))
}
function explore(keyword) {
    let type=0
    const pageSize=6
    app.innerHTML=banner('lake',`<div><em>Explore ${flight}</em><h1>探索目的地</h1>${search(keyword)}</div>
        <a class="add-city" href="#submit">${icon('plus')} 添加旅游城市</a>`,'explore')+
      `<section class="wrap">
        <div class="filters">${tabs(categories,type)}
        <label class="select">${icon('pin')}<select id="province" aria-label="省份">${options([['','全国'],...state.provinces.map(p=>[p.id,p.name])])}</select></label>
        <label class="select">${icon('sort')}<select id="sort" aria-label="排序"><option>推荐排序</option><option>名称排序</option></select></label>
        <div id="pager"></div></div>
        <div id="results"></div><div id="more-results"></div></section>`
    function filter(page=0) {
        const q=$('.search input').value.toLowerCase().trim()
        const province=$('#province').value
        const list=state.places.filter(p=>(!province||p.dest.province_id===+province)&&
            (!type||p.kind===categories[type])&&p.search.includes(q))
        if($('#sort').selectedIndex) list.sort((a,b)=>a.label.localeCompare(b.label,'zh'))
        const pending=province&&!state.destinations.some(d=>d.province_id===+province)
        const pageCount=Math.ceil(list.length/pageSize)
        const pager=$('#pager')
        pager.innerHTML=pageCount>1?`<button aria-label="上一页" ${page===0?'disabled':''}>${icon('left')}</button>
          <select aria-label="跳转到目的地页">${options(Array.from({length:pageCount},(_,i)=>[i,`${i+1} / ${pageCount}`]),page)}</select><button aria-label="下一页" ${page===pageCount-1?'disabled':''}>${icon('right')}</button>`:''
        if(pageCount>1){
            pager.firstElementChild.onclick=()=>filter(page-1)
            pager.lastElementChild.onclick=()=>filter(page+1)
            $('select',pager).onchange=e=>{e.stopPropagation();filter(+e.target.value)}
        }
        const shown=list.slice(page*pageSize,(page+1)*pageSize)
        const more=$('#more-results')
        more.innerHTML=pageCount>1?`<button ${page?'':'disabled'}>${icon('left')} 上一页</button><span>共 ${list.length} 处 · ${page+1} / ${pageCount}</span><button ${page+1===pageCount?'disabled':''}>下一页 ${icon('right')}</button>`:''
        if(pageCount>1){
            more.firstElementChild.onclick=()=>filter(page-1)
            more.lastElementChild.onclick=()=>filter(page+1)
        }
        $('#results').innerHTML=list.length?`<div class="results">${cards(shown,'result')}</div>`:
            empty(pending?'该省份的目的地资料待收录':'暂无匹配的旅行资料','#explore','重置条件')
        if (!list.length) $('#results a').onclick=e=>{
            e.preventDefault()
            history.replaceState(null,'','#explore')
            explore('')
        }
    }
    $('.tabs').onclick=e=>{
        if(!e.target.matches('button'))return
        type=+e.target.dataset.tab
        $('.tabs .active').classList.remove('active')
        e.target.classList.add('active')
        filter()
    }
    $('.search').oninput=()=>filter()
    $('.search').onsubmit=e=>{e.preventDefault();filter()}
    $('.filters').onchange=()=>filter()
    filter()
}
function photoViewer(gallery,controls) {
    const viewer=document.createElement('dialog')
    viewer.className='viewer'
    viewer.setAttribute('aria-label','查看大图')
    viewer.innerHTML=`<button class="dismiss" aria-label="关闭大图">${icon('close')}</button>
        <img alt="">
        <div class="between"><button data-step="-1" aria-label="上一张">${icon('left')}</button>
        <a target="_blank" rel="noopener"></a>
        <button data-step="1" aria-label="下一张">${icon('right')}</button></div>`
    app.append(viewer)
    const step=offset=>$(`.detail [data-next="${offset}"]`).click()
    viewer.onclick=e=>{
        const button=e.target.closest('button')
        if(button?.dataset.step)step(button.dataset.step)
        else if(button||e.target===viewer)viewer.close()
    }
    viewer.onkeydown=e=>{
        if(e.key==='ArrowLeft')step(-1)
        if(e.key==='ArrowRight')step(1)
    }
    const expand=document.createElement('button')
    expand.className='expand'
    expand.setAttribute('aria-label','查看大图')
    expand.innerHTML=icon('expand')
    controls.append(expand)
    let current=0
    expand.onclick=()=>{viewer.showModal();update(current)}
    function update(index) {
        current=index
        const item=gallery[index]
        const source=$('.photo-source')
        const communityPhoto=item.art.startsWith('community/')
        source.href=item.art==='lake'||item.art==='city'?`/credits.html#${item.art}`:
            photoIds.has(item.id)?`/credits.html#p${item.id}`:'/credits.html'
        source.textContent=communityPhoto?'社区实拍 · 查看大图':item.illustration?'AI 示意图 ↗':'实景摄影 ↗'
        source.title=item.label+(communityPhoto?' · 查看大图':' · 查看图片署名与来源')
        source.onclick=communityPhoto?e=>{e.preventDefault();expand.click()}:null
        $('.detail').dataset.place=item.id
        if(viewer.open){
            const img=$('img',viewer)
            img.src=photo(item.art)
            img.alt=item.label
            const link=$('a',viewer)
            link.href=source.href
            if(communityPhoto)link.removeAttribute('href')
            link.textContent=`${index+1} / ${gallery.length}　${item.label} · ${communityPhoto?'社区实拍':source.textContent}`
        }
    }
    return update
}

function detail(p) {
    if(!p) {app.innerHTML=empty('该地点暂未收录');return}
    const dest=p.dest
    const related=state.places.filter(a=>a.destination_id===dest.id)
    const hero=({2302:'lake',2301:'city'})[p.id]||p.art
    const gallery=[{...p,art:hero},...p.photos.map(art=>({...p,art,illustration:false})),...related,p,place(dest.id)]
        .filter((item,i,all)=>item && all.findIndex(x=>x?.art===item.art)===i)
    const images=gallery.map(item=>item.art)
    const tips=state.travel_tips.filter(t=>t.destination_id===dest.id)
    const duration=p.recommended_duration || (p.recommended_days?p.recommended_days+' 天':'灵活安排')
    const season=(p.best_seasons||'待补充').split(/[，；]/)[0].replace(/彩林(观赏期|季)$/,'')
    const recommended=related.filter(a=>a.id!==p.id)
    const activeTabs=['景点概览','游玩建议','交通指南','注意事项']
    if(recommended.length)activeTabs.push('景点推荐')
    const descriptions=[
        [p.description],
        [p.best_seasons,p.tips,p.reservation_info,p.opening_hours,p.ticket_info],
        [p.transport_info,...tips.filter(t=>t.category==='交通').map(t=>t.content)],
        [p.tips,p.reservation_info,...tips.filter(t=>t.category!=='交通').map(t=>t.content),'开放时间、票价和预约规则以景区最新公告为准。']
    ]
    function renderTab(index) {
        if(index===4){
            $('#information').innerHTML=`<div class="gallery">${cards(recommended)}</div>`
            return
        }
        $('#information').innerHTML=`<h2>${index?activeTabs[index]:'走进'+h(p.label)} <em>${['Overview','Highlights','Getting there','Tips'][index]}</em></h2>
          ${descriptions[index].filter(Boolean).map(t=>`<p>${h(t)}</p>`).join('')||'<p>暂无相关资料</p>'}
          ${index===0?`<div class="thumbs">${gallery.slice(1,4).map((item,i)=>`<button data-photo="${i+1}"><img src="${photo(item.art,true)}" alt="查看${h(item.label)}"></button>`).join('')}</div>`:
          `<p class="muted">${h(p.source)}　${h(p.verified_at)}</p>`}`
        $('#information').onclick=e=>{
            const btn=e.target.closest('[data-photo]')
            if(btn) $(`.dot[data-index="${btn.dataset.photo}"]`).click()
        }
    }
    app.innerHTML=banner(images[0],`<div><a href="#explore">探索目的地</a>　/　${h(p.province)}　/　${h(p.city)}
        <h1>${h(p.label)}</h1><em>${scripts[p.id]||'Discover'}</em>
        <div>${icon('pin')} ${h(p.province)} · ${h(dest.city_name)}</div></div>
        <a class="photo-source" target="_blank" rel="noopener"></a>`,'detail')+
      `<section class="wrap">${tabs(activeTabs,0)}
        <div class="columns"><div id="information"></div><aside class="panel tips">
            <h2>旅行小贴士</h2><p>${icon('calendar')}建议游玩 <b>${h(duration)}</b></p>
            <p>${icon('leaf')}推荐季节 <b>${h(season)}</b></p>
            <p>${icon('mountain')}景点类型 <b>${h(p.kind)}</b></p>
            <div class="actions"><a class="primary" href="#new/${p.id}">${icon('plus')} 加入旅行计划</a>${heart(p.id)}</div></aside>
        </div></section>`
    slider(images,controls=>photoViewer(gallery,controls))
    renderTab(0)
    $('.tabs').onclick=e=>{
        const btn=e.target.closest('[data-tab]')
        if(!btn)return
        $('.tabs .active').classList.remove('active')
        btn.classList.add('active')
        renderTab(+btn.dataset.tab)
    }
}
let favFilter=0,oldest=false
function favorites() {
    const places=state.favorites.map(place).filter(p=>p&&(!favFilter||!!p.destination_id===(favFilter===2)))
    if(oldest) places.reverse()
    app.innerHTML=banner('camera','<div><em>My favorites ♡</em><h1>收藏夹</h1></div>','favorites')+
        `<section class="wrap"><div class="between">${tabs(['全部收藏','目的地','景点'],favFilter)}
        <button id="order">收藏时间 ${oldest?'↑':'↓'}</button></div>
        ${places.length?`<div class="results favorites-grid count-${places.length}">${cards(places)}</div>`:empty('还没有收藏，去找一处心动的风景吧')}</section>`
    $('#order').onclick=()=>{oldest=!oldest;favorites()}
    $('.tabs').onclick=e=>{if(e.target.matches('button')){favFilter=+e.target.dataset.tab;favorites()}}
}

document.addEventListener('click',async e=>{
    const btn=e.target.closest('[data-like]')
    if(!btn)return
    const id=+btn.dataset.like
    const liked=state.favorites.includes(id)
    if(state.user){
        btn.disabled=true
        try {
            state.favorites=(await api('account/favorites',{place_id:id,liked:!liked})).favorites
        } catch(err){btn.disabled=false;toast(err.message);return}
    }else{
        state.favorites=liked?state.favorites.filter(x=>x!==id):[id,...state.favorites]
        localStorage.setItem('favorites',JSON.stringify(state.favorites))
    }
    if(location.hash==='#favorites')favorites()
    else btn.outerHTML=heart(id)
    toast(liked?'已取消收藏':'已加入收藏夹')
})

async function route() {
    $('#toast').classList.remove('show')
    const [page='home',arg='']=location.hash.slice(1).split('/')
    dialog.close()
    app.onclick=null
    header(page||'home')
    window.scrollTo(0,0)
    try {
        switch(page) {
            case 'admin': case 'submit': case 'submissions':
                await community(page,arg,async()=>prepare(await api('catalog')));break
            case 'explore': explore(decodeURIComponent(arg));break
            case 'place': detail(place(arg));break
            case 'favorites': favorites();break
            case 'me': case 'login': case 'register': await accountPage(page);break
            case 'trips': await myTrips();break
            case 'new': newTrip(place(arg));break
            case 'edit': newTrip(null,preview());break
            case 'draft': showPlan(preview());break
            case 'plan': {
                const hash=location.hash
                const trip=await api('trips/'+encodeURIComponent(arg))
                if(hash===location.hash)showPlan(trip)
                break
            }
            default: home()
        }
    } catch(err){app.innerHTML=empty(h(err.message),'#home','返回首页')}
}
try {
    prepare(await api('catalog'))
    window.addEventListener('hashchange',route)
    window.addEventListener('storage',e=>{
        if(e.key==='tripmate-session')location.reload()
    })
    window.addEventListener('pageshow',e=>{
        if(e.persisted)location.reload()
    })
    await route()
    if(/MicroMessenger/i.test(navigator.userAgent)){
        let checked=Date.now()
        document.addEventListener('visibilitychange',async()=>{
            if(document.hidden||Date.now()-checked<30000)return
            checked=Date.now()
            try{
                const res=await fetch('/?check='+checked,{cache:'no-store'})
                const version=new DOMParser().parseFromString(await res.text(),'text/html').querySelector('script[src]')?.src
                if(version&&version!==document.querySelector('script[src]').src){
                    const link=document.createElement('a')
                    link.className='version-link'
                    link.href='/?update='+checked+location.hash
                    link.textContent='新版本已上线，点此刷新'
                    document.querySelector('.version-link')?.remove()
                    document.body.append(link)
                }
            }catch{}
        })
    }
} catch(err) {
    app.innerHTML=empty('暂时无法加载旅行资料，请确认服务已启动','/','重新加载')
}
