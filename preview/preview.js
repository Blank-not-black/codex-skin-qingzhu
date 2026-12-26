"use strict";
// All content is fictional. This preview is entirely local, including the draft.
const themeCode = 'codex-theme-v1:{"codeThemeId":"codex","theme":{"accent":"#d8879e","accentSource":"custom","contrast":64,"fonts":{"code":null,"content":null,"ui":null},"ink":"#faf5eb","opaqueWindows":true,"semanticColors":{"diffAdded":"#81d6ac","diffRemoved":"#ff999e","skill":"#afc9ee"},"surface":"#101a2b"},"variant":"dark"}';
const $ = (selector, root=document) => root.querySelector(selector);
const $$ = (selector, root=document) => Array.from(root.querySelectorAll(selector));
const root = document.documentElement;
const initialView = root.dataset.view;
const projects = ["umi-library", "enoden-map"];
const threads = [
  {title:"修复图书搜索结果错乱", time:"刚刚", project:0},
  {title:"添加借阅到期提醒", time:"32 分钟", project:0, ask:"到期当天也要显示提醒，日期怎么算？", answer:"把截止时间和当前时间都换算到图书馆所在时区，按自然日相减。相差零天就显示「今日到期」，负数显示已逾期天数。", code:'const days = dueDate.since(today).days;'},
  {title:"调整书架的窄屏布局", time:"昨天", project:0, ask:"窄屏下封面被裁掉了，能保留整张封面吗？", answer:"固定封面区域的比例，用 contain 等比缩放图片。网格随可用宽度自动换行，避免把书名挤成竖排。", code:".cover { aspect-ratio: 2 / 3; object-fit: contain; }"},
  {title:"标注末班车时间", time:"昨天", project:1, ask:"时刻表里次日零点后的班次怎么排序？", answer:"用运营日开始后的分钟数排序。次日 00:12 对应 1452 分钟，显示时再还原成乘客习惯的时间。", code:"const order = hour * 60 + minute + dayOffset * 1440;"},
  {title:"整理站点图标", time:"周一", project:1, ask:"区分换乘站和普通站，别只靠颜色。", answer:"换乘站用双圆，普通站用单圆。站名旁保留换乘文字，读屏时也可以区分两种站点。", code:'const marker = transfer ? "double-ring" : "circle";'}
];
const lines = [
  ["+", "let latest = 0;"],
  [" ", "async function search(query: string) {"],
  ["-", "  books.value = await findBooks(query);"],
  ["+", "  const id = ++latest;"],
  ["+", "  const key = query.trim();"],
  ["+", "  const result = key ? await findBooks(key) : [];"],
  ["+", "  if (id === latest) books.value = result;"],
  [" ", "}"]
];
const sample = `const first = search("海");
const second = search("海风");
newer.resolve([seaBreeze]);
await second;
older.resolve([sea]);
await first;
expect(books.value).toEqual([seaBreeze]);`;
const arrow = icon("down",14);
const pin = '<img class="pin" src="../themes/aobuta/assets/pin.svg" alt="">';
const projectGlyphs = [
  '<path fill="#e9d8ba" d="M3 3h6v18H3z"/><path fill="#ce7c8d" d="M10 6h5v15h-5z"/><path fill="#b1c5e1" d="M16 4h4l3 16-4 1z"/><path stroke="#414358" d="M4 7h4M4 17h4m3-2h3m3-7 4-1"/>',
  '<rect x="3" y="2" width="18" height="18" rx="4" fill="#91b8b2"/><path fill="#f2dfc0" d="M3 12h18v3H3zM8 3h8v1H8z"/><path fill="#243349" d="M5 6h6v6H5zm8 0h6v6h-6z"/><path stroke="#bad0ce" stroke-width="1.75" d="m8 19-4 4m12-4 4 4"/><path stroke="#ffdfae" stroke-width="2" d="M6 17h3m6 0h3"/>'
];
const paw='<svg width="13" height="13" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><ellipse cx="4" cy="8" rx="1.9" ry="2.4"/><ellipse cx="8" cy="4" rx="1.9" ry="2.6"/><ellipse cx="13" cy="4" rx="1.9" ry="2.5"/><ellipse cx="17" cy="8" rx="1.8" ry="2.3"/><path d="M6 12q4-7 9 0 5 8-4 5-10 3-5-5"/></svg>';
const listItem = (t,i) => `<button class="entry" data-thread="${i}"><span>${t.title}</span><time>${t.time}</time></button>`;
const sidebarProjects = projects.map((p,i)=>`
  <details open class="project">
    <summary><span class="plain-name">${icon("folder",17)}</span><svg class="ornament" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">${projectGlyphs[i]}</svg><span>${p}</span>${arrow}</summary>
    ${threads.map((t,j)=>t.project===i && j!==2 ? listItem(t,j) : "").join("")}
  </details>`).join("");
const control = (id, label, name, body="") =>
  `<button id="${id}" class="icon-btn" aria-label="${label}" title="${label}">${icon(name)}${body}</button>`;
const controlOption = (key, iconName, label, extra="") =>
  `<button data-menu="${key}" class="option ${key}" aria-haspopup="menu" aria-expanded="false" ${extra}>${iconName ? icon(iconName,16) : ""}<span>${label}</span>${arrow}</button>`;
const modalHeader = (title) =>
  `<header><h2>${title}</h2><button class="icon-btn" aria-label="关闭" data-close>${icon("close",20)}</button></header>`;
const diff = `<section class="snippet diff">
  <header>${icon("file",16)}<strong>src/useSearch.ts</strong><span class="add">+5</span><span class="del">−1</span>
    <button class="icon-btn expand" data-open="review" aria-label="展开代码审查" title="展开代码审查">${icon("expand",16)}</button>
  </header><pre tabindex="0" aria-label="代码差异"><code>${diffBody()}</code></pre>
</section>`;
function diffBody(){
  let before=11,after=11;
  return lines.map(([mark,code])=>{
    const old=mark==="+"?"":before++;
    const current=mark==="-"?"":after++;
    return `<span class="change ${mark==="+"?"plus":mark==="-"?"minus":""}"><i aria-hidden="true">${old}</i><i aria-hidden="true">${current}</i><b>${mark}</b>${code}</span>`;
  }).join("");
}
function snippet(language, code) {
  const safe = document.createElement("span");
  safe.textContent=code;
  const colored=safe.innerHTML.replace(/\b(const|await|let|void|return|async|function|if)\b|(&quot;.*?&quot;|"[^"]*")/g,
    (m,kw)=>`<span class="${kw ? "keyword":"string"}">${m}</span>`);
  return `<section class="snippet"><header><strong>${language}</strong>
    <button class="icon-btn copy" aria-label="复制代码" title="复制代码">${icon("copy",16)}</button>
    </header><pre tabindex="0"><code>${colored}</code></pre></section>`;
}
const conversation = `<div class="turn user">搜索「海」后马上输入「海风」，有时会跳回上一次的结果。帮我修一下，也检查一下清空搜索框的情况。</div>
  <details class="steps"><summary>${icon("terminal",16)}已查看 2 个文件，运行 1 条命令${icon("right",14)}</summary>
  <p>读取 <code>src/useSearch.ts</code> 和 <code>tests/search.test.ts</code></p><p><code>pnpm test search</code></p></details>
  <div class="turn assistant">
    <p>问题出在<strong>请求的返回顺序</strong>。「海」的请求如果回来得更晚，就会把「海风」的结果覆盖掉。</p>
    <p>用 <code>latest</code> 记录最近一次输入。清空搜索框时也更新编号，让旧请求失效。</p>
    ${diff}
    <p>两项回归测试都过了。旧请求晚到时，列表会保留最新结果或维持清空状态。</p>
    <div class="checks">${icon("check",16)}<span>测试通过</span><code>8 passed</code></div>
  </div>
  <div class="turn user">怎么让测试稳定地重现这种返回顺序？</div>
  <div class="turn assistant">
    <p>让模拟的 <code>findBooks</code> 按调用顺序返回两个可以手动完成的 Promise，先完成第二个，再完成第一个。这样就不依赖网络延迟或计时器了。</p>
    ${snippet("TypeScript",sample)}
    <p>最后一条断言检查「海风」的结果还在。如果去掉编号判断，这里就会拿到「海」的结果。</p>
  </div>
  <div class="turn user">清空搜索框的测试也写给我看一下。</div>
  <div class="turn assistant">
    <p>清空时不应该再发请求，还要让之前的请求失效。可以让第一次查询保持等待，清空之后再放它回来。</p>
    ${snippet("TypeScript",`const pending = search("海");
await search("");
expect(books.value).toEqual([]);

older.resolve([sea]);
await pending;
expect(books.value).toEqual([]);
expect(findBooks).toHaveBeenCalledTimes(1);`)}
    <p>第一个断言检查清空是否立即生效。第二个断言检查晚到的数据有没有把列表重新填上，最后核对请求次数。</p>
  </div>`;
const placeholder = (label, glyph) => `<button data-demo="${label}">${icon(glyph,16)}${label}</button>`;
const navIcons = `<button id="nav-left" class="icon-btn" title="切换侧栏" aria-label="切换侧栏" aria-controls="sidebar">${icon("panel",16)}</button>
    <button class="icon-btn" id="prev" aria-label="后退">${icon("back",15)}</button>
    <button class="icon-btn" id="next" aria-label="前进">${icon("right",15)}</button>`;
const sourceRow = (label, glyph, action) => `<button ${action}>${icon(glyph,16)}<span>${label}</span></button>`;
$("#app").innerHTML = `
  <div class="winbar">
    ${navIcons}
    <nav class="windows-menu" aria-label="应用菜单">
      ${["文件","编辑","视图","帮助"].map(k=>`<button data-menu="${k}" aria-haspopup="menu" aria-expanded="false">${k}</button>`).join("")}
    </nav>
    <div class="preview-label">
      <button data-open="appearance" title="青猪 · 放学以后，复制配色主题码"><span class="theme-name">青猪 · 放学以后</span><span class="notice">浏览器预览</span></button>
      <nav class="tabs" aria-label="预览布局">
        <a href="index.html" data-page="home">首页</a><a href="thread.html" data-page="thread">长对话</a>
      </nav>
    </div>
    <div class="window-buttons" aria-hidden="true"><i></i><i></i><i></i></div>
  </div>
  <button id="shade" aria-label="收起侧栏" tabindex="-1"></button>
  <aside id="sidebar" aria-label="项目和对话">
    <div id="divider" role="separator" aria-label="侧栏宽度" aria-orientation="vertical" aria-valuemin="240" aria-valuemax="520" tabindex="0"></div>
    <div class="side-head">
      <button class="brand" data-open="appearance" title="Codex · 预览设置">Codex${arrow}</button>
      ${control("filter","收起或展开项目","filter")}${control("find","搜索聊天 (Ctrl+K)","search")}
      ${control("close-side","收起侧栏","close")}
    </div>
    <div class="side-scroll">
      <nav aria-label="工具">
        <button id="new">${icon("new",16)}新聊天<img class="kaede ornament" src="../themes/aobuta/assets/kaede.svg" alt=""></button>
        ${placeholder("小枫","codex")}
        <button data-open="outputs">${icon("copy",16)}资料空间</button>
        <button data-open="review">${icon("branch",16)}代码审查</button>
        ${placeholder("插件","plugin")}
        <button data-demo="财务"><span class="money">$</span>财务</button>
        <button data-menu="extras" aria-haspopup="menu" aria-expanded="false">${icon("grid",16)}更多</button>
      </nav>
      <h2>置顶</h2>
      <button class="pinned" data-thread="2">调整书架的窄屏布局${icon("link",15)}</button>
      <h2>项目<span class="trail ornament" aria-hidden="true">${paw}${paw}${paw}</span></h2>
      ${sidebarProjects}
    </div>
    <div class="coast ornament"><img src="../themes/aobuta/assets/enoden.svg" alt=""></div>
    <button id="settings" data-open="appearance" title="查看及复制原生主题码"><span class="avatar">MA</span>Mai <span class="meter"></span></button>
  </aside>
  <main>
    <div id="scene" aria-hidden="true" inert><img src="../themes/aobuta/assets/library.png" alt="" fetchpriority="high"></div>
    <img class="ticket ornament" src="../themes/aobuta/assets/ticket.svg" alt="" aria-hidden="true">
    <header class="top">
      <button class="thread-title" data-menu="chat" aria-haspopup="menu" aria-expanded="false"><strong></strong>${arrow}</button>
      <div class="tools">
        <div class="switch">
          <button id="picker" aria-label="切换主题" aria-haspopup="menu" aria-expanded="false" aria-controls="themes">${pin}<span>图书馆</span>${arrow}</button>
          <div class="popup" id="themes" role="menu" aria-label="切换主题" hidden>
            <button role="menuitemradio" data-skin-id="library">${pin}图书馆${icon("check",16)}</button>
            <button role="menuitemradio" data-skin-id="native">${icon("gear",18)}原生${icon("check",16)}</button>
          </div>
        </div>
        <button class="icon-btn thread-only" id="share" data-demo="分享" title="分享（预览）" aria-label="分享（预览）">${icon("share",16)}</button>
        <button class="icon-btn thread-only" id="summary" title="输出内容和来源" aria-label="输出内容和来源" aria-controls="results-card">${icon("info",16)}</button>
        ${control("panel","打开代码审查侧面板","rightPanel")}
      </div>
    </header>
    <div class="workspace">
      <div id="history" role="region" aria-label="长对话示例" tabindex="0"><article class="column"></article></div>
      <div id="welcome">
        <div class="hero-logo" aria-hidden="true">${icon("hero",48)}<img class="ornament" src="../themes/aobuta/assets/reader.svg" alt=""></div>
        <h1>我们应该在<button class="projectName" data-menu="projectName" aria-haspopup="menu" aria-expanded="false"><span>${projects[0]}</span></button>中做些什么？</h1>
      </div>
      <div class="dock column">
        <div class="meta">
          <img class="nap ornament" src="../themes/aobuta/assets/nasuno.svg" alt="">
          ${controlOption("host","laptop","此计算机")}${controlOption("projectName","folder",projects[0])}
        </div>
        <div class="composer">
          <img class="perch thread-only ornament" src="../themes/aobuta/assets/perch.svg" alt="">
          <img class="peek thread-only ornament" src="../themes/aobuta/assets/peek.svg" alt="">
          <img class="nap thread-only ornament" src="../themes/aobuta/assets/nasuno.svg" alt="">
          <span class="ribbon ornament" aria-hidden="true"><svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"><path d="M4 8q3-3 5 2 1-4 5-4M2 4l2 1m10-2 2-1"/></svg></span>
          <textarea aria-label="任务草稿，仅在当前预览中显示" rows="1" placeholder="随心输入" spellcheck="false"></textarea>
          <div class="action-row">
            ${control("more","添加示例上下文","plus")}
            ${controlOption("permission","","帮我批准")}
            <div class="end-tools">
              <i class="progress-ring thread-only" aria-hidden="true"></i>
              <button class="option model" data-menu="model" aria-haspopup="menu" aria-expanded="false"><span>GPT-6.3 Astra</span><em>Max</em></button>
              <button id="mic" class="icon-btn" aria-label="听写（预览）" title="听写（预览）" data-demo="听写">${icon("mic",17)}</button>
              <button id="send" title="在本页预览发送" aria-label="在本页预览发送"><span class="ears ornament" aria-hidden="true"></span>
                <span class="send-glyph">${icon("up",18)}</span><span class="voice-glyph">${icon("voice",17)}</span><span class="stop-glyph"></span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
    <aside id="results-card" aria-label="输出内容与来源">
      <div class="card-head">输出内容<button data-open="outputs" aria-label="查看输出内容">${icon("plus",18)}</button></div>
      ${sourceRow("useSearch.ts","file",'data-open="review"')}
      ${sourceRow("搜索测试","terminal",'data-jump="test"')}
      <hr>
      <div class="card-head">来源<button data-open="outputs" aria-label="查看更多来源">${icon("plus",18)}</button></div>
      ${sourceRow("umi-library / src","folderOpen",'data-open="review"')}
      ${sourceRow("tests / search.test.ts","file",'data-jump="test"')}
      ${sourceRow("输入清空用例","globe",'data-jump="last"')}
      ${sourceRow("查看全部","info",'data-open="outputs" class="all"')}
    </aside>
    <div id="status" role="status"></div>
  </main>
  <div class="popup" id="options" role="menu" hidden></div>
  <dialog id="outputs" aria-label="资料空间">${modalHeader("输出内容和来源")}<p>本地布局预览 · 图书搜索示例</p>
    ${sourceRow("src / useSearch.ts","file",'data-open="review"')}
    ${sourceRow("tests / search.test.ts","terminal",'data-jump="test"')}
    ${sourceRow("清空搜索框的测试","globe",'data-jump="last"')}
  </dialog>
  <dialog id="help" aria-label="关于预览">${modalHeader("关于这份预览")}
    <p>这是一份离线布局示例。项目、聊天、模型、测试与来源均为示例数据，不会连接到你的账号或工作区。</p>
    <p>点击顶栏的「首页」或「长对话」切换布局。右上角只切换本页外观。可试用搜索、输入、选择文字、复制代码和展开差异。</p>
    <footer><button class="primary" data-open="appearance">查看原生主题码</button></footer>
  </dialog>
  <dialog id="appearance" aria-label="主题与配色">
    ${modalHeader("青猪 · 放学以后")}
    <p>《青春猪头少年》非官方同人主题 · 浏览器预览</p>
    <div class="palette">${[["墨蓝","#101a2b"],["奶白","#faf5eb"],["酒红","#d8879e"],["新增","#81d6ac"],["删除","#ff999e"]].map(([name,hex])=>`<div><i></i>${name}<small>${hex}</small></div>`).join("")}</div>
    <p>在 Codex 的「设置 → 外观」里，先复制并保存当前深色主题，再用「导入」粘贴下方整行。恢复时重新导入备份。</p>
    <textarea aria-label="深色主题码" readonly spellcheck="false">${themeCode}</textarea>
    <p class="hint">主题码仅包含原生外观参数。背景、图标、布局和切换器只在本预览中显示。</p>
    <footer><a href="../themes/aobuta/codex-theme.txt" download>保存为文本</a><button class="primary" id="copy-theme">${icon("copy",16)}复制主题码</button></footer>
  </dialog>
  <dialog id="search" aria-label="搜索对话">${modalHeader("搜索对话")}<input type="search" aria-label="搜索项目或对话" placeholder="输入项目或对话名称" autocomplete="off"><div id="results"></div></dialog>
  <dialog id="review" aria-label="代码审查">${modalHeader("代码审查")}<p>修复图书搜索结果错乱 · 1 个文件</p>${diff}
    <footer><button class="primary" data-thread="0">查看对应对话${icon("right",16)}</button></footer>
  </dialog>`;

const historyBox = $("#history");
const composer = $(".composer textarea");
const article = $("article");
const compact = matchMedia("(max-width: 840px)");
const picker = $("#picker");
const types = $("#themes");
const options = $("#options");
let current = null, project = 0, activeMenu, menuOwner, statusTimer;
let homeProject = 0;
const drafts = new Map();
const positions = new Map();
const localMessages = new Map();
const navStack=[];
let cursor=-1,cardPreference=null;
const canDock=()=>getComputedStyle($(".workspace")).getPropertyValue("--can-dock").trim()==="1";
const actions={
  文件:{"新聊天":()=>$("#new").click(),"搜索聊天":()=>showModal("search")},
  编辑:{"选择草稿":()=>composer.select(),"清空草稿":()=>{composer.value="";sizeInput();composer.focus()}},
  视图:{"切换侧栏":()=>$("#nav-left").click(),"代码审查":()=>showModal("review"),"外观设置":()=>showModal("appearance")},
  帮助:{"关于预览":()=>showModal("help"),"原生配色主题码":()=>showModal("appearance")},
  chat:{"搜索聊天":()=>showModal("search"),"查看代码差异":()=>showModal("review")},
  extras:{"搜索聊天":()=>showModal("search"),"外观设置":()=>showModal("appearance"),"关于预览":()=>showModal("help")}
};
const choices = {
  model:["GPT-6.3 Astra","GPT-5.5"],
  projectName:projects,
  permission:["帮我批准","默认权限","只读"],
  host:["此计算机","工作树"],
  more:["@src/useSearch.ts","@tests/search.test.ts"]
};
function status(text) {
  const area=$("#status");
  area.textContent=text;
  clearTimeout(statusTimer);
  statusTimer=setTimeout(()=>{area.textContent=""},2350);
}
function applySkin(id) {
  root.dataset.skin=id;
  const native=id==="native";
  picker.innerHTML=(native?icon("gear",16):pin)+`<span>${native?"原生":"图书馆"}</span>${arrow}`;
  $$("[data-skin-id]").forEach(b=>b.setAttribute("aria-checked",String(b.dataset.skinId===id)));
  // Keep the preview controls outside the decorative layer in both modes.
  for (const a of $$("[data-page]")) {
    a.href=(a.dataset.page==="home"?"index":"thread")+".html"+(native?"#native":"");
  }
}
function setDrawer(open) {
  root.classList.toggle("drawer",open);
  $("main").inert=open;
  $(".winbar").inert=open;
  if(open) $("#close-side").focus();
}
function syncCard() {
  const shown=current===0 && canDock() && cardPreference!==false;
  root.classList.toggle("show-card",shown);
  $("#summary").setAttribute("aria-expanded",String(shown));
}
function setView(key, reset=false, replay=false) {
  if(!replay&&key!==current) {
    navStack.splice(++cursor);
    navStack.push(key);
  }
  $("#prev").disabled=cursor===0;
  $("#next").disabled=cursor===navStack.length-1;
  closeMenu(false);
  $("dialog[open]")?.close();
  setDrawer(false);
  const old=current;
  if (old!==null) {
    drafts.set(old,composer.value);
    if(old!=="home") positions.set(old,historyBox.scrollTop);
  }
  current=key;
  const home=key==="home";
  const thread=home?null:key==="draft"?{project:homeProject,title:"本地草稿预览"}:threads[key];
  project=home?homeProject:thread.project;
  root.dataset.view=home?"home":"thread";
  document.title=`${home?"首页":"长对话"} · 青猪 · 放学以后｜浏览器预览`;
  $$(".projectName span").forEach(el=>el.textContent=projects[project]);
  $$(".project summary").forEach((el,i)=>el.classList.toggle("selected",home&&i===project));
  syncCard();
  $(".thread-title strong").textContent=thread?.title??"";
  $$(".tabs a").forEach(a=>a.setAttribute("aria-current",a.dataset.page===root.dataset.view?"page":"false"));
  $(".pinned").classList.toggle("selected",key===2);
  $$(".project .entry").forEach(b=>b.classList.toggle("selected",String(key)===b.dataset.thread));
  if(reset) drafts.delete(key);
  composer.value=drafts.get(key)??"";
  composer.placeholder=home?"随心输入":"和 Codex 一起工作";
  sizeInput();
  if(!home) {
    article.innerHTML=key==="draft" ? "" : key===0 ? conversation : `<div class="turn user">${thread.ask}</div>
      <div class="turn assistant"><p>${thread.answer}</p>${snippet("示例代码",thread.code)}</div>`;
    article.append(...(localMessages.get(key)??[]));
    historyBox.scrollTop=reset?0:positions.get(key)??0;
  }
}
function sizeInput() {
  composer.style.height="auto";
  composer.style.height=Math.max(27,composer.scrollHeight)+"px";
  const hasText=!!composer.value.trim();
  $("#send").classList.toggle("ready",hasText);
  $("#send").title=hasText?"在本页预览发送":current==="home"?"语音（预览）":"停止（预览）";
  $("#send").setAttribute("aria-label",$("#send").title);
}
function showDraft() {
  const value=composer.value.trim();
  if(!value) return status(current==="home"?"仅作布局预览，不会启用麦克风":"示例对话没有正在运行的任务");
  composer.value="";
  if(current==="home"){
    localMessages.delete("draft");
    setView("draft",true);
  }
  const turn = document.createElement("div");
  turn.className="turn user";
  turn.textContent=value;
  article.append(turn);
  const tip=document.createElement("p");
  tip.className="local-only";
  tip.textContent="浏览器预览 · 本条输入仅在当前页面展示，未发送。";
  article.append(tip);
  if(!localMessages.has(current)) localMessages.set(current,[]);
  localMessages.get(current).push(turn,tip);
  sizeInput();
  historyBox.scrollTop=historyBox.scrollHeight;
  composer.focus();
}
function closeMenu(focus=true) {
  if(!activeMenu)return;
  activeMenu.hidden=true;
  menuOwner.setAttribute("aria-expanded","false");
  if(focus) menuOwner.focus({preventScroll:true});
  activeMenu=menuOwner=null;
}
function openMenu(owner) {
  if(menuOwner===owner) return closeMenu();
  closeMenu(false);
  menuOwner=owner;
  activeMenu=owner===picker?types:options;
  if(activeMenu===options) {
    const key=owner.dataset.menu||"more";
    options.setAttribute("aria-label",owner.title||owner.textContent);
    const plain=!!actions[key]||key==="more";
    const list=actions[key]?Object.keys(actions[key]):choices[key];
    const currentLabel=$("span",owner)?.textContent??owner.textContent;
    options.innerHTML=list.map((v,i)=>
      `<button data-choice="${i}" ${plain?'role="menuitem"':`role="menuitemradio" aria-checked="${v===currentLabel}"`}>${v}${plain?"":icon("check",16)}</button>`).join("");
    options.hidden=false;
    const rect=owner.getBoundingClientRect(), w=options.offsetWidth, h=options.offsetHeight;
    options.style.left=Math.min(Math.max(10,rect.x),innerWidth-w-10)+"px";
    options.style.top=Math.max(8,Math.min(innerHeight-h-8,rect.top>h+16?rect.top-h-6:rect.bottom+6))+"px";
  }
  activeMenu.hidden=false;
  owner.setAttribute("aria-expanded","true");
  ($('[aria-checked="true"]',activeMenu)||$("button",activeMenu)).focus({preventScroll:true});
}
function choose(index) {
  const owner=menuOwner, key=owner.dataset.menu||"more";
  closeMenu();
  if(actions[key])return Object.values(actions[key])[index]();
  const value=choices[key][index];
  if(key==="projectName") {
    if(index!==project){homeProject=index;setView("home");}
    return;
  }
  if(key==="more") {
    composer.setRangeText(value+" ",composer.selectionStart,composer.selectionEnd,"end");
    composer.focus();
    sizeInput();
  } else {
    $("span",owner).textContent=value;
  }
}
function showResults() {
  const q=$("#search input").value.toLowerCase().trim();
  $("#results").innerHTML=threads.map((t,i)=>(projects[t.project]+t.title).toLowerCase().includes(q)?listItem(t,i):"").join("")||"<p>没有匹配的对话</p>";
}
function showModal(id) {
  closeMenu(false);
  if(root.classList.contains("drawer")) setDrawer(false);
  $("dialog[open]")?.close();
  const modal=document.getElementById(id);
  if(id==="search") {
    $("input",modal).value="";
    showResults();
  }
  modal.showModal();
  if(id==="search") $("input",modal).focus();
}
async function copyText(value,button) {
  const label=button.innerHTML;
  try {
    await navigator.clipboard.writeText(value);
    button.innerHTML=icon("check",16)+(button.id==="copy-theme"?"已复制":"");
    button.disabled=true;
    setTimeout(()=>{button.innerHTML=label;button.disabled=false},1400);
  } catch {
    if(button.id==="copy-theme") {
      $("#appearance textarea").select();
      button.textContent="按 Ctrl+C 复制";
      setTimeout(()=>{button.innerHTML=label},2300);
    } else {
      const r=new Range();
      r.selectNodeContents($("code",button.closest(".snippet")));
      getSelection().removeAllRanges();
      getSelection().addRange(r);
      status("已选中代码，请按 Ctrl+C 复制");
    }
  }
}
$("#nav-left").onclick=()=>{
  if(compact.matches) setDrawer(!root.classList.contains("drawer"));
  else root.classList.toggle("collapsed");
};
$("#close-side").onclick=$("#shade").onclick=()=>{setDrawer(false);$("#nav-left").focus()};
$("#prev").onclick=()=>setView(navStack[--cursor],false,true);
$("#next").onclick=()=>setView(navStack[++cursor],false,true);
$("#find").onclick=()=>showModal("search");
$("#filter").onclick=()=>{
  const expand=!$(".project[open]");
  $$(".project").forEach(p=>p.open=expand);
};
$("#summary").onclick=()=>{
  if(current!==0||!canDock())return showModal("outputs");
  cardPreference=!root.classList.contains("show-card");
  syncCard();
};
$("#panel").onclick=()=>showModal("review");
compact.addEventListener("change",()=>setDrawer(false));
$("#new").onclick=()=>{homeProject=project;setView("home",true);composer.focus()};
$("#search input").oninput=showResults;
$("#search input").onkeydown=e=>{
  if(e.key==="Enter"&&!e.isComposing) $("#results button")?.click();
};
$("#copy-theme").onclick=e=>copyText(themeCode,e.currentTarget);
$("#more").setAttribute("aria-haspopup","menu");
$("#more").setAttribute("aria-expanded","false");
$("#send").onclick=showDraft;
composer.oninput=sizeInput;
composer.onkeydown=e=>{
  if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();showDraft();}
};
document.addEventListener("click",e=>{
  const b=e.target.closest("button,a");
  if(!b) {
    if(e.target.matches("dialog")){
      const r=e.target.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();
    }
    return;
  }
  if(b.matches("[data-page]")&&!e.ctrlKey&&!e.shiftKey&&!e.metaKey&&!e.altKey){
    e.preventDefault();
    setView(b.dataset.page==="home"?"home":0);
  } else if(b.matches("[data-thread]"))setView(Number(b.dataset.thread));
  else if(b.matches("[data-open]"))showModal(b.dataset.open);
  else if(b.matches("[data-demo]")){
    if(compact.matches)setDrawer(false);
    status(b.dataset.demo+"仅展示入口，未连接到客户端");
  }
  else if(b.matches("[data-jump]")){
    $("dialog[open]")?.close();
    if(current!==0)setView(0);
    const samples=$$("article .snippet:not(.diff)");
    samples[b.dataset.jump==="test"?0:1].scrollIntoView({block:"center"});
  }
  else if(b.matches("[data-close]"))b.closest("dialog").close();
  else if(b.matches("[data-skin-id]")){applySkin(b.dataset.skinId);closeMenu();}
  else if(b.matches("[data-menu],#more,#picker"))openMenu(b);
  else if(b.matches("[data-choice]"))choose(Number(b.dataset.choice));
  else if(b.matches(".copy"))copyText($("code",b.closest(".snippet")).textContent,b);
});
document.addEventListener("pointerdown",e=>{
  if(activeMenu&&!activeMenu.contains(e.target)&&!menuOwner.contains(e.target))closeMenu(false);
});
document.addEventListener("keydown",e=>{
  if(e.isComposing||$("dialog[open]"))return;
  if(e.key==="Escape") {
    if(activeMenu) closeMenu();
    else if(root.classList.contains("drawer")){setDrawer(false);$("#nav-left").focus();}
    return;
  }
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();showModal("search");return;}
  if(!activeMenu) {
    if(e.target.matches('[aria-haspopup="menu"]')&&["ArrowDown","ArrowUp"].includes(e.key)) {
      e.preventDefault();
      openMenu(e.target);
    }
    return;
  }
  if(e.key==="Tab"){closeMenu();return;}
  const items=$$("button",activeMenu), i=items.indexOf(document.activeElement), n=items.length;
  const offset={ArrowDown:1,ArrowRight:1,ArrowUp:-1,ArrowLeft:-1,Home:-i,End:n-i-1}[e.key];
  if(offset!==undefined) {
    e.preventDefault();
    items[(i+offset+n)%n].focus();
  }
});
document.addEventListener("scroll",e=>{if(activeMenu&&!activeMenu.contains(e.target))closeMenu(false)},true);
window.addEventListener("resize",()=>{closeMenu(false);sizeInput()});
// Measured bounds only change paint, never the size of the shell.
const main=$("main"), scene=$("#scene"), card=$("#results-card"), divider=$("#divider");
function measure() {
  const area=main.getBoundingClientRect(), col=$(".composer").getBoundingClientRect();
  const right=col.right-area.left;
  const info=card.getBoundingClientRect();
  const hasRail=!!info.width&&info.left>=col.right;
  const catWidth=Math.min(84,col.left-area.left-40);
  main.toggleAttribute("data-hide-cat",catWidth<50);
  main.style.setProperty("--cat-width",Math.max(0,catWidth)+"px");
  const peek=Math.min(1,(col.left-area.left-1)/20,col.height/48);
  main.toggleAttribute("data-peek",catWidth<50 && col.width>260 && area.height>300 && peek>=.52);
  main.style.setProperty("--peek-scale",Math.max(0,peek));
  scene.style.setProperty("--edge",right+"px");
  scene.style.setProperty("--card-bottom",Math.max(0,info.bottom-area.top)+"px");
  scene.toggleAttribute("data-tight",area.width-right<184 || (hasRail&&area.bottom-info.bottom<345));
  $("#nav-left").setAttribute("aria-expanded",String(!!$("#sidebar").offsetWidth));
  divider.setAttribute("aria-valuenow",String($("#sidebar").offsetWidth));
}
const geometry = new ResizeObserver(()=>{syncCard();measure()});
[main,card,$(".composer"),$("#sidebar"),$(".workspace")].forEach(el=>geometry.observe(el));
function adjustSidebar(size) {
  const width=Math.min(520,Math.max(240,size));
  $("#app").style.setProperty("--user-sidebar",width+"px");
}
divider.onpointerdown=e=>{
  if(e.button!==0)return;
  divider.setPointerCapture(e.pointerId);
};
divider.onpointermove=e=>{
  if(divider.hasPointerCapture(e.pointerId))adjustSidebar(e.clientX);
};
divider.ondblclick=()=>$("#app").style.removeProperty("--user-sidebar");
divider.onkeydown=e=>{
  if(["ArrowLeft","ArrowRight"].includes(e.key)){
    e.preventDefault();
    adjustSidebar($("#sidebar").offsetWidth+(e.key==="ArrowLeft"?-10:10));
  }
};
applySkin(location.hash==="#native"?"native":"library");
adjustSidebar(285);
setView(initialView==="home"?"home":0);
measure();
