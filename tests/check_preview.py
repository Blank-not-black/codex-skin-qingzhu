"""Offline QA of the local HTML examples. Python Playwright and an existing Chromium are optional tools."""
import argparse
import json
import re
from pathlib import Path
from xml.etree import ElementTree

from playwright.sync_api import sync_playwright
from browser_support import chromium_binary

ROOT = Path(__file__).resolve().parents[1]
PREVIEW = ROOT / "preview"
THEME = ROOT / "themes" / "aobuta"
SHOTS = PREVIEW / "images"
DIMS = [(1706,920),(1920,1080),(2560,1080),(1520,840),(1440,900),(1366,768),
        (1280,720),(1180,850),(1024,720),(900,600),(768,730),(560,620),
        (414,896),(390,680),(320,570),(700,385)]
CODE = (THEME/"codex-theme.txt").read_text(encoding="utf-8").strip()


def contrast(a,b):
    def luminance(hex_code):
        rgb = [int(hex_code[i:i+2],16)/255 for i in (1,3,5)]
        linear = [v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in rgb]
        return sum(w*x for w,x in zip((.2126,.7152,.0722),linear))
    x,y=sorted((luminance(a),luminance(b)))
    return round((y+.05)/(x+.05),2)


def check_format():
    prefix, data = CODE.split(":",1)
    assert prefix=="codex-theme-v1" and "\n" not in CODE
    data=json.loads(data)
    assert set(data)=={"theme","codeThemeId","variant"}
    assert (data["codeThemeId"],data["variant"])==("codex","dark")
    t=data["theme"]
    assert set(t)=={"accent","accentSource","contrast","fonts","ink","opaqueWindows","semanticColors","surface"}
    assert type(t["contrast"]) is int and 0<=t["contrast"]<=100
    assert t["fonts"]==dict(ui=None,code=None,content=None) and t["opaqueWindows"] is True
    assert t["accentSource"]=="custom"
    semantic=t["semanticColors"]
    assert set(semantic)=={"diffAdded","diffRemoved","skill"}
    for color in [t["ink"],t["surface"],t["accent"],*semantic.values()]:
        assert re.fullmatch("#[0-9a-fA-F]{6}",color)
    report={k:contrast(c,t["surface"]) for k,c in {"ink":t["ink"],"accent":t["accent"],**semantic}.items()}
    for key,ink,base in [("selection","#fffdf6","#843955"),("added row","#b0f1cf","#12352e"),
                         ("removed row","#ffc4c9","#40212d"),("placeholder","#9faec4","#1b273a"),
                         ("user message","#faf5eb","#263c5a")]:
        report[key]=contrast(ink,base)
    assert min(report.values())>=4.5, report
    for asset in (THEME/"assets").glob("*.svg"):
        ElementTree.parse(asset)
    return report


def verify(browser, render):
    errors=[]
    external=[]
    p=browser.new_page(offline=True,viewport={"width":1706,"height":920},device_scale_factor=1.5)
    p.set_default_timeout(3200)
    p.on("pageerror",lambda err:errors.append(str(err)))
    p.on("console",lambda msg:errors.append(msg.text) if msg.type=="error" else None)
    p.on("request",lambda req:external.append(req.url) if not req.url.startswith(("file:","data:")) else None)
    # Never change the user's clipboard in the test.
    p.add_init_script("""Object.defineProperty(navigator,"clipboard",{value:{
        writeText:async value=>{window.lastCopy=value}
    }})""")
    def frame():
        p.evaluate("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))")
        assert not errors,errors
    def open_page(page):
        p.goto((PREVIEW/(page+".html")).as_uri())
        p.evaluate("document.fonts.ready")
        p.evaluate("Promise.all(Array.from(document.images,i=>i.decode()))")
        frame()
    def layout(w,h):
        p.set_viewport_size({"width":w,"height":h})
        frame()
    def rect(s):
        return p.locator(s).first.bounding_box()
    def fits():
        result=p.evaluate("""() => {
          const names=['body','.winbar','.top','.workspace','.composer','.action-row',
              '.dock','.meta','.side-scroll','article','#history','#results-card'];
          const failures=names.filter(s=>{
            const n=document.querySelector(s);
            return n.offsetWidth && n.scrollWidth>n.clientWidth+2;
          });
          for (const item of document.querySelectorAll('.ornament,#scene,#scene img')) {
            if (item.offsetWidth && getComputedStyle(item).pointerEvents!='none') failures.push('interactive decoration');
          }
          const box=s=>document.querySelector(s).getBoundingClientRect();
          const edit=box('.composer'), info=box('#results-card'), hist=box('#history');
          if (edit.left<0||edit.right>innerWidth+1||edit.bottom>innerHeight||edit.top<box('.top').bottom) failures.push('composer');
          if (info.width && info.left<edit.right) failures.push('side card covers the reader');
          if (hist.height) {
             const cat=box('.composer .nap');
             const perch=box('.composer .perch');
             const peek=box('.composer .peek');
             if (peek.width && (cat.width || peek.left<box('main').left || peek.right>edit.left+6.1))
                failures.push('peek crosses the sidebar or editor');
             if (Boolean(cat.width)!==Boolean(perch.width) || cat.width &&
                 (Math.abs(perch.top-cat.top-cat.width*35/128)>.5 || Math.abs(perch.right-edit.left)>1.5))
                failures.push('detached shelf');
             if (cat.width && (cat.right>edit.left-12 || cat.left<box('main').left || cat.top<edit.top))
                failures.push('cat crosses the sidebar or reader');
             const msg=box('.assistant');
             if (hist.bottom>edit.top||Math.abs(msg.left-edit.left)>1||Math.abs(msg.width-edit.width)>1) failures.push('reader');
             const scene=box('#scene'), art=box('#scene img');
             if (scene.width) {
                const edge=parseFloat(getComputedStyle(document.querySelector('#scene')).getPropertyValue('--edge'));
                if (Math.abs(edit.right-edge-scene.left)>1) failures.push('art follows reader');
                if (art.height>2*(scene.right-edit.right)) failures.push('art too large for available margin');
             }
          }
          return failures;
        }""")
        assert not result,(p.viewport_size,result)
    click=p.click
    key=p.keyboard.press
    for entry,shot in [("index","home-preview"),("thread","thread-preview")]:
        layout(1706,920)
        open_page(entry)
        assert p.locator(".notice").is_visible()
        assert p.locator("#themes button").all_text_contents()==["图书馆","原生"]
        assert p.locator("#appearance textarea").input_value()==CODE
        assert p.locator("#scene img").evaluate("i=>i.naturalWidth/i.naturalHeight")==1.5
        target=rect(".composer")
        assert target["width"]==736 and target["y"]==806 and target["height"]==98,target
        if entry=="index":
            assert rect(".meta")["y"]==766 and target["x"]==628
        else:
            assert target["x"]==474 and rect("#results-card")["width"]==300
        if render:
            SHOTS.mkdir(exist_ok=True)
            p.screenshot(path=SHOTS/(shot+".png"))
        for w,h in DIMS:
            layout(w,h)
            fits()
            click("#picker")
            click('[data-skin-id="native"]')
            assert not p.locator("#scene").is_visible()
            assert not p.locator(".ornament:visible").count()
            frame()
            fits()
            native=rect(".composer")
            click("#picker")
            click('[data-skin-id="library"]')
            frame()
            assert native==rect(".composer"),(w,h,native,rect(".composer"))

    layout(1706,920)
    open_page("thread")
    mark=p.locator(".composer .nap")
    assert mark.is_visible()
    p.locator("#history").evaluate("e=>e.scrollTop=e.scrollHeight")
    frame()
    assert mark.is_visible() and p.locator(".composer .ribbon").is_visible()
    assert p.locator("#send .ears").is_visible()
    p.locator("#history").evaluate("e=>e.scrollTop=0")
    frame()
    assert mark.is_visible() and p.locator(".composer .ribbon").is_visible()
    before = rect(".composer")
    p.fill(".composer textarea", "第一行\n第二行\n第三行")
    frame()
    assert rect(".composer")["y"] < before["y"]
    cat, editor = rect(".composer .nap"), rect(".composer")
    assert abs(cat["y"] - editor["y"] - 5) < 1 and cat["x"] + cat["width"] < editor["x"] - 12
    p.fill(".composer textarea", "")
    frame()
    click("#summary")
    frame()
    assert not p.locator("#results-card").is_visible()
    assert rect(".composer")["x"]==628
    fits()
    # Change the reader's CSS width without changing the viewport or either sidebar.
    # The image and its mask must follow the new column, without using screenshot coordinates.
    initial=rect("#scene img")
    p.evaluate("document.getElementById('app').style.setProperty('--thread-content-max-width','42rem')")
    frame()
    fits()
    assert rect("#scene img")["height"]>initial["height"]
    p.evaluate("document.getElementById('app').style.removeProperty('--thread-content-max-width')")
    frame()
    assert rect("#scene img")==initial
    click("#summary")
    click("#results-card [data-jump=test]")
    frame()
    y=p.locator("#history").evaluate("e=>e.scrollTop")
    assert y>0
    click("article .copy")
    assert "await second" in p.evaluate("window.lastCopy")
    p.fill(".composer textarea","书架草稿")
    click("#picker")
    key("ArrowDown")
    key("Enter")
    assert p.locator(".composer textarea").input_value()=="书架草稿"
    assert abs(y-p.locator("#history").evaluate("e=>e.scrollTop"))<1
    click("#picker")
    key("Escape")
    assert p.locator("#picker").evaluate("e=>e===document.activeElement")
    click("#picker")
    click('[data-skin-id=library]')
    click("article .expand")
    assert p.locator("#review").is_visible()
    assert p.locator("#review .plus").count()==5 and p.locator("#review .minus").count()==1
    assert p.locator("#review .diff pre").evaluate("""el=>{
      const range=document.createRange();range.selectNodeContents(el);
      const sel=getSelection();sel.removeAllRanges();sel.addRange(range);
      const style=getComputedStyle(el,'::selection');
      return sel.toString().includes('await findBooks') && style.backgroundColor=='rgb(132, 57, 85)';
    }""")
    key("Escape")
    click("#settings")
    click("#copy-theme")
    assert p.evaluate("window.lastCopy")==CODE
    key("Escape")
    click("#nav-left")
    assert not p.locator("#sidebar").is_visible()
    click("#nav-left")
    layout(1440,900)
    handle=rect("#divider")
    p.mouse.move(handle["x"]+2,handle["y"]+26)
    p.mouse.down()
    p.mouse.move(466,104,steps=6)
    p.mouse.up()
    frame()
    assert rect("#sidebar")["width"]>450
    assert not rect("#results-card")
    fits()
    click("#summary")
    assert p.locator("#outputs").is_visible()
    key("Escape")
    p.dblclick("#divider")
    frame()
    assert rect("#sidebar")["width"]==275
    click("#filter")
    assert not p.locator(".project[open]").count()
    click("#filter")
    click("a[data-page=home]")
    click("h1 .projectName")
    click('#options [data-choice="1"]')
    assert p.locator(".meta .projectName").inner_text()=="enoden-map"
    click("#more")
    click("#options button:first-child")
    assert p.locator(".composer textarea").input_value().startswith("@src/")
    click(".permission")
    click("#options button:last-child")
    click(".model")
    click("#options button:last-child")
    p.fill(".composer textarea","<b>仅在本地</b>")
    key("Shift+Enter")
    key("Enter")
    assert p.locator("article .user").last.inner_text()=="<b>仅在本地</b>"
    click("#prev")
    click("#next")
    assert p.locator("article .user").last.inner_text()=="<b>仅在本地</b>"
    layout(390,760)
    click("#nav-left")
    click("#find")
    p.fill("#search input","末班车")
    key("Enter")
    assert "末班车" in p.locator(".thread-title").inner_text()
    click("#summary")
    click("#outputs [data-jump=last]")
    assert p.locator("article .snippet").last.is_visible()
    frame()
    fits()
    assert not errors and not external,(errors,external)
    p.close()


if __name__=="__main__":
    ap=argparse.ArgumentParser()
    ap.add_argument("--browser", help="Existing Chromium executable")
    ap.add_argument("--render", action="store_true", help="Rebuild the two browser previews")
    args=ap.parse_args()
    print("Contrast",check_format())
    with sync_playwright() as engine:
        chromium=engine.chromium.launch(executable_path=chromium_binary(engine,args.browser),headless=True,args=["--disable-lcd-text"])
        try:
            verify(chromium,args.render)
            print("PASS",chromium.version,len(DIMS)*4,"view/skin/size combinations and interaction checks")
        finally:
            chromium.close()
