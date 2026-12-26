// Derived from Bocchi Codex Theme v2.21.0 inspect(), columnFor() and inMain().
// See licenses/Bocchi-Codex-Theme.txt. Confine all client selectors to this adapter.
export function inspectCodex(doc, s) {
  const all = (parent, selector) => Array.from(parent.querySelectorAll(selector));
  const visible = el => el && el.isConnected && el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility === 'visible' && el.getBoundingClientRect().width > 0;
  const single = list => list.length === 1 ? list[0] : null;
  const root = doc.documentElement;
  if (root.dataset.theme !== 'dark' || root.dir === 'rtl' || matchMedia('(forced-colors: active)').matches) {
    return null;
  }

  const inMain = el => visible(el) && !el.closest(s.excluded);
  const parts = new Map();
  function markWithin(container, selector, role) {
    if (container) for (const node of all(container, selector)) parts.set(node, role);
  }

  // The desktop keeps its own navigation outside the current product page.
  // Share the rail, More portal and modal checks across both kinds of page.
  function shell() {
    const sidebar = single(all(doc, s.sidebar).filter(el => visible(el) && !el.closest(s.excluded)));
    const menuBar = single(all(doc, s.menuBar).filter(inMain));
    markWithin(sidebar, s.sideThread, 'sideThread');
    markWithin(sidebar, s.sideProject, 'sideProject');
    markWithin(sidebar, s.sideSection, 'sideSection');
    markWithin(sidebar, s.primaryIcon, 'navIcon');
    const newChat = sidebar && all(sidebar, s.newChat).find(el =>
      inMain(el) && el.getBoundingClientRect().width > 145);
    // Hover previews can contain links, buttons and even a nonmodal Radix
    // dialog. Only a modal blocks the whole window. Menus own their bounds.
    const blocked = all(doc, s.modal).some(visible);
    const popups = all(doc, s.popup).filter(visible);
    // More is portalled outside the sidebar. With every destination pinned it
    // contains only Customize, so also accept the open trigger's own menu.
    if (sidebar && popups.length) {
      const controlled = sidebar.querySelector(s.moreTrigger)?.getAttribute('aria-controls');
      for (const menu of popups) {
        if (!menu.matches(s.moreMenu) && !(controlled && menu.id === controlled)) continue;
        parts.set(menu, 'moreMenu');
        markWithin(menu, s.moreIcon, 'navIcon');
      }
    }
    return { sidebar, menuBar, newChat, blocked, popups, parts };
  }

  // Standalone destinations may be wrapped in an active-page element with
  // display:contents. Check the visible pane, not the wrapper's own rect.
  function workspace(main) {
    const page = main.closest(s.workspaceFrame);
    if (!page) return null;
    const header = single(all(page, s.header).filter(inMain));
    const focus = single(all(main, s.workspaceFocus).filter(inMain));
    if (!header || !focus || [s.workReader, s.chatReader, s.dotHost, s.homeComposer]
      .some(selector => all(focus, selector).some(inMain))) return null;
    const current = all(page, s.workspaceDestination).filter(inMain);
    if (current.length > 1) return null;
    const selected = current[0];
    const catalog = single(all(focus, s.inlineCatalog).filter(inMain));
    const extension = single(all(focus, s.extension).filter(inMain));
    const rail = single(all(page, s.reviewPane).filter(inMain));
    const is = (selector, fallback) => selected ? selected.matches(selector) : fallback;
    let kind;
    if (is(s.spaceDestination, catalog?.matches(s.spaceCatalog))) kind = 'library';
    else if (is(s.pluginsDestination, catalog?.matches(s.pluginsCatalog))) kind = 'plugins';
    else if (is(s.reviewDestination, rail && focus.querySelector(s.reviewDetails))) kind = 'review';
    else if (selected?.matches(s.canvaDestination) && extension) kind = 'canva';
    else return null;

    parts.set(focus, kind);
    const backing = single(all(page, s.workspaceBacking).filter(inMain));
    if (backing) parts.set(backing, 'backing');
    if (kind === 'review') {
      if (rail) parts.set(rail, 'reviewRail');
      if (!focus.querySelector(s.reviewDetails)) parts.set(focus, 'reviewEmpty');
    } else if (kind === 'canva') {
      // Only the outer host and its own input. No frame documents or app content.
      parts.set(extension, 'extension');
      const composer = all(focus, s.extensionComposer).find(inMain);
      if (composer) parts.set(composer, 'extensionComposer');
    } else if (catalog) {
      parts.set(catalog, 'catalog');
    }
    const heading = catalog && single(all(catalog, s.catalogHeading).filter(inMain));
    return { ...shell(), page, main, focus, header, kind, heading, mode: 'workspace', layers: new Set() };
  }

  // Both routes can still be marked active during a switch. Resolve the
  // unique visible main first, leaving the hidden cache completely alone.
  const main = single(all(doc, s.surface).filter(el => inMain(el) && el.getBoundingClientRect().height > 0));
  if (!main) return null;
  if (main.matches(s.workspaceMain) && !main.closest(s.sharedFrame)) {
    const destination = workspace(main);
    if (destination) return destination;
  }
  const page = single(all(doc, s.activePage).filter(el => el.contains(main)));
  if (!page) return null;
  const active = selector => all(main, selector).filter(inMain);
  const readers = active(s.workReader);
  if (active(s.chatReader).length || readers.length > 1) return null;

  const editors = active(s.composer);
  const requests = active(s.requestCard);
  const busy = active(s.workSubmittingInput);
  const dots = active(s.dotHost);
  let body, host, dotRoot, dotReader, dotPane;
  if (dots.length) {
    // A standalone Dot chat uses the messaging pane, not a Work footer.
    // Do not style reply chains, floating chats or unrelated messaging rooms.
    host = single(dots);
    dotPane = host?.closest(s.dotPane);
    if (!dotPane || !main.contains(dotPane) || host.closest(s.dotExcluded) ||
        readers.length || requests.length || busy.length || editors.some(el => !host.contains(el))) return null;
    body = single(all(host, s.composerBody).filter(inMain));
    dotReader = single(all(dotPane, s.dotReader).filter(inMain));
    if (!body || !single(all(body, s.dotInput).filter(inMain)) || !dotReader ||
        dotReader.closest(s.dotExcluded) || dotReader.contains(host)) return null;
    // The embedded transcript can sit in its own inner pane while the
    // composer remains in the outer main pane's sibling footer.
    const sharedPane = dotReader.closest(s.dotPane) === dotPane;
    const embedded = dotPane.matches(s.dotEmbedded) && dotReader.closest(s.dotEmbedded) === dotPane &&
      host.closest(s.dotFooter);
    dotRoot = dotReader.closest(s.dotRoot);
    if (!dotRoot || !main.contains(dotRoot) ||
        !(sharedPane && dotRoot.contains(host) || embedded)) return null;
  } else if (requests.length) {
    const request = single(requests);
    host = request?.closest(s.workRequestHost) || request?.closest(s.workComposerRoot);
    if (!host || busy.length || editors.some(el => !host.contains(el))) return null;
    body = request;
  } else {
    const editor = busy.length ? single(busy) : single(editors);
    if (!editor || (busy.length && editors.length)) return null;
    body = editor.closest(s.composerBody);
    host = body?.closest(readers.length ? s.workComposerRoot : s.homeComposer);
  }
  if (!body || !host || !main.contains(host)) return null;

  const reader = dotReader || single(readers);
  const mode = dotRoot ? 'dot' : reader ? 'thread' : 'home';
  const footer = host.closest(s.footer);
  const scroll = host.closest(s.workThreadScroll);
  const threadFooter = footer?.closest(s.threadFooter);
  if (dotRoot) {
    if (footer || scroll) return null;
  } else if (reader) {
    if (!threadFooter || !scroll ||
        reader.closest(s.workThreadScroll) !== scroll || reader.contains(body)) return null;
  } else if (busy.length || requests.length || footer || scroll) {
    return null;
  }
  // The shell paints its own fade. The lower two paint layers are pseudo-elements
  // of the wrapper *outside* the footer, not of the editable composer.
  const headerFade = reader && single(active(s.headerFade));
  const dock = threadFooter?.parentElement;
  const footerFade = dock && dock !== scroll && scroll.contains(dock) &&
    footer.matches(s.composerBackdrop) ? dock : null;
  // Inline thumbnails grow the composer itself. Some layouts put them in
  // a separate row above it. Only measure that row, never read the files.
  const attachmentTrays = all(threadFooter || host, dotRoot ? s.dotTray : s.attachmentTray).filter(inMain);
  const footerOverlay = dotRoot ? all(dotPane, s.dotOverlay).some(visible) :
    threadFooter && (threadFooter.matches(s.footerOverlay) || threadFooter.querySelector(s.footerOverlay));
  // Dot stretches the host (including the transcript fade) across the whole
  // pane. The pill, not its full-width wrapper, bounds the editable column.
  const dotSurface = dotRoot && body.closest(s.dotSurface);
  const composerColumn = dotRoot ? dotSurface || body : footer || host.closest(s.column);
  const readerColumn = dotReader || reader?.closest(s.column) || reader;
  if (!composerColumn || !main.contains(composerColumn) || !visible(composerColumn)) return null;
  // Require the editor and transcript to belong to the same main pane.
  // Reused shell markers on a new route alone do not establish compatibility.
  const focus = host.closest(s.focus);
  if (!focus || !main.contains(focus) || (reader && !focus.contains(reader))) return null;
  const header = single(all(page, s.header).filter(el => inMain(el) && !el.contains(body)));
  if (!header) return null;
  const dotWrap = dotRoot && host.closest(s.dotWrap);
  const dotBackdrop = dotRoot && single(all(host, s.dotBackdrop));
  const dotSend = dotRoot && single(all(body, s.dotSend).filter(inMain));
  const profile = dotRoot && single(active(s.dotProfile));
  // Dot also mounts an anchored currentColor fade outside the transcript,
  // immediately before the avatar. It has no data-app-shell-fade attribute.
  const profileFade = profile?.closest(s.dotProfileAnchor)?.previousElementSibling;
  const dotBadge = profile && single(all(profile.parentElement, s.dotProfileBadge));
  const dotViewport = dotReader?.closest(s.dotViewport);
  // The dock is a sibling of the main focus area. The title bar can also
  // contain a right-panel slot. Only count panes extending below the header.
  const panelVisible = el => !el.closest(s.panelExcluded) && visible(el);
  const headerBottom = header.getBoundingClientRect().bottom;
  const panel = all(page, s.panel).find(el => panelVisible(el) &&
    el.getBoundingClientRect().bottom > headerBottom + 1);
  const card = single(all(page, s.summary).filter(panelVisible));
  const summaryDock = card?.closest(s.summaryDock);
  const summary = card && (!card.closest(s.panel) || summaryDock ||
    card.matches(s.dotPanel) || !card.closest(s.panel).querySelector(s.composer)) ? card : null;
  const dotPanel = dotRoot && single(all(page, s.dotPanel).filter(panelVisible));
  if (profileFade?.matches(s.dotProfileFade) && main.contains(profileFade) && inMain(profileFade)) {
    parts.set(profileFade, 'headerFade');
  }
  // Only paint the shell's own visible start page. Never style the browser
  // webview, an editor, a terminal or a background tab in the same panel.
  const newTab = single(all(page, s.newTab).filter(panelVisible));
  if (newTab && panelVisible(newTab.closest(s.panel))) {
    parts.set(newTab, 'newTab');
    const search = single(all(newTab, s.newTabSearch));
    if (search) {
      parts.set(search, 'newTabSearch');
      const field = single(all(search, s.newTabField)) || single(Array.from(search.children));
      if (field) parts.set(field, 'newTabField');
    }
    markWithin(newTab, s.newTabTile, 'newTabTile');
    markWithin(newTab, s.newTabHeading, 'newTabHeading');
    markWithin(newTab, s.newTabResult, 'newTabResult');
  }
  markWithin(summary, s.summaryRow, 'summaryRow');
  markWithin(summary, s.summaryHeading, 'summaryHeading');
  markWithin(summary, s.summaryLeading, 'summaryLeading');
  markWithin(dotReader, s.dotOutgoing, 'dotOutgoing');
  markWithin(dotReader, s.dotIncoming, 'dotIncoming');
  const hero = !reader && active(s.greeting).filter(el => !host.contains(el))
    .sort((a, b) => a.getBoundingClientRect().width - b.getBoundingClientRect().width)[0];
  const homeControl = !reader && all(composerColumn, s.homeBar).find(inMain);
  const homeBar = homeControl && !body.contains(homeControl) ? homeControl : null;
  // In the current build the trailing action has no stable send-button test ID.
  // Require a square button at the actual right edge of the composer.
  const actions = all(body, s.send).filter(inMain).filter(button => {
    const r = button.getBoundingClientRect();
    return r.width >= 18 && r.width <= 44 && Math.abs(r.height - r.width) < 6 &&
      Math.abs(r.right - body.getBoundingClientRect().right) <= 20;
  });

  // Expose only paint surfaces. No reading text, editor values, links or project names.
  const layers = new Set();
  for (const start of [host, reader, hero]) {
    for (let el = start?.parentElement; el && el !== main && main.contains(el); el = el.parentElement) {
      if ((dotRoot && el.matches(s.dotPane + ',' + s.dotRoot)) ||
          el.getBoundingClientRect().width >= main.clientWidth * 0.75) layers.add(el);
    }
  }
  return {
    ...shell(), page, main, focus, body, host, reader, readerColumn, composerColumn, mode,
    header, panel, summary, summaryDock, dotRoot, dotPanel, hero, layers,
    dotSurface, dotWrap, dotBackdrop, dotSend, dotBadge, dotViewport,
    busy: Boolean(busy.length || requests.length),
    headerFade, footerFade, attachmentTrays, footerOverlay, homeBar, send: single(actions)
  };
}
