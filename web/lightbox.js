// Open the large file inside the current page, keeping the article in view on return.
export function openPhoto(url,label){
    const dialog=document.createElement('dialog')
    dialog.className='image-modal'
    dialog.setAttribute('aria-label','照片大图')
    dialog.innerHTML=`<button type="button" autofocus aria-label="关闭大图">× <span>关闭</span></button>
        <img alt=""><p role="status">正在加载大图…</p>`
    const image=dialog.querySelector('img')
    const caption=dialog.querySelector('p')
    image.onload=()=>{caption.textContent=label}
    image.onerror=()=>{caption.textContent='图片加载失败，请关闭后重试'}
    image.alt=label
    image.src=url
    dialog.onclick=e=>{if(e.target!==caption)dialog.close()}
    dialog.onclose=()=>dialog.remove()
    document.body.append(dialog)
    dialog.showModal()
}
const credits=document.querySelector('main[data-credits]')
if(credits){
    credits.addEventListener('click',e=>{
        const button=e.target.closest('button[data-full]')
        if(!button)return
        openPhoto(button.dataset.full,button.querySelector('img').alt.replace(/大图$/,''))
    })
    credits.querySelectorAll('button[data-full]').forEach(button=>{button.disabled=false})
    const target=document.querySelector('article:target')
    target?.scrollIntoView({block:'center'})
    const observer='IntersectionObserver' in window?new IntersectionObserver(entries=>{
        for(const item of entries)if(item.isIntersecting){
            item.target.src=item.target.dataset.src
            observer.unobserve(item.target)
        }
    },{rootMargin:'150px'}):null
    credits.querySelectorAll('img[data-src]').forEach(img=>{
        if(observer)observer.observe(img)
        else img.src=img.dataset.src
    })
}
