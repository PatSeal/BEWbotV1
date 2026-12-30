(function () {
  "use strict";

  const PROVIDERS = Providers.list;
  const $ = (id) => document.getElementById(id);

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function button(text, onClick, className) {
    const node = element("button", className, text);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  }

  // ---------- Settings ----------
  // Storage can be blocked by the browser. BEWbot still works then, but forgets on reload.
  const store = {
    get(area, name) {
      try { return window[area].getItem("bewbot." + name); } catch { return null; }
    },
    set(area, name, value) {
      try { window[area].setItem("bewbot." + name, value); } catch { /* blocked or full */ }
    },
    remove(area, name) {
      try { window[area].removeItem("bewbot." + name); } catch { /* blocked */ }
    },
  };

  // Setting name -> id of its box on the Settings screen.
  const TEXT_FIELDS = {
    baseUrl: "base-url",
    model: "model",
    instructions: "instructions",
    imageModel: "image-model",
    soundModel: "sound-model",
    videoModel: "video-model",
    voice: "voice",
  };

  // What the person typed on the Settings screen.
  const saved = { provider: "openai", remember: false };
  for (const name of Object.keys(TEXT_FIELDS)) saved[name] = "";
  try { Object.assign(saved, JSON.parse(store.get("localStorage", "settings"))); } catch { /* start fresh */ }
  if (!Object.hasOwn(PROVIDERS, saved.provider)) saved.provider = "openai";

  // What is filled in in setting/setting.js. These values win over the Settings screen.
  const { fromFile, fileKey, fileProblem } = readSettingFile();
  const connectionInFile = "provider" in fromFile;

  const settings = Object.assign({}, saved, fromFile);
  let apiKey = connectionInFile
    ? fileKey
    : store.get("localStorage", "key") || store.get("sessionStorage", "key") || "";

  function readSettingFile() {
    const file = window.BEWBOT_SETTING || {};
    const text = (name) => (typeof file[name] === "string" ? file[name].trim() : "");
    const result = { fromFile: {}, fileKey: "", fileProblem: "" };
    if (window.BEWBOT_SETTING_BROKEN) {
      result.fileProblem = "setting/setting.js has a typing mistake, so it was not used. Check the quotes and commas.";
      return result;
    }
    for (const name of Object.keys(TEXT_FIELDS)) {
      if (name !== "baseUrl" && text(name)) result.fromFile[name] = text(name);
    }

    // Provider, address and key stay together, so a key never goes to the wrong provider.
    const provider = text("provider") || "openai";
    const baseUrl = text("baseUrl").replace(/\/+$/, "");
    if (!text("apiKey") && !(provider === "custom" && baseUrl)) return result;
    const wrong = Object.hasOwn(PROVIDERS, provider)
      ? addressProblem({ provider, baseUrl })
      : `The provider must be one of: ${Object.keys(PROVIDERS).join(", ")}.`;
    if (wrong) {
      result.fileProblem = "The key in setting/setting.js was not used. " + wrong;
      return result;
    }
    Object.assign(result.fromFile, { provider, baseUrl });
    result.fileKey = text("apiKey");
    return result;
  }

  function addressProblem(form) {
    if (form.provider !== "custom") return "";
    let url;
    try { url = new URL(form.baseUrl); } catch { return "Enter the full API address, for example http://localhost:11434/v1."; }
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol === "https:" || (url.protocol === "http:" && local)) return "";
    return "Use an https:// address, so your key is not sent unprotected.";
  }

  const connectionFor = (form, key) => ({
    provider: form.provider,
    address: PROVIDERS[form.provider].address || form.baseUrl,
    key,
  });
  const modelFor = (kind) => (kind === "text" ? settings.model : settings[kind + "Model"] || PROVIDERS[settings.provider].models[kind] || "");
  const isConnected = () => Boolean(settings.provider === "custom" ? settings.baseUrl : apiKey);

  // ---------- Conversations ----------
  // A chat is { id, title, pinned, updated, messages }.
  // A message is { role, kind, content, files?, media?, cut? }.
  //   kind:  "text", "image", "sound" or "video"
  //   files: [{ name, kind: "image" | "pdf" | "text" | "audio" | "video", type, blob | text }]
  //   media: the image, sound or video that was made (a Blob)
  let chats = [];
  let active = blankChat();
  const live = new Map(); // chat id -> { request, problem, job } while the page is open
  const drafts = new Map(); // chat id -> what was typed but not sent

  function blankChat() {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    return { id, title: "", pinned: false, updated: Date.now(), messages: [] };
  }

  function stateOf(chat) {
    if (!live.has(chat.id)) live.set(chat.id, { request: null, problem: null, job: null });
    return live.get(chat.id);
  }

  async function saveChat(chat) {
    if (!chats.includes(chat)) return;
    try {
      await Chats.save(chat);
    } catch {
      showNotice("This conversation could not be saved in your browser, so it will be gone after you reload.");
    }
  }

  function openChat(chat) {
    drafts.set(active.id, { text: input.value, files: attached, mode });
    active = chat;
    store.set("sessionStorage", "open", chat.id);
    const draft = drafts.get(chat.id) || { text: "", files: [], mode: "text" };
    input.value = draft.text;
    attached = draft.files;
    mode = draft.mode;
    $("composer-error").textContent = "";
    clearLog();
    if (narrow.matches) showSide(false);
    render();
    fitInput();
    scrollToEnd();
  }

  function newChat() {
    if (active.messages.length) openChat(blankChat());
    else if (narrow.matches) showSide(false);
    input.focus();
  }

  // ---------- Asking and creating ----------
  async function run(chat, job) {
    const state = stateOf(chat);
    if (state.request) return;
    const current = { controller: new AbortController(), text: "", kind: job.kind };
    const signal = current.controller.signal;
    const conn = connectionFor(settings, apiKey);
    const model = modelFor(job.kind);
    Object.assign(state, { request: current, problem: null, job });
    render();
    if (chat === active) scrollToEnd();

    const reply = { role: "assistant", kind: job.kind, content: "" };
    let failure = null;
    try {
      if (job.kind === "text") {
        reply.cut = await Providers.chat(conn, {
          model,
          instructions: [settings.instructions, window.CommandWindow?.instructions].filter(Boolean).join("\n\n"),
          // Created images, sound and video are left out: most chat models cannot take them back.
          messages: chat.messages.filter((message) => message.kind === "text"),
          signal,
          onText(text) {
            current.text += text;
            if (chat === active) scheduleDraft();
          },
        });
        if (!current.text) failure = { message: "The AI provider sent an empty reply." };
      } else {
        reply.media = await Providers.make(conn, job.kind, {
          model,
          voice: settings.voice,
          prompt: job.prompt,
          images: job.files,
          signal,
        });
      }
    } catch (error) {
      if (error.name === "AbortError") {
        failure = {
          message: job.kind === "text" ? "Reply stopped." : "Stopped waiting. The provider may still finish this and charge you for it.",
          quiet: Boolean(current.text),
        };
      } else if (error instanceof Error) {
        console.error(error);
        failure = { message: "The connection was lost before this finished." };
      } else failure = error;
      reply.cut = true;
    }

    reply.content = current.text;
    if (reply.content || reply.media) chat.messages.push(reply);
    Object.assign(state, { request: null, problem: failure && !failure.quiet ? failure : null });
    chat.updated = Date.now();
    render();
    saveChat(chat);
  }

  function retry() {
    const state = stateOf(active);
    const last = active.messages.at(-1);
    if (last?.role === "assistant" && last.cut && state.job?.kind === "text") active.messages.pop();
    const asked = active.messages.findLast((message) => message.role === "user");
    run(active, state.job || { kind: asked.kind, prompt: asked.content, files: asked.files || [] });
  }

  function send() {
    const text = input.value.trim();
    const error = $("composer-error");
    error.textContent = "";
    if (stateOf(active).request || (!text && !attached.length)) return;
    if (!isConnected() || !modelFor(mode)) return openSettings(mode);

    if (mode !== "text") {
      const allowed = PROVIDERS[settings.provider].imageInputs[mode] || 0;
      if (!text) error.textContent = mode === "sound" ? "Type the words to say." : `Describe the ${mode} you want.`;
      else if (attached.length && !allowed) error.textContent = `${PROVIDERS[settings.provider].name} cannot use attached files to make ${mode === "image" ? "an image" : mode === "video" ? "a video" : "sound"}. Remove them first.`;
      else if (attached.some((file) => file.kind !== "image")) error.textContent = "Only images can be attached for this. Remove the other files.";
      else if (attached.length > allowed) error.textContent = `Attach at most ${allowed} ${allowed === 1 ? "image" : "images"} for this.`;
      if (error.textContent) return;
    }

    const message = { role: "user", kind: mode, content: text };
    if (attached.length) message.files = attached;
    active.messages.push(message);
    if (!active.title) active.title = (text || attached[0].name).replace(/\s+/g, " ").slice(0, 80);
    if (!chats.includes(active)) chats.push(active);
    active.updated = Date.now();
    saveChat(active);

    input.value = "";
    attached = [];
    fitInput();
    run(active, { kind: mode, prompt: text, files: message.files || [] });
  }

  // ---------- Attached files ----------
  const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
  const MAX_FILES = 10;
  let attached = [];

  // Large photos are made smaller: they upload faster and stay within every provider's limit.
  async function readImage(file) {
    let picture;
    try { picture = await createImageBitmap(file); } catch { throw `"${file.name}" is not an image this browser can open.`; }
    const longest = Math.max(picture.width, picture.height);
    if (IMAGE_TYPES.includes(file.type) && longest <= 2048 && file.size <= 3e6) return file;
    const scale = Math.min(1, 2048 / longest);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  }

  async function readFile(file) {
    if (file.type.startsWith("image/") && file.type !== "image/svg+xml") {
      const blob = await readImage(file);
      return { name: file.name, kind: "image", type: blob.type, blob };
    }
    const kind = file.type === "application/pdf" ? "pdf" : file.type.match(/^(audio|video)\//)?.[1];
    if (kind) {
      const wrong = Providers.fileProblem(settings.provider, kind, file.type);
      if (wrong) throw wrong;
      if (file.size > 20e6) throw `"${file.name}" is too large. Files can be up to 20 MB.`;
      return { name: file.name, kind, type: file.type, blob: file };
    }
    const wrongType = `"${file.name}" cannot be read. Use images, music, video, PDF or text files.`;
    if (file.size > 500e3) throw `"${file.name}" cannot be read. Text files can be up to 500 KB.`;
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (text.includes("\0")) throw wrongType;
      return { name: file.name, kind: "text", type: "text/plain", text };
    } catch { throw wrongType; }
  }

  async function addFiles(files) {
    const chat = active;
    const problems = [];
    for (const file of files) {
      try {
        const ready = await readFile(file);
        if (chat !== active) return;
        if (attached.length >= MAX_FILES) { problems.push(`You can attach up to ${MAX_FILES} files.`); break; }
        attached = [...attached, ready];
      } catch (problem) {
        problems.push(typeof problem === "string" ? problem : `"${file.name}" could not be read.`);
      }
    }
    $("composer-error").textContent = problems.join(" ");
    renderComposer();
    input.focus();
  }

  // ---------- Attached folders ----------
  // A folder's text files are joined into one attachment. Its pictures and other media are attached as usual.
  const MAX_FOLDER_TEXT = 500e3;
  const SKIP_FOLDERS = new Set(["node_modules", ".git", ".svn", ".hg", ".idea", ".vs", ".vscode", ".next", ".nuxt", ".cache",
    ".gradle", ".venv", "venv", "__pycache__", "dist", "build", "out", "target", "coverage"]);
  const SKIP_FILES = /^(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|composer\.lock|poetry\.lock|cargo\.lock|thumbs\.db|desktop\.ini|\.ds_store)$|\.(min\.(js|css)|map)$/i;
  const PRIVATE_FILES = /^\.env(?!\.(example|sample|template)$)|^(\.npmrc|\.netrc|\.pgpass|\.git-credentials|credentials(\.json)?|secrets?\.\w+)$|^id_(rsa|dsa|ecdsa|ed25519)$|\.(pem|key|pfx|p12|jks|keystore|kdbx|ppk)$/i;

  // Lists a dropped folder without opening the folders that are skipped.
  async function listFolder(entry, folder = entry.name) {
    const found = [];
    const reader = entry.createReader();
    while (true) {
      // The browser hands over the contents in parts.
      const part = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      if (!part.length) return found;
      for (const item of part) {
        const path = `${folder}/${item.name}`;
        if (item.isDirectory) {
          if (!SKIP_FOLDERS.has(item.name.toLowerCase())) found.push(...await listFolder(item, path));
        } else {
          found.push({ path, file: await new Promise((resolve, reject) => item.file(resolve, reject)) });
        }
      }
    }
  }

  // files: [{ path: "my-app/src/a.js", file }]
  async function addFolder(files) {
    if (!files.length) {
      $("composer-error").textContent = "This folder is empty, or has only files that BEWbot skips.";
      return;
    }
    const chat = active;
    const name = files[0].path.split("/")[0];
    const wanted = files.filter(({ path, file }) => !SKIP_FILES.test(file.name)
      && !path.split("/").slice(1, -1).some((part) => SKIP_FOLDERS.has(part.toLowerCase())));
    wanted.sort((a, b) => a.path.localeCompare(b.path));
    $("mode-hint").textContent = "Reading the folder…";

    const texts = [];
    const media = [];
    const left = { secret: 0, large: 0, other: 0 };
    let size = 0;
    for (const { path, file } of wanted) {
      if (PRIVATE_FILES.test(file.name)) { left.secret++; continue; }
      if (/^(image|audio|video)\/|^application\/pdf$/.test(file.type) && file.type !== "image/svg+xml") { media.push(file); continue; }
      try {
        // A look at the start is enough to recognise most files that are not text.
        if (new Uint8Array(await file.slice(0, 1000).arrayBuffer()).includes(0)) { left.other++; continue; }
        if (size + file.size > MAX_FOLDER_TEXT) { left.large++; continue; }
        const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
        size += file.size;
        texts.push(`--- ${path} ---\n${text}`);
      } catch { left.other++; }
    }
    if (chat !== active) return;

    const problems = [];
    const count = (number, one, many) => `${number} ${number === 1 ? one : many}`;
    const room = MAX_FILES - attached.length;
    if (texts.length && room < 1) problems.push(`You can attach up to ${MAX_FILES} files and folders.`);
    else if (texts.length) {
      const text = texts.join("\n\n");
      const tokens = Math.max(1, Math.round(text.length / 4000));
      attached = [...attached, {
        name, kind: "text", type: "text/plain", text, folder: true,
        note: `${count(texts.length, "file", "files")}, about ${tokens},000 tokens`,
      }];
    }
    // All or none, because the first few pictures of many would be a random choice.
    let mediaProblem = "";
    if (media.length && media.length <= MAX_FILES - attached.length) {
      await addFiles(media);
      mediaProblem = $("composer-error").textContent;
      if (chat !== active) return;
    } else if (media.length) {
      problems.push(`${count(media.length, "image or media file was", "images and media files were")} left out, because a message can hold ${MAX_FILES} attachments.`);
    }
    if (left.secret) problems.push(`${count(left.secret, "file", "files")} left out: may hold passwords or keys.`);
    if (left.large) problems.push(`${count(left.large, "file", "files")} left out: over the 500 KB limit for a folder.`);
    if (left.other) problems.push(`${count(left.other, "file", "files")} left out: not a type BEWbot can read.`);
    if (!wanted.length) problems.push("This folder has only files that BEWbot skips.");
    $("composer-error").textContent = [mediaProblem, ...problems].filter(Boolean).join(" ");
    renderComposer();
    input.focus();
  }

  $("attach-files").addEventListener("click", () => {
    $("attach-menu").hidePopover();
    $("file-input").click();
  });
  $("attach-folder").addEventListener("click", () => {
    $("attach-menu").hidePopover();
    $("folder-input").click();
  });
  $("folder-input").addEventListener("change", (event) => {
    addFolder([...event.target.files].map((file) => ({ path: file.webkitRelativePath || file.name, file })));
    event.target.value = "";
  });
  $("file-input").addEventListener("change", (event) => {
    addFiles([...event.target.files]);
    event.target.value = "";
  });
  const hasFiles = (event) => event.dataTransfer?.types.includes("Files") && !document.querySelector("dialog[open]");
  document.addEventListener("dragover", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    document.body.classList.add("dropping");
  });
  document.addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) document.body.classList.remove("dropping");
  });
  document.addEventListener("drop", (event) => {
    document.body.classList.remove("dropping");
    if (!hasFiles(event)) return;
    event.preventDefault();
    dropFiles([...event.dataTransfer.items]);
  });

  async function dropFiles(items) {
    // These must all be read at once: the browser forgets them after the first wait.
    const dropped = items.filter((item) => item.kind === "file")
      .map((item) => ({ entry: item.webkitGetAsEntry?.(), file: item.getAsFile() }));
    const folders = dropped.filter(({ entry }) => entry?.isDirectory);
    const files = dropped.filter(({ entry, file }) => !entry?.isDirectory && file).map(({ file }) => file);
    const chat = active;
    const problems = [];
    const note = () => { if ($("composer-error").textContent) problems.push($("composer-error").textContent); };
    if (files.length) { await addFiles(files); note(); }
    for (const { entry } of folders) {
      let found;
      try { found = await listFolder(entry); } catch { problems.push(`"${entry.name}" could not be read.`); continue; }
      if (chat !== active) return;
      await addFolder(found);
      note();
    }
    if (chat === active) $("composer-error").textContent = problems.join(" ");
  }

  // ---------- Drawing: conversation ----------
  const scroller = $("scroller");
  const log = $("log");
  const drawn = new Map(); // message -> its element, so playing sound or video is not interrupted
  let links = []; // object URLs in use by the open conversation
  let tail = null; // the reply being written, or the last problem
  let draftQueued = false;
  let draftPause = 0;

  const nearEnd = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80;
  const scrollToEnd = () => { scroller.scrollTop = scroller.scrollHeight; };

  function linkTo(blob) {
    const url = URL.createObjectURL(blob);
    links.push(url);
    return url;
  }

  function clearLog() {
    log.replaceChildren();
    drawn.clear();
    tail = null;
    links.forEach((url) => URL.revokeObjectURL(url));
    links = [];
  }

  function fileChip(file, url) {
    const chip = element("div", file.folder ? "file folder" : "file");
    if (file.kind === "image") {
      const picture = element("img");
      picture.src = url;
      picture.alt = "";
      chip.append(picture);
    }
    const label = file.note ? `${file.name} (${file.note})` : file.name;
    const name = element("span", "", label);
    name.title = label;
    chip.append(name);
    return chip;
  }

  function drawMedia(message) {
    const parts = [];
    const url = linkTo(message.media);
    const keepUp = () => { if (nearEnd() || message === active.messages.at(-1)) scrollToEnd(); };
    let view;
    if (message.kind === "image") {
      view = element("img", "made");
      view.alt = "Image made by AI";
      view.addEventListener("load", keepUp, { once: true });
    } else {
      view = element(message.kind === "video" ? "video" : "audio");
      view.controls = true;
      if (message.kind === "video") view.addEventListener("loadedmetadata", keepUp, { once: true });
    }
    view.src = url;
    parts.push(view);
    if (message.kind === "sound") parts.push(element("p", "note", "This voice is made by AI."));

    const actions = element("div", "message-actions");
    const save = element("a", "", "Download");
    const ending = message.media.type.split("/")[1].split(/[;+]/)[0];
    save.href = url;
    save.download = `bewbot-${message.kind}.${{ jpeg: "jpg", mpeg: "mp3" }[ending] || ending}`;
    actions.append(save);
    parts.push(actions);
    return parts;
  }

  function drawMessage(message) {
    const isUser = message.role === "user";
    const row = element("div", "message " + (isUser ? "user" : "bot"));
    if (isUser) {
      if (message.files) {
        const files = element("div", "files");
        files.append(...message.files.map((file) => {
          if (file.kind !== "audio" && file.kind !== "video") return fileChip(file, file.kind === "image" && linkTo(file.blob));
          const player = element(file.kind);
          player.controls = true;
          player.src = linkTo(file.blob);
          player.title = file.name;
          const box = element("div", "player");
          box.append(player, element("span", "", file.name));
          return box;
        }));
        row.append(files);
      }
      if (message.content) row.append(element("div", "text", message.content));
      return row;
    }
    if (message.media) {
      row.append(...drawMedia(message));
      return row;
    }
    const prose = element("div", "prose");
    prose.append(renderMarkdown(message.content));
    const words = prose.innerText || prose.textContent;
    if (!message.cut) window.CommandWindow?.addRunButtons(prose);
    row.append(prose);
    if (message.cut) row.append(element("p", "note", "This reply is incomplete."));
    const actions = element("div", "message-actions");
    const copy = button("Copy", async () => {
      try {
        await navigator.clipboard.writeText(message.content);
        copy.textContent = "Copied";
      } catch { copy.textContent = "Could not copy"; }
      setTimeout(() => { copy.textContent = "Copy"; }, 1500);
    });
    const listen = button("Listen", () => run(active, { kind: "sound", prompt: words, files: [] }), "listen");
    actions.append(copy, listen);
    row.append(actions);
    return row;
  }

  const WAITING = {
    text: "Thinking…",
    image: "Making your image…",
    sound: "Making your sound…",
    video: "Making your video. This can take several minutes, so keep this page open…",
  };

  function drawDraft() {
    const { request } = stateOf(active);
    if (!request || !tail) return;
    const follow = nearEnd();
    if (request.text) {
      const prose = element("div", "prose");
      prose.append(renderMarkdown(request.text));
      tail.replaceChildren(prose);
    } else {
      tail.replaceChildren(element("p", "thinking", WAITING[request.kind]));
    }
    if (follow) scrollToEnd();
  }

  function scheduleDraft() {
    if (draftQueued) return;
    draftQueued = true;
    // Long replies take longer to draw, so a slow PC draws them less often and stays usable.
    setTimeout(() => requestAnimationFrame(() => {
      const started = performance.now();
      draftQueued = false;
      drawDraft();
      draftPause = Math.min((performance.now() - started) * 4, 1000);
    }), draftPause);
  }

  function renderLog() {
    const follow = nearEnd();
    const { request, problem } = stateOf(active);
    if (tail) tail.remove();
    tail = null;
    for (const [message, node] of drawn) {
      if (active.messages.includes(message)) continue;
      node.remove();
      drawn.delete(message);
    }
    for (const message of active.messages) {
      if (drawn.has(message)) continue;
      const node = drawMessage(message);
      drawn.set(message, node);
      log.append(node);
    }

    // A question without an answer means the page was closed before the reply arrived.
    const trouble = problem || (active.messages.at(-1)?.role === "user" && { message: "This was not answered." });
    if (request) {
      tail = element("div", "message bot");
      log.append(tail);
      drawDraft();
    } else if (trouble) {
      tail = element("div", "message bot");
      const box = element("div", "problem");
      const text = element("p", "", trouble.message);
      if (trouble.detail) text.append(element("br"), element("span", "detail", trouble.detail));
      box.append(text, button("Try again", retry));
      tail.append(box);
      log.append(tail);
    }
    log.setAttribute("aria-busy", String(Boolean(request)));
    log.classList.toggle("can-speak", PROVIDERS[settings.provider].makes.includes("sound") && Boolean(modelFor("sound")));
    if (follow) scrollToEnd();

    const ready = isConnected() && settings.model;
    $("empty").hidden = active.messages.length > 0;
    $("empty-title").textContent = ready ? "What would you like to do?" : "Chat with AI using your own key";
    $("empty-text").textContent = ready
      ? "Ask a question, attach a file, or create something new."
      : isConnected()
        ? "You are connected. Choose a chat model to start."
        : "Add an API key from OpenAI, OpenRouter, Hugging Face, Claude or a compatible provider to start.";
    $("empty-action").hidden = ready;
    $("empty-action").textContent = isConnected() ? "Choose a model" : "Add your API key";
  }

  // ---------- Drawing: message box ----------
  const input = $("input");
  const KINDS = { text: "Chat", image: "Create image", sound: "Create sound", video: "Create video" };
  let mode = "text";
  let chipLinks = [];

  function fitInput() {
    input.style.height = "auto";
    input.style.height = input.scrollHeight + "px";
    input.style.overflowY = input.scrollHeight > 200 ? "auto" : "hidden";
  }

  function renderComposer() {
    const provider = PROVIDERS[settings.provider];
    if (!provider.makes.includes(mode)) mode = "text";
    $("mode").replaceChildren(...Object.entries(KINDS).map(([kind, label]) => {
      const available = provider.makes.includes(kind);
      const option = new Option(available ? label : `${label} (not with ${provider.name})`, kind, false, kind === mode);
      option.disabled = !available;
      return option;
    }));
    input.placeholder = { text: "Type a message", image: "Describe the image", sound: "Type the words to say", video: "Describe the video" }[mode];
    $("mode-hint").textContent = {
      text: "",
      image: provider.imageInputs.image ? "Attach an image to change it." : "",
      sound: "Read aloud by an AI voice.",
      video: "Usually costs more than chat.",
    }[mode];
    $("model-label").textContent = modelFor(mode) || "Choose a model";

    const busy = Boolean(stateOf(active).request);
    $("send").setAttribute("aria-label", busy ? "Stop" : "Send");
    $("send").title = busy ? "Stop" : "Send";
    $("send-icon").setAttribute("href", busy ? "#i-stop" : "#i-up");

    chipLinks.forEach((url) => URL.revokeObjectURL(url));
    chipLinks = [];
    $("attached").replaceChildren(...attached.map((file) => {
      let url;
      if (file.kind === "image") chipLinks.push(url = URL.createObjectURL(file.blob));
      const chip = fileChip(file, url);
      const remove = button("Remove", () => {
        attached = attached.filter((other) => other !== file);
        renderComposer();
        input.focus();
      });
      remove.setAttribute("aria-label", "Remove " + file.name);
      chip.append(remove);
      return chip;
    }));
  }

  input.addEventListener("input", fitInput);
  window.addEventListener("resize", fitInput);
  input.addEventListener("keydown", (event) => {
    // isComposing: Enter is choosing a word in a Chinese, Japanese or Korean keyboard.
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    send();
  });
  input.addEventListener("paste", (event) => {
    const files = [...event.clipboardData.files];
    if (!files.length || event.clipboardData.types.includes("text/plain")) return;
    event.preventDefault();
    addFiles(files);
  });
  $("mode").addEventListener("change", () => {
    mode = $("mode").value;
    $("composer-error").textContent = "";
    renderComposer();
    input.focus();
  });
  $("composer").addEventListener("submit", (event) => {
    event.preventDefault();
    const { request } = stateOf(active);
    if (request) request.controller.abort();
    else send();
  });

  // ---------- Drawing: side panel and title ----------
  const narrow = window.matchMedia("(max-width: 760px)");
  const showSide = (open) => document.body.classList.toggle("side-open", open);

  function toggleSide(open) {
    showSide(open);
    if (!narrow.matches) store.set("localStorage", "side", open ? "open" : "closed");
    $(open ? "close-side" : "open-side").focus();
  }

  function renderSide() {
    const words = $("search").value.trim().toLowerCase();
    const found = chats
      .filter((chat) => !words || chat.title.toLowerCase().includes(words) ||
        chat.messages.some((message) => message.content.toLowerCase().includes(words)))
      .sort((a, b) => b.updated - a.updated);
    const parts = [];
    for (const [label, group] of [["Pinned", found.filter((chat) => chat.pinned)], ["Recent", found.filter((chat) => !chat.pinned)]]) {
      if (!group.length) continue;
      parts.push(element("h2", "", label));
      for (const chat of group) {
        const row = button("", () => openChat(chat));
        row.append(element("span", "", chat.title));
        row.title = chat.title;
        if (stateOf(chat).request) row.append(element("span", "busy", "Working"));
        if (chat === active) row.setAttribute("aria-current", "true");
        parts.push(row);
      }
    }
    if (!parts.length) parts.push(element("p", "", words ? "Nothing found." : "Your conversations will appear here."));
    $("chat-list").replaceChildren(...parts);
  }

  function renderTitle() {
    $("chat-title").textContent = active.title || "New chat";
    $("chat-menu-button").hidden = !chats.includes(active);
    $("pin-chat").textContent = active.pinned ? "Unpin" : "Pin";
  }

  function render() {
    renderSide();
    renderTitle();
    renderLog();
    renderComposer();
  }

  $("open-side").addEventListener("click", () => toggleSide(true));
  $("close-side").addEventListener("click", () => toggleSide(false));
  $("backdrop").addEventListener("click", () => toggleSide(false));
  $("sidebar").addEventListener("keydown", (event) => {
    if (event.key === "Escape" && narrow.matches) toggleSide(false);
  });
  const fitSide = () => showSide(!narrow.matches && store.get("localStorage", "side") !== "closed");
  narrow.addEventListener("change", fitSide);
  $("new-chat").addEventListener("click", newChat);
  $("search").addEventListener("input", renderSide);

  function setUpMenu(menu, opener, place) {
    const move = () => place(opener.getBoundingClientRect(), menu.style);
    if ("popover" in HTMLElement.prototype) {
      menu.addEventListener("beforetoggle", move);
      return;
    }
    // Older browsers, such as the last ones for Windows 7 and 8.1, need the menu opened by hand.
    const show = (open) => {
      menu.hidden = !open;
      opener.setAttribute("aria-expanded", String(open));
    };
    menu.hidePopover = () => show(false);
    show(false);
    opener.addEventListener("click", () => { move(); show(menu.hidden); });
    document.addEventListener("click", (event) => {
      if (!menu.contains(event.target) && !opener.contains(event.target)) show(false);
    });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") show(false); });
  }

  setUpMenu($("chat-menu"), $("chat-menu-button"), (place, style) => {
    style.top = place.bottom + 4 + "px";
    style.left = Math.max(8, Math.min(place.left, innerWidth - 170)) + "px";
  });
  setUpMenu($("attach-menu"), $("attach"), (place, style) => {
    style.bottom = innerHeight - place.top + 4 + "px";
    style.left = place.left + "px";
  });
  $("pin-chat").addEventListener("click", () => {
    $("chat-menu").hidePopover();
    active.pinned = !active.pinned;
    render();
    saveChat(active);
  });
  $("rename-chat").addEventListener("click", () => {
    $("chat-menu").hidePopover();
    $("rename-input").value = active.title;
    $("rename").returnValue = "";
    $("rename").showModal();
    $("rename-input").select();
  });
  $("cancel-rename").addEventListener("click", () => $("rename").close());
  $("rename").addEventListener("close", () => {
    const title = $("rename-input").value.trim();
    if ($("rename").returnValue !== "ok" || !title) return;
    active.title = title;
    render();
    saveChat(active);
  });
  $("delete-chat").addEventListener("click", () => {
    $("chat-menu").hidePopover();
    $("confirm-delete").returnValue = "";
    $("confirm-delete").showModal();
  });
  $("confirm-delete").addEventListener("close", async () => {
    if ($("confirm-delete").returnValue !== "ok") return;
    const gone = active;
    chats = chats.filter((chat) => chat !== gone);
    stateOf(gone).request?.controller.abort();
    openChat(blankChat());
    try {
      await Chats.remove(gone.id);
    } catch {
      showNotice("The conversation could not be deleted from your browser. It may come back after you reload.");
    }
  });

  // ---------- Theme ----------
  function labelTheme() {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    $("theme").title = `Switch to ${next} mode`;
    $("theme").setAttribute("aria-label", $("theme").title);
  }
  $("theme").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    store.set("localStorage", "theme", next);
    labelTheme();
  });

  // ---------- Settings screen ----------
  const dialog = $("settings");
  const MODEL_HELP = $("model-status").textContent;
  const MODEL_LISTS = { text: "model-list", image: "image-list", sound: "sound-list", video: "video-list" };
  let voices = new Map();

  $("provider").append(...Object.entries(PROVIDERS).map(([id, provider]) =>
    new Option(id === "custom" ? "Other (OpenAI-compatible)" : provider.name, id)));

  function fillList(id, values) {
    $(id).replaceChildren(...values.map((value) => {
      const option = element("option");
      option.value = value;
      return option;
    }));
  }

  function fillVoices() {
    const provider = PROVIDERS[$("provider").value];
    fillList("voice-list", voices.get($("sound-model").value.trim() || provider.models.sound) || provider.voices || []);
  }

  // Shows only what the chosen provider can do.
  function fitToProvider() {
    const provider = PROVIDERS[$("provider").value];
    $("provider-note").textContent = provider.note;
    $("url-field").hidden = $("provider").value !== "custom";
    $("media-settings").hidden = provider.makes.length === 1;
    $("voice-field").hidden = Boolean(provider.noVoice);
    for (const field of $("media-settings").querySelectorAll("[data-kind]")) {
      const kind = field.dataset.kind;
      field.hidden = !provider.makes.includes(kind);
      $(kind + "-model").placeholder = provider.models[kind] || "Model name";
    }
    for (const id of Object.values(MODEL_LISTS)) $(id).replaceChildren();
    voices = new Map();
    fillVoices();
    $("model-status").textContent = MODEL_HELP;
  }

  function openSettings(kind) {
    $("provider").value = settings.provider;
    $("api-key").value = apiKey;
    $("remember").checked = settings.remember;
    for (const [name, id] of Object.entries(TEXT_FIELDS)) {
      $(id).value = settings[name];
      $(id).disabled = name === "baseUrl" ? connectionInFile : name in fromFile;
    }
    for (const id of ["provider", "api-key", "remember"]) $(id).disabled = connectionInFile;
    $("delete-key").hidden = !apiKey || connectionInFile;
    $("file-note").hidden = Object.keys(fromFile).length === 0;
    $("settings-error").textContent = "";
    $("instructions-status").textContent = "";
    $("load-instructions").disabled = "instructions" in fromFile;
    fitToProvider();
    $("media-settings").open = kind in MODEL_LISTS && kind !== "text";
    dialog.showModal();
  }

  function readForm() {
    const form = { provider: $("provider").value, remember: $("remember").checked };
    for (const [name, id] of Object.entries(TEXT_FIELDS)) form[name] = $(id).value.trim();
    form.baseUrl = form.baseUrl.replace(/\/+$/, "");
    return form;
  }

  $("provider").addEventListener("change", () => {
    // Clear the key so one provider's key is never sent to another. Model names differ too.
    $("api-key").value = "";
    for (const [name, id] of Object.entries(TEXT_FIELDS)) {
      if (/model|voice/i.test(name) && !(name in fromFile)) $(id).value = "";
    }
    fitToProvider();
  });
  $("sound-model").addEventListener("change", () => {
    if (!("voice" in fromFile)) $("voice").value = "";
    fillVoices();
  });

  // Puts a text file in the instructions box, where it can still be changed before saving.
  async function loadInstructions(file) {
    const status = $("instructions-status");
    if (!/\.txt$/i.test(file.name)) { status.textContent = "Choose a .txt file."; return; }
    if (file.size > 100e3) { status.textContent = "This file is too large. Instructions can be up to 100 KB."; return; }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      // Older versions of Notepad can save as UTF-16, which starts with these two bytes.
      const isUtf16 = bytes[0] === 0xff && bytes[1] === 0xfe;
      const text = new TextDecoder(isUtf16 ? "utf-16le" : "utf-8", { fatal: true }).decode(bytes).trim();
      if (text.includes("\0")) throw new Error("not text");
      if (!text) { status.textContent = "This file is empty."; return; }
      $("instructions").value = text;
      status.textContent = `Loaded "${file.name}". Save to use it.`;
    } catch {
      status.textContent = "This file could not be read. In Notepad, use Save as and choose UTF-8.";
    }
  }

  $("load-instructions").addEventListener("click", () => $("instructions-file").click());
  $("instructions-file").addEventListener("change", (event) => {
    const [file] = event.target.files;
    event.target.value = "";
    if (file) loadInstructions(file);
  });

  $("load-models").addEventListener("click", async () => {
    const form = readForm();
    const status = $("model-status");
    const wrong = addressProblem(form);
    if (wrong) { status.textContent = wrong; return; }
    const loader = $("load-models");
    loader.disabled = true;
    status.textContent = "Loading models…";
    try {
      const found = await Providers.listModels(connectionFor(form, $("api-key").value.trim()));
      if ($("provider").value !== form.provider) return;
      for (const [kind, id] of Object.entries(MODEL_LISTS)) fillList(id, found[kind]);
      voices = found.voices;
      fillVoices();
      status.textContent = found.text.length
        ? `${found.text.length} chat models loaded. Click the box to choose one.`
        : "No models were listed. Type the model name instead.";
    } catch (error) {
      if ($("provider").value !== form.provider) return;
      status.textContent = error instanceof Error ? "Could not read the model list. Type the model name instead." : error.message;
    } finally {
      loader.disabled = false;
    }
  });

  $("settings-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = readForm();
    const key = $("api-key").value.trim();
    let wrong = addressProblem(form);
    if (!wrong && !key && form.provider !== "custom") wrong = "Enter your API key.";
    if (!wrong && !form.model) wrong = "Choose a chat model.";
    $("settings-error").textContent = wrong;
    if (wrong) return;

    // Save only what was typed here, never what came from the setting file.
    for (const name of Object.keys(form)) {
      if (!(name in fromFile)) saved[name] = form[name];
    }
    Object.assign(settings, saved, fromFile);
    store.set("localStorage", "settings", JSON.stringify(saved));
    if (!connectionInFile) {
      apiKey = key;
      store.remove("localStorage", "key");
      store.remove("sessionStorage", "key");
      if (key) store.set(settings.remember ? "localStorage" : "sessionStorage", "key", key);
    }
    dialog.close();
    render();
    input.focus();
  });

  $("delete-key").addEventListener("click", () => {
    apiKey = "";
    store.remove("localStorage", "key");
    store.remove("sessionStorage", "key");
    $("api-key").value = "";
    $("delete-key").hidden = true;
    render();
  });
  $("cancel-settings").addEventListener("click", () => dialog.close());
  for (const id of ["open-settings", "empty-action"]) $(id).addEventListener("click", () => openSettings());
  $("model-label").addEventListener("click", () => openSettings(mode));

  // ---------- Start ----------
  function showNotice(text) {
    $("setting-notice").textContent = text;
    $("setting-notice").hidden = !text;
  }

  async function start() {
    showNotice(fileProblem);
    labelTheme();
    fitSide();
    render();
    fitInput();
    try {
      chats = [...await Chats.all(), ...chats];
    } catch {
      showNotice(fileProblem || "This browser is blocking storage, so conversations will be gone after you reload.");
    }
    const last = chats.find((chat) => chat.id === store.get("sessionStorage", "open"));
    if (last && !active.messages.length && !input.value) openChat(last);
    else renderSide();
  }
  start();
})();
