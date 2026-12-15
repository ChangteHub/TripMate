import { escape as h, money, addDays, duration, place } from './ui.js?v=b9a3d789fe56'

// Render from the draft so printing includes inactive tabs and unsaved edits.
export function printable(t){
    const total=t.expenses.reduce((n,x)=>n+Math.round(x.amount*100),0)/100
    const dest=place(t.destination_id)
    const dayBlocks=Array.from({length:duration(t)},(_,i)=>{
        const items=t.itinerary_items.filter(x=>x.day_number===i+1).sort((a,b)=>a.start_time.localeCompare(b.start_time))
        return `<h3>第 ${i+1} 天　${addDays(t.start_date,i)}</h3>`+
            (items.map(x=>`<div class="stop"><b>${h(x.start_time)} – ${h(x.end_time)}　${h(x.name)}</b>
                <p>${h(x.description)} ${h(x.transport_info)} ${h(x.notes)}</p></div>`).join('')||'<p>自由安排</p>')
    }).join('')
    const table=(head,rows)=>`<table><thead><tr>${head.map(x=>`<th>${x}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(row=>`<tr>${row.map(x=>`<td>${h(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    return `<b>TripMate　/　${t.advice.mode==='ai'?'AI 规划':'本地规划'} · ${h(t.status)}</b>
        <h1>${h(t.title)}</h1>
        <p>${h(t.departure)} → ${h(dest.label)}　${h(t.start_date)} 至 ${h(t.end_date)}　${t.people_count} 人　${h(t.travel_pace)}</p>
        <p>${h(t.advice.summary)}</p>
        <h2>每日行程</h2>${dayBlocks}
        <h2>行李清单</h2>
        ${table(['准备情况','分类','物品','数量','备注'],t.packing_items.map(x=>[x.is_packed?'已备':'待备',x.category,x.name,x.quantity,x.note]))}
        <h2>旅行预算</h2><p>总预算 ${t.budget==null?'未设置':money(t.budget)}　实际支出 ${money(total)}</p>
        ${table(['分类','预估金额'],t.budget_estimates.map(x=>[x.category,money(x.estimated_amount)]))}
        <h3>消费记录</h3>
        ${t.expenses.length?table(['日期','分类','金额','说明'],t.expenses.map(x=>[x.expense_date,x.category,money(x.amount),x.description])):'<p>暂无记录</p>'}
        <h2>出行参考</h2>
        ${[['交通',t.advice.transport],['住宿',t.advice.hotel],['季节',dest.best_seasons],['提醒',t.advice.tips],['备用方案',t.advice.alternative]]
            .map(([k,v])=>`<p><b>${k}</b>　${h(v)}</p>`).join('')}
        <p>行程仅供参考。出发前请核对最新天气、景区开放与预约信息。</p>`
}
