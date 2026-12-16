import { $,app,state,api,toast,escape as h,icon,flight,place,photo,banner,options,empty,tabs,modal,today,addDays,duration,money,draftKey } from './ui.js?v=2730dca49361'
import { planContent } from './sections.js?v=172b37dae1c7'
import { mountAssistant } from './assistant.js?v=51241f5a077f'
import { printable } from './print.js?v=c36d1438cbb2'

export const preview = () => JSON.parse(sessionStorage.getItem(draftKey())||'null')
const saveDraft = trip => sessionStorage.setItem(draftKey(),JSON.stringify(trip))
const statuses=['准备中','进行中','已完成']
const dateRange=t=>t.start_date.replaceAll('-','.')+' – '+t.end_date.replaceAll('-','.')
const prefs=[['美食','food'],['自然','mountain'],['人文','leaf'],['摄影','camera'],['亲子','person'],['休闲','sun']]

function editPreferences(extra) {
    const travel=['公共交通','高铁','自驾','飞机']
    modal('更多偏好',`<label>交通偏好<select name="transport_preference">
        ${options(travel.map(name=>[name,name]),extra.transport_preference)}</select></label>
        <label>特殊要求<textarea name="special_requirements" placeholder="例如少走路、饮食偏好" maxlength="240" rows="3">${h(extra.special_requirements)}</textarea></label>`,
        changes=>Object.assign(extra,changes))
}

export function newTrip(selected,old) {
    const t=old||{}
    const destId=selected?.dest.id||t.destination_id||place(2301)?.id||state.destinations[0]?.id
    const focus=selected?.destination_id?selected.id:t.focus
    const start=t.start_date||addDays(today(),1)
    const choices=state.destinations.map(d=>[d.id,place(d.id).label])
    const mode=t.advice?.mode==='ai'&&state.ai?'ai':'local'
    const field=(label,symbol,input)=>`<label class="entry">${icon(symbol)}<span>${label}${input}</span></label>`
    const extra={transport_preference:t.transport_preference||'公共交通',special_requirements:t.special_requirements||''}
    const title=old?'编辑需求':'新建旅行'
    app.innerHTML=banner('planning',`<div class="plan-title">
        <em>Plan your trip</em>
        ${flight}<h1>${title}</h1></div>
      <form id="create" class="panel">
        <div class="between"><h2>旅行信息</h2>
          <div class="mode">
            ${state.ai?`<select aria-label="规划方式" name="mode">${options([['ai','Agnes AI 规划'],['local','本地规划']],old?mode:'ai')}</select>`:'<span>本地规划</span>'}
            <button type="button" id="more" class="link">${icon('sort')} 更多偏好</button>
          </div>
        </div>
        <div class="pairs">
          <div class="route-fields">
            ${field('出发地','pin',`<input name="departure" list="cities" placeholder="出发城市" maxlength="50" required value="${h(t.departure)}">`)}
            <datalist id="cities">${options(choices.map(([,name])=>[name,name]))}</datalist>
            <button id="swap" type="button" aria-label="交换出发地和目的地">${icon('swap')}</button>
            ${field('目的地','pin',`<select name="destination_id" required>${options([...choices,['__add','＋ 添加旅游城市']],destId)}</select>`)}
          </div>
          ${field('出发日期','calendar',`<input type="date" name="start_date" required value="${start}">`)}
          ${field('返程日期','calendar',`<input type="date" name="end_date" min="${start}" required value="${t.end_date||addDays(start,2)}">`)}
          <div class="entry">${icon('person')}<span>出行人数<span class="step">
            <button type="button" aria-label="减少人数" data-step="-1">${icon('minus')}</button>
            <input aria-label="出行人数" type="number" name="people_count" min="1" max="100" value="${t.people_count||1}" required>
            <button type="button" aria-label="增加人数" data-step="1">${icon('plus')}</button>
          </span></span></div>
          ${field('总预算（元）','wallet',`<input type="number" name="budget" min="0" max="100000000" step="0.01" placeholder="选填" value="${h(t.budget)}">`)}
        </div>
        <h3>旅行偏好 <em>Travel Preference</em></h3>
        <div class="chips">${prefs.map(([name,symbol])=>`<label><input type="checkbox" name="pref" value="${name}" ${t.preferences?.includes(name)?'checked':''}><span>${icon(symbol)} ${name}${icon('check')}</span></label>`).join('')}</div>
        <h3>旅行节奏 <em>Travel Pace</em></h3>
        <div class="pace">${['轻松','适中','紧凑'].map((name,i)=>`<label><input type="radio" name="travel_pace" value="${name}" ${name===(t.travel_pace||'适中')?'checked':''}><span>${icon(['leaf','sort','star'][i])} ${name}</span></label>`).join('')}</div>
        <span id="focus"></span>
        ${state.ai?'<small id="notice">AI 规划会将旅行需求发送至 Agnes，请勿填写个人敏感信息。</small>':''}
        <div class="error" role="alert"></div>
        <div class="actions">${old?'<button value="keep" class="secondary">保留行程</button>':''}
          <button class="primary wide" value="generate">${icon('star')} ${old?'重新生成方案':'生成旅行方案'}</button>
        </div>
      </form>`,'builder')
    const form=$('#create')
    const fields=form.elements
    if(fields.mode){
        fields.mode.onchange=()=>$('#notice').hidden=fields.mode.value!=='ai'
        fields.mode.onchange()
    }
    const markFocus=()=>{
        $('#focus').textContent=focus&&+fields.destination_id.value===destId&&place(focus)?'优先安排 '+place(focus).label:''
    }
    markFocus()
    $('#more').onclick=()=>editPreferences(extra)
    $('#swap').onclick=()=>{
        const from=fields.departure.value.trim()
        if(!from){fields.departure.focus();return}
        const target=state.destinations.find(d=>[d.city_name,d.name,place(d.id).label].includes(from))
        if(!target){toast('当前出发城市尚未收录为目的地');return}
        fields.departure.value=place(fields.destination_id.value).label
        fields.destination_id.value=target.id
        markFocus()
    }
    fields.destination_id.onchange=()=>{
        if(fields.destination_id.value==='__add'){
            fields.destination_id.value=destId
            location.hash='submit'
        }else markFocus()
    }
    fields.start_date.onchange=()=>{
        const start=fields.start_date.value
        fields.end_date.min=start
        if(start && fields.end_date.value<start)fields.end_date.value=addDays(start,2)
    }
    form.onclick=e=>{
        const step=e.target.closest('[data-step]')
        if(step) fields.people_count.value=Math.max(1,Math.min(100,+fields.people_count.value + Number(step.dataset.step)))
    }
    form.onsubmit=async e=>{
        e.preventDefault()
        const data=new FormData(form)
        const request={...extra,...Object.fromEntries(data)}
        request.departure=request.departure.trim()
        request.destination_id=+request.destination_id
        request.people_count=+request.people_count
        request.budget=request.budget===''?null:+request.budget
        request.preferences=data.getAll('pref').join(',')
        delete request.pref
        request.mode=request.mode||'local'
        if(focus&&request.destination_id===destId)request.focus=focus
        const days=duration(request)
        const error=$('.error',form)
        if(!request.departure||days<1||days>60) {
            error.textContent='请填写出发地，行程长度应为 1 至 60 天'
            return
        }
        const keep=e.submitter.value==='keep'
        const changedDest=destId!==request.destination_id
        if(keep&&(changedDest||t.itinerary_items.some(x=>x.day_number>days))){
            error.textContent='目的地已变更或有活动超出新日期范围，请调整日期或重新生成方案'
            return
        }
        if(old&&!keep&&!confirm('重新规划将替换当前行程、清单与预算分配。实际支出会保留，确认继续？'))return
        if(!old&&preview()&&!confirm('生成新方案后会替换当前页面中未保存的草稿，继续吗？'))return
        const button=e.submitter
        const original=button.innerHTML
        const lock=value=>form.querySelectorAll('button,input,select').forEach(item=>item.disabled=value)
        lock(true)
        error.textContent=''
        button.textContent='正在规划…'
        try {
            const generated=keep?{}:await api('plan',request)
            if(!form.isConnected)return
            const name=place(request.destination_id).label
            const retained=keep?t:{id:t.id,revision:t.revision,chat:t.chat}
            const title=keep?t.title:name+(days<=10?'一二三四五六七八九十'[days-1]:days)+'日漫游'
            const next={...retained,...request,...generated,title,expenses:t.expenses||[],status:t.status||'准备中'}
            saveDraft(next)
            if(!keep){
                sessionStorage.removeItem('tripmate-action:'+draftKey()+':'+(t.id||'new'))
                sessionStorage.removeItem('tripmate-open:'+draftKey())
            }
            location.hash='draft'
        } catch(err){error.textContent=err.message}
        finally{lock(false);button.innerHTML=original}
    }
}

function progress(packed,count) {
    return `<div class="progress"><span>${icon('bag')} 行李准备　${packed} / ${count}</span>
        <progress value="${packed}" max="${count||1}"></progress></div>`
}

export async function myTrips() {
    const trips=await api('trips')
    if(location.hash!=='#trips')return
    const unsaved=preview()
    app.innerHTML=banner('sail','<div><h1>我的旅行</h1><em>My journeys</em></div>','journeys')+
      `<section class="wrap">
        <div class="filters trip-filters">${tabs(['全部旅行',...statuses],0)}
          <label class="select">${icon('search')}<input type="search" id="filter" placeholder="搜索旅行"></label>
          <label class="select">${icon('sort')}<select id="sort" aria-label="排序"><option>按最近更新</option><option>按出发时间</option></select></label></div>
        ${unsaved?`<div class="draft between"><a class="link" href="#draft">继续编辑草稿 · ${h(unsaved.title)} ${icon('arrow')}</a>
            <button id="discard">放弃草稿</button></div>`:''}
        <div id="list"></div>
      </section>`
    let status=0
    function render() {
        const q=$('#filter').value.trim().toLowerCase()
        const shown=trips.filter(t=>(!status||t.status===statuses[status-1])&&
            (t.title+t.destination_name).toLowerCase().includes(q))
        if($('#sort').selectedIndex)shown.sort((a,b)=>a.start_date.localeCompare(b.start_date))
        const memories=shown.filter(t=>t.status==='已完成')
        const current=shown.filter(t=>t.status!=='已完成')
        $('#list').innerHTML=!shown.length?empty(trips.length?'没有找到匹配的旅行':'准备好下一次出发了吗？','#new','新建旅行'):
          current.map(t=>`<article class="journey">
            <a href="#plan/${t.id}"><img src="${photo(t.destination_id===2301?'city':place(t.destination_id)?.art||'train')}" alt="${h(t.title)}"></a>
            <div class="journey-info">
            <div class="between"><span class="link">●　${h(t.status)}</span><button aria-label="删除旅行" data-delete="${t.id}">${icon('trash')}</button></div>
            <h2>${h(t.title)}</h2>
            <p>${icon('calendar')} ${dateRange(t)}　 ${icon('person')} ${t.people_count} 人</p>
            <div class="between">${progress(t.packed,t.item_count)}
                <a class="primary" href="#plan/${t.id}">查看方案 ${icon('arrow')}</a></div>
            </div></article>`).join('')+(memories.length?`<h2>旅行足迹 <em>Memories</em></h2>
              <div class="memories">${memories.map(t=>`<article class="postcard">
                <a href="#plan/${t.id}"><img class="cover" alt="" src="${photo(place(t.destination_id)?.art||'train')}">
                <div class="caption"><h3>${h(t.title)}</h3></div></a>
                <button class="love" aria-label="删除旅行" data-delete="${t.id}">${icon('trash')}</button></article>`).join('')}</div>`:'')
    }
    if(unsaved)$('#discard').onclick=()=>{
        if(confirm('放弃这份未保存的修改？')){
            sessionStorage.removeItem(draftKey())
            $('.draft').remove()
        }
    }
    $('.tabs').onclick=e=>{
        if(!e.target.matches('button'))return
        status=+e.target.dataset.tab
        $('.tabs .active').classList.remove('active')
        e.target.classList.add('active')
        render()
    }
    $('#sort').onchange=render
    $('#filter').oninput=render
    $('#list').onclick=async e=>{
        const btn=e.target.closest('[data-delete]')
        if(!btn)return
        const trip=trips.find(t=>t.id===+btn.dataset.delete)
        if(!confirm('永久删除「'+trip.title+'」及其行程、行李、消费和助手对话记录？'))return
        try{
            await api('trips/'+trip.id,{revision:trip.revision},'DELETE')
            if(preview()?.id===trip.id)sessionStorage.removeItem(draftKey())
            await myTrips()
            toast('旅行已删除')
        }catch(err){toast(err.message)}
    }
    render()
}

export function showPlan(t) {
    if(!t){app.innerHTML=empty('暂时没有草稿','#new','新建旅行');return}
    const dest=place(t.destination_id)
    if(!dest){app.innerHTML=empty('目的地已变更，请重新选择','#trips','我的旅行');return}
    const art=({2301:'city',2302:'lake'})[dest.id]||dest.art
    const label=({2301:'Chengdu',2302:'Jiuzhaigou'})[dest.id]||'My trip'
    const labels=['每日行程','景点推荐','天气交通','行李清单','旅行预算','实用贴士']
    const symbols=['calendar','pin','sun','bag','wallet','info']
    const nav=labels.map((item,i)=>icon(symbols[i])+' '+item)
    let tab=0
    const view={day:1}
    app.innerHTML=banner(art,`<div>
        <h1><button id="title" title="修改名称与状态">${h(t.title)}</button> <em>${label}</em></h1>
        <div class="metadata"><span>${icon('calendar')} ${dateRange(t)}</span><span>${icon('person')} ${t.people_count} 人</span>
            <span>${icon('wallet')} <span id="total">${t.budget==null?'未设预算':money(t.budget)}</span></span></div></div>
        <div class="actions"><button id="print" title="打印或另存为 PDF">导出 PDF</button>
          <button class="secondary" id="edit">${icon('edit')} 编辑需求</button>
          <button class="create" id="save">保存方案</button></div>`,'plan')+
        `<section class="wrap">${tabs(nav,0,'section')}<div id="plan-body"></div></section>`
    const root=$('#plan-body')
    const output=document.createElement('article')
    output.id='printout'
    app.append(output)
    $('#print').onclick=()=>window.print()
    function draft() {
        const previous=preview()
        if(previous && location.hash!=='#draft'&&!confirm('当前浏览器已有一份未保存的草稿，是否用这次修改替换？')) {
            location.reload()
            return false
        }
        saveDraft(t)
        history.replaceState(null,'','#draft')
        return true
    }
    function render(changed=false) {
        if(changed&&!draft())return
        output.innerHTML=printable(t)
        const packed=t.packing_items.filter(x=>x.is_packed).length
        const spent=t.expenses.reduce((sum,x)=>sum+Math.round(x.amount*100),0)/100
        const controls=planContent(t,tab,view,render,spent)
        root.innerHTML=`<div class="columns"><section class="section">${controls.html}</section>
          <aside><div class="panel prep"><div class="between"><h3>${icon('bag')} 行前准备</h3>
            <button id="rename" aria-label="编辑名称与状态">${h(t.status)} ${icon('edit')}</button></div>
            <button data-jump="3">${progress(packed,t.packing_items.length)}</button>
            <button data-jump="4">${icon('wallet')} 已支出 <b>${money(spent)} / ${t.budget==null?'未设预算':money(t.budget)}</b></button>
          </div><div class="season-wrap">
          ${state.ai?`<button id="ask" class="primary" aria-haspopup="dialog">${icon('star')} AI 旅行助手</button>`:''}
          <button class="season" data-jump="2" style="--pic:url('${photo(dest.id===2301?'places/230104':dest.art)}')">
          <h3>季节参考</h3><p>${h(dest.best_seasons)}</p></button>
          </div></aside></div>`
        controls.bind($('.section',root))
    }
    function rename() {
        modal('名称与状态',`<label>旅行名称<input name="title" required maxlength="60" value="${h(t.title)}"></label>
            <label>旅行状态<select name="status">${options(statuses.map(s=>[s,s]),t.status)}</select></label>`,data=>{
            if(!data.title.trim())throw Error('请填写旅行名称')
            Object.assign(t,data)
            $('#title').textContent=t.title
            render(true)
        })
    }
    $('#title').onclick=rename
    const assistant=state.ai && mountAssistant(t,view,(day,items,restoring)=>{
        const previous=t.itinerary_items
        const originals=previous.filter(x=>x.day_number===day)
        const revised=restoring?items:items.map(x=>{
            const index=originals.findIndex(old=>old.name===x.name && (old.attraction_id??null)===(x.attraction_id??null))
            return index<0?x:{...originals.splice(index,1)[0],...x}
        })
        t.itinerary_items=previous.filter(x=>x.day_number!==day).concat(revised)
            .sort((a,b)=>a.day_number-b.day_number||a.start_time.localeCompare(b.start_time))
        try{
            if(!draft()){t.itinerary_items=previous;return false}
        }catch(err){t.itinerary_items=previous;throw err}
        tab=0
        view.day=day
        $('.tabs .active').classList.remove('active')
        $('[data-section="0"]').classList.add('active')
        render()
        return true
    })
    app.onclick=e=>{
        if(e.target.closest('#ask'))assistant.open()
        const jump=e.target.closest('[data-jump],[data-section]')
        if(jump){
            tab=+(jump.dataset.jump??jump.dataset.section)
            $('.tabs .active').classList.remove('active')
            $(`[data-section="${tab}"]`).classList.add('active')
            render()
        }
        if(e.target.closest('#rename'))rename()
    }
    $('#edit').onclick=()=>{if(draft())location.hash='edit'}
    $('#save').onclick=async e=>{
        const btn=e.currentTarget
        btn.disabled=true
        const pending=JSON.stringify(t)
        try {
            const saved=await api('trips',t)
            if(root.isConnected) {
                if(JSON.stringify(t)!==pending) {
                    t.id=saved.id
                    t.revision=saved.revision
                    delete t.chat
                    saveDraft(t)
                    toast('保存期间有新修改，请再次保存')
                    return
                }
                if(assistant)await assistant.saved()
                if(!root.isConnected)return
                if(location.hash==='#draft')sessionStorage.removeItem(draftKey())
                if(location.hash==='#plan/'+saved.id)showPlan(saved)
                else location.hash='plan/'+saved.id
            }
            toast('方案已保存到我的旅行')
        } catch(err){toast(err.message)}
        finally{btn.disabled=false}
    }
    render()
}
