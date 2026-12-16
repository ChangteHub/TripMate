import { $,app,api,state,escape as h,icon,banner,empty,options,toast } from './ui.js?v=c3967e1b26ef'

import { openPhoto } from './lightbox.js?v=bad3b3169a5c'
import { mountUpload } from './upload.js?v=49815730ffae'
const labels={pending:'待审核',approved:'已发布',rejected:'已退回',withdrawn:'已撤回'}
const riskText={high:'高风险',uncertain:'待核实',low:'低风险'}
function head(title){
    return banner('sail',`<div><em>Travel together</em><h1>${title}</h1></div>`,'contribute')
}

function editor(prefill){
    const input=prefill||{city:sessionStorage.getItem('suggest-city')}
    sessionStorage.removeItem('suggest-city')
    app.innerHTML=head('添加旅游城市')+`<section class="contribution wrap">
        <div class="between"><h2>推荐一个地方</h2><a class="link" href="#submissions">我的投稿 ${icon('arrow')}</a></div>
        <p>请提供可查证的真实资料。已有城市只补充新景点，原介绍会保留。通过审核后，所有人都可以搜索和规划行程。</p>
        <form id="propose">
          <div class="place-fields">
            <label>省份<select name="province_id" required>${options([['','选择省份'],...state.provinces.map(p=>[p.id,p.name])],input.province_id)}</select></label>
            <label>城市或地区<input name="city" value="${h(input.city)}" placeholder="例如 绵阳市" required minlength="2" maxlength="30"></label>
          </div>
          <label>目的地介绍<textarea name="description" rows="3" minlength="12" maxlength="300" placeholder="用 12–300 字介绍特色和游玩建议" required>${h(input.description)}</textarea></label>
          <div class="between"><h3>推荐景点</h3><button type="button" id="add-spot" class="link">${icon('plus')} 再加一个</button></div>
          <div id="spots"></div>
          <label>资料来源<input name="source" type="url" required maxlength="500" pattern="https://.+" placeholder="https://  开头的文旅部门或景区官网页面" value="${h(input.source)}"></label>
          <p class="guidance">请勿提交虚假信息、违法违规或令人不适的内容、广告和个人隐私。投稿资料和来源可能交由 Agnes AI 辅助审核，最终由管理员核实。请仅提交可公开的内容。</p>
          <p class="error" role="alert"></p><button class="primary">提交审核 ${icon('arrow')}</button>
        </form></section>`
    const form=$('#propose'),spots=$('#spots')
    const collect=mountUpload(form)
    function addSpot(spot={}){
        const row=document.createElement('div')
        row.className='spot'
        row.innerHTML=`<input aria-label="景点名称" maxlength="32" minlength="2" placeholder="景点名称" required value="${h(spot.name)}">
            <input aria-label="景点简介" minlength="6" maxlength="180" placeholder="景点特色，至少 6 个字" required value="${h(spot.summary)}">
            <button aria-label="移除景点" type="button">${icon('trash')}</button>`
        spots.append(row)
        $('button',row).onclick=()=>{if(spots.childElementCount>1){row.remove();$('#add-spot').disabled=false}}
        $('#add-spot').disabled=spots.childElementCount>=8
    }
    ;(input.spots||[{}]).forEach(addSpot)
    $('#add-spot').onclick=()=>addSpot()
    form.onsubmit=async e=>{
        e.preventDefault()
        const button=$('.primary',form)
        const fields=Object.fromEntries(new FormData(form))
        button.disabled=true
        const label=button.innerHTML
        form.inert=true
        $('.error',form).textContent=''
        try{
            const photos=await collect(button)
            if(!form.isConnected)return
            button.textContent='正在提交…'
            await api('community/submit',{photos,rights:!!fields.rights,province_id:+fields.province_id,city:fields.city.trim(),
                description:fields.description.trim().replace(/[\r\n]+/g,' '),source:fields.source.trim(),
                spots:[...spots.children].map(el=>({name:el.children[0].value.trim(),summary:el.children[1].value.trim()}))})
            if(form.isConnected)location.hash='submissions'
        }catch(err){$('.error',form).textContent=err.message}
        finally{form.inert=false;button.disabled=false;button.innerHTML=label}
    }
}

function card(row,admin){
    const c=row.content
    const pending=row.status==='pending'
    return `<article class="submission" data-row="${row.id}">
      <div class="between"><h3>${h(c.province)} · ${h(c.city)}</h3><strong class="status-${row.status}">${labels[row.status]}</strong></div>
      <small>${admin?'@'+h(row.username)+' · ':''}${h(row.created_at)}</small>
      <p>${h(c.description)}</p>
      <ul>${c.spots.map(s=>`<li><b>${h(s.name)}</b>　${h(s.summary)}</li>`).join('')}</ul>
      ${row.photo_count?`<div class="submitted-images">${Array.from({length:row.photo_count},(_,i)=>
          `<button type="button" data-full="/media/${row.id}/${i}/full.webp">
             <img loading="lazy" src="/media/${row.id}/${i}/small.webp" alt="${h(c.city)}实拍 ${i+1}"></button>`).join('')}</div>`:''}
      <p class="evidence">资料来源　${h(c.source)}</p>
      ${row.note?`<p class="verdict">退回原因　${h(row.note)}</p>`:''}
      ${row.destination_id?`<a class="link" href="#place/${row.destination_id}">查看目的地 ${icon('arrow')}</a>`:''}
      ${admin&&row.ai_risk?`<p class="verdict">AI · ${riskText[row.ai_risk]}　${h(row.ai_reason)}</p>`:''}
      ${admin&&pending?`<div class="review-actions">
        <label><input type="checkbox"> 我已核实来源、地名和景点信息，确认内容适宜公开且无误导</label>
        ${row.photo_count?'<label><input type="checkbox" data-review-photos>我已逐张核实照片内容、拍摄地点和使用授权。AI 辅审仅检查文字。</label>':''}
        <input type="text" maxlength="180" aria-label="退回原因" placeholder="退回时请说明原因，便于投稿人修改">
        <div class="actions">
        ${state.ai&&row.ai_risk!=='high'?`<button class="secondary" data-act="assess">${icon('star')} AI 辅审</button>`:''}
        <button class="secondary" data-act="rejected">退回修改</button>
        ${row.ai_risk==='high'?'高风险，禁止发布':'<button class="primary" data-act="approved">通过并发布</button>'}
        </div></div>`:''}
      ${!admin&&pending?'<button class="link" data-act="withdraw">撤回投稿</button>':''}
      ${!admin&&['withdrawn','rejected'].includes(row.status)?`<a class="link" href="#submit/${row.id}">修改后重新提交 ${icon('arrow')}</a>`:''}
      <div role="alert" class="error"></div>
    </article>`
}

export async function community(page,id,refresh){
    if(!state.user){
        const admin=page==='admin'
        app.innerHTML=head(admin?'管理员面板':'一起完善旅行地图')+empty(
            admin?'请使用管理员账号登录':'登录后即可推荐旅游城市和景点','#login/'+page,admin?'登录':'登录或注册')
        return
    }
    const admin=page==='admin'
    if(admin&&!state.user.admin){app.innerHTML=head('管理员面板')+empty('该账号没有审核权限','#me','返回我的');return}
    if(page==='submit'&&!id){editor();return}
    const hash=location.hash
    const load=()=>api(admin?'community/queue':'community/mine')
    let rows=await load()
    if(hash!==location.hash)return
    if(page==='submit'){editor(rows.find(r=>r.id===+id)?.content);return}
    app.innerHTML=head(admin?'管理员面板':'我的投稿')+`<section class="wrap contribution">
      <div class="between"><h2>${admin?'城市审核':'投稿记录'}</h2><a class="link" href="#submit">${icon('plus')} 添加旅游城市</a></div>
      ${admin?'<p>请独立核实来源，拒绝违法违规、低俗血腥、诈骗引流、隐私泄露和虚假资料。AI 意见仅供参考。切勿在未经确认的页面填写账号或密码。</p>':''}
      <div class="review-filter"></div><div id="queue"></div>
    </section>`
    let filter=admin?'pending':'all'
    const queue=$('#queue')
    function render(){
        const filters={all:'全部',...labels}
        $('.review-filter').innerHTML=Object.entries(filters).map(([key,label])=>
            `<button data-filter="${key}" aria-pressed="${key===filter}">${label} ${rows.filter(r=>key==='all'||r.status===key).length}</button>`).join('')
        queue.innerHTML=rows.filter(r=>filter==='all'||r.status===filter).map(r=>card(r,admin)).join('')||'<p class="panel">暂无相关投稿</p>'
    }
    render()
    $('.review-filter').onclick=e=>{if(e.target.dataset.filter){filter=e.target.dataset.filter;render()}}
    queue.onclick=async e=>{
        const photo=e.target.closest('[data-full]')
        if(photo){openPhoto(photo.dataset.full,$('img',photo).alt);return}
        const btn=e.target.closest('[data-act]')
        if(!btn)return
        const node=btn.closest('article'),id=+node.dataset.row
        const action=btn.dataset.act
        const buttons=node.querySelectorAll('button')
        const values={id,decision:action,verified:!!$('input[type=checkbox]',node)?.checked,
            photos_verified:!!$('[data-review-photos]',node)?.checked,note:$('input[type=text]',node)?.value.trim()}
        buttons.forEach(b=>b.disabled=true)
        const before=btn.innerHTML
        btn.textContent=action==='assess'?'正在辅审…':'处理中…'
        try{
            const result=await api('community/'+(['assess','withdraw'].includes(action)?action:'review'),values)
            if(action==='approved')await refresh()
            rows=await load()
            if(hash!==location.hash)return
            if(action==='assess'){
                node.outerHTML=card(rows.find(r=>r.id===id),admin)
            }else{
                render()
                toast(labels[result.status]||'已撤回')
            }
        }catch(err){
            $('.error',node).textContent=err.message
            buttons.forEach(b=>b.disabled=false)
            btn.innerHTML=before
        }
    }
}
