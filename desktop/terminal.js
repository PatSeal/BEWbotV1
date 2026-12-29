// The command window. It only appears in the Windows app; on the website this file does nothing.
(function () {
  "use strict";

  const desktop = window.bewbotDesktop;
  if (!desktop) return;

  const $ = (id) => document.getElementById(id);
  const SHELLS = { cmd: "Command Prompt", powershell: "PowerShell" };
  const LANGUAGES = { cmd: "cmd", bat: "cmd", batch: "cmd", dos: "cmd", powershell: "powershell", ps1: "powershell", pwsh: "powershell" };
  const sessions = new Map(); // shell name -> { terminal, fit, box, alive }
  let current = "cmd";
  let loading = null;

  for (const node of document.querySelectorAll(".desktop-only")) node.hidden = false;

  function addFile(tag, details) {
    return new Promise((resolve, reject) => {
      const node = Object.assign(document.createElement(tag), details);
      node.onload = resolve;
      node.onerror = reject;
      document.head.append(node);
    });
  }

  const load = () => loading ||= Promise.all([
    addFile("link", { rel: "stylesheet", href: "vendor/xterm.css" }),
    addFile("link", { rel: "stylesheet", href: "desktop/terminal.css" }),
    addFile("script", { src: "vendor/xterm.js" }),
    addFile("script", { src: "vendor/fit.js" }),
  ]);

  function createSession(name) {
    const terminal = new Terminal({
      fontFamily: "Consolas, monospace",
      fontSize: 14,
      cursorBlink: true,
      theme: { background: "#101113", foreground: "#e6e7ea" },
    });
    const fit = new FitAddon.FitAddon();
    const box = document.createElement("div");
    box.className = "terminal-box";
    $("terminals").append(box);
    terminal.loadAddon(fit);
    terminal.open(box);

    const session = { terminal, fit, box, alive: false };
    terminal.onData((text) => {
      if (session.alive) desktop.write(name, text);
      else if (text === "\r") start(name);
    });
    terminal.onResize(({ cols, rows }) => desktop.resize(name, cols, rows));
    // Ctrl+C copies when text is selected; otherwise it stops the running command, as usual.
    terminal.attachCustomKeyEventHandler((event) => {
      if (event.type !== "keydown" || !event.ctrlKey || event.key.toLowerCase() !== "c" || !terminal.hasSelection()) return true;
      navigator.clipboard.writeText(terminal.getSelection());
      terminal.clearSelection();
      return false;
    });
    sessions.set(name, session);
    return session;
  }

  async function start(name) {
    const session = sessions.get(name);
    session.alive = true;
    try {
      await desktop.start(name, session.terminal.cols, session.terminal.rows);
    } catch {
      session.alive = false;
      session.terminal.writeln(`${SHELLS[name]} could not be opened. Press Enter to try again.`);
    }
  }

  async function show(name) {
    current = name;
    $("terminal-panel").hidden = false;
    $("open-terminal").setAttribute("aria-expanded", "true");
    $("shell").value = name;
    await load();
    const session = sessions.get(name) || createSession(name);
    for (const other of sessions.values()) other.box.hidden = other !== session;
    session.fit.fit();
    if (!session.alive) await start(name);
    session.terminal.focus();
    return session;
  }

  function hide() {
    $("terminal-panel").hidden = true;
    $("open-terminal").setAttribute("aria-expanded", "false");
    $("input").focus();
  }

  desktop.onData((name, data) => sessions.get(name)?.terminal.write(data));
  desktop.onExit((name) => {
    const session = sessions.get(name);
    if (!session) return;
    session.alive = false;
    session.terminal.writeln("\r\nThis window has closed. Press Enter to open it again.");
  });

  $("open-terminal").addEventListener("click", () => ($("terminal-panel").hidden ? show(current) : hide()));
  $("close-terminal").addEventListener("click", hide);
  $("shell").addEventListener("change", () => show($("shell").value));
  new ResizeObserver(() => {
    if (!$("terminal-panel").hidden) sessions.get(current)?.fit.fit();
  }).observe($("terminals"));

  // Puts the selected text, or else the last lines, in the message box. The person still has to send it.
  $("share-output").addEventListener("click", () => {
    const { terminal } = sessions.get(current) || {};
    if (!terminal) return;
    let text = terminal.getSelection();
    if (!text) {
      const lines = [];
      const screen = terminal.buffer.active;
      for (let i = 0; i < screen.length; i++) {
        const line = screen.getLine(i);
        if (line.isWrapped && lines.length) lines[lines.length - 1] += line.translateToString(true);
        else lines.push(line.translateToString(true));
      }
      text = lines.join("\n").trimEnd().split("\n").slice(-60).join("\n");
    }
    if (!text.trim()) return;
    const input = $("input");
    input.value = `${input.value.trimEnd()}\n\nOutput from ${SHELLS[current]}:\n\`\`\`\n${text.trim()}\n\`\`\`\n`.trimStart();
    input.dispatchEvent(new Event("input"));
    input.focus();
  });

  // ---------- Commands suggested by the AI ----------
  let waiting = null;

  function ask(name, command) {
    // Hidden characters could make a command do something other than what is shown.
    const hidden = /[^\P{C}\n\t]/u.test(command);
    waiting = hidden ? null : { name, command };
    $("command-shell").textContent = `It will run in ${SHELLS[name]} with your own Windows permissions.`;
    $("command-text").textContent = command;
    $("command-warning").textContent = hidden
      ? "This command contains hidden characters, so BEWbot will not run it."
      : "It could change or delete files. Only run it if you understand what it does.";
    $("command-ok").disabled = hidden;
    $("run-command").returnValue = "";
    $("run-command").showModal();
    $("command-cancel").focus();
  }

  $("run-command").addEventListener("close", async () => {
    const job = waiting;
    waiting = null;
    if ($("run-command").returnValue !== "ok" || !job) return;
    const isNew = !sessions.get(job.name)?.alive;
    const { terminal } = await show(job.name);
    if (isNew) await ready(terminal);
    // Escape first clears anything half-typed, so it cannot join up with this command.
    desktop.write(job.name, "\x1b");
    setTimeout(() => desktop.write(job.name, job.command.replace(/\n/g, "\r") + "\r"), 100);
  });

  // Waits until a newly opened window shows its prompt.
  function ready(terminal) {
    return new Promise((resolve) => {
      const started = Date.now();
      const timer = setInterval(() => {
        const screen = terminal.buffer.active;
        const line = screen.getLine(screen.baseY + screen.cursorY)?.translateToString(true) || "";
        if (!/>\s*$/.test(line) && Date.now() - started < 10000) return;
        clearInterval(timer);
        resolve();
      }, 100);
    });
  }

  window.CommandWindow = {
    instructions: "The person is using BEWbot on Windows, which has a command window. If a command would help, " +
      "write it in a code block marked cmd or powershell, one complete command per block, and say what it does. " +
      "They choose whether to run it. You cannot run it yourself, and you only see the output if they send it to you.",
    addRunButtons(reply) {
      for (const block of reply.querySelectorAll("pre[data-language]")) {
        const name = Object.hasOwn(LANGUAGES, block.dataset.language) && LANGUAGES[block.dataset.language];
        const command = block.textContent.trim();
        if (!name || !command) continue;
        const run = document.createElement("button");
        run.type = "button";
        run.textContent = `Run in ${SHELLS[name]}`;
        run.className = "run-command";
        run.addEventListener("click", () => ask(name, command));
        block.after(run);
      }
    },
  };
})();
