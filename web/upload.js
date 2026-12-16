import { $,icon } from './ui.js?v=c3967e1b26ef'

async function compress(file,limit){
    const img=new Image()
    img.src=URL.createObjectURL(file)
    try{
        try{await img.decode()}catch{throw Error('无法读取照片，请更换 JPG、PNG 或 WebP 文件')}
        const w=img.naturalWidth,h=img.naturalHeight
        if(w*h>50000000||Math.min(w,h)<320)throw Error('请选择短边至少 320 像素、总像素不超过 5000 万的照片')
        const canvas=document.createElement('canvas')
        const ctx=canvas.getContext('2d',{alpha:false})
        let scale=Math.min(1,2560/Math.max(w,h),Math.sqrt(3450000/(w*h)))
        for(const quality of [.86,.78,.7,.63,.6,.58]){
            if(scale*Math.min(w,h)<320)break
            canvas.width=Math.floor(w*scale)
            canvas.height=Math.floor(h*scale)
            ctx.fillStyle='white'
            ctx.fillRect(0,0,canvas.width,canvas.height)
            ctx.drawImage(img,0,0,canvas.width,canvas.height)
            const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',quality))
            if(!blob||blob.type!=='image/webp')throw Error('浏览器不支持 WebP 压缩，请使用新版 Chrome 或 Edge 上传')
            if(blob.size<=limit){
                const reader=new FileReader()
                return await new Promise((resolve,reject)=>{
                    reader.onload=()=>resolve(reader.result.split(',')[1])
                    reader.onerror=()=>reject(Error('照片读取失败'))
                    reader.readAsDataURL(blob)
                })
            }
            if(quality<=.78)scale*=Math.min(.9,Math.sqrt(limit/blob.size)*1.05)
        }
        throw Error('照片过大或过窄，请减少照片数量或换一张照片')
    }finally{URL.revokeObjectURL(img.src)}
}

export function mountUpload(form){
    const files=[]
    const box=document.createElement('div')
    box.className='photo-input'
    box.innerHTML=`<div class="between"><h3>目的地实拍 <small>选填</small></h3><span id="count">0 / 3</span></div>
        <div id="picks"><button id="pick" type="button">${icon('camera')} 添加照片</button></div>
        <input id="photo-files" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden>
        <p class="guidance">最多 3 张 JPG、PNG 或 WebP，每张不超过 15 MB。上传前自动压缩，首张作为新城市封面。</p>
        <label id="rights" hidden><input name="rights" type="checkbox">我有权分享这些照片，同意审核通过后公开展示。</label>
        <p role="alert" class="file-error"></p>`
    $('#spots',form).after(box)
    const picker=$('#photo-files'),pick=$('#pick'),rights=$('#rights'),error=$('.file-error',box)
    function update(){
        pick.hidden=files.length>=3
        rights.hidden=!files.length
        form.elements.rights.required=!!files.length
        form.elements.rights.checked=false
        $('#count').textContent=files.length+' / 3'
    }
    pick.onclick=()=>picker.click()
    picker.onchange=()=>{
        error.textContent=''
        const selected=Array.from(picker.files)
        picker.value=''
        if(selected.length+files.length>3){error.textContent='每份投稿最多 3 张照片';return}
        for(const file of selected){
            if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>15*1024*1024){
                error.textContent='请选择不超过 15 MB 的 JPG、PNG 或 WebP 图片'
                continue
            }
            const preview=document.createElement('div')
            preview.innerHTML=`<img alt="投稿预览"><button type="button" aria-label="移除照片">${icon('close')}</button>`
            const img=$('img',preview)
            img.src=URL.createObjectURL(file)
            img.onload=img.onerror=()=>URL.revokeObjectURL(img.src)
            files.push(file)
            $('button',preview).onclick=()=>{
                files.splice(files.indexOf(file),1)
                preview.remove()
                error.textContent=''
                update()
            }
            pick.before(preview)
        }
        update()
    }
    return async button=>{
        const photos=[]
        for(const file of files){
            button.textContent=`正在压缩 ${photos.length+1} / ${files.length}`
            photos.push(await compress(file,Math.floor(710000/files.length)))
        }
        return photos
    }
}
