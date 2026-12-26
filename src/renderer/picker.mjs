// Independent shadow root. Opening/closing the menu never replaces a Codex control.
export function makePicker(doc, theme, icon, onChange) {
  const host = doc.createElement('div');
  host.setAttribute('data-cas-picker', '');
  host.style.cssText = 'position:fixed;z-index:2147483000;display:none;-webkit-app-region:no-drag';
  const shadow = host.attachShadow({ mode: 'open' });
  const css = doc.createElement('style');
  css.textContent = `
    :host{color-scheme:dark;contain:layout;font:13px "Segoe UI","Microsoft YaHei UI",sans-serif}
    button{font:inherit;color:inherit;background:none;cursor:pointer;display:flex;align-items:center;
      gap:5px;border:0;border-radius:8px;padding:0 8px;width:100%;height:100%;box-sizing:border-box}
    .trigger,.menu{background:var(--panel);color:var(--ink);border:1px solid #ffffff22;border-radius:10px}
    button:hover,[aria-checked=true]{background:#ffffff13}
    button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
    img{width:19px;pointer-events:none}
    .menu{position:absolute;top:calc(100% + 6px);padding:5px;width:130px;box-shadow:0 8px 24px #0004}
    .menu button{height:34px}
    [aria-checked=true]::after{content:"✓";color:var(--accent);margin-left:auto}
    [hidden]{display:none!important}
  `;
  const trigger = doc.createElement('button');
  trigger.className = 'trigger';
  trigger.type = 'button';
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.title = theme.title;
  const menu = doc.createElement('div');
  menu.className = 'menu';
  menu.hidden = true;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', theme.title);
  const items = [theme.scene.label, '原生'].map((label, index) => {
    const el = doc.createElement('button');
    el.type = 'button';
    el.textContent = label;
    el.setAttribute('role', 'menuitemradio');
    el.addEventListener('click', () => {
      close(true);
      onChange(index === 0);
    });
    menu.append(el);
    return el;
  });
  shadow.append(css, trigger, menu);
  const image = doc.createElement('img');
  image.src = icon;
  image.alt = '';
  let enabled = true;
  function reflect(active, compact) {
    enabled = active;
    const name = items[Number(!enabled)].textContent;
    host.style.setProperty('--panel', enabled ? theme.palette.panel : '#262626');
    host.style.setProperty('--ink', enabled ? theme.palette.ink : '#f8f8f8');
    host.style.setProperty('--accent', enabled ? theme.palette.accent : '#b7c8e0');
    trigger.setAttribute('aria-label', '切换主题 · ' + name);
    trigger.replaceChildren(...(enabled ? [image] : []), compact ? (enabled ? '' : '◉') : name + ' ﹀');
    items.forEach((el, index) => el.setAttribute('aria-checked', String(index === Number(!enabled))));
  }
  function close(focus = false) {
    if (menu.hidden) return;
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (focus) trigger.focus({ preventScroll: true });
  }
  function open() {
    menu.style.right = host.getBoundingClientRect().right < 150 ? 'auto' : '0';
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    items[Number(!enabled)].focus({ preventScroll: true });
  }
  trigger.addEventListener('click', () => menu.hidden ? open() : close(true));
  shadow.addEventListener('keydown', event => {
    if (event.key === 'Tab') { close(true); return; }
    if (event.key === 'Escape') close(true);
    else if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
      if (menu.hidden) open();
      else items[event.key === 'Home' ? 0 : event.key === 'End' ? 1 :
        Number(shadow.activeElement === items[0])].focus();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  });
  const outside = event => { if (!event.composedPath().includes(host)) close(); };
  doc.addEventListener('pointerdown', outside, true);
  doc.body.append(host);
  let lastKey;
  return {
    update(slot, active) {
      if (!slot) {
        close();
        host.style.display = 'none';
        return;
      }
      host.style.display = 'block';
      for (const [key, value] of Object.entries(slot)) host.style[key] = value + 'px';
      const key = active + ':' + slot.width;
      if (lastKey !== key) reflect(active, slot.width < 90);
      lastKey = key;
    },
    destroy() {
      doc.removeEventListener('pointerdown', outside, true);
      host.remove();
    }
  };
}
