"""在独立目录运行本地答辩演示。首次打开页面时通过真实 API 创建方案。"""
from pathlib import Path
import os
import shutil
import subprocess
import sys
import time
import urllib.request
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / "build" / "demo"
EXE = ROOT / "build" / ("tripmate.exe" if os.name == "nt" else "tripmate")
BASE = "http://127.0.0.1:18088"

PAGE = """<!doctype html>
<html lang="zh-CN"><meta charset="UTF-8"><link rel="icon" href="/plane.svg"><title>TripMate · 离线演示</title>
<p role="status">正在准备成都三日漫游…</p><script type="module" src="/seed-demo.js"></script></html>"""

SCRIPT = """
import { api } from './ui.js'
try {
    const title='成都三日漫游 · 离线演示'
    const list=await api('trips')
    let trip=list.find(t=>t.title===title)
    if(!trip){
        const input={mode:'local',departure:'绵阳',destination_id:2301,start_date:'2027-04-03',
          end_date:'2027-04-05',people_count:2,budget:3000,travel_pace:'适中',preferences:'美食,人文',
          transport_preference:'高铁',special_requirements:'',focus:230102}
        const generated=await api('plan',input)
        generated.packing_items[0].is_packed=1
        trip=await api('trips',{...input,...generated,title,status:'准备中',
            expenses:[{category:'交通',amount:680,description:'演示支出',expense_date:input.start_date}]})
    }
    location.replace('/#plan/'+trip.id)
} catch(e) { document.querySelector('p').textContent=e.message }
"""


def prepare(dest):
    # 只复制旅游资料和静态页面，不读取用户运行库。
    for folder in ("web", "data/seed"):
        shutil.copytree(ROOT / folder, dest / folder, dirs_exist_ok=True)
    for rel in ("scripts/import_seed.py", "database/schema.sql"):
        (dest / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / rel, dest / rel)
    subprocess.run([sys.executable, str(dest / "scripts/import_seed.py")], cwd=dest,
                   check=True, stdout=subprocess.DEVNULL)
    (dest / "web/demo.html").write_text(PAGE, encoding="utf8")
    (dest / "web/seed-demo.js").write_text(SCRIPT, encoding="utf8")


def run_server(work, port, **extra):
    env = {k:v for k,v in os.environ.items() if not k.startswith(("AI_", "TRIP_"))}
    env.update(TRIP_HOST="127.0.0.1", PORT=str(port), WEATHER="off")
    env.update(extra)
    if os.name == "nt":
        env["PATH"] = r"D:\dev\msys64\ucrt64\bin;" + env["PATH"]
    process = subprocess.Popen([str(EXE)], cwd=work, env=env)
    try:
        for _ in range(60):
            time.sleep(.1)
            if process.poll() is not None:
                raise RuntimeError("服务未能启动，请检查端口")
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health",timeout=1):
                    return process
            except OSError:
                pass
        raise RuntimeError("等待演示服务超时")
    except BaseException:
        process.terminate()
        process.wait()
        raise


if __name__ == "__main__":
    if not EXE.exists():
        sys.exit("请先构建 TripMate")
    prepare(WORK)
    server = run_server(WORK, 18088)
    try:
        url = BASE + "/demo.html"
        print("演示入口", url, "按 Ctrl+C 结束", flush=True)
        if "--no-browser" not in sys.argv:
            webbrowser.open(url)
        server.wait()
    except KeyboardInterrupt:
        server.terminate()
        server.wait()
