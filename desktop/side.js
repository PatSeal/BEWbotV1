// The panel at the side of the chat: one command window tab, and any number of website tabs.
// It only appears in the Windows app; on the website this file does nothing.
(function () {
  "use strict";

  const desktop = window.bewbotDesktop;
  if (!desktop) return;

  const $ = (id) => document.getElementById(id);
  const panel = $("side-panel");
  const sites = []; // { view, tab, name, url }
  let current = "terminal"; // "terminal" or one of the sites

  for (const node of document.querySelectorAll(".desktop-only")) node.hidden = false;
  document.documentElement.classList.toggle("light-mode", desktop.light);

  // ---------- Showing and hiding ----------
  function open() {
    panel.hidden = false;
    $("toggle-panel").setAttribute("aria-expanded", "true");
    fitWidth();
  }

  function close() {
    panel.hidden = true;
    $("toggle-panel").setAttribute("aria-expanded", "false");
    $("input").focus();
  }

  function select(item) {
    current = item;
    open();
    $("terminal-view").hidden = item !== "terminal";
    $("site-view").hidden = item === "terminal";
    $("terminal-tab").setAttribute("aria-pressed", item === "terminal");
    for (const site of sites) {
      site.view.classList.toggle("current", site === item);
      site.tab.firstChild.setAttribute("aria-pressed", site === item);
    }
    if (desktop.light) for (const site of sites) if (site !== item) sleep(site);
    if (item !== "terminal") {
      if (item.asleep) wake(item);
      item.tab.scrollIntoView({ block: "nearest", inline: "nearest" });
      drawSite();
    }
  }

  $("toggle-panel").addEventListener("click", () => {
    if (!panel.hidden) close();
    else if (current === "terminal") window.CommandWindow.show();
    else select(current);
  });
  $("close-panel").addEventListener("click", close);
  $("terminal-tab").addEventListener("click", () => window.CommandWindow.show());

  // ---------- Width ----------
  const MIN = 320;
  let width = 0;
  try { width = Number(localStorage.getItem("bewbot.panel")) || 0; } catch { /* blocked */ }

  function fitWidth() {
    const room = innerWidth - ($("sidebar").offsetWidth || 0);
    const most = Math.max(MIN, room - 340);
    const now = Math.min(Math.max(width || room / 2, MIN), most);
    panel.style.width = `${now}px`;
    $("panel-edge").setAttribute("aria-valuemin", MIN);
    $("panel-edge").setAttribute("aria-valuemax", Math.round(most));
    $("panel-edge").setAttribute("aria-valuenow", Math.round(now));
  }

  function setWidth(value) {
    width = Math.max(MIN, value);
    fitWidth();
    width = panel.offsetWidth;
    try { localStorage.setItem("bewbot.panel", width); } catch { /* blocked */ }
  }

  const edge = $("panel-edge");
  edge.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    edge.setPointerCapture(event.pointerId);
    panel.classList.add("resizing");
  });
  edge.addEventListener("pointermove", (event) => {
    if (edge.hasPointerCapture(event.pointerId)) setWidth(innerWidth - event.clientX);
  });
  edge.addEventListener("lostpointercapture", () => panel.classList.remove("resizing"));
  edge.addEventListener("keydown", (event) => {
    const step = { ArrowLeft: 30, ArrowRight: -30 }[event.key];
    if (!step) return;
    event.preventDefault();
    setWidth(panel.offsetWidth + step);
  });
  const refit = () => { if (!panel.hidden) fitWidth(); };
  window.addEventListener("resize", refit);
  new ResizeObserver(refit).observe($("sidebar"));

  // ---------- Websites ----------
  // Turns what the person typed into an address, or a web search if it is not one.
  function toAddress(text) {
    const typed = text.trim();
    if (/^https?:\/\//i.test(typed)) return typed;
    if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]|$)/i.test(typed)) return `http://${typed}`;
    if (/^[^\s/:]+\.[^\s/:.]{2,}(:\d+)?([/?#]\S*)?$/.test(typed)) return `https://${typed}`;
    return `https://duckduckgo.com/?q=${encodeURIComponent(typed)}`;
  }

  function addSite(url) {
    const site = { url: url || "", name: "New tab", ready: false };

    site.tab = document.createElement("div");
    site.tab.className = "panel-tab";
    const name = document.createElement("button");
    const shut = document.createElement("button");
    name.type = shut.type = "button";
    name.className = "panel-tab-name";
    shut.className = "panel-tab-close";
    shut.textContent = "×";
    name.addEventListener("click", () => select(site));
    shut.addEventListener("click", () => removeSite(site));
    site.tab.append(name, shut);
    $("site-tabs").append(site.tab);

    createView(site);
    sites.push(site);
    select(site);
    if (url) go(site, url);
    else $("site-address").focus();
  }

  function createView(site) {
    const view = document.createElement("webview");
    site.view = view;
    view.setAttribute("partition", "persist:sites");
    view.setAttribute("allowpopups", ""); // The app turns new windows into tabs here.
    view.addEventListener("dom-ready", () => { site.ready = true; drawSite(); });
    view.addEventListener("page-title-updated", (event) => { site.name = event.title; drawSite(); });
    const moved = (event) => {
      if (event.isMainFrame === false) return;
      site.url = event.url;
      drawSite(true);
    };
    view.addEventListener("did-navigate", (event) => { site.problem = ""; site.name = new URL(event.url).host; moved(event); });
    view.addEventListener("did-navigate-in-page", moved);
    view.addEventListener("did-start-loading", () => { site.loading = true; drawSite(); });
    view.addEventListener("did-stop-loading", () => { site.loading = false; drawSite(); });
    view.addEventListener("did-fail-load", (event) => {
      if (!event.isMainFrame || event.errorCode === -3) return; // -3 means it was stopped on purpose.
      site.problem = `This page could not be opened. Check the address and your connection. (${event.errorDescription || event.errorCode})`;
      drawSite();
    });
  }

  // In light mode, a website in the background is closed to free memory, and loads again when its tab is opened.
  function sleep(site) {
    if (site.asleep || !site.ready || site.view.isCurrentlyAudible()) return;
    site.view.remove();
    site.ready = site.loading = false;
    site.asleep = true;
  }

  function wake(site) {
    site.asleep = false;
    createView(site);
    site.view.classList.add("current");
    go(site, site.url);
  }

  function go(site, url) {
    site.url = url;
    site.problem = "";
    site.view.src = url;
    if (!site.view.isConnected) $("site-pages").append(site.view);
    drawSite(true);
  }

  function removeSite(site) {
    const place = sites.indexOf(site);
    sites.splice(place, 1);
    site.view.remove();
    site.tab.remove();
    if (current !== site) return;
    const next = sites[place] || sites[place - 1];
    if (next) select(next);
    else {
      current = "terminal";
      close();
    }
  }

  function drawSite(newAddress) {
    for (const site of sites) {
      site.tab.firstChild.textContent = site.name;
      site.tab.firstChild.title = site.name;
      site.tab.lastChild.setAttribute("aria-label", `Close ${site.name}`);
    }
    if (current === "terminal") return;
    const site = current;
    const address = $("site-address");
    // Do not overwrite an address the person is typing.
    if (newAddress || document.activeElement !== address) address.value = site.url;
    $("site-back").disabled = !(site.ready && site.view.canGoBack());
    $("site-forward").disabled = !(site.ready && site.view.canGoForward());
    $("site-reload").disabled = !site.ready;
    $("site-outside").disabled = !site.url;
    $("site-pages").classList.toggle("loading", Boolean(site.loading));
    $("site-problem").textContent = site.problem || "";
    $("site-problem").hidden = !site.problem;
    $("site-start").hidden = Boolean(site.url);
  }

  const withSite = (action) => () => { if (current !== "terminal") action(current); };
  $("new-site").addEventListener("click", () => addSite());
  $("site-back").addEventListener("click", withSite((site) => site.view.goBack()));
  $("site-forward").addEventListener("click", withSite((site) => site.view.goForward()));
  $("site-reload").addEventListener("click", withSite((site) => (site.problem ? go(site, site.url) : site.view.reload())));
  $("site-outside").addEventListener("click", withSite((site) => desktop.openOutside(site.url)));
  $("site-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const text = $("site-address").value;
    if (!text.trim() || current === "terminal") return;
    $("site-address").blur();
    go(current, toAddress(text));
  });

  // Links in replies, and new windows opened by websites, become tabs here.
  desktop.onOpenSite(addSite);

  window.SidePanel = { showTerminal: () => select("terminal") };
})();
