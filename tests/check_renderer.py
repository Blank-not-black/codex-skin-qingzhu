"""Integration tests in a disposable, offline Chromium context, never the desktop app."""
import argparse
from base64 import b64encode
from pathlib import Path
import subprocess

from playwright.sync_api import sync_playwright
from browser_support import chromium_binary

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = (ROOT / "tests" / "fixtures" / "desktop.html").as_uri()
SESSION = "1" * 32


def render_source():
    source = """import { loadSkin, rendererSource } from './src/runtime/theme.mjs';
    process.stdout.write(rendererSource(await loadSkin('aobuta'), '1'.repeat(32)));"""
    return subprocess.check_output(
        ["node", "--input-type=module", "-e", source], cwd=ROOT, encoding="utf-8"
    )


def check(browser, shots):
    context = browser.new_context(offline=True, viewport={"width": 1706, "height": 920})
    page = context.new_page()
    page.set_default_timeout(3000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: errors.append(r.url) if r.url.startswith(("http:", "https:")) else None)
    page.goto(FIXTURE)
    page.evaluate("document.fonts.ready")
    conn = context.new_cdp_session(page)
    frame = conn.send("Page.getFrameTree")["frameTree"]["frame"]["id"]
    world = conn.send("Page.createIsolatedWorld", {
        "frameId": frame, "worldName": "CodexAnimeSkin-local-fixture"
    })["executionContextId"]

    def execute(expression):
        result = conn.send("Runtime.evaluate", {
            "expression": expression, "contextId": world, "returnByValue": True, "awaitPromise": True
        })
        assert "exceptionDetails" not in result, str(result.get("exceptionDetails"))[:300]
        return result["result"].get("value")

    def settle():
        page.evaluate("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))")
        assert not errors, errors

    def shot(name):
        if shots:
            shots.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=shots / (name + ".png"))

    def bounds():
        return page.evaluate("""() => ['main','header','#editor','[data-composer-body]','article',
          'footer','#share','#app-shell-sidebar'].map(s=>document.querySelector(s)?.getBoundingClientRect().toJSON())""")

    def count(selector):
        return page.locator(selector).count()

    def painted_icons():
        return page.locator('[data-sample]').evaluate_all("""nodes => nodes.filter(el =>
            getComputedStyle(el.closest('[data-cas-part=navIcon]') || el).backgroundImage.includes('blob:') &&
            getComputedStyle(el.firstElementChild).opacity==='0'
        ).map(el=>el.dataset.sample).sort()""")

    def switch(label):
        page.locator(".trigger").click()
        assert page.locator('[role=menuitemradio]').all_text_contents() == ["图书馆", "原生"]
        page.get_by_role("menuitemradio", name=label).click()
        settle()

    def check_hover():
        # Include hover previews that don't identify as tooltips. Their
        # controls and nonmodal dialogs must not remove the stickers.
        original_layout = bounds()
        page.mouse.move(1, 1)
        page.evaluate("""() => {
            const wrap = document.createElement('div');
            wrap.setAttribute('data-radix-popper-content-wrapper', '');
            wrap.style.cssText = 'position:fixed;top:52px;right:12px;pointer-events:none;z-index:99';
            const tips = [
                '<div role="tooltip" data-state="delayed-open">分享</div>',
                '<div data-state="instant-open">发送<span hidden role="tooltip">发送</span><a href="#tip">?</a></div>',
                '<div><a href="#preview">预览</a><button>打开</button></div>',
                '<div role="dialog" data-state="open"><button>复制</button></div>',
                '<div role="dialog" aria-modal="false"><a href="#preview">链接</a></div>'
            ];
            const hook = new AbortController();
            const targets = ['#share', '[data-composer-trailing-controls] button', 'nav button',
              '[data-thread-summary-panel-toggle]', '[data-sidebar-destination]'];
            targets.forEach((selector, i) => {
                const el = document.querySelector(selector);
                el.addEventListener('pointerenter', () => {
                    wrap.innerHTML = tips[i];
                    document.body.append(wrap);
                }, {signal:hook.signal});
                el.addEventListener('pointerleave', () => wrap.remove(), {signal:hook.signal});
            });
            const nodes = [...document.querySelectorAll('[data-cas-ornament]')];
            window.hoverTest = {hook, wrap, nodes, removed:0};
            const observer = new MutationObserver(records => {
                for (const r of records) for (const n of r.removedNodes)
                    if (nodes.includes(n)) window.hoverTest.removed++;
            });
            observer.observe(document.body, {childList:true});
            window.hoverTest.observer = observer;
        }""")
        for target in ['#share', '[data-composer-trailing-controls] button', 'nav button',
                       '[data-thread-summary-panel-toggle]', '[data-sidebar-destination]']:
            page.locator(target).hover()
            settle()
            assert page.evaluate("hoverTest.wrap.isConnected")
            assert page.evaluate("hoverTest.removed === 0 && hoverTest.nodes.every(n=>n.isConnected)"), target
            assert page.locator('[data-cas-picker]').is_visible()
            assert bounds() == original_layout
            page.mouse.move(1, 1)
            settle()
            assert page.evaluate("!hoverTest.wrap.isConnected && hoverTest.removed === 0")
        page.evaluate("""() => {
            hoverTest.hook.abort();
            hoverTest.observer.disconnect();
            hoverTest.wrap.innerHTML = '<div><button>选项</button></div>';
            document.body.append(hoverTest.wrap);
        }""")
        settle()
        assert page.evaluate("hoverTest.removed === 0 && hoverTest.nodes.every(n=>n.isConnected)")
        assert page.locator('[data-cas-picker]').is_visible()
        page.evaluate("hoverTest.wrap.innerHTML = '<div role=\"tooltip\">提示</div>'")
        settle()
        assert page.evaluate("hoverTest.nodes.every(n=>n.isConnected)")
        # Menus away from decorations only close the high-z-index picker.
        for role in ['menu', 'listbox']:
            page.evaluate("role=>hoverTest.wrap.firstElementChild.setAttribute('role',role)", role)
            settle()
            assert page.evaluate("hoverTest.nodes.every(n=>n.isConnected)")
            assert page.locator('[data-cas-picker]').is_hidden()
            page.evaluate("hoverTest.wrap.firstElementChild.setAttribute('role','tooltip')")
            settle()
            assert page.evaluate("hoverTest.nodes.every(n=>n.isConnected)")
        page.evaluate("""() => {
            const r=document.querySelector('[data-cas-ornament=bookmark]').getBoundingClientRect();
            const wrap=hoverTest.wrap;
            wrap.style.cssText='position:fixed;left:'+r.left+'px;top:'+r.top+'px';
            wrap.innerHTML='<div role="menu" style="width:16px;height:16px"></div>';
        }""")
        settle()
        assert not count('[data-cas-ornament=bookmark]')
        assert count('[data-cas-ornament=composer],[data-cas-ornament=send]') == 2
        for markup in ['<div role="alertdialog">确认</div>', '<div role="dialog" aria-modal="true">确认</div>']:
            page.evaluate("html=>hoverTest.wrap.innerHTML=html", markup)
            settle()
            assert not count('[data-cas-ornament]') and page.locator('[data-cas-picker]').is_hidden()
        page.evaluate("hoverTest.wrap.innerHTML='<div role=tooltip>提示</div>'")
        page.evaluate("document.querySelector('body > [role=dialog]').hidden=false")
        settle()
        assert not count('[data-cas-ornament]') and page.locator('[data-cas-picker]').is_hidden()
        page.evaluate("""() => {
            document.querySelector('body > [role=dialog]').hidden=true;
            hoverTest.wrap.remove();
            delete window.hoverTest;
        }""")
        settle()
        assert bounds() == original_layout

    original = bounds()
    source = render_source()
    page.evaluate("""window.originalEditor = document.querySelector('#editor');
      window.secondPage = document.getElementById('page').cloneNode(true)""")
    assert execute(source) == "home"
    assert execute(source) == "occupied"
    settle()
    assert original == bounds()
    assert count('[data-cas-art=home]') == 1
    assert count('[data-cas-ornament]') >= 6
    assert page.locator('[data-cas-art] img').evaluate("i=>i.naturalWidth") == 1536
    assert page.locator('[data-cas-picker]').is_visible()
    assert page.evaluate("!globalThis.__codexAnimeSkinV1")
    assert page.locator('[data-cas-art], [data-cas-ornament]').evaluate_all(
        "nodes=>nodes.every(n=>getComputedStyle(n).pointerEvents==='none')")
    nav_icons = ['closed', 'compose', 'dot', 'filter', 'open', 'search', 'summary']
    assert painted_icons() == nav_icons
    # React may swap just the path while retaining the same SVG and button.
    # An unknown glyph must immediately revert to its native paint.
    folder = page.locator('[data-sample=open]')
    original_folder = folder.bounding_box()
    opened = folder.locator('path').get_attribute('d')
    folder.locator('path').evaluate("n=>n.setAttribute('d','M2 3L6 7L2 11Z')")
    assert 'open' not in painted_icons()
    assert folder.evaluate("""e=>getComputedStyle(e).backgroundImage==='none' &&
        getComputedStyle(e.firstElementChild).opacity==='1'""")
    folder.evaluate("""e=>{
        e.closest('button').setAttribute('aria-expanded','false');
        e.firstElementChild.setAttribute('d',document.querySelector('[data-sample=closed] path').getAttribute('d'));
    }""")
    assert painted_icons() == nav_icons and original_folder == folder.bounding_box()
    folder.evaluate("""(e,d)=>{
        e.closest('button').setAttribute('aria-expanded','true');
        e.firstElementChild.setAttribute('d',d);
    }""", opened)
    shot("home")
    check_hover()
    extra_icons = ['library', 'review', 'plugins', 'finance', 'more', 'sites', 'schedule', 'canva', 'customize']
    for size in (16, 20):
        page.evaluate("size=>addDestinations(size)", size)
        settle()
        assert painted_icons() == sorted(nav_icons + extra_icons), painted_icons()
        assert count('[data-cas-part=moreMenu]') == 1
        assert page.locator('.unread').evaluate("e=>getComputedStyle(e).opacity==='1'")
        paints = page.locator('.destinations [data-sample]').evaluate_all("""nodes=>nodes.map(n=>{
            const el=n.closest('[data-cas-part=navIcon]') || n;
            return [getComputedStyle(el).backgroundImage,el.offsetWidth || el.getBoundingClientRect().width];
        })""")
        assert len({url for url, _ in paints}) == 9 and all(w == size for _, w in paints)
        plugin = page.locator('[data-sidebar-destination="builtin:skills"]')
        plugin.hover()
        plugin.evaluate("""e=>{
            const icon=e.querySelector('.leading');
            icon.firstChild.style.visibility='hidden';
            icon.append(document.createElement('canvas'));
        }""")
        settle()
        assert plugin.locator('canvas').evaluate("n=>getComputedStyle(n).opacity==='0'")
        assert plugin.locator('.leading').evaluate("e=>getComputedStyle(e).backgroundImage") == paints[2][0]
        page.locator('[data-sidebar-destination="builtin:automations"]').hover()
        if shots:
            page.screenshot(path=shots / f"more-{size}.png", clip=dict(x=0, y=22, width=447, height=400))
        # Reuse both nodes after a pin change. Titles and SVGs stay the same.
        page.evaluate("""()=>{
            const a=document.querySelector('[data-sidebar-destination^="mcp:"]');
            const b=document.querySelector('[data-sidebar-destination="builtin:skills"]');
            [a.dataset.sidebarDestination,b.dataset.sidebarDestination]=[b.dataset.sidebarDestination,a.dataset.sidebarDestination];
        }""")
        assert plugin.locator('.leading').evaluate("e=>getComputedStyle(e).backgroundImage") == paints[2][0]
        assert page.locator('[data-sidebar-destination^="mcp:"] .leading').evaluate(
            "e=>getComputedStyle(e).backgroundImage") == paints[7][0]
        page.evaluate("""()=>{
            document.querySelector('[data-sidebar-destination^="mcp:"]').dataset.sidebarDestination='mcp:canvas';
            document.querySelectorAll('[role=menu] [data-sidebar-destination]').forEach(n=>n.remove());
        }""")
        settle()
        assert not count('[data-cas-part=moreMenu]')
        assert 'customize' not in painted_icons() and 'plugins' not in painted_icons()
        page.evaluate("""()=>{
            document.querySelector('.destinations[role=menu]').id='overflow';
            document.querySelector('.destinations [aria-haspopup=menu]').setAttribute('aria-controls','overflow');
        }""")
        settle()
        assert 'customize' in painted_icons()
        page.evaluate("document.querySelectorAll('.destinations').forEach(e=>e.remove())")
        settle()
        assert bounds() == original and painted_icons() == nav_icons
    # A standalone route can have an active-page wrapper, a sibling cached
    # Work route and no chat editor. Keep the installed skin and navigation.
    def rail_art():
        return page.locator('nav .icon-leading-slot').evaluate('e=>getComputedStyle(e).backgroundImage')

    rail_url = rail_art()
    for name, part in [('library', 'library'), ('plugins', 'plugins'), ('review', 'reviewEmpty'), ('canva', 'extension')]:
        page.evaluate("workspacePage", name)
        settle()
        assert execute(f"globalThis.__codexAnimeSkinV1.pulse('{SESSION}')") == "workspace", name
        assert not count('[data-app-shell-shared-local-frame] [data-cas-part]')
        assert count(f'[data-cas-part={part}]') == 1 and name in painted_icons()
        assert not count('[data-cas-art],[data-cas-part=composer],[data-cas-ornament=bookmark]')
        assert rail_art() == rail_url and not page.locator('[data-cas-picker]').is_visible()
        if name in ('library', 'plugins'):
            assert count('[data-cas-part=catalogTitle]') == 1
            assert 'magnifier' in painted_icons()
            assert page.locator('[role=tab]').first.evaluate('e=>getComputedStyle(e).backgroundColor') == 'rgb(73, 53, 75)'
            page.locator('[data-library-item],[data-plugin-impression-id]').first.hover()
        if name == 'library':
            route = page.locator('[data-app-shell-workspace-row] > [data-app-shell-active-page=true]').element_handle()
            assert route.bounding_box() is None
            # During navigation the outgoing route can still have an active
            # marker while only the incoming main element has a layout box.
            cache = page.locator('[data-app-shell-shared-local-frame]').element_handle()
            cache.evaluate("n=>n.removeAttribute('data-app-shell-active-page')")
            settle()
            assert count('[data-cas-part=library]') == 1 and rail_art() == rail_url, 'hidden Work route'
            cache.evaluate("n=>n.hidden=false")
            settle()
            assert not count('[data-cas-part]'), 'two visible main surfaces'
            cache.evaluate("n=>{n.hidden=true;n.setAttribute('data-app-shell-active-page','false')}")
            settle()
            assert count('[data-cas-part=library]') == 1 and rail_art() == rail_url
            route.evaluate("n=>n.removeAttribute('data-app-shell-active-page')")
            settle()
            assert count('[data-cas-part=library]') == 1 and rail_art() == rail_url
            route.evaluate("n=>n.setAttribute('data-app-shell-active-page','false')")
            settle()
            assert not count('[data-cas-part]')
            route.evaluate("n=>n.setAttribute('data-app-shell-active-page','true')")
            settle()
            assert count('[data-cas-part=library]') == 1 and rail_art() == rail_url
        if name == 'review':
            assert 'request' in painted_icons() and count('[data-cas-part=reviewRail]') == 1
        if name == 'canva':
            assert count('[data-cas-part=extensionComposer]') == 1
            page.locator('[role=textbox]').focus()
        shot('workspace-' + name)
        if name == 'review':
            page.locator('.review-body').evaluate("e=>e.setAttribute('data-pull-request-changes','')")
            settle()
            assert count('[data-cas-part=review]') == 1 and 'request' not in painted_icons()
        page.set_viewport_size({"width": 940, "height": 712})
        settle()
        assert rail_art() == rail_url and not count('[data-cas-part=catalogTitle]')
        page.set_viewport_size({"width": 1706, "height": 920})
        settle()
    page.evaluate("workspacePage('unknown')")
    settle()
    assert not count('[data-cas-part],[data-cas-style],[data-cas-art]')
    page.evaluate("workspacePage('chat')")
    settle()
    assert rail_art() == rail_url and count('[data-cas-art=home]') == 1 and original == bounds()
    page.click("#share")
    assert page.evaluate("clicks") == 1
    page.locator(".trigger").click()
    page.keyboard.press("Escape")
    assert page.locator(".menu").is_hidden()
    switch("原生")
    assert count("[data-cas-art],[data-cas-part],[data-cas-style],[data-cas-ornament]") == 0
    assert not painted_icons()
    assert bounds() == original
    page.evaluate("thread()")
    settle()
    page.evaluate("document.querySelector('#history').scrollTop = 320")
    original = bounds()
    switch("图书馆")
    assert count('[data-cas-art=thread]') == 1
    assert bounds() == original
    assert page.evaluate("window.originalEditor === document.querySelector('#editor')")
    assert page.locator("#editor").inner_text() == "保留这段草稿"
    assert page.locator("#history").evaluate("e=>e.scrollTop") == 320
    def fade_paints():
        return page.evaluate("""() => {
            const top = getComputedStyle(document.querySelector('section [data-app-shell-fade]'));
            const dock = document.querySelector('.dock');
            const before = getComputedStyle(dock, '::before'), after = getComputedStyle(dock, '::after');
            return [top.color, before.backgroundImage, after.backgroundColor,
                    top.maskImage, before.maskImage, after.maskImage];
        }""")

    def composer_marks():
        return count('[data-cas-ornament=composer],[data-cas-ornament=bookmark],[data-cas-ornament=send]')

    def check_perch():
        if not count('[data-cas-ornament=composer]'):
            assert not count('[data-cas-ornament=perch]')
            return
        cat = page.locator('[data-cas-ornament=composer]').bounding_box()
        perch = page.locator('[data-cas-ornament=perch]').bounding_box()
        edge = page.locator('[data-cas-part=composer],[data-cas-part=dotSurface]').bounding_box()
        assert perch and abs(cat['x']-perch['x']) < 0.2
        assert abs(cat['y']+cat['width']*35/128-perch['y']) < 0.2
        assert cat['x']+cat['width'] < edge['x'] <= perch['x']+perch['width'] <= edge['x']+4.2
        assert perch['y']+perch['height'] <= edge['y']+edge['height']+0.2

    top, bottom, solid, *masks = fade_paints()
    assert top == solid == 'rgb(16, 26, 43)' and top in bottom, (top, bottom, solid)
    assert all('90deg' in mask or 'to right' in mask for mask in masks), masks
    assert page.locator('#editor').evaluate("e=>+getComputedStyle(e).getPropertyValue('--composer-editor-placeholder-opacity')") >= .85
    def pinned():
        assert composer_marks() == 3
        check_perch()
        def box(selector):
            return page.locator(selector).bounding_box()
        body = box("section [data-composer-body]")
        button = box("[data-composer-trailing-controls] button")
        cat = box("[data-cas-ornament=composer]")
        bookmark = box("[data-cas-ornament=bookmark]")
        ears = box("[data-cas-ornament=send]")
        rim = body["y"]
        tray = page.locator("[data-composer-attachments][data-visible-attachments]")
        if tray.count() and tray.is_visible():
            if tray.bounding_box()["y"] < rim - 1:
                rim = tray.bounding_box()["y"] - 10
            assert bookmark["y"] + bookmark["height"] <= tray.bounding_box()["y"] + 1
        assert cat["x"] + cat["width"] <= min(body["x"], box('article')['x']) - 11
        assert abs(cat["y"] - body["y"] - 5) < 1
        assert abs(bookmark["x"] - body["x"] - body["width"] + 40) < 1
        assert abs(bookmark["y"] + (8 if rim == body['y'] else 12) - rim) < 1
        assert abs(ears["x"] - button["x"] - button["width"] + 19) < 1
        assert abs(ears["y"] + 9 - button["y"]) < 1
        assert not count('[data-cas-ornament=rimFade]')
        assert page.locator('.dock').evaluate("""e=>{
            const y=e.getBoundingClientRect().top;
            const editor=e.querySelector('[data-composer-body]').getBoundingClientRect();
            const fade=getComputedStyle(e,'::before');
            return Math.abs(y+parseFloat(fade.top)+8-Math.min(y,editor.top))<1 &&
                fade.backgroundImage.includes('8px') && fade.pointerEvents==='none';
        }""")
        return body

    body = pinned()
    check_hover()
    assert pinned() == body
    # If a menu covers only the mounting bracket, the cat must leave with it.
    page.evaluate("""() => {
        const r=document.querySelector('[data-cas-ornament=perch]').getBoundingClientRect();
        const menu=document.createElement('div');
        menu.id='bracket-menu';
        menu.setAttribute('role','menu');
        menu.style.cssText='position:fixed;width:12px;height:16px;left:'+(r.right-10)+'px;top:'+r.top+'px';
        document.body.append(menu);
    }""")
    settle()
    assert not count('[data-cas-ornament=perch],[data-cas-ornament=composer]')
    assert composer_marks() == 2
    page.locator('#bracket-menu').evaluate('el=>el.remove()')
    settle()
    assert pinned() == body
    execute("""globalThis.scans = 0;
        const queryAll = document.querySelectorAll;
        document.querySelectorAll = function(selector) {
            if (selector.includes('data-app-shell-active-page')) scans++;
            return queryAll.call(this, selector);
        }; true""")
    for y in (1e6, 800, 320, 0, 1e6):
        page.locator("#history").evaluate("(e,y)=>e.scrollTop=y", y)
        settle()
        assert pinned() == body
    assert execute('scans') == 0
    execute("delete document.querySelectorAll")
    assert page.locator('[data-cas-ornament]').evaluate_all("els=>els.every(e=>getComputedStyle(e).pointerEvents==='none')")
    shot("thread")
    # Desktop overlays an absolute footer on the scrolling transcript. A
    # high-contrast stripe at the first column catches both the old dimmed
    # links above the rim and the text that leaked under its rounded corner.
    page.evaluate("""() => {
        const history=document.querySelector('#history');
        const dock=document.querySelector('.dock');
        const shell=dock.parentElement;
        shell.style.position='relative';
        dock.style.cssText='position:absolute;inset:auto 0 0;z-index:20';
        history.style.position='relative';
        history.scrollTop=320;
        const r=dock.querySelector('[data-composer-body]').getBoundingClientRect();
        const box=history.getBoundingClientRect();
        const row=document.createElement('div');
        row.id='scroll-sample';
        row.style.cssText='position:absolute;left:'+(r.left-box.left)+'px;top:'+
            (r.top-box.top+history.scrollTop-36)+'px;width:360px;height:60px;'+
            'background:linear-gradient(to right,#80c0ff 5px,#101a2b 5px);padding-left:12px;line-height:30px';
        row.innerHTML='<a href="#sample" style="color:#80c0ff">查看对话预览 · 查看侧栏效果</a><br>滚过输入框的下一行';
        history.append(row);
    }""")
    settle()
    edge = pinned()
    strip = page.screenshot(clip={"x":edge['x']+1, "y":edge['y']-32, "width":1, "height":38})
    pixels = page.evaluate("""async src=>{
        const img=new Image();
        img.src=src;
        await img.decode();
        const g=document.createElement('canvas').getContext('2d');
        g.drawImage(img,0,0);
        return [0,12,22,28,34].map(y=>[...g.getImageData(0,y,1,1).data].slice(0,3));
    }""", 'data:image/png;base64,'+b64encode(strip).decode('ascii'))
    assert pixels[:3] == [[128,192,255]]*3 and pixels[4] == [16,26,43], pixels
    assert 43 < pixels[3][2] < 255, pixels
    if shots:
        page.locator('#scroll-sample').evaluate("el=>el.style.cssText+=';background:#101a2b;padding-left:0'")
        page.screenshot(path=shots / 'thread-rim.png', clip={
            'x':edge['x']-132, 'y':edge['y']-56, 'width':edge['width']+162, 'height':edge['height']+68})
    page.evaluate("""() => {
        document.querySelector('#scroll-sample').remove();
        for(const selector of ['#history','.dock','.thread-scroll-container'])
            document.querySelector(selector).removeAttribute('style');
    }""")
    settle()
    if shots:
        page.screenshot(path=shots / "composer.png", clip={
            "x": body["x"] - 132, "y": body["y"] - 44,
            "width": body["width"] + 162, "height": body["height"] + 58,
        })
    page.evaluate("""() => {
        const top=document.querySelector("section [data-app-shell-fade]");
        const other=document.createElement("div");
        other.setAttribute("aria-hidden","true");
        other.dataset.appShellFade="true";
        top.after(other);
        document.querySelector("section [data-thread-composer-backdrop]").removeAttribute("data-thread-composer-backdrop");
    }""")
    settle()
    assert not count('[data-cas-part=headerFade],[data-cas-part=footerFade]')
    page.evaluate("""() => {
        document.querySelectorAll("section [data-app-shell-fade]")[1].remove();
        document.querySelector("section [data-pip-obstacle]").dataset.threadComposerBackdrop="true";
    }""")
    settle()
    assert fade_paints() == [top, bottom, solid, *masks]
    switch("原生")
    assert not composer_marks()
    native = fade_paints()
    assert native[0] == native[2] == 'rgb(24, 24, 24)' and native[3:] == ['none'] * 3
    switch("图书馆")
    # Match both inline thumbnails and an attachment row above the editor.
    page.evaluate("""async () => {
        const body = document.querySelector('section [data-composer-body]');
        const tray = document.createElement('div');
        tray.setAttribute('data-composer-attachments','');
        tray.setAttribute('data-visible-attachments','');
        tray.style.cssText = 'display:flex;align-items:start;height:130px;gap:6px';
        const thumb = new Image(120, 120);
        thumb.style.cssText = 'object-fit:cover;border-radius:10px';
        thumb.src = '../../themes/aobuta/assets/library.png';
        await thumb.decode();
        const close = document.createElement('button');
        close.id = 'remove-image';
        close.textContent = '×';
        close.onclick = () => tray.remove();
        tray.append(thumb, close);
        body.prepend(tray);
    }""")
    settle()
    photo = pinned()
    assert photo['y'] < body['y'] - 100
    if shots:
        page.screenshot(path=shots / "composer-photo.png", clip={
            "x": photo["x"] - 132, "y": photo["y"] - 44,
            "width": photo["width"] + 162, "height": photo["height"] + 58,
        })
    page.locator("#history").evaluate("e=>e.scrollTop=320")
    settle()
    assert pinned() == photo
    page.locator("#editor").evaluate("e=>e.style.minHeight='114px'")
    settle()
    assert pinned()["y"] < photo["y"] - 70
    page.evaluate("""() => {
        const body = document.querySelector('section [data-composer-body]');
        body.setAttribute('data-composer-expanded', '');
        body.before(document.querySelector('[data-visible-attachments]'));
    }""")
    settle()
    pinned()
    page.click("#remove-image")
    page.locator("#editor").evaluate("e=>e.style.minHeight=''")
    page.locator("section [data-composer-body]").evaluate("e=>e.removeAttribute('data-composer-expanded')")
    settle()
    assert pinned() == body
    assert page.locator("#editor").inner_text() == "保留这段草稿"
    page.locator('footer').evaluate("e=>e.setAttribute('data-thread-footer-opaque','')")
    settle()
    assert not composer_marks()
    page.locator('footer').evaluate("e=>e.removeAttribute('data-thread-footer-opaque')")
    settle()
    pinned()
    page.evaluate("document.querySelector('[data-composer-trailing-controls] button').style.display = 'none'")
    settle()
    assert not count('[data-cas-ornament=send]')
    page.evaluate("document.querySelector('[data-composer-trailing-controls] button').style.display = ''")
    settle()
    pinned()
    page.locator("section [data-composer-body]").evaluate("e=>e.style.transform='translateY(-22px)'")
    settle()
    assert pinned()["y"] == body["y"] - 22
    page.locator("section [data-composer-body]").evaluate("e=>e.style.transform=''")
    page.evaluate("document.querySelector('#history').scrollTop = 320")
    settle()
    pinned()
    page.locator("pre").evaluate("""el=>{const r=new Range();r.selectNodeContents(el);
        const s=getSelection();s.removeAllRanges();s.addRange(r)}""")
    assert page.evaluate("getSelection().toString()") == "+ new line\n- old line"
    page.evaluate("document.querySelector('[role=dialog]').hidden=false")
    settle()
    assert not page.locator('[data-cas-picker]').is_visible() and count("[data-cas-ornament]") == 0
    page.evaluate("document.querySelector('[role=dialog]').hidden=true;document.querySelector('#panel').hidden=false")
    settle()
    art = page.locator("[data-cas-art]").bounding_box()
    assert art["x"] + art["width"] <= page.locator("#panel").bounding_box()["x"] + 1
    assert count('#panel [data-cas-part]') == 0
    assert page.locator('#panel [data-app-shell-fade]').evaluate("e=>getComputedStyle(e).color") == 'rgb(24, 24, 24)'
    page.evaluate("document.querySelector('#panel').hidden=true")
    for width in (1920, 1380, 1180, 1050, 880, 1706):
        page.set_viewport_size({"width": width, "height": 830})
        settle()
        check_perch()
        if width == 1180:
            assert 50 <= page.locator('[data-cas-ornament=composer]').bounding_box()['width'] < 84
        r = page.locator('article').bounding_box()
        edge = page.locator('[data-cas-art]').evaluate("e=>parseFloat(e.style.getPropertyValue('--cas-edge'))")
        assert abs(edge + 260 - r["x"] - r["width"]) < 1
        if width < 1100:
            assert not page.locator('[data-cas-art] img').is_visible()
            assert fade_paints()[3:] == ['none'] * 3
        original = bounds()
        switch("原生")
        assert original == bounds()
        switch("图书馆")
        assert original == bounds()
    # Updates may reuse existing elements and drop or rename a single marker.
    # Exercise attribute-only mutations without relying on a resize or scrolling.
    for selector, attr in [
        ("header", "data-app-shell-titlebar"),
        ("section", "data-app-shell-focus-area"),
        ("article", "data-mcp-app-portal-target"),
        ("footer", "data-thread-scroll-footer"),
        ("section [data-composer-body]", "data-composer-body"),
        (".thread-scroll-container", "data-pip-anchor-host"),
    ]:
        # Keep the same DOM node even when its selector no longer matches.
        node = page.locator(selector).first.element_handle()
        previous = node.get_attribute(attr)
        assert previous is not None
        node.evaluate("(e,a)=>e.removeAttribute(a)", attr)
        settle()
        assert not count("[data-cas-part],[data-cas-style],[data-cas-art],[data-cas-ornament]"), attr
        assert not page.locator('[data-cas-picker]').is_visible()
        node.evaluate("(e,[a,v])=>e.setAttribute(a,v)", [attr, previous])
        settle()
        assert count('[data-cas-art=thread]') == 1, attr
        assert page.locator("#editor").inner_text() == "保留这段草稿"
    page.evaluate("""() => {
        const header = document.querySelector('header');
        const other = document.createElement("header");
        other.setAttribute("data-app-shell-titlebar", "");
        header.after(other);
    }""")
    settle()
    assert not count('[data-cas-part],[data-cas-art]')
    page.evaluate("document.querySelectorAll('header')[1].remove()")
    settle()
    assert count('[data-cas-art=thread]') == 1
    # When markers become ambiguous, unpaint. Resume when only one known page is present.
    page.evaluate("document.body.append(window.secondPage)")
    settle()
    assert not count("[data-cas-part],[data-cas-art]")
    page.evaluate("window.secondPage.remove()")
    settle()
    assert count('[data-cas-art=thread]') == 1
    page.evaluate("document.documentElement.dataset.theme='light'")
    settle()
    assert not count("[data-cas-part],[data-cas-art]")
    page.evaluate("document.documentElement.dataset.theme='dark'")
    settle()
    assert count("[data-cas-art]") == 1

    # The dock lives outside the main focus area. Its header slot is not a pane.
    page.evaluate("""() => {
        document.getElementById('page').style.cssText = '--side:285px;--column:768px';
        summary();
        document.querySelector('header').insertAdjacentHTML('beforeend',
            '<div data-app-shell-focus-area="right-panel" style="width:26px;height:24px"></div>');
    }""")
    settle()
    assert count('#summary[data-cas-part=summaryScenic] [data-cas-part=summary]') == 1
    assert count('#summary [data-cas-part=summaryRow]') == 2
    assert count('#summary [data-cas-part=summaryHeading]') == 2
    assert painted_icons() == ['branch', *nav_icons]
    assert page.locator('[data-cas-art] img').is_visible()
    assert page.locator('#summary').evaluate("""dock=>{
        const card=dock.querySelector('[data-summary-panel-variant]'), head=card.querySelector('header');
        const ground=getComputedStyle(dock).backgroundColor;
        return getComputedStyle(dock).backgroundImage.includes('blob:') &&
            ground === getComputedStyle(card).backgroundColor &&
            ground === getComputedStyle(head).backgroundColor &&
            ground === getComputedStyle(head, '::before').backgroundColor;
    }""")
    before = page.evaluate('clicks')
    page.locator('#summary button').first.click()
    assert page.evaluate('clicks') == before + 1
    shot('summary')
    page.locator('#summary [data-summary-panel-variant]').evaluate("e=>e.style.height='100%'")
    settle()
    assert count('#summary[data-cas-part=summaryDock]') == 1
    assert page.locator('#summary').evaluate("e=>getComputedStyle(e).backgroundImage==='none'")
    page.locator('#summary [data-summary-panel-variant]').evaluate("e=>e.style.height=''")
    settle()
    for width in [420, 260, 300]:
        page.evaluate("""w=>{
            document.querySelector('#summary').style.width=w+'px';
            document.querySelector('section').style.right=w+'px';
        }""", width)
        settle()
        art = page.locator('[data-cas-art]').bounding_box()
        assert abs(art['x'] + art['width'] - page.locator('#summary').bounding_box()['x']) < 1
    original = bounds()
    switch('原生')
    assert not count('[data-cas-part]') and original == bounds()
    switch('图书馆')
    assert original == bounds()
    page.evaluate("""() => {
        const side = document.getElementById('summary');
        side.removeAttribute('data-app-shell-focus-area');
        side.removeAttribute('data-pip-obstacle');
        side.dataset.threadSummaryCardHost = 'true';
        side.style.cssText = 'top:64px;right:12px;height:185px';
        document.querySelector('section').style.right = '';
    }""")
    settle()
    assert not count('[data-cas-part=summaryDock],[data-cas-part=summaryScenic]')
    assert count('[data-cas-part=summary]') == 1
    page.locator('#summary').evaluate("e=>e.inert=true")
    settle()
    assert not count('[data-cas-part=summary]')
    page.evaluate("document.getElementById('summary').remove(); newTab()")
    settle()
    assert count('[data-cas-part=newTab]') == count('[data-cas-part=newTabField]') == 1
    assert count('[data-cas-part=newTabTile]') == 4 and count('[data-cas-part=newTabResult]') == 1
    assert count('[data-cas-part=sideThread]') == count('[data-cas-part=sideProject]') == 2
    assert page.locator('[aria-current=page]').evaluate("el=>getComputedStyle(el).backgroundImage.includes('gradient')")
    assert page.locator('[data-cas-part=newTabSearch]').evaluate("""el=>{
        const desk=getComputedStyle(el,'::before');
        return desk.pointerEvents==='none' && desk.backgroundImage.includes('blob:') &&
            parseFloat(desk.height)<el.offsetTop;
    }""")
    assert not count('[data-cas-ornament=perch],[data-cas-ornament=composer]')
    peek = page.locator('[data-cas-ornament=peek]').bounding_box()
    composer = bounds()[3]
    assert peek['x']>=285 and 0<peek['x']+peek['width']-composer['left']<=6.2
    assert peek['y']>=composer['top'] and peek['y']+peek['height']<=composer['bottom']
    shot('new-tab')
    if shots:
        page.screenshot(path=shots / 'workspace-panel.png',clip={'x':948,'y':110,'width':648,'height':486})
        page.screenshot(path=shots / 'peek.png',clip={'x':285,'y':composer['top']-10,
            'width':553,'height':composer['height']+22})
    query=page.locator('#workspace input')
    query.fill('测试输入')
    assert page.locator('[data-cas-part=newTabField]').evaluate("el=>getComputedStyle(el).boxShadow.includes('216, 135, 158')")
    before=page.evaluate('clicks')
    page.locator('#workspace .grid button').first.click()
    assert page.evaluate('clicks')==before+1
    layout=bounds()
    switch('原生')
    assert layout==bounds() and not count('[data-cas-part]') and query.input_value()=='测试输入'
    switch('图书馆')
    assert layout==bounds() and query.input_value()=='测试输入'
    page.evaluate("""() => {
        document.querySelector('#workspace').style.width='332px';
        document.querySelector('section').style.right='332px';
    }""")
    settle()
    check_perch()
    assert not count('[data-cas-ornament=peek]')
    assert page.locator('#workspace').evaluate("e=>e.scrollWidth<=e.clientWidth")
    shot('new-tab-narrow')
    page.locator('[data-new-tab-scroll-root]').evaluate("e=>e.removeAttribute('data-new-tab-scroll-root')")
    settle()
    assert not count('#workspace [data-cas-part]')
    page.evaluate("document.getElementById('workspace').remove();document.querySelector('section').style.right='';dot()")
    settle()
    assert execute(f"globalThis.__codexAnimeSkinV1.pulse('{SESSION}')") == 'dot'
    assert count('[data-cas-art=dot]') == count('.message-list[data-cas-part=reader]') == 1
    assert count('[data-cas-part=dotRoot]') == 1 and composer_marks() == 3
    assert painted_icons() == nav_icons
    check_hover()
    assert page.evaluate("window.originalEditor === document.querySelector('#editor')")
    assert page.locator("#editor").inner_text() == "保留这段草稿"
    def dot_paint():
        check_perch()
        assert page.locator('[data-cas-art=dot] img').is_visible()
        assert count('[data-cas-part=dotOutgoing]') == count('[data-cas-part=dotIncoming]') == 2
        assert count('[data-cas-ornament=rimFade]') == 0
        assert count('[data-cas-part=headerFade]') == 2
        assert page.locator('.profile-fade').evaluate("""el=>{
            const style=getComputedStyle(el);
            return style.color==='rgb(16, 26, 43)' && style.backgroundImage.includes(style.color) &&
                style.maskImage!=='none' && style.pointerEvents==='none';
        }""")
        assert page.evaluate("""() => {
            const find = part=>document.querySelector('[data-cas-part="'+part+'"]');
            const css = part=>getComputedStyle(find(part));
            const edge = find('dotSurface').getBoundingClientRect().right;
            const rect = document.querySelector('[data-cas-art]').getBoundingClientRect();
            const offset = parseFloat(document.querySelector('[data-cas-art]').style.getPropertyValue('--cas-edge'));
            return Math.abs(edge-rect.left-offset)<1 && rect.right-edge>176 &&
              css('dotOutgoing').backgroundColor!=='rgb(0, 164, 252)' &&
              css('dotIncoming').backgroundColor==='rgb(27, 39, 58)' &&
              css('dotSurface').borderRadius==='9999px' && css('dotSurface').backgroundColor==='rgb(27, 39, 58)' &&
              css('dotBody').backgroundColor==='rgba(0, 0, 0, 0)' &&
              css('dotSend').backgroundColor==='rgb(216, 135, 158)' &&
              css('dotBadge').backgroundColor==='rgb(27, 39, 58)' &&
              css('dotBackdrop').backgroundImage.includes('rgb(16, 26, 43)') &&
              css('dotBackdrop').maskImage!=='none' && css('headerFade').color==='rgb(16, 26, 43)' &&
              css('dotWrap').borderBottomColor==='rgba(0, 0, 0, 0)';
        }""")
    dot_paint()
    dot_bounds = bounds()
    switch('原生')
    assert not count('[data-cas-part]') and dot_bounds == bounds()
    assert page.locator('.profile-fade').evaluate("e=>getComputedStyle(e).color") == 'rgb(24, 24, 24)'
    assert page.locator('.self .message-bubble').first.evaluate("e=>getComputedStyle(e).backgroundColor") == 'rgb(0, 164, 252)'
    switch('图书馆')
    dot_paint()
    assert dot_bounds == bounds()
    shot('dot')
    # At the native scroll limit, the final two-line bubble ends just 16px
    # above the pill. Neither the backdrop nor any sticker can cover it.
    page.evaluate("""() => {
        const list=document.querySelector('.message-list');
        const messages=list.querySelectorAll('.message-bubble');
        window.shortMessages=Array.from(messages,el=>el.innerHTML);
        messages[0].innerHTML='周末可以沿着海岸骑车吗？想在日落之前坐上回程的电车。<br><br>' +
          '我们有几个想法，麻烦帮我看看怎么排比较顺路。<br><br>' +
          '上午先去图书馆还书，再从西门出发。<br>午饭就在车站旁边的面馆吃。<br><br>' +
          '下午如果天气好，想去拍几张海边的照片。当地有能靠近岸边的自行车道吗？<br><br>' +
          '同行的朋友第一次来这里，想看看沿海的风景。<br>最好是有地方休息、可以随时停下来的路线。<br><br>' +
          '另外，附近有没有自行车租赁点？我们希望能在车站附近还车。';
        messages[1].innerHTML='可以。建议在西门取车，沿河向南骑。过了河口的桥就能看到海。<br><br>' +
          '去程可以在灯塔下休息。那里有一小片草坪，车子可以锁在堤坝旁的停车架上。';
        messages[2].innerHTML='我把路上想去的地方记下来了。<br><br>老车站和书店<br>河堤步道<br>灯塔旁的草坪<br>' +
          '海边的观景台<br><br>如果时间不够，可以少去一个地方。';
        messages[3].innerHTML='可以把书店放在回程，按剩下的时间决定要不要进去。<br>从观景台到车站还要十五分钟，记得给还车留点时间。';
        const earlier=document.createElement('div');
        earlier.id='earlier';
        earlier.style.height='850px';
        list.prepend(earlier);
        const scroller=list.parentElement;
        scroller.scrollTop=scroller.scrollHeight;
    }""")
    settle()
    dot_paint()

    def check_dot_bottom():
        assert page.evaluate("""() => {
            const rect=sel=>document.querySelector(sel).getBoundingClientRect();
            const last=rect('.message-row:last-child .message-bubble');
            const pill=rect('[data-cas-part=dotSurface]');
            const cat=rect('[data-cas-ornament=composer]');
            const scroller=document.querySelector('.messages-scroll');
            return Math.abs(scroller.scrollHeight-scroller.clientHeight-scroller.scrollTop)<1 &&
              Math.abs(pill.top-last.bottom-16)<1 && rect('.from-surface').top>=last.bottom &&
              cat.right<=Math.min(pill.left,rect('.message-list').left)-10 && cat.top>=pill.top &&
              cat.bottom<=pill.bottom &&
              [...document.querySelectorAll('[data-cas-ornament]')].every(node=>{
                const r=node.getBoundingClientRect();
                return r.left>=last.right || r.right<=last.left || r.bottom<=last.top || r.top>=last.bottom;
              });
        }""")

    check_dot_bottom()
    shot('dot-long')
    if shots:
        pill=page.locator('[data-cas-part=dotSurface]').bounding_box()
        page.screenshot(path=shots / 'dot-rim.png', clip={
            'x':pill['x']-132, 'y':pill['y']-60, 'width':pill['width']+162, 'height':pill['height']+74})
    page.set_viewport_size({"width": 1150, "height": 830})
    settle()
    assert count('[data-cas-art=dot]') == 1 and not count('[data-cas-ornament=composer],[data-cas-ornament=rimFade]')
    check_perch()
    page.set_viewport_size({"width": 1706, "height": 830})
    page.evaluate("""() => {
        const list=document.querySelector('.message-list');
        list.querySelector('#earlier').remove();
        list.querySelectorAll('.message-bubble').forEach((el,i)=>el.innerHTML=window.shortMessages[i]);
        delete window.shortMessages;
        list.parentElement.scrollTop=0;
    }""")
    settle()
    # Exercise the real full-width host with a scrolling transcript and
    # transient UI. The skin leaves card surfaces and inline accents intact.
    page.evaluate("""() => {
        const list=document.querySelector('.message-list');
        list.insertAdjacentHTML('beforeend','<div id="extra"><div class="message-row">' +
            '<div class="message-bubble-surface"><div class="message-bubble" data-option-picker-choice></div>' +
            '<div class="message-bubble"><div data-orbit-message-parts></div></div></div></div>' +
            '<div style="height:1300px"></div></div>');
        const scroller=document.querySelector('.messages-scroll');
        scroller.scrollTop=128;
    }""")
    settle()
    assert not count('#extra [data-cas-part]')
    assert page.locator('.conversation-viewport').evaluate("""el => {
        const fade=getComputedStyle(el,'::after');
        return fade.pointerEvents==='none' && fade.height==='112px' &&
          fade.backgroundImage.includes('rgb(16, 26, 43)') &&
          el.querySelector('.messages-scroll').scrollTop===128;
    }""")
    page.locator('#editor').evaluate("e=>e.style.minHeight='88px'")
    settle()
    dot_paint()
    assert page.locator('[data-cas-ornament=composer]').bounding_box()['y'] == bounds()[3]['top'] + 5
    page.locator('#editor').evaluate("e=>e.style.minHeight=''")
    page.locator('#extra').evaluate("e=>e.remove()")
    settle()
    page.evaluate('summary(true)')
    settle()
    assert count('#summary [data-dot-sidebar][data-cas-part=summary]') == 1
    shot('dot-sidebar')
    page.set_viewport_size({"width": 980, "height": 740})
    settle()
    assert not page.locator('[data-cas-art] img').is_visible() and not composer_marks()
    page.set_viewport_size({"width": 1706, "height": 830})
    page.evaluate("document.getElementById('summary').remove(); document.querySelector('section').style.right = ''")
    settle()
    for selector, attr in [('[data-dot-composer]', 'data-dot-composer'), ('.message-list', 'class'),
                           ('.messaging-root', 'class'), ('.thread-pane', 'class')]:
        node = page.locator(selector).element_handle()
        previous = node.get_attribute(attr)
        node.evaluate("(e,a)=>e.removeAttribute(a)", attr)
        settle()
        assert not count('[data-cas-art],[data-cas-part]'), selector
        node.evaluate("(e,[a,v])=>e.setAttribute(a,v)", [attr, previous])
        settle()
        assert count('[data-cas-art=dot]') == 1
    page.evaluate("""() => {
        const host = document.querySelector('[data-dot-composer]');
        window.duplicate = host.cloneNode(false);
        duplicate.style.height = '60px';
        host.after(duplicate);
    }""")
    settle()
    assert not count('[data-cas-art],[data-cas-part]')
    page.evaluate("duplicate.remove(); document.querySelector('.messaging-root').dataset.floating = 'true'")
    settle()
    assert not count('[data-cas-art],[data-cas-part]')
    page.evaluate("delete document.querySelector('.messaging-root').dataset.floating")
    settle()
    assert count('[data-cas-art=dot]') == 1
    page.emulate_media(forced_colors='active')
    settle()
    assert not count('[data-cas-art],[data-cas-part]')
    page.emulate_media(forced_colors='none')
    settle()
    assert count('[data-cas-art=dot]') == 1
    # In embedded chats the scroll region has its own thread pane. The
    # sibling footer must still belong to the same outer Dot pane.
    page.evaluate("""() => {
        const root = document.querySelector('.messaging-root');
        const pane = document.createElement('main');
        pane.className = 'thread-pane';
        const footer = document.createElement('div');
        footer.className = 'conversation-footer';
        footer.append(root.querySelector('.composer-wrap'));
        root.before(pane);
        pane.append(root, footer);
    }""")
    settle()
    assert count('[data-cas-art=dot]') == 1
    dot_paint()
    page.locator('.conversation-footer').evaluate("e=>e.classList.add('reply-chain-composer')")
    settle()
    assert not count('[data-cas-art],[data-cas-part]')
    page.locator('.conversation-footer').evaluate("e=>e.classList.remove('reply-chain-composer')")
    settle()
    assert count('[data-cas-art=dot]') == 1
    assert not execute("globalThis.__codexAnimeSkinV1.remove('other')")
    assert execute(f"globalThis.__codexAnimeSkinV1.remove('{SESSION}')")
    settle()
    assert not count("[data-cas-part],[data-cas-art],[data-cas-style],[data-cas-picker],[data-cas-ornament]")
    assert execute(source) == "dot"
    # Expire the lease in the isolated world only.
    execute("globalThis.originalNow = Date.now; true")
    execute("Date.now=()=>9999999999999")
    page.locator("[data-cas-picker]").wait_for(state="detached")
    assert count("[data-cas-part],[data-cas-art],[data-cas-ornament]") == 0
    execute("Date.now=originalNow; true")
    assert execute(source) == 'dot'
    settle()
    assert count('[data-cas-picker]') == count('[data-cas-art]') == 1
    assert execute(f"globalThis.__codexAnimeSkinV1.remove('{SESSION}')")
    assert count('[data-cas-part],[data-cas-picker],[data-cas-style]') == 0
    assert not errors
    context.close()
    print("PASS renderer: home, Work, Dot, summary dock and overlay, geometry, menus, routes, cleanup and lease")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--browser")
    parser.add_argument("--shots", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw:
        chromium = pw.chromium.launch(executable_path=chromium_binary(pw, args.browser), headless=True)
        try:
            check(chromium, args.shots)
        finally:
            chromium.close()
