import { $,app,api,escape as h,icon,addDays,duration,options,place,draftKey } from './ui.js?v=2730dca49361'

// Only send the fields needed to plan a day. No saved record IDs or expense details.
function context(t) {
    const fields=['departure','destination_id','start_date','end_date','people_count','budget',
        'special_requirements','travel_pace','preferences','transport_preference']
    const trip=Object.fromEntries(fields.map(key=>[key,t[key]]))
    trip.itinerary_items=t.itinerary_items.map(({day_number,start_time,end_time,name,attraction_id})=>
        ({day_number,start_time,end_time,name,attraction_id}))
    return trip
}

export function mountAssistant(t,view,replaceDay){
    const panel=document.createElement('dialog')
    panel.id='assistant'
    panel.setAttribute('aria-labelledby','assistant-title')
    const dates=Array.from({length:duration(t)},(_,i)=>[i+1,'第 '+(i+1)+' 天 · '+addDays(t.start_date,i).slice(5).replace('-',' 月 ')+' 日'])
    panel.innerHTML=`<div class="chat-cover">
        <div class="between"><span>${icon('star')} Agnes AI</span><button aria-label="关闭旅行助手">${icon('close')}</button></div>
        <h2 id="assistant-title">旅行助手</h2>
        <div class="chat-city">${icon('pin')} ${h(place(t.destination_id).label)}
        <select aria-label="当前行程日期">${options(dates,view.day)}</select></div>
    </div>
    <section role="log" aria-live="polite" class="messages">
        <p class="bubble">想怎么安排这一天？重排会先给你预览。明确说「清空第一天的行程」会直接修改草稿，可以撤销。</p>
        <div class="prompts">
        <button>这天晚点出发，少走一点</button>
        <button>如果下雨，帮我调整这天的安排</button>
        <button>这趟旅行要带些什么？</button></div>
    </section>
    <form class="composer">
        <section class="day-summary between"><span></span><button type="button">清空当天行程</button></section>
        <div><textarea aria-label="向旅行助手提问" rows="2" placeholder="告诉我你的想法…" maxlength="500" required></textarea>
        <button class="primary" aria-label="发送">${icon('plane')}</button></div>
        <small>咨询和重排会发送旅行需求、活动和近期对话给 Agnes。</small>
    </form>`
    app.append(panel)
    const messages=$('.messages',panel), input=$('textarea',panel), form=$('form',panel)
    const selector=$('select',panel), submit=$('.primary',form)
    const scope=trip=>[draftKey(),trip.id||0,trip.destination_id,trip.start_date,trip.end_date].join(':')
    const history=[]
    const scroll=()=>messages.scrollTop=messages.scrollHeight
    if(window.ResizeObserver){
        // Keep the latest actions in view when the keyboard changes the dialog height.
        const observer=new ResizeObserver(()=>{if(panel.open)scroll()})
        observer.observe(messages)
    }
    const bubble=(text,kind='')=>{
        const line=document.createElement('p')
        line.className='bubble '+kind
        line.textContent=text
        messages.append(line)
        scroll()
        return line
    }
    // Keep only the last conversation in this tab, separate from the saved itinerary.
    function remember(trip=t){
        try{
            sessionStorage.setItem('tripmate-chat',JSON.stringify({scope:scope(trip),turns:history.slice(-6)}))
        }catch{} // A full cache must never prevent saving a trip.
    }
    try{
        const cached=JSON.parse(sessionStorage.getItem('tripmate-chat'))
        if(cached?.scope===scope(t))for(const turn of cached.turns){
            history.push(turn)
            bubble(turn.question,'mine')
            bubble(turn.answer+(turn.status?'\n'+turn.status:''))
        }
    }catch{}
    const stamp=()=>JSON.stringify([context(t),t.itinerary_items])
    let pending=null,undo=null
    const summary=$('.day-summary',panel)
    function showDay(day){
        selector.value=String(day)
        const count=t.itinerary_items.filter(x=>x.day_number===day).length
        $('span',summary).textContent=count?`当天有 ${count} 项活动`:'当天为自由活动'
        $('button',summary).disabled=!count||submit.disabled
    }
    selector.onchange=()=>showDay(+selector.value)
    $('button',summary).onclick=()=>{
        const unsent=input.value
        input.value=`清空第 ${selector.value} 天的行程`
        form.requestSubmit()
        input.value=unsent
    }
    function proposal(result,version,turn){
        const {day,items}=result
        if(stamp()!==version){turn.status='行程已变更，未应用这次调整';bubble(turn.status);return}
        const previous=t.itinerary_items.filter(x=>x.day_number===day)
        const clear=items.length===0
        showDay(day)
        pending?.finish('已由新的建议替代')
        const card=document.createElement('article')
        card.className='proposal'
        card.innerHTML=`<b>第 ${day} 天 · ${clear?'清空行程':'调整预览'}</b>
            <p>原安排　${previous.map(x=>h(x.start_time)+' '+h(x.name)).join('、')||'自由活动'}</p>
            ${clear?'<div><strong>全天自由活动</strong></div>':''}
            ${items.map(x=>`<div><time>${h(x.start_time)} – ${h(x.end_time)}</time><strong>${h(x.name)}</strong>
            <p>${h(x.description)}</p></div>`).join('')}
            <footer><button class="secondary">保留原安排</button><button class="primary">${clear?'确认清空':'应用到第 '+day+' 天'}</button></footer>`
        messages.append(card)
        const actions=$('footer',card)
        turn.status='仅预览，未应用'
        function finish(text){
            actions.textContent=turn.status=text
            if(pending?.finish===finish)pending=null
            remember()
        }
        function update(next,restoring=false){
            try{
                if(!replaceDay(day,next,restoring))return false
                showDay(day)
                return true
            }catch{
                bubble('未能更新草稿，请检查浏览器存储空间后重试。','error')
                return false
            }
        }
        function apply(){
            if(stamp()!==version){finish('行程已变更，请重新提问');return}
            if(!update(items))return
            pending=null
            undo?.finish('已应用到草稿，后续有新修改')
            const applied=stamp()
            const title=clear?'已清空':'已更新'
            $('b',card).textContent=`第 ${day} 天 · ${title}${clear?' '+previous.length+' 项活动':''}`
            turn.status=`第 ${day} 天${title}，已应用到草稿`
            actions.innerHTML=`<span>草稿已更新，尚未保存</span><button class="link" data-undo>撤销</button>
                <button class="secondary" data-view>查看行程</button><button class="primary" data-save>保存方案</button>`
            $('[data-view]',actions).onclick=()=>panel.close()
            $('[data-save]',actions).onclick=()=>{panel.close();$('#save').click()}
            function restore(){
                undo=null
                if(stamp()!==applied){finish('行程已变更，请手动调整');return}
                if(!update(previous,true)){undo={finish,restore};return}
                $('b',card).textContent=`第 ${day} 天 · 已撤销`
                finish('已恢复原安排')
            }
            $('[data-undo]',actions).onclick=restore
            undo={finish,restore}
            remember()
            scroll()
        }
        pending={finish,apply}
        $('.secondary',card).onclick=()=>finish('已保留原安排，未应用建议')
        $('.primary',card).onclick=apply
        if(result.apply===true&&result.tool==='clear_day'&&clear)apply()
        scroll()
    }
    panel.querySelector('.chat-cover button').onclick=()=>panel.close()
    panel.onclick=e=>{if(e.target===panel)panel.close()}
    input.onkeydown=e=>{
        if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){
            e.preventDefault()
            if(!submit.disabled)form.requestSubmit()
        }
    }
    $('.prompts',panel).onclick=e=>{
        if(!e.target.matches('button')||submit.disabled)return
        input.value=e.target.textContent
        form.requestSubmit()
    }
    form.onsubmit=async e=>{
        e.preventDefault()
        const message=input.value.trim()
        if(!message||submit.disabled)return
        const trip=context(t),version=stamp(),day=+selector.value
        input.value=''
        $('.prompts',panel).hidden=true
        bubble(message,'mine')
        const control=message.replace(/[。！!\s]/g,'')
        if(/^(放弃|放弃建议|放弃调整|取消建议|保留原安排|不改了)$/.test(control)){
            if(pending)pending.finish('已保留原安排，未应用建议')
            bubble('已保留原安排。要取消当天所有活动，请点击「清空当天行程」。')
            return
        }
        if(/^(撤销|撤销上一步|恢复原安排)$/.test(control)){
            if(undo)undo.restore()
            else bubble('没有可撤销的助手操作。')
            return
        }
        if(pending&&/^(确认|应用|应用建议|确认应用|就这样)$/.test(control)){
            pending.apply()
            return
        }
        submit.disabled=selector.disabled=true
        showDay(day)
        const waiting=bubble('正在查看第 '+day+' 天的行程…','pending')
        try{
            const answer=await api('assistant',{trip,day,message,history:history.slice(-3)})
            if(!panel.isConnected)return
            waiting.remove()
            bubble(answer.reply)
            const turn={question:message.slice(0,240),answer:answer.reply.slice(0,360)}
            history.push(turn)
            if(history.length>6)history.shift()
            if(Array.isArray(answer.items))proposal(answer,version,turn)
            else if(answer.tool==='read_day')showDay(answer.day)
            remember()
        }catch(error){
            waiting.textContent=error.message+'。行程未更改。'
            waiting.className='bubble error'
            if(!input.value)input.value=message
        }finally{
            submit.disabled=selector.disabled=false
            showDay(+selector.value)
            scroll()
        }
    }
    return {
        open(){
            if(!submit.disabled)showDay(view.day)
            panel.showModal()
            scroll()
        },
        saved(trip){
            if(undo)undo.finish('已保存方案')
            remember(trip)
        }
    }
}
