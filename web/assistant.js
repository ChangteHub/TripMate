import { $,app,api,escape as h,icon,addDays,duration,options,place } from './ui.js?v=faac0ef1fc75'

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
        <p class="bubble">想怎么调整这趟旅行？可以问我出行建议，也可以让我重排一天。你确认后才会改动草稿。</p>
        <div class="prompts">
        <button>这天晚点出发，少走一点</button>
        <button>如果下雨，帮我调整这天的安排</button>
        <button>这趟旅行要带些什么？</button></div>
    </section>
    <form class="composer">
        <div><textarea aria-label="向旅行助手提问" rows="2" placeholder="告诉我你的想法…" maxlength="500" required></textarea>
        <button class="primary" aria-label="发送">${icon('plane')}</button></div>
        <small>会将旅行需求、活动和对话发送给 Agnes。建议仅供参考。</small>
    </form>`
    app.append(panel)
    const messages=$('.messages',panel), input=$('textarea',panel), form=$('form',panel)
    const selector=$('select',panel), submit=$('button',form)
    const history=[]
    const scroll=()=>messages.scrollTop=messages.scrollHeight
    const bubble=(text,kind='')=>{
        const line=document.createElement('p')
        line.className='bubble '+kind
        line.textContent=text
        messages.append(line)
        scroll()
        return line
    }
    const stamp=()=>JSON.stringify(context(t))
    function preview(result,version){
        const {day,items}=result
        const previous=t.itinerary_items.filter(x=>x.day_number===day)
        const card=document.createElement('article')
        card.className='proposal'
        card.innerHTML=`<b>第 ${day} 天 · 调整预览</b>
            <p>原安排　${previous.map(x=>h(x.name)).join('、')||'自由活动'}</p>
            ${items.map(x=>`<div><time>${h(x.start_time)} – ${h(x.end_time)}</time><strong>${h(x.name)}</strong>
            <p>${h(x.description)}</p></div>`).join('')}
            <footer><button class="secondary">放弃</button><button class="primary">应用到第 ${day} 天</button></footer>`
        messages.append(card)
        const actions=$('footer',card)
        $('.secondary',card).onclick=()=>{actions.textContent='已放弃，原行程不变'}
        $('.primary',card).onclick=()=>{
            if(stamp()!==version){actions.textContent='行程已变更，请重新提问';return}
            if(!replaceDay(day,items))return
            const applied=stamp()
            selector.value=String(day)
            actions.innerHTML='<span>已应用到草稿，记得保存方案</span><button class="link">撤销</button>'
            $('button',actions).onclick=()=>{
                if(stamp()!==applied){actions.textContent='行程已变更，请手动调整';return}
                if(replaceDay(day,previous))actions.textContent='已恢复原行程'
            }
            scroll()
        }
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
        const trip=context(t),version=JSON.stringify(trip),day=+selector.value
        input.value=''
        submit.disabled=selector.disabled=true
        bubble(message,'mine')
        const waiting=bubble('正在查看第 '+day+' 天的行程…','pending')
        try{
            const answer=await api('assistant',{trip,day,message,history:history.slice(-3)})
            if(!panel.isConnected)return
            waiting.remove()
            bubble(answer.reply)
            history.push({question:message.slice(0,240),answer:answer.reply.slice(0,360)})
            if(answer.items){
                selector.value=String(answer.day)
                preview(answer,version)
            }
        }catch(error){
            waiting.textContent=error.message+'。行程未更改。'
            waiting.className='bubble error'
            if(!input.value)input.value=message
        }finally{
            submit.disabled=selector.disabled=false
            scroll()
        }
    }
    return ()=>{
        selector.value=String(view.day)
        panel.showModal()
        scroll()
    }
}
