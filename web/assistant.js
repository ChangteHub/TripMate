import { $,app,api,escape as h,icon,addDays,duration,options,place,draftKey } from './ui.js?v=c3967e1b26ef'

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
        <div class="chat-city">${icon('pin')} <span title="${h(place(t.destination_id).label)}">${h(t.title||place(t.destination_id).label)}</span>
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
        <small>${t.id?'对话随本计划保存':'对话保留在草稿，保存方案后同步'} · 咨询和重排会向 Agnes 发送行程和相关对话。</small>
    </form>`
    app.append(panel)
    const messages=$('.messages',panel), input=$('textarea',panel), form=$('form',panel)
    const selector=$('select',panel), submit=$('.primary',form)
    const history=t.id?[]:(t.chat??=[])
    const path=()=>'trips/'+t.id+'/chat'
    const localCard='tripmate-action:'+draftKey()+':'+(t.id||'new')
    const saveButton=$('#save')
    const scroll=()=>messages.scrollTop=messages.scrollHeight
    if(window.ResizeObserver){
        const observer=new ResizeObserver(()=>{if(panel.open)scroll()})
        observer.observe(messages)
    }
    const line=(text,kind='')=>{
        const node=document.createElement('p')
        node.className='bubble '+kind
        node.textContent=text
        return node
    }
    const bubble=(text,kind='')=>{
        const node=line(text,kind)
        messages.append(node)
        scroll()
        return node
    }
    let writes=Promise.resolve()
    function remember(turn){
        if(!t.id){
            if(panel.isConnected&&location.hash==='#draft'){
                try{sessionStorage.setItem(draftKey(),JSON.stringify(t))}
                catch{bubble('浏览器存储空间不足，请先保存这份方案。','error')}
            }
        }else if(turn?.id){
            const body={turn_id:turn.id,status:turn.status}
            writes=writes.then(()=>api(path(),body)).catch(()=>bubble('这次操作状态未能同步，请以行程面板为准。','error'))
        }
    }
    function cacheAction(data){
        try{
            if(data)sessionStorage.setItem(localCard,JSON.stringify(data))
            else sessionStorage.removeItem(localCard)
        }catch{}
    }
    let ready=false,loading=false
    const older=document.createElement('button')
    older.className='chat-older link'
    older.textContent='查看更早的对话'
    older.hidden=true
    messages.prepend(older)
    const savedLine=turn=>line([turn.answer,turn.detail?'第 '+turn.day+' 天 · 当时的建议\n'+turn.detail:'',turn.status].filter(Boolean).join('\n'))
    async function load(earlier=false){
        if(loading)return
        loading=true
        older.disabled=true
        if(!earlier){
            submit.disabled=true
            showDay(view.day)
            older.hidden=false
            older.textContent='正在读取本计划的对话…'
        }
        try{
            const page=t.id?await api(path()+(earlier?'?before='+history[0].id:'')):{turns:history,more:false}
            if(!panel.isConnected)return
            const height=messages.scrollHeight
            older.hidden=!page.more
            older.textContent='查看更早的对话'
            if(t.id)history.unshift(...page.turns)
            const prompts=$('.prompts',messages)
            const greeting=prompts.previousElementSibling
            if(history.length)prompts.hidden=greeting.hidden=true
            const block=document.createDocumentFragment()
            let cached
            if(!earlier){
                try{cached=JSON.parse(sessionStorage.getItem(localCard))}catch{}
            }
            for(const turn of page.turns){
                block.append(line(turn.question,'mine'))
                const key=turn.id??history.indexOf(turn)
                if(cached && cached.key===key && cached.question===turn.question && cached.version===stamp() &&
                   cached.status===turn.status && cached.result.day<=duration(t)){
                    block.append(line(turn.answer))
                    messages.append(block)
                    proposal(cached.result,cached.version,turn,cached)
                }else block.append(savedLine(turn))
            }
            if(earlier){
                older.after(block)
                messages.scrollTop+=messages.scrollHeight-height
            }else{
                messages.append(block)
                ready=true
                scroll()
            }
        }catch{
            older.hidden=false
            older.textContent='对话加载失败，点击重试'
        }finally{
            older.disabled=false
            if(!earlier){submit.disabled=!ready;showDay(+selector.value)}
            loading=false
        }
    }
    older.onclick=()=>load(ready)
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
    function proposal(result,version,turn,replay=null){
        const {day,items}=result
        if(stamp()!==version){turn.status='行程已变更，未应用这次调整';bubble(turn.status);return}
        const previous=replay?.previous??t.itinerary_items.filter(x=>x.day_number===day)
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
        function cache(applied){
            cacheAction({key:turn.id??history.indexOf(turn),question:turn.question,status:turn.status,
                version:stamp(),previous,applied,result:{day,items}})
        }
        function finish(text){
            actions.textContent=turn.status=text
            if(pending?.finish===finish)pending=null
            cacheAction(null)
            remember(turn)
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
            offerUndo()
        }
        function offerUndo(){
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
            if(!replay?.applied){cache(true);remember(turn)}
            scroll()
        }
        if(replay?.applied){offerUndo();return}
        pending={finish,apply}
        $('.secondary',card).onclick=()=>finish('已保留原安排，未应用建议')
        $('.primary',card).onclick=apply
        if(!replay){
            cache(false)
            if(result.apply===true&&result.tool==='clear_day'&&clear)apply()
        }
        scroll()
    }
    const openKey='tripmate-open:'+draftKey()
    const identity=()=>location.hash+'|'+(t.id||'new')
    panel.onclose=()=>sessionStorage.removeItem(openKey)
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
        saveButton.disabled=submit.disabled=selector.disabled=true
        showDay(day)
        const waiting=bubble('正在查看第 '+day+' 天的行程…','pending')
        try{
            await writes
            const memory=t.id?{trip_id:t.id,revision:t.revision}:
                {draft_turns:history.slice(-128).map(x=>({...x,question:[...x.question].slice(0,160).join(''),
                    answer:[...x.answer].slice(0,140).join(''),detail:[...x.detail].slice(0,80).join('')}))}
            const answer=await api('assistant',{trip,day,message,...memory})
            if(!panel.isConnected)return
            waiting.remove()
            bubble(answer.reply)
            const turn=answer.turn
            history.push(turn)
            if(Array.isArray(answer.items))proposal(answer,version,turn)
            else if(answer.tool==='read_day')showDay(answer.day)
            remember()
        }catch(error){
            waiting.textContent=error.message+'。行程未更改。'
            waiting.className='bubble error'
            if(!input.value)input.value=message
        }finally{
            saveButton.disabled=submit.disabled=selector.disabled=false
            if(panel.open)sessionStorage.setItem(openKey,identity())
            showDay(+selector.value)
            scroll()
        }
    }
    const controller={
        open(){
            if(saveButton.disabled&&!submit.disabled)return
            if(!submit.disabled)showDay(view.day)
            $('.chat-city span',panel).textContent=t.title||place(t.destination_id).label
            panel.showModal()
            sessionStorage.setItem(openKey,identity())
            if(!ready)load()
            scroll()
        },
        async saved(){
            if(undo)undo.finish('已保存方案')
            cacheAction(null)
            await writes
        }
    }
    if(sessionStorage.getItem(openKey)===identity()){
        queueMicrotask(()=>{if(panel.isConnected)controller.open()})
    }
    return controller
}
