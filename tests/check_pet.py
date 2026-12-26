"""Exercise the real overlay renderer in offline Chromium, with no personal artwork in the project."""
import hashlib
import base64
import os
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright
from browser_support import chromium_binary

ROOT = Path(__file__).resolve().parents[1]
code = subprocess.check_output(['node', '--input-type=module', '-e',
    "import {installPet} from './src/runtime/pet.mjs'; process.stdout.write(installPet.toString())"],
    cwd=ROOT, encoding='utf8')
pet = 'pet_' + 'a' * 32
url = 'https://cdn.oaiusercontent.com/files/test.png'
key = hashlib.sha256((pet + '\n' + url).encode()).hexdigest()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=chromium_binary(pw, None))
    page = browser.new_page(offline=True)
    page.set_default_timeout(4000)
    page.goto((ROOT / 'tests/fixtures/desktop.html').as_uri())
    page.set_content('<div id="sprite" style="width:96px;height:104px;background-size:800% 1100%"></div>')
    page.evaluate('''([pet,url]) => {
        sprite.dataset.codexPetId = pet;
        sprite.style.backgroundImage = 'url("' + url + '?sig=a")';
    }''', [pet, url])
    if os.environ.get('CAS_TEST_PNG'):
        png = base64.b64encode(Path(os.environ['CAS_TEST_PNG']).read_bytes()).decode()
    else:
        png = page.evaluate('''() => {
            const c=document.createElement("canvas"); c.width=1536; c.height=2288;
            c.getContext("2d").fillRect(0,0,c.width,c.height);
            return c.toDataURL().split(",")[1]
        }''')
    run = 'params => (' + code + ')(location.href,"' + '1'*32 + '",params,true)'
    assert not page.evaluate(run, dict(key=key, data=png[:80]))
    assert page.evaluate(run, dict(key=key, data=png))
    visible = 'getComputedStyle(sprite).backgroundImage.startsWith(\'url("blob:\')'
    page.wait_for_function(visible)
    page.evaluate("sprite.style.backgroundPosition='40% 60%'")
    assert page.evaluate(visible)
    assert page.evaluate("getComputedStyle(sprite).backgroundPosition") == '40% 60%'
    for other in [url + '?sig=b', url + '.new', url]:
        page.evaluate('url => sprite.style.backgroundImage = "url("+url+")"', other)
        page.wait_for_function(('!' if other.endswith('.new') else '') + visible)
    page.evaluate("sprite.dataset.codexPetId='codex'")
    page.wait_for_function('!' + visible)
    page.evaluate("id=>sprite.dataset.codexPetId=id", pet)
    page.wait_for_function(visible)
    page.evaluate('''() => { const el = sprite.cloneNode(true);
        el.removeAttribute('data-cas-pet'); sprite.replaceWith(el); }''')
    page.wait_for_function(visible)
    page.evaluate('globalThis.__casPet.remove()')
    assert not page.evaluate(visible)
    assert page.evaluate('getComputedStyle(sprite).backgroundImage.includes("test.png")')
    browser.close()
print('PASS offline, truncated image, refresh, animation, asset change, pet switch, remount, cleanup')
