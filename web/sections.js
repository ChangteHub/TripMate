import { $,icon,modal,api,escape as h,photo,state,place,options,money,addDays,duration,today } from './ui.js?v=2730dca49361'

const costTypes=['交通','住宿','餐饮','门票','当地交通','其他']
const amountInput=(name,value='')=>`<input required name="${name}" type="number" step="0.01" min="0" max="100000000" value="${h(value)}">`
const editPair=(i,label)=>`<button aria-label="编辑${label}" data-edit="${i}">${icon('edit')}</button>
  <button aria-label="删除${label}" data-remove="${i}">${icon('trash')}</button>`
const plus=label=>`<button class="link" data-add>${icon('plus')} ${label}</button>`
const amountSum=items=>items.reduce((sum,x)=>sum+Math.round(x.estimated_amount*100),0)/100

function activity(t,view,render,index,selected) {
    const item=t.itinerary_items[index]||{}
    const count=duration(t)
    const places=state.attractions.filter(a=>a.destination_id===t.destination_id)
    const id=selected?.id||item.attraction_id
    const start=['09:00','14:00','18:00'].find(time=>!t.itinerary_items.some(a=>a.day_number===view.day&&a.start_time===time))
    const time=start||'20:00'
    modal(item.name?'编辑活动':'添加活动',`
        <div class="pairs"><label>日期<select name="day_number">${options(Array.from({length:count},(_,i)=>
            [i+1,'Day '+(i+1)+' · '+addDays(t.start_date,i)]),item.day_number||view.day)}</select></label>
        <label>参考景点<select name="attraction_id">${options([['','自定义活动'],...places.map(a=>[a.id,a.name])],id)}</select></label></div>
        <label>活动名称<input name="name" required maxlength="80" value="${h(selected?.name||item.name)}" ${id?'readonly':''}></label>
        <div class="pairs"><label>开始时间<input type="time" required name="start_time" value="${item.start_time||time}"></label>
        <label>结束时间<input type="time" required name="end_time" value="${item.end_time||(+time.slice(0,2)+2)+':00'}"></label></div>
        <label>活动说明<textarea rows="3" name="description">${h(selected?.description||item.description)}</textarea></label>`,
        data=>{
            data.day_number=+data.day_number
            data.attraction_id=+data.attraction_id||null
            const p=place(data.attraction_id)
            if(!data.name.trim())throw Error('请输入活动名称')
            if(data.start_time>=data.end_time)throw Error('结束时间应晚于开始时间')
            const overlap=t.itinerary_items.find(a=>a!==item&&a.day_number===data.day_number&&
                data.start_time<a.end_time&&data.end_time>a.start_time)
            if(overlap)throw Error('与「'+overlap.name+'」时间重叠，请调整时间')
            data.transport_info=p?.transport_info
            data.notes=p?.tips
            data.source='user'
            t.itinerary_items[index??t.itinerary_items.length]=data
            view.day=data.day_number
            render(true)
        })
    const form=$('#modalForm')
    form.elements.attraction_id.onchange=e=>{
        const p=place(e.target.value)
        form.elements.name.value=p?.name||''
        form.elements.name.readOnly=!!p
        form.elements.description.value=p?.description||''
    }
}

function packing(t,render,index) {
    const item=t.packing_items[index]||{}
    const types=[...new Set(['证件','衣物','电子设备','洗漱用品','个人用品','其他',...t.packing_items.map(i=>i.category)])]
    modal(item.name?'编辑行李':'添加行李',`<label>物品名称<input name="name" required maxlength="50" value="${h(item.name)}"></label>
        <div class="pairs"><label>分类<select name="category">${options(types.map(x=>[x,x]),item.category||'其他')}</select></label>
        <label>数量<input name="quantity" type="number" min="1" max="999" required value="${item.quantity||1}"></label></div>
        <label>备注<input name="note" value="${h(item.note)}"></label>
        <label><input name="required" type="checkbox" ${item.is_required===0?'':'checked'}> 必需物品</label>`,
        data=>{
            const name=data.name.trim()
            if(!name||t.packing_items.some(x=>x!==item&&x.name===name&&x.category===data.category))throw Error('名称为空或同类物品重复')
            t.packing_items[index??t.packing_items.length]={name,category:data.category,quantity:+data.quantity,note:data.note,
                is_required:data.required?1:0,is_packed:item.is_packed||0,source:'user'}
            render(true)
        })
}

function expense(t,render,index) {
    const item=t.expenses[index]||{}
    const types=[...new Set([...costTypes,...t.budget_estimates.map(x=>x.category)])]
    modal(item.amount?'编辑支出':'记录支出',`<div class="pairs">
        <label>支出分类<select name="category">${options(types.map(x=>[x,x]),item.category)}</select></label>
        <label>金额（元）${amountInput('amount',item.amount)}</label></div>
        <label>消费日期<input name="expense_date" type="date" required value="${h(item.expense_date||today())}"></label>
        <label>说明<input name="description" maxlength="100" value="${h(item.description)}"></label>`,data=>{
            if(+data.amount<=0)throw Error('金额需大于 0')
            t.expenses[index??t.expenses.length]={...data,amount:+data.amount}
            render(true)
        })
}

function estimate(t,render) {
    const types=[...new Set([...costTypes,...t.budget_estimates.map(x=>x.category)])]
    modal('调整预计预算',`<label>总预算（元）${amountInput('budget',t.budget??0)}</label>
      <div class="pairs">${types.map((type,i)=>`<label>${h(type)}${amountInput('cost'+i,
        t.budget_estimates.find(x=>x.category===type)?.estimated_amount||0)}</label>`).join('')}</div>`,data=>{
        t.budget=+data.budget
        t.budget_estimates=types.map((category,i)=>({category,estimated_amount:+data['cost'+i],source:'user_adjusted'}))
        $('#total').textContent=money(t.budget)
        render(true)
    })
}

function schedule(t,day) {
    const count=duration(t)
    const days=Array.from({length:count},(_,i)=>`<button class="${i+1===day?'active':''}" aria-pressed="${i+1===day}" data-day="${i+1}">Day ${i+1}
       <small>${addDays(t.start_date,i).slice(5).replace('-','.')}</small></button>`)
    const items=t.itinerary_items.filter(a=>a.day_number===day).sort((a,b)=>a.start_time.localeCompare(b.start_time))
    return `<div class="day-heading between">
        <label class="day-picker">${icon('calendar')}<select aria-label="跳转到旅行日期" data-jumpday>${options(Array.from({length:count},(_,i)=>
            [i+1,`第 ${i+1} 天 · ${addDays(t.start_date,i)}`]),day)}</select></label>
        ${plus('添加活动')}</div>
      <div class="day-strip">
        <button data-shift="-1" aria-label="向前翻日期">${icon('left')}</button>
        <div class="days">${days.join('')}</div>
        <button data-shift="1" aria-label="向后翻日期">${icon('right')}</button>
      </div>
      <div class="timeline">${items.map(item=>{
        const p=place(item.attraction_id)
        return `<article class="activity"><time>${h(item.start_time)}<small>${h(item.end_time)}</small></time>
          <div class="activity-card">
            <img src="${photo(p?.art||'sail',true)}" alt="">
            <div><h3>${h(item.name)}</h3>
            <p>${h(p?.recommended_duration?'建议游玩 '+p.recommended_duration:item.description)}</p></div>
            ${editPair(t.itinerary_items.indexOf(item),'活动')}
          </div></article>`
      }).join('')||'<p class="panel">这一天留给自由探索，点击「添加活动」安排行程。</p>'}</div>`
}
function checklist(t) {
    const categories=new Set(t.packing_items.map(x=>x.category))
    return `<div class="between"><h2>行李清单</h2>${plus('添加行李')}</div>
        ${[...categories].map(cat=>`<div class="panel group"><h3>${h(cat)}</h3>
          ${t.packing_items.map((x,i)=>x.category!==cat?'':`<div class="row">
            <label><input type="checkbox" data-pack="${i}" ${x.is_packed?'checked':''}>
            ${h(x.name)} × ${x.quantity} <small>${x.is_required?'必需':''} ${h(x.note)}</small></label>${editPair(i,'物品')}</div>`).join('')}</div>`).join('')}`
}
function budget(t,spent) {
    const categories=[...new Set([...t.budget_estimates,...t.expenses].map(x=>x.category))]
    return `<div class="between"><h2>旅行预算</h2><button class="link" data-estimate>${icon('edit')} 调整预算</button></div>
      <div class="panel group"><p>预计 ${money(amountSum(t.budget_estimates))}　已支出 ${money(spent)}　
        ${t.budget==null?'未设总预算':'剩余 '+money(t.budget-spent)}</p>
        <div class="cost row"><b>分类</b><b>估算分配</b><b>实际支出</b></div>
        ${categories.map(c=>`<div class="cost row"><span>${h(c)}</span>
           <span>${money(t.budget_estimates.find(x=>x.category===c)?.estimated_amount||0)}</span>
           <span>${money(t.expenses.filter(x=>x.category===c).reduce((sum,x)=>sum+Math.round(x.amount*100),0)/100)}</span></div>`).join('')}
        <small>${t.advice.mode==='ai'?'AI 估算':'预算分配参考'}，实际价格以消费记录为准。</small>
      </div><div class="between"><h3>消费记录</h3>${plus('记录支出')}</div>
      ${t.expenses.map((x,i)=>`<div class="row"><span>${h(x.expense_date)}　${h(x.category)}　${h(x.description)}</span>
      <b>${money(x.amount)}</b>${editPair(i,'支出')}</div>`).join('')}`
}
async function forecast(t,node) {
    try {
        const {departure,destination_id,people_count,start_date,end_date,budget,preferences,
            transport_preference,travel_pace,special_requirements}=t
        const result=await api('weather',{departure,destination_id,people_count,start_date,end_date,
            budget,preferences,transport_preference,travel_pace,special_requirements})
        if(!node.isConnected)return
        if(!result.forecast.length){
            node.textContent=result.unavailable?'预报服务暂不可用，可查看季节参考。':'暂无所选日期的天气预报，可查看季节参考。'
            return
        }
        node.innerHTML=`<h3>${h(result.city)}天气预报</h3>
            ${result.forecast.map(d=>`<p>${h(d.date)}　${d.low} – ${d.high}°C　降水概率 ${d.rain}%</p>`).join('')}
            <small>数据来自 <a class="link" href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo ↗</a>
            ${h(result.updated)} 更新（北京时间）</small>`
    } catch {node.textContent='天气查询失败，可查看季节参考。'}
}

let dateObserver
export function planContent(t,tab,view,render,spent) {
    const nearby=state.attractions.filter(x=>x.destination_id===t.destination_id)
    const foods=state.local_foods.filter(x=>x.destination_id===t.destination_id)
    const tips=state.travel_tips.filter(x=>x.destination_id===t.destination_id)
    const box=(title,content)=>`<div class="panel group"><h3>${h(title)}</h3><p>${h(content)}</p></div>`
    const sections=[
        ()=>schedule(t,view.day),
        ()=>nearby.map(a=>`<div class="panel group"><h3>${h(a.name)}</h3><p>${h(a.description)}</p>
            <p class="muted">${h(a.recommended_duration)} · ${h(a.best_seasons)}</p>
            <div class="between"><a class="link" href="#place/${a.id}">景点详情</a><button class="primary" data-add-place="${a.id}">＋ 加入行程</button></div></div>`).join(''),
        ()=>`<div class="panel" id="forecast">正在查询天气…</div>`+box('交通建议',t.advice.transport)+
            box('住宿建议',t.advice.hotel)+nearby.filter(a=>a.transport_info).map(a=>box(a.name,a.transport_info)).join(''),
        ()=>checklist(t),
        ()=>budget(t,spent),
        ()=>box(`${t.advice.mode==='ai'?'AI 规划':'本地规划'} · ${t.departure}出发 · ${t.travel_pace}节奏`,t.advice.summary)+
            box('出行提醒',t.advice.tips)+box('备用方案',t.advice.alternative)+
            tips.map(x=>box(x.category,x.content)).join('')+
            '<h2>当地美食</h2>'+foods.map(x=>box(x.name,x.description)).join('')
    ]
    return {html:sections[tab](),bind(node){
        if(tab===2)forecast(t,$('#forecast',node))
        dateObserver?.disconnect()
        const active=$('.days .active',node)
        if(active){
            const strip=active.parentElement
            const arrows=node.querySelectorAll('[data-shift]')
            const update=()=>{
                const end=strip.scrollWidth-strip.clientWidth
                arrows[0].disabled=strip.scrollLeft<1
                arrows[1].disabled=strip.scrollLeft>=end-1
            }
            strip.onscroll=update
            const align=()=>{
                const style=getComputedStyle(strip)
                const gap=parseFloat(style.columnGap)
                const count=Math.max(1,Math.floor((strip.clientWidth+gap)/(parseFloat(style.fontSize)*4.45+gap)))
                strip.style.setProperty('--tile',Math.floor((strip.clientWidth-(count-1)*gap)/count)+'px')
                const step=active.offsetWidth+gap
                strip.dataset.step=String(step*count)
                strip.scrollLeft=Math.max(0,active.offsetLeft-Math.floor(count/2)*step)
                update()
            }
            align()
            if(window.ResizeObserver){
                dateObserver=new ResizeObserver(align)
                dateObserver.observe(strip)
            }
        }
        node.onchange=e=>{
            if(e.target.matches('[data-jumpday]')){view.day=Number(e.target.value);render();return}
            if(e.target.matches('[data-pack]')){
                t.packing_items[e.target.dataset.pack].is_packed=Number(e.target.checked)
                render(true)
            }
        }
        node.onclick=e=>{
            const btn=e.target.closest('button')
            if(!btn)return
            const d=btn.dataset
            if(d.shift){
                const strip=$('.days',node)
                strip.scrollBy({left:Number(d.shift)*Number(strip.dataset.step),behavior:'smooth'})
                return
            }
            if(d.day){view.day=+d.day;render();return}
            if(d.addPlace){activity(t,view,render,undefined,place(d.addPlace));return}
            if('estimate' in d){estimate(t,render);return}
            if('remove' in d){
                const list=tab===0?t.itinerary_items:tab===3?t.packing_items:t.expenses
                if(confirm('从当前方案移除这条记录？')){
                    list.splice(+d.remove,1)
                    render(true)
                }
                return
            }
            const index='edit' in d?+d.edit:undefined
            if(tab===0)activity(t,view,render,index)
            if(tab===3)packing(t,render,index)
            if(tab===4)expense(t,render,index)
        }
    }}
}
