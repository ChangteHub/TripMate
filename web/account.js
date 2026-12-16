import { $,app,state,api,toast,escape as h,icon,flight,place,photo,banner,modal,draftKey } from './ui.js?v=c3967e1b26ef'

export function guestFavorites(){
    try{
        const ids=JSON.parse(localStorage.getItem('favorites')||'[]')
        return Array.isArray(ids)?ids.filter(Number.isSafeInteger):[]
    }catch{return []}
}

function changeSession(result,merge=false,target='#me'){
    state.user=result?.user||null
    if(merge){
        localStorage.removeItem('favorites')
        const draft=sessionStorage.getItem('draft')
        if(draft && !sessionStorage.getItem(draftKey())){
            sessionStorage.setItem(draftKey(),draft)
            sessionStorage.removeItem('draft')
        }
    }
    localStorage.setItem('tripmate-session',String(Date.now()))
    // Discard views and in-flight requests belonging to the previous identity.
    history.replaceState(null,'',target)
    location.reload()
}

function field(label,name,placeholder,autocomplete,secret=false){
    return `<div class="credential">
        <label for="field-${name}">${label}</label>
        <div>${icon(secret?'lock':'person')}<input id="field-${name}" name="${name}" type="${secret?'password':'text'}"
          placeholder="${placeholder}" required autocomplete="${autocomplete}" autocapitalize="none" spellcheck="false"
          ${secret?'minlength="8" maxlength="256"':'pattern="[A-Za-z0-9_]{3,24}" title="3 到 24 位字母、数字或下划线" maxlength="24"'}>
          ${secret?`<button type="button" data-show aria-label="显示密码">${icon('eye')}</button>`:''}</div>
    </div>`
}

function signIn(register,trips,returnTo){
    const next=['admin','submit','submissions'].includes(returnTo)?returnTo:''
    const suffix=next?'/'+next:''
    const hasGuest=trips.length||state.favorites.length||sessionStorage.getItem('draft')
    app.innerHTML=`<section class="sign-in">
        <div class="sign-title"><em>Bon voyage ${flight}</em><h1>山海有约，随心出发</h1></div>
        <div class="sign-card">
          <div class="sign-tabs"><a href="#me${suffix}" class="${register?'':'active'}">登录</a>
            <a href="#register${suffix}" class="${register?'active':''}">注册</a></div>
          <p>${register?'创建账号，在不同设备上接着规划旅行。':'登录后，随时查看你的旅行和收藏。'}</p>
          <form id="sign-form">
            ${field('用户名','username','3–24 位字母、数字或下划线','username')}
            ${field('密码','password',register?'设置 8–128 位密码':'输入密码',register?'new-password':'current-password',true)}
            ${register?field('确认密码','confirm','再次输入密码','new-password',true):''}
            ${hasGuest?`<label class="merge"><input type="checkbox" name="merge" ${register?'checked':''}>
              <span>将访客的 ${trips.length} 个旅行、${state.favorites.length} 个收藏${sessionStorage.getItem('draft')?'和本页草稿':''}合并到此账号</span></label>`:''}
            <p class="sign-error" role="alert"></p>
            <button class="primary submit-sign">${register?'注册并登录':'登录'} ${icon('arrow')}</button>
          </form>
          <a class="as-guest" href="${hasGuest?'#trips':'#explore'}">${hasGuest?'查看访客旅行':'先以访客身份逛逛'}</a>
        </div>
      </section>`
    const form=$('#sign-form')
    form.onclick=e=>{
        const button=e.target.closest('[data-show]')
        if(!button)return
        const input=button.previousElementSibling
        const show=input.type==='password'
        input.type=show?'text':'password'
        button.setAttribute('aria-label',show?'隐藏密码':'显示密码')
        button.classList.toggle('revealed',show)
    }
    form.onsubmit=async e=>{
        e.preventDefault()
        const button=$('.submit-sign',form)
        if(button.disabled)return
        const values=Object.fromEntries(new FormData(form))
        const error=$('.sign-error',form)
        error.textContent=''
        if(register&&values.password!==values.confirm){
            error.textContent='两次输入的密码不一致'
            return
        }
        const merge=!!values.merge
        button.disabled=true
        try{
            const result=await api('account/'+(register?'register':'login'),{
                username:values.username,password:values.password,merge,favorites:merge?state.favorites:[]
            })
            changeSession(result,merge,next?'#'+next:'#me')
        }catch(err){error.textContent=err.message;button.disabled=false}
    }
}

function dashboard(trips){
    const user=state.user
    const likes=state.favorites.map(place).filter(Boolean)
    const done=trips.filter(t=>t.status==='已完成')
    const totalDays=done.reduce((n,t)=>n+1+(Date.parse(t.end_date)-Date.parse(t.start_date))/86400000,0)
    const stats=[[trips.length,'我的旅行','#trips'],[likes.length,'我的收藏','#favorites'],
        [new Set(done.map(t=>t.destination_id)).size,'到访目的地','#trips'],[totalDays,'旅行天数','#trips']]
    const upcoming=trips.find(t=>t.status!=='已完成')||trips[0]
    const art=upcoming?place(upcoming.destination_id)?.art:'train'
    app.innerHTML=banner('sail',`<div class="identity">
        <div class="portrait">${h(Array.from(user.nickname)[0])}</div>
        <div><em>My TripMate</em>
        <h1>${h(user.nickname)}<button id="nickname" aria-label="编辑昵称">${icon('edit')}</button></h1>
        <span>@${h(user.username)}</span></div>
      </div><div class="settings"><button id="password">${icon('lock')} 修改密码</button><button id="logout">退出登录</button></div>`,'profile')+
      `<section class="profile-wrap">
        <div class="stats">${stats.map(([n,label,href])=>`<a href="${href}"><b>${n}</b>${label}</a>`).join('')}</div>
        <div class="account-places">
            <a href="#submit">${icon('plus')} 添加旅游城市</a><a href="#submissions">我的投稿</a>
            ${user.admin?`<a href="#admin">${icon('check')} 管理员面板</a>`:''}
        </div>
        <div class="personal">
          <div><div class="between"><h2>我的旅行 <em>Journeys</em></h2><a class="link" href="#trips">全部 ${icon('arrow')}</a></div>
            <a class="next-trip" href="${upcoming?'#plan/'+upcoming.id:'#new'}">
                <img src="${photo(art||'train',true)}" alt="">
                <div><span>${upcoming?h(upcoming.status):'下一站'}</span>
                <h3>${upcoming?h(upcoming.title):'开启第一次旅行'}</h3>
                <div>${upcoming?icon('calendar')+' '+upcoming.start_date+' — '+upcoming.end_date:icon('plus')+' 新建旅行'}</div></div>
            </a>
          </div>
          <div><div class="between"><h2>我的收藏 <em>Wishlist</em></h2><a class="link" href="#favorites">全部 ${icon('arrow')}</a></div>
            <div class="wish-list">${likes.length?likes.slice(0,3).map(p=>`<a href="#place/${p.id}">
              <img src="${photo(p.art,true)}" alt=""><div><h3>${h(p.label)}</h3><span>${icon('pin')} ${h(p.region)}</span></div>${icon('right')}</a>`).join(''):
              `<a class="discover-more" href="#explore"><img src="${photo('camera',true)}" alt=""><div>
                <h3>收藏下一站的风景</h3><span>探索目的地 ${icon('arrow')}</span></div></a>`}</div>
          </div>
        </div>
      </section>`
    $('#logout').onclick=async e=>{
        const button=e.currentTarget
        button.disabled=true
        try{await api('account/logout',{});changeSession(null)}
        catch(err){toast(err.message);button.disabled=false}
    }
    $('#nickname').onclick=()=>modal('编辑昵称',`<label>昵称<input required name="nickname" value="${h(user.nickname)}" maxlength="20"></label>`,
        async values=>{
            const result=await api('account/profile',{nickname:values.nickname.trim()})
            user.nickname=result.nickname
            dashboard(trips)
            $('.me-link span').textContent=Array.from(user.nickname)[0]
        },'保存')
    $('#password').onclick=()=>modal('修改密码',`<label>当前密码<input name="password" required type="password" autocomplete="current-password"></label>
        <label>新密码<input name="new_password" required type="password" autocomplete="new-password" minlength="8" placeholder="8–128 个字符"></label>
        <label>确认新密码<input name="confirm" required type="password" autocomplete="new-password"></label>
        <p>修改成功后，所有设备都需要重新登录。</p>`,async values=>{
            if(values.new_password!==values.confirm)throw Error('两次输入的新密码不一致')
            await api('account/password',{password:values.password,new_password:values.new_password})
            changeSession(null)
        },'修改并重新登录')
}

export async function accountPage(page){
    const hash=location.hash
    const trips=await api('trips')
    if(hash!==location.hash)return
    if(state.user)dashboard(trips)
    else signIn(page==='register',trips,hash.split('/')[1])
}
