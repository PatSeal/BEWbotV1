# BEWbot handoff

For anyone who will use, run or continue this project. The [README](README.md) has the full details.

## What it is

BEWbot is an AI chat app. You bring your own API key from OpenAI, OpenRouter, Hugging Face, Claude or another OpenAI-compatible provider. There is no BEWbot server or account: your messages go straight from your computer to your provider, which charges you for them.

## Choose how to run it

| Way | Best for | Start |
| --- | --- | --- |
| Web page | Any PC, including Windows 7 and 8.1 | Open `index.html` in Chrome or Edge 109+, or Firefox 115+ |
| Docker | Running it on localhost | `docker compose up -d --build`, then open <http://localhost:8080> |
| Windows app | 64-bit Windows 10 or 11, with commands and websites beside the chat | `npm install`, then `npm run app` |

Each way keeps its own conversations and settings.

## First use

1. Click **Add your API key**, choose your provider and paste the key.
2. Click **Load models**, choose a chat model and save.
3. Optional: type bot instructions in **Settings**, or upload them as a `.txt` file.
4. Send a short message to check that it works.
5. Try images, sound or video after that. They usually cost more.

You can keep your key and instructions in a file instead: copy `setting/setting.example.js` to `setting/setting.js` and fill it in.

## What you can do

- **Attach:** click **+** for files or a whole folder, or drop them on the page.
- **Create:** use the menu under the message box for images, sound and video. What is available depends on the provider.
- **Conversations:** search, pin, rename or delete them in the left panel.
- **Commands and websites (Windows app):** use the button at the top right.
- **Light mode (Windows app):** use **View > Light mode** on a slow PC. It turns itself on for weaker PCs.

## Stay safe

- Never share `setting/setting.js` or put a key in `setting.example.js`.
- Do not host BEWbot publicly with your `setting.js` in it. Every visitor could read your key.
- Read a suggested command before you click **Run**. It has your full Windows permissions.
- Check a folder for private files before attaching it. BEWbot skips common ones, such as `.env`, but not all.
- Folders and files are sent again with every message in the same chat, and you are charged each time. Start a new chat when you no longer need them.

## If something goes wrong

| Problem | Try |
| --- | --- |
| The key is refused | Paste it again, and check that the provider matches the key |
| No credit or limit reached | Check your balance on the provider's website |
| The model is not found | Click **Load models** and choose one from the list |
| A file cannot be attached | See the provider table in the README; some models read only text |
| The setting file is not used | Look for the notice at the top of the page; it is usually a missing quote or comma |
| Port 8080 is taken | Put `BEWBOT_PORT=8090` in a file named `.env`, then start Docker again |
| Windows warns about the installer | It is not signed. Only continue if you built it or trust where you got it |

## For whoever continues the code

There is no framework and no build step for the web page.

| To change | Look in |
| --- | --- |
| Conversations, attachments, Settings screen | `app.js` |
| A provider, or adding a new one | `providers.js` |
| How conversations are saved | `chats.js` |
| How replies are formatted | `markdown.js` |
| Layout and colours | `index.html`, `style.css` |
| The Windows app itself, light mode | `desktop/main.js`, `desktop/preload.js` |
| Command window | `desktop/terminal.js` |
| Side panel and websites | `desktop/side.js` |
| Docker | `Dockerfile`, `docker-compose.yml`, `docker/nginx.conf` |

Rules to keep:

- A suggested command must never run without the person's approval.
- Replies must be added to the page as text, never as raw HTML.
- Keys go only to the provider the person chose.
- A new page file must also be added to `Dockerfile`, `.dockerignore`, the list in `desktop/main.js` and, unless it is in `desktop/`, the `files` list in `package.json`.

To release a new version of the Windows app:

1. Change `version` in `package.json`, and the installer name in the README.
2. Run `npm install`, then `npm run build`.
3. Test the installer from the `dist` folder. Git ignores this folder, so share the installer through a GitHub release.

## Status of version 1.3.0

Tested with a stand-in for the AI provider:

- The Windows app in normal and light mode, and with its page slowed down 6 times
- Installing, running and uninstalling on Windows 11 (version 1.2.0)
- The web page in Firefox 115 and Chromium 108, and through Docker

Not tested yet:

- Real API keys with any provider
- A real Windows 7, 8.1 or 10 PC, or a very old PC

Known limits:

- The project has no automated tests.
- Word files cannot be attached.
- "Create sound" makes speech, not music.
- The installer is not signed.
