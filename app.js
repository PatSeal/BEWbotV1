(function () {
  "use strict";

  const PROVIDERS = {
    openai: "https://api.openai.com/v1",
    openrouter: "https://openrouter.ai/api/v1",
  };
  const $ = (id) => document.getElementById(id);

  // ---------- Saved data ----------
  // Storage can be blocked by the browser. The chat still works then, but forgets on reload.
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
    json(area, name, fallback) {
      try { return JSON.parse(this.get(area, name)) || fallback; } catch { return fallback; }
    },
  };

  // What the person typed on the Settings screen.
  const saved = Object.assign(
    { provider: "openai", baseUrl: "", model: "", instructions: "", remember: false },
    store.json("localStorage", "settings", {})
  );

  // What is filled in in setting/setting.js. These values win over the Settings screen.
  const { fromFile, fileKey, fileProblem } = readSettingFile();
  const connectionInFile = "provider" in fromFile;

  const settings = Object.assign({}, saved, fromFile);
  let apiKey = connectionInFile
    ? fileKey
    : store.get("localStorage", "key") || store.get("sessionStorage", "key") || "";
  let messages = store.json("sessionStorage", "chat", []); // [{ role, content, stopped? }]
  let request = null; // the reply being written: { controller, text }
  let problem = null; // the last failure: { message, detail }

  const addressOf = (s) => PROVIDERS[s.provider] || s.baseUrl;
  const isReady = () => Boolean(addressOf(settings) && settings.model && (apiKey || settings.provider === "custom"));
  const saveChat = () => store.set("sessionStorage", "chat", JSON.stringify(messages));

  function readSettingFile() {
    const file = window.BEWBOT_SETTING || {};
    const text = (name) => (typeof file[name] === "string" ? file[name].trim() : "");
    const result = { fromFile: {}, fileKey: "", fileProblem: "" };
    if (window.BEWBOT_SETTING_BROKEN) {
      result.fileProblem = "setting/setting.js has a typing mistake, so it was not used. Check the quotes and commas.";
      return result;
    }
    if (text("model")) result.fromFile.model = text("model");
    if (text("instructions")) result.fromFile.instructions = text("instructions");

    // Provider, address and key stay together, so a key never goes to the wrong provider.
    const provider = text("provider") || "openai";
    const baseUrl = text("baseUrl").replace(/\/+$/, "");
    if (!text("apiKey") && !(provider === "custom" && baseUrl)) return result;
    const wrong = provider === "custom" || Object.hasOwn(PROVIDERS, provider)
      ? addressProblem({ provider, baseUrl })
      : 'The provider must be "openai", "openrouter" or "custom".';
    if (wrong) {
      result.fileProblem = "The key in setting/setting.js was not used. " + wrong;
      return result;
    }
    Object.assign(result.fromFile, { provider, baseUrl });
    result.fileKey = text("apiKey");
    return result;
  }

  // ---------- Talking to the AI provider ----------
  function headersFor(key) {
    const headers = { "Content-Type": "application/json" };
    if (key) headers.Authorization = "Bearer " + key;
    return headers;
  }

  const REASONS = {
    400: "The provider did not accept this request. Check the model name in Settings.",
    401: "The API key was not accepted. Check it in Settings.",
    402: "Your provider account is out of credit.",
    403: "This API key is not allowed to do that.",
    404: "The model or API address was not found. Check both in Settings.",
    429: "You have reached a rate limit or run out of credit. Wait a moment, or check your provider account.",
  };

  async function call(url, options) {
    let response;
    try {
      response = await fetch(url, options);
    } catch (error) {
      if (error.name === "AbortError") throw error;
      throw { message: "Could not reach the AI provider. Check your connection and the API address." };
    }
    if (response.ok) return response;
    let detail = "";
    try {
      const body = await response.json();
      detail = (body.error && body.error.message) || body.message || "";
    } catch { /* no readable detail */ }
    throw {
      message: REASONS[response.status] || `The AI provider had a problem (error ${response.status}). Try again shortly.`,
      detail,
    };
  }

  async function readReply(response, onText) {
    if ((response.headers.get("Content-Type") || "").includes("application/json")) {
      const data = await response.json();
      onText(data.choices?.[0]?.message?.content || "");
      return;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    const handle = (line) => {
      if (!line.startsWith("data:")) return;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") return;
      let data;
      try { data = JSON.parse(payload); } catch { return; }
      if (data.error) throw { message: "The AI provider stopped the reply.", detail: data.error.message };
      const text = data.choices?.[0]?.delta?.content;
      if (text) onText(text);
    };

    for (;;) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = done ? "" : lines.pop();
      lines.forEach(handle);
      if (done) return;
    }
  }

  async function askBot() {
    const current = { controller: new AbortController(), text: "" };
    request = current;
    problem = null;
    render();
    scrollToEnd();

    const history = messages.map(({ role, content }) => ({ role, content }));
    if (settings.instructions) history.unshift({ role: "system", content: settings.instructions });

    let failure = null;
    let stopped = false;
    try {
      const response = await call(addressOf(settings) + "/chat/completions", {
        method: "POST",
        headers: headersFor(apiKey),
        body: JSON.stringify({ model: settings.model, messages: history, stream: true }),
        signal: current.controller.signal,
      });
      await readReply(response, (text) => {
        current.text += text;
        scheduleDraft();
      });
      if (!current.text) failure = { message: "The AI provider sent an empty reply." };
    } catch (error) {
      if (error.name === "AbortError") stopped = true;
      else if (error instanceof Error) failure = { message: "The connection was lost before the reply finished." };
      else failure = error;
    }

    if (request !== current) return; // a new chat was started meanwhile
    request = null;
    problem = failure;
    if (current.text || stopped) {
      const reply = { role: "assistant", content: current.text };
      if (stopped || failure) reply.stopped = true;
      if (current.text) messages.push(reply);
      else problem = { message: "Reply stopped." };
    }
    saveChat();
    render();
  }

  // ---------- Drawing the page ----------
  const scroller = $("scroller");
  const log = $("log");
  let draft = null;
  let draftQueued = false;

  const nearEnd = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80;
  const scrollToEnd = () => { scroller.scrollTop = scroller.scrollHeight; };

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function scheduleDraft() {
    if (draftQueued) return;
    draftQueued = true;
    requestAnimationFrame(() => {
      draftQueued = false;
      if (request && draft) drawDraft();
    });
  }

  function drawDraft() {
    const follow = nearEnd();
    if (request.text) {
      const prose = element("div", "prose");
      prose.append(renderMarkdown(request.text));
      draft.replaceChildren(prose);
    } else {
      draft.replaceChildren(element("p", "thinking", "Thinking…"));
    }
    if (follow) scrollToEnd();
  }

  function render() {
    const follow = nearEnd();
    log.replaceChildren();
    log.setAttribute("aria-busy", String(Boolean(request)));

    for (const message of messages) {
      const isUser = message.role === "user";
      const row = element("div", "message " + (isUser ? "user" : "bot"), isUser ? message.content : "");
      if (!isUser) {
        const prose = element("div", "prose");
        prose.append(renderMarkdown(message.content));
        row.append(prose);
        if (message.stopped) row.append(element("p", "note", "This reply is incomplete."));
      }
      log.append(row);
    }

    draft = null;
    if (request) {
      draft = element("div", "message bot");
      log.append(draft);
      drawDraft();
    } else if (problem) {
      const row = element("div", "message bot");
      const box = element("div", "problem");
      const text = element("p", "", problem.message);
      if (problem.detail) text.append(element("br"), element("span", "detail", problem.detail));
      const retry = element("button", "", "Try again");
      retry.type = "button";
      retry.addEventListener("click", () => {
        if (messages.at(-1)?.role === "assistant") messages.pop();
        askBot();
      });
      box.append(text, retry);
      row.append(box);
      log.append(row);
    }

    const ready = isReady();
    $("empty").hidden = messages.length > 0;
    $("empty-title").textContent = ready ? "What would you like to ask?" : "Chat with AI using your own key";
    $("empty-text").textContent = ready
      ? "Type your message below. BEWbot remembers what you say in this chat."
      : connectionInFile
        ? "Your key is ready. Choose a model to start."
        : "Add an API key from OpenAI, OpenRouter or a compatible provider to start.";
    $("empty-action").hidden = ready;
    $("empty-action").textContent = connectionInFile ? "Choose a model" : "Add your API key";
    $("model-label").textContent = settings.model;
    $("model-label").title = settings.model;
    $("new-chat").disabled = messages.length === 0;
    $("send").textContent = request ? "Stop" : "Send";
    if (follow) scrollToEnd();
  }

  // ---------- Message box ----------
  const input = $("input");

  function fitInput() {
    input.style.height = "auto";
    input.style.height = input.scrollHeight + "px";
  }

  function send() {
    const text = input.value.trim();
    if (!text || request) return;
    if (!isReady()) return openSettings();
    input.value = "";
    fitInput();
    messages.push({ role: "user", content: text });
    saveChat();
    askBot();
  }

  input.addEventListener("input", fitInput);
  input.addEventListener("keydown", (event) => {
    // isComposing: Enter is choosing a word in a Chinese, Japanese or Korean keyboard.
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    send();
  });
  $("composer").addEventListener("submit", (event) => {
    event.preventDefault();
    if (request) request.controller.abort();
    else send();
  });

  $("new-chat").addEventListener("click", () => {
    const old = request;
    request = null;
    problem = null;
    messages = [];
    if (old) old.controller.abort();
    saveChat();
    render();
    input.focus();
  });

  // ---------- Theme ----------
  function labelTheme() {
    $("theme").textContent = document.documentElement.dataset.theme === "dark" ? "Light" : "Dark";
    $("theme").setAttribute("aria-label", `Switch to ${$("theme").textContent.toLowerCase()} mode`);
  }
  $("theme").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    store.set("localStorage", "theme", next);
    labelTheme();
  });

  // ---------- Settings ----------
  const dialog = $("settings");
  const MODEL_HELP = $("model-status").textContent;

  function resetModels() {
    $("model-list").replaceChildren();
    $("model-status").textContent = MODEL_HELP;
  }

  function openSettings() {
    $("provider").value = settings.provider;
    $("base-url").value = settings.baseUrl;
    $("api-key").value = apiKey;
    $("remember").checked = settings.remember;
    $("model").value = settings.model;
    $("instructions").value = settings.instructions;
    $("url-field").hidden = settings.provider !== "custom";
    $("delete-key").hidden = !apiKey || connectionInFile;
    for (const id of ["provider", "base-url", "api-key", "remember"]) $(id).disabled = connectionInFile;
    $("model").disabled = $("load-models").disabled = "model" in fromFile;
    $("instructions").disabled = "instructions" in fromFile;
    $("file-note").hidden = Object.keys(fromFile).length === 0;
    $("settings-error").textContent = "";
    resetModels();
    dialog.showModal();
  }

  function readForm() {
    return {
      provider: $("provider").value,
      baseUrl: $("base-url").value.trim().replace(/\/+$/, ""),
      model: $("model").value.trim(),
      instructions: $("instructions").value.trim(),
      remember: $("remember").checked,
    };
  }

  function addressProblem(form) {
    if (form.provider !== "custom") return "";
    let url;
    try { url = new URL(form.baseUrl); } catch { return "Enter the full API address, for example http://localhost:11434/v1."; }
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol === "https:" || (url.protocol === "http:" && local)) return "";
    return "Use an https:// address, so your key is not sent unprotected.";
  }

  $("provider").addEventListener("change", () => {
    // Clear the key so one provider's key is never sent to another.
    $("api-key").value = "";
    $("model").value = "";
    $("url-field").hidden = $("provider").value !== "custom";
    resetModels();
  });

  $("load-models").addEventListener("click", async () => {
    const form = readForm();
    const status = $("model-status");
    const wrong = addressProblem(form);
    if (wrong) { status.textContent = wrong; return; }
    const button = $("load-models");
    button.disabled = true;
    status.textContent = "Loading models…";
    try {
      const response = await call(addressOf(form) + "/models", { headers: headersFor($("api-key").value.trim()) });
      const ids = ((await response.json()).data || []).map((model) => model.id).sort();
      if ($("provider").value !== form.provider) return;
      $("model-list").replaceChildren(...ids.map((id) => {
        const option = element("option");
        option.value = id;
        return option;
      }));
      status.textContent = ids.length
        ? `${ids.length} models loaded. Click the model box to choose a chat model.`
        : "No models were listed. Type the model name instead.";
    } catch (error) {
      if ($("provider").value !== form.provider) return;
      status.textContent = error instanceof Error ? "Could not read the model list. Type the model name instead." : error.message;
    } finally {
      button.disabled = false;
    }
  });

  $("settings-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = readForm();
    const key = $("api-key").value.trim();
    let wrong = addressProblem(form);
    if (!wrong && !key && form.provider !== "custom") wrong = "Enter your API key.";
    if (!wrong && !form.model) wrong = "Choose a model.";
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
  $("open-settings").addEventListener("click", openSettings);
  $("empty-action").addEventListener("click", openSettings);

  $("setting-notice").textContent = fileProblem;
  $("setting-notice").hidden = !fileProblem;
  labelTheme();
  render();
  scrollToEnd();
})();
