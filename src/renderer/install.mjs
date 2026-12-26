// Reversible decoration of the active document. No application storage or message access.
// The foreground session refreshes a short lease. If it disappears the document cleans itself.
export async function installSkin(payload, session, deps, enabled = true) {
  const { inspectCodex, sceneGeometry, freeSlot, makePicker } = deps;
  const { selectors, theme, css, resources, icons = {} } = payload;
  const root = document.documentElement;
  const key = '__codexAnimeSkinV1';
  if (globalThis[key]) return 'occupied';
  const urls = new Map();
  const art = document.createElement('div');
  const sheet = document.createElement('style');
  const marked = new Map();
  const ornaments = new Map();
  const observed = new Set();
  const owned = new Set([art, sheet]);
  let frame, observer, resize, picker, timer, fadeRule, trackedColumn, snapshot, stopped = false;
  const placement = new MutationObserver(schedule);
  const contrast = matchMedia('(forced-colors: active)');
  let status = 'loading', deadline = Date.now() + 12000;

  function setMarks(desired) {
    for (const [el, role] of marked) {
      if (desired.get(el) === role) continue;
      if (el.dataset.casPart === role) delete el.dataset.casPart;
      marked.delete(el);
    }
    for (const [el, role] of desired) {
      if (!el || marked.has(el) || el.hasAttribute('data-cas-part')) continue;
      el.dataset.casPart = role;
      marked.set(el, role);
    }
  }

  function unpaint() {
    setMarks(new Map());
    for (const node of ornaments.values()) node.remove();
    art.remove();
    sheet.remove();
  }

  function dispose(reason = 'removed') {
    if (stopped) return;
    stopped = true;
    status = reason;
    clearInterval(timer);
    cancelAnimationFrame(frame);
    observer?.disconnect();
    placement.disconnect();
    resize?.disconnect();
    window.removeEventListener('resize', schedule);
    window.removeEventListener('pagehide', unload);
    document.removeEventListener('scroll', queueFrame, true);
    contrast.removeEventListener('change', schedule);
    picker?.destroy();
    unpaint();
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();
    if (globalThis[key] === control) delete globalThis[key];
  }

  const unload = () => dispose('navigation');
  const control = {
    pulse(id) {
      if (id !== session || stopped) return 'unavailable';
      if (Date.now() >= deadline) { dispose('expired'); return 'expired'; }
      deadline = Date.now() + 12000;
      return status;
    },
    remove(id) {
      if (id !== session) return false;
      dispose();
      return true;
    }
  };
  globalThis[key] = control;
  timer = setInterval(() => { if (Date.now() >= deadline) dispose('expired'); }, 500);

  function place(el, x, y, width, height) {
    const coords = { left: x, top: y, width, height };
    for (const [prop, value] of Object.entries(coords)) {
      const next = Math.round(value * 10) / 10 + 'px';
      if (el.style[prop] !== next) el.style[prop] = next;
    }
  }

  function decorate(ctx, geo, scenicDock) {
    const shown = new Set();
    const popups = ctx.popups.map(el => el.getBoundingClientRect());
    const clear = (x, y, w, h) => x >= 0 && y >= 0 && x + w <= innerWidth && y + h <= innerHeight &&
      !popups.some(r => r.left < x + w && r.right > x && r.top < y + h && r.bottom > y);
    const put = (name, x, y, w, h) => {
      const img = ornaments.get(name);
      if (!img || !clear(x, y, w, h)) return;
      place(img, x, y, w, h);
      if (!img.isConnected) document.body.append(img);
      shown.add(name);
    };
    const rect = el => el?.getBoundingClientRect();
    if (!ctx.blocked && !ctx.busy) {
      const side = rect(ctx.sidebar);
      if (side?.width > 165) {
        const item = rect(ctx.newChat);
        if (item?.height > 23) put('newChat', item.right - 44, item.top, 30, 28);
        // Only draw in empty sidebar space. Leave menu rows and the account controls clear.
        const space = { left: side.left + 8, top: side.bottom - 194, width: side.width - 16, height: 126 };
        const busy = [...ctx.sidebar.querySelectorAll('a,button,[role="button"],[role="treeitem"],input,h2')]
          .some(el => {
            const r = rect(el);
            return r.width && r.bottom > space.top && r.top < space.top + space.height;
          });
        if (!scenicDock && side.height > 680 && !busy) put('sidebar', space.left, space.top, space.width, space.height);
      }
      if (ctx.body) decorateEditor();
    }
    for (const [name, el] of ornaments) if (!shown.has(name)) el.remove();

    function decorateEditor() {
      const body = rect(ctx.dotSurface || ctx.body);
      const roomy = geo.height > 415 && geo.width > 530;
      const covered = [ctx.panel, ctx.summary, ctx.dotPanel].some(el => {
        const r = rect(el);
        return r && r.left < body.right + 14 && r.right > body.left - 14 &&
          r.bottom > body.top - 36 && r.top < body.bottom;
      });
      if (!covered && !ctx.footerOverlay && ctx.mode !== 'home' &&
          geo.height > 300 && body.width > 260 && body.height >= 34 &&
          Math.min(body.left, rect(ctx.readerColumn).left) - geo.left < 74) {
        // A narrow split has room only for a head beside the editor. Its
        // two paws cross the border by at most six pixels.
        const size = Math.min(1, (body.left - geo.left - 1) / 20, body.height / 48);
        if (size >= .52) {
          put('peek', body.left - 20 * size, body.top + Math.min(20, (body.height - 48 * size) / 2),
            26 * size, 48 * size);
        }
      }
      if (roomy && !covered && !ctx.footerOverlay && body.width > 420) {
        // The composer stays pinned as the transcript scrolls behind it. Its
        // upper rim and trailing button are independent positioning anchors.
        let rim = body.top;
        for (const tray of ctx.attachmentTrays) {
          const row = rect(tray);
          if (row.height > 0 && row.top < body.top - 1 && row.right > body.left && row.left < body.right) {
            rim = Math.min(rim, row.top - 10);
          }
        }
        const home = ctx.mode === 'home';
        const limit = Math.max(geo.top, rect(ctx.header).bottom);
        if (!home) {
          // Keep the cat outside the scrolling text, even when the editor
          // and the transcript have different padding or column widths.
          const left = Math.min(body.left, rect(ctx.readerColumn).left);
          const width = Math.min(84, left - geo.left - 24);
          if (width >= 50 && body.top >= limit && body.height >= 34 && ornaments.has('composer')) {
            const x = left - width - 12;
            const y = body.top + Math.min(5, (body.height - 34) / 2);
            // The belly rests at y=36 of the 128x52 artwork. Let the paws
            // hang over the lip. Only the board stretches to the editor.
            const ledgeY = y + width * 35 / 128;
            const ledgeW = body.left - x + (ctx.dotSurface ? 4 : 1);
            const ledgeH = Math.min(16, body.bottom - ledgeY);
            const perch = ornaments.has('perch');
            if (!perch || clear(x, y, ledgeW, ledgeY + ledgeH - y)) {
              if (perch) put('perch', x, ledgeY, ledgeW, ledgeH);
              put('composer', x, y, width, width * 52 / 128);
            }
          }
        } else {
          const bar = rect(ctx.homeBar) || rect(ctx.host);
          const catTop = Math.min(bar.top, rim) - 36;
          if (catTop >= limit) put('composer', bar.left + 12, catTop, 102, 40);
        }
        const lift = ctx.mode === 'thread' && rim === body.top ? 8 : 12;
        if (rim - lift >= limit) put('bookmark', body.right - (ctx.dotSurface ? 59 : 40), rim - lift, 15, 22);
        const send = rect(ctx.send);
        if (send?.width > 16 && send.top >= body.top + (ctx.dotSend ? 7 : 10)) put('send', send.right - 19, send.top - 9, 17, 11);
      }
      if (ctx.mode === 'home' && roomy) {
        const hero = rect(ctx.hero);
        if (hero?.width > 0 && hero.width < 110) put('hero', hero.right - 5, hero.bottom - 27, 40, 32);
        const gap = geo.left + geo.width - body.right;
        if (geo.width > 1020 && gap > 155) {
          const w = Math.min(190, gap - 52);
          put('desk', geo.left + geo.width - w - 24, geo.top + geo.height - w * .45 - 26, w, w * .45);
        }
      }
    }
  }

  function slotFor(ctx) {
    if (!ctx?.header || ctx.blocked || ctx.popups.length) return null;
    const bar = ctx.header.getBoundingClientRect();
    const controls = ctx.header.querySelectorAll('button,a,input,select,[role="tab"],[role="button"],[data-app-shell-tab-controller],h1,h2');
    const occupied = Array.from(controls, el => el.getBoundingClientRect());
    return freeSlot(bar, occupied, 110, 30) || freeSlot(bar, occupied, 34, 28);
  }

  function render() {
    frame = 0;
    if (stopped) return;
    try {
      if (Date.now() >= deadline) return dispose('expired');
      // Scrolling moves anchors without changing which pane they belong to.
      // Remeasure positions, but avoid rescanning the whole transcript per frame.
      if (snapshot === undefined) snapshot = inspectCodex(document, selectors);
      const ctx = snapshot;
      // Native animations and the voice/send swap can move or reveal a
      // button without resizing the input. Observe only this column's styles.
      if (trackedColumn !== ctx?.composerColumn) {
        placement.disconnect();
        trackedColumn = ctx?.composerColumn;
        if (trackedColumn) placement.observe(trackedColumn, { subtree: true, attributes: true, attributeFilter: ['style'] });
      }
      const targets = new Set([root, ctx?.main, ctx?.focus, ctx?.header, ctx?.body,
        ctx?.composerColumn, ctx?.readerColumn, ctx?.sidebar, ctx?.panel, ctx?.summary, ctx?.homeBar,
        ctx?.summaryDock, ctx?.dotRoot, ctx?.dotPanel, ctx?.footerFade, ...(ctx?.popups || []),
        ctx?.newChat, ctx?.send, ctx?.hero, ctx?.host, ctx?.heading, ...(ctx?.attachmentTrays || [])].filter(Boolean));
      for (const old of observed) {
        if (!targets.has(old)) { resize.unobserve(old); observed.delete(old); }
      }
      for (const el of targets) if (!observed.has(el)) { resize.observe(el); observed.add(el); }

      const slot = slotFor(ctx);
      picker.update(slot, enabled);
      if (!ctx || !enabled) {
        unpaint();
        status = !enabled ? 'native' : 'suspended';
        return;
      }
      const main = ctx.main.getBoundingClientRect();
      let right = main.right;
      for (const pane of [ctx.panel, ctx.dotPanel]) {
        const panel = pane?.getBoundingClientRect();
        if (panel && panel.left > main.left && panel.left < right) right = panel.left;
      }
      const area = { left: main.left, top: main.top, width: right - main.left, height: main.height };
      const edge = Math.max(ctx.composerColumn?.getBoundingClientRect().right ?? main.right,
        ctx.readerColumn?.getBoundingClientRect().right ?? 0);
      const card = ctx.summary?.getBoundingClientRect();
      const dock = ctx.summaryDock?.getBoundingClientRect();
      const scenicDock = urls.has('sidebar') && dock && card && dock.width >= 224 &&
        dock.bottom - card.bottom >= 212 && !ctx.dotPanel;
      const workspace = ctx.mode === 'workspace';
      const geo = workspace ? null : sceneGeometry(area, edge, card, ctx.mode, theme.scene);
      if (!workspace && !geo) { unpaint(); status = 'suspended'; return; }

      const desired = new Map([...ctx.layers].map(el => [el, 'layer']));
      for (const role of ['sidebar', 'menuBar', 'header', 'reader', 'headerFade', 'footerFade',
        'dotRoot', 'dotPanel', 'dotWrap', 'dotBackdrop', 'dotSend', 'dotBadge', 'dotViewport',
        'summaryDock', 'summary']) {
        if (ctx[role]) desired.set(ctx[role], role);
      }
      for (const [node, role] of ctx.parts) desired.set(node, role);
      if (ctx.heading?.getBoundingClientRect().width >= 330) desired.set(ctx.heading, 'catalogTitle');
      if (ctx.footerFade && (ctx.busy || ctx.footerOverlay)) desired.set(ctx.footerFade, 'footerPassive');
      if (scenicDock) desired.set(ctx.summaryDock, 'summaryScenic');
      desired.set(ctx.main, 'surface');
      if (ctx.dotSurface) {
        desired.set(ctx.dotSurface, 'dotSurface');
        desired.set(ctx.body, 'dotBody');
      } else if (ctx.body && !ctx.busy) desired.set(ctx.body, 'composer');
      setMarks(desired);
      if (!sheet.isConnected) {
        document.head.append(sheet);
        // Scope the geometry to our removable sheet. Never write styles onto native elements.
        const rules = sheet.sheet;
        fadeRule = rules.cssRules[rules.insertRule('[data-cas-part="surface"] {}')].style;
        fadeRule.setProperty('--cas-window-art', 'url("' + urls.get('scene') + '")');
        // Paint a complete leading slot (including its hover state) or a single
        // SVG. Hide just its contents, retaining sizing, events and accessibility.
        for (const [name, selector] of Object.entries(icons)) {
          if (!urls.has(name)) continue;
          rules.insertRule('@media (forced-colors: none) { ' +
            selector + ' { background: url("' + urls.get(name) + '") center / contain no-repeat !important; } ' +
            selector + ' * { opacity: 0 !important; } }');
        }
        if (urls.has('sidebar')) {
          const rule = rules.insertRule('[data-cas-part="summaryScenic"] {}');
          rules.cssRules[rule].style.setProperty('--cas-coast', 'url("' + urls.get('sidebar') + '")');
        }
        if (urls.has('readingDesk')) {
          const rule = rules.insertRule('[data-cas-part="newTabSearch"], [data-cas-part="catalogTitle"] {}');
          rules.cssRules[rule].style.setProperty('--cas-reading-desk', 'url("' + urls.get('readingDesk') + '")');
        }
      }
      if (workspace) {
        // Standalone pages own scrolling and artwork. Drop any former chat
        // backdrop, but keep the same sheet, decoded icons and navigation.
        art.remove();
        decorate(ctx, null, false);
        status = ctx.mode;
        return;
      }
      const mask = ctx.reader && !geo.cropped
        ? 'linear-gradient(90deg, black ' + geo.edge + 'px, transparent ' + (geo.edge + geo.fade) + 'px)'
        : 'none';
      if (fadeRule.getPropertyValue('--cas-scroll-mask') !== mask) fadeRule.setProperty('--cas-scroll-mask', mask);
      const columnEnd = geo.cropped ? '100%' : geo.edge + 'px';
      if (fadeRule.getPropertyValue('--cas-column-end') !== columnEnd) fadeRule.setProperty('--cas-column-end', columnEnd);
      if (ctx.footerFade) {
        const offset = Math.min(0, ctx.body.getBoundingClientRect().top - ctx.footerFade.getBoundingClientRect().top);
        const rim = Math.floor(offset) + 'px';
        if (fadeRule.getPropertyValue('--cas-work-rim') !== rim) fadeRule.setProperty('--cas-work-rim', rim);
      }
      if (art.parentNode !== ctx.main) ctx.main.prepend(art);
      if (art.dataset.casArt !== ctx.mode) art.dataset.casArt = ctx.mode;
      art.toggleAttribute('data-cropped', geo.cropped);
      // Fixed descendants can have a transformed containing block in Desktop.
      place(art, geo.left, geo.top, geo.width, geo.height);
      const actual = art.getBoundingClientRect();
      if (Math.abs(actual.left - geo.left) > 1 || Math.abs(actual.top - geo.top) > 1) {
        place(art, 2 * geo.left - actual.left, 2 * geo.top - actual.top, geo.width, geo.height);
      }
      art.style.setProperty('--cas-edge', geo.edge + 'px');
      art.style.setProperty('--cas-fade', geo.fade + 'px');
      art.style.setProperty('--cas-art-height', geo.artHeight + 'px');
      decorate(ctx, geo, scenicDock);
      status = ctx.mode;
    } catch {
      dispose('render-error');
    }
  }

  function schedule() {
    snapshot = undefined;
    queueFrame();
  }

  function queueFrame() {
    if (!stopped && !frame) frame = requestAnimationFrame(render);
  }

  try {
    sheet.textContent = css;
    sheet.setAttribute('data-cas-style', '');
    art.setAttribute('aria-hidden', 'true');
    art.inert = true;
    art.style.setProperty('--cas-focus', theme.scene.focus.map(n => n * 100 + '%').join(' '));
    art.style.setProperty('--cas-task-opacity', theme.scene.threadOpacity);
    const pending = [];
    for (const [name, asset] of Object.entries(resources)) {
      const bytes = Uint8Array.from(atob(asset.data), c => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: asset.type }));
      urls.set(name, url);
      const img = document.createElement('img');
      img.alt = '';
      img.src = url;
      pending.push(img.decode());
      if (name === 'scene') art.append(img);
      else if (name !== 'picker' && name !== 'readingDesk' && !Object.hasOwn(icons, name)) {
        img.dataset.casOrnament = name;
        img.style.setProperty('--cas-surface', theme.palette.surface);
        img.setAttribute('aria-hidden', 'true');
        ornaments.set(name, img);
        owned.add(img);
      }
    }
    await Promise.all(pending);
    if (stopped) return status;
    picker = makePicker(document, theme, urls.get('picker'), value => { enabled = value; render(); });
    window.addEventListener('pagehide', unload, { once: true });
    window.addEventListener('resize', schedule);
    document.addEventListener('scroll', queueFrame, { capture: true, passive: true });
    contrast.addEventListener('change', schedule);
    resize = new ResizeObserver(schedule);
    observer = new MutationObserver(records => {
      for (const change of records) {
        if (change.type === 'childList' && [...change.addedNodes, ...change.removedNodes].every(n => owned.has(n))) continue;
        if (owned.has(change.target) || change.target.closest?.('[data-cas-picker]')) continue;
        schedule();
        break;
      }
    });
    // A shell update can reuse nodes while changing only the identifying
    // attributes. Re-evaluate those markers without watching our own styles.
    const attributes = new Set(['class', 'id', 'hidden', 'data-theme', 'dir', 'aria-hidden', 'open',
      'data-composer-expanded']);
    for (const selector of Object.values(selectors)) {
      for (const [, name] of selector.matchAll(/\[([a-z][\w-]*)/gi)) attributes.add(name);
    }
    // The More trigger's path is checked on menu changes. Never schedule
    // layout for every animation frame of every SVG in the document.
    attributes.delete('d');
    observer.observe(root, { subtree: true, childList: true, attributes: true,
      attributeFilter: [...attributes] });
    render();
    return status;
  } catch {
    dispose('asset-error');
    return status;
  }
}
