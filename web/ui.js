export const $ = (s, root=document) => root.querySelector(s)
export const app = $('#app')
export const dialog = $('#dialog')
export const state = { places: [], favorites: [] }
export const draftKey = ()=>state.user?`draft:${state.user.id}`:'draft'
export const escape = value => String(value ?? '').replace(/[&<>"']/g,c=>({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[c])
export const money = n => '¥ '+Number(n).toLocaleString('zh-CN',{maximumFractionDigits:2})
export const place = id => state.places.find(p=>p.id===Number(id))
export const photo = (key,small=false) => {
    if(key.startsWith('community/'))return `/media/${key.slice(10)}/${small?'small':'full'}.webp`
    const path=small?'places/small/'+key.replace(/^places\//,''):key
    return `/assets/${path}.webp?v=hd2`
}
export const bannerPhoto=key=>!key.includes('/')&&matchMedia('(max-width: 900px)').matches?
    `/assets/mobile/${key}.webp?v=1`:photo(key)
export const today = () => new Date(Date.now()+28800000).toISOString().slice(0,10)
export const addDays = (date,n) => new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10)
export const duration = t => Math.round((Date.parse(t.end_date)-Date.parse(t.start_date))/86400000)+1
export const options = (items,selected) => items.map(([value,label]) =>
    `<option value="${escape(value)}" ${String(selected)===String(value)?'selected':''}>${escape(label)}</option>`).join('')

const lines = {
    down:'M6 9L12 15L18 9',
    eye:'M2 12Q12 -3 22 12Q12 27 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    lock:'M6 10H18Q20 10 20 12V19Q20 21 18 21H6Q4 21 4 19V12Q4 10 6 10ZM7 10V7A5 5 0 0 1 17 7V10M12 14V17',
    plane:'M1 10 23 3 16.5 21 10 15.5 7.5 20 6 13Z M6 13 23 3 10 15.5',
    northeast:'M5 19 19 5M6 5H19V18',
    plus:'M12 4V20M4 12H20', minus:'M4 12H20', close:'M5 5 19 19M19 5 5 19',
    expand:'M4 9V4H9 M15 4H20V9 M20 15V20H15 M9 20H4V15',
    search:'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM16 16l6 6',
    pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    heart:'M20.6 5.4a5.5 5.5 0 0 0-7.8 0L12 6.2l-.8-.8a5.5 5.5 0 0 0-7.8 7.8L12 21.6l8.6-8.4a5.5 5.5 0 0 0 0-7.8Z',
    left:'M15 5 8 12 15 19',right:'M9 5 16 12 9 19', arrow:'M3 12H21 M14 5 21 12 14 19',
    swap:'M3 7H21L17 3M21 17H3L7 21',menu:'M3 6H21M3 12H21M3 18H21',
    calendar:'M5 5H19Q21 5 21 7V19Q21 21 19 21H5Q3 21 3 19V7Q3 5 5 5Z M3 10H21M8 3V7M16 3V7',
    person:'M3 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM18 4a4 4 0 0 1 0 7M19 15q4 1 3 6',
    wallet:'M20 7H5a2 2 0 0 1 0-4h12v4M3 5v14q0 2 2 2h15V7M21 11h-5a3 3 0 0 0 0 6h5Z',
    bag:'M5 7H19Q22 7 22 10V19Q22 21 19 21H5Q2 21 2 19V10Q2 7 5 7ZM8 7V3H16V7M7 7V21M17 7V21',
    edit:'M14 5H5Q3 5 3 7V19Q3 21 5 21H17Q19 21 19 19V11M18 2 22 6 12 16 8 17 9 12Z',
    trash:'M3 6H21M6 6 7 21H17L18 6M9 6V3H15V6M10 10V17M14 10V17',
    star:'M11 3Q10 11 2 12Q10 13 11 21Q12 13 20 12Q12 11 11 3ZM19 2V8M16 5H22',
    sun:'M17 11Q16 5 10 7C3 9 6 19 13 17Q19 16 17 11M11 1l.4 3m2.2 16 .4 3M1 11l3 .3M20 12l3 .4M3 4l3 2M18 18l2 2M4 20l2-2M18 6l3-3',
    leaf:'M3 21 15 9M5 19C0 7 12 5 21 3Q22 22 5 19Z',
    mountain:'M2 20 10 5 14 12 17 7 23 20Z M7 11 10 13 12 10',
    info:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 11V17M12 7V7.2',
    check:'M4 12 10 18 20 6',food:'M3 3V9Q3 12 7 12T11 9V3M7 3V21M20 21V3Q15 5 15 13H20',
    camera:'M3 7H7L9 4H15L17 7H21V20H3ZM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
    sort:'M3 6H8M12 6H21M3 18H13M17 18H21M8 4V8H12V4ZM13 16V20H17V16Z'
}
export function icon(name) {
    return `<svg aria-hidden="true" viewBox="0 0 24 24" class="ico icon-${name}"><path d="${lines[name]}"/></svg>`
}

export const flight = `<svg class="flight" viewBox="0 0 210 88" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path stroke-dasharray="4 6" d="M3 81C33 39 79 91 97 49C112 12 57 29 88 54Q110 72 158 33"/>
    <path d="M146 29 207 7 187 53 169 40 162 55 160 36Z M160 36 207 7 169 40"/>
</svg>`

let timeout
export function toast(message) {
    const node = $('#toast')
    node.textContent = message
    node.classList.add('show')
    clearTimeout(timeout)
    timeout = setTimeout(()=>node.classList.remove('show'),3200)
}

export async function api(path,data,method = data?'POST':'GET') {
    const headers={'Content-Type':'application/json','X-TripMate':'1'}
    if(state.user!==undefined)headers['X-TripMate-Account']=state.user?.id||'guest'
    const res = await fetch('/api/'+path,{
        method, headers,
        body:data?JSON.stringify(data):undefined
    })
    if(res.status===429 && !res.headers.get('content-type')?.includes('json'))throw Error('操作太频繁，请稍后再试')
    const result = await res.json().catch(()=>{throw Error('服务暂时不可用，请稍后再试')})
    if(res.status===401 && result.accountChanged)location.reload()
    if (!res.ok) throw new Error(result.error||'操作失败，请重试')
    return result
}

export function heart(id) {
    return `<button class="love ${state.favorites.includes(id)?'liked':''}" data-like="${id}"
      aria-label="收藏${escape(place(id).label)}" aria-pressed="${state.favorites.includes(id)}">${icon('heart')}</button>`
}

export function cards(list,mode='') {
    return list.map(p=>`<article class="postcard ${mode}">
        <a href="#place/${p.id}">
            <img class="cover" src="${photo(p.art,true)}" loading="lazy" decoding="async"
                srcset="${photo(p.art,true)} 640w, ${photo(p.art)} 1920w"
                sizes="(max-width:600px) 46vw, ${mode==='result'?'31vw':'23vw'}"
                alt="${escape(p.label)}${p.illustration?' AI 示意图':'实景'}">
            <div class="caption">
                <h3>${escape(p.label)}</h3>
                ${mode==='inspo'?'':`<span>${icon('pin')}${escape(p.region)}</span>`}
                ${mode==='result'?`<small>${escape(p.kind)}</small>${icon('arrow')}`:''}
            </div>
        </a>${heart(p.id)}
    </article>`).join('')
}

export function banner(art,content,classes='') {
    return `<section class="banner ${classes}" style="--pic:url('${bannerPhoto(art)}')">${content}</section>`
}

export function tabs(names,current,attr='tab') {
    return `<div class="tabs">${names.map((name,i)=>`<button data-${attr}="${i}" class="${i===current?'active':''}">${name}</button>`).join('')}</div>`
}
export function empty(title,href='#explore',label='探索目的地') {
    return `<div class="empty"><h3>${title}</h3><a class="primary" href="${href}">${label} ${icon('arrow')}</a></div>`
}
export function modal(title,content,onSubmit,label='确定') {
    dialog.innerHTML=`<form id="modalForm"><div class="between"><h2>${escape(title)}</h2>
        <button type="button" aria-label="关闭" id="close">${icon('close')}</button></div>
        ${content}<p class="error"></p><button class="primary wide">${label}</button></form>`
    $('#close',dialog).onclick=()=>dialog.close()
    $('form',dialog).onsubmit=async e=>{
        e.preventDefault()
        const button=e.submitter
        button.disabled=true
        try {
            await onSubmit(Object.fromEntries(new FormData(e.target)))
            dialog.close()
        } catch(err) { $('.error',dialog).textContent=err.message }
        finally { button.disabled=false }
    }
    dialog.showModal()
}
