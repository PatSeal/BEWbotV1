<img src="docs/icon.png" alt="BEWbot icon: a sleepy, hand-drawn cloud face" width="160">

# BEWbot

An AI chat app that runs in your browser, or as a Windows app. Add your own API key, choose a model and start.

- Chat with many conversations, saved in a side panel with search, pin and rename
- Attach images, music, video, PDF files, text files and whole folders
- Create images, sound and video
- Use OpenAI, OpenRouter, Hugging Face, Claude or any OpenAI-compatible provider

The web page needs no installation and no server. The Windows app is optional and adds commands and websites at the side of the chat.

## Start

1. Download or clone this project.
2. Open `index.html` in a recent version of Chrome or Edge.
3. Click **Add your API key** and choose your provider.
4. Paste your key, click **Load models**, choose a chat model and save.

To give the bot instructions, type them in **Settings**, or click **Upload .txt file** there. The file replaces what is in the box, and you can edit it before saving. It can be up to 100 KB, but short is better: instructions are sent with every message, and your provider charges for them.

You can also host the folder on any static web host, such as GitHub Pages.

## Run on localhost with Docker (optional)

With [Docker Desktop](https://www.docker.com/products/docker-desktop/) running, open a terminal in this folder and run:

```
docker compose up -d --build
```

Then open <http://localhost:8080>. To stop it, run `docker compose down`.

- It uses your `setting` folder. After changing `setting.js`, reload the page.
- After updating BEWbot's code, run the first command again.
- Only your own computer can open it. Do not remove `127.0.0.1` from `docker-compose.yml`, or others on your network could read a key in `setting.js`.
- If port 8080 is taken, create a file named `.env` containing `BEWBOT_PORT=8090`, then use that port instead.
- Like the web page, it has no commands or websites panel.

## Windows app (optional)

The app is the same BEWbot in its own window, plus a panel at the side of the chat for commands and websites. The web page has no such panel, because browsers do not allow a page to run commands or show most other websites.

To run it from this project, install [Node.js](https://nodejs.org) 22.12 or later, then run:

```
npm install
npm run app
```

The first run downloads Electron, which is over 100 MB.

To make an installer, run `npm run build`. It appears in the `dist` folder as `BEWbot-Setup-1.3.0.exe`. The installer is not signed, so Windows may show a warning before it opens.

**Slow PCs**

Light mode uses less memory. It turns off graphics acceleration and keeps only one website open at a time, so other website tabs load again when you return to them. It turns itself on for PCs with less than 6 GB of memory or no more than 2 processor cores. To change it, use **View > Light mode**.

**Command window**

- Open the side panel with the button at the top right. Drag its edge to change the width. **Commands** has Command Prompt and PowerShell.
- When a reply suggests a command, a **Run** button appears under it. BEWbot shows you the full command and runs it only after you click **Run**.
- Commands run with your own Windows permissions and can change or delete files. Do not run one you do not understand.
- The AI does not see the output unless you click **Add output to message** and send it. Check it for private information first.

**Websites**

- Click **+** in the side panel, then type an address, such as `example.com` or `localhost:3000`. Anything else is searched on DuckDuckGo.
- Links in replies open here too. The button beside the address opens the page in your normal browser.
- Websites cannot use the command window, your key or your conversations. The AI cannot see them.
- Sign-ins are kept in the app, separate from your normal browser.

The installed app keeps its own `setting` folder. Open it from the menu: **File > Open setting folder**. The app and the web page do not share conversations or settings.

## What each provider can do

You can attach:

| Provider | Images | PDF | Music and sound | Video |
| --- | --- | --- | --- | --- |
| OpenAI | Yes | Yes | MP3 and WAV | No |
| OpenRouter | Yes | Yes | Yes | Yes |
| Hugging Face | Yes | No | No | No |
| Claude | Yes | Yes | No | No |
| Other | Depends | Depends | Depends | Depends |

This also depends on the chat model you choose. With OpenAI, sound needs an audio model such as `gpt-audio-1.5`. Text files work with every provider. PDF, music and video files can be up to 20 MB.

You can create:

| Provider | Images | Sound | Video |
| --- | --- | --- | --- |
| OpenAI | Yes | Yes | No |
| OpenRouter | Yes | Yes | Yes |
| Hugging Face | Yes | Yes | Yes |
| Claude | No | No | No |
| Other | Depends | Depends | No |

- **Folders:** click **+**, then **Folder**, or drop a folder on the page. It works with every provider.
  - Up to 500 KB of text is sent. Images and media are added too, if they all fit in the limit of 10 attachments.
  - Folders such as `node_modules`, `.git` and `dist` are skipped. So are files that usually hold passwords or keys, such as `.env`, but check the folder yourself first.
  - The folder is sent again with every message in that chat, and your provider charges for it each time. Start a new chat when you no longer need it.
- **Create** something with the menu under the message box. For an image, you can attach a picture to change it (not with Hugging Face).
- **Sound** means speech: an AI voice reads your words. **Listen**, under a reply, reads that reply aloud.
- **Video** can take several minutes. Keep the page open until it is ready.
- Created images, sound and video are not sent back to the chat model in later messages.
- Hugging Face needs a token with the "Inference Providers" permission. Images, sound and video use its partner fal.ai.
- An "Other" provider must allow requests from web pages (CORS).

Your provider charges you for what you use. Images and video usually cost more than chat.

## Old or slow PCs

| Your PC | Use |
| --- | --- |
| 64-bit Windows 10 or 11 | The Windows app or the web page |
| Windows 7 or 8.1, or 32-bit Windows | The web page, in Chrome 109 or Firefox 115 or later |
| Very little memory | The web page, with other tabs closed |

The web page has no commands or websites panel. The AI itself runs at your provider, so a slow PC does not make replies slower to write. Windows 7 and 8.1 no longer get security updates, so avoid keeping a key on them.

## The setting folder

Instead of using the Settings screen, you can keep your key and instructions in a file:

1. In the `setting` folder, copy `setting.example.js` and name the copy `setting.js`.
2. Fill in your provider, key, model and bot instructions.
3. Save the file and reload BEWbot.

Anything you fill in there is used first. Anything you leave empty can still be set on the Settings screen.

Git ignores `setting.js`, so your key is not uploaded with the project. If you put BEWbot on a website another way, leave `setting.js` out, because every visitor could read it.

## Your key and conversations

- Your key goes from your browser straight to the provider you chose.
- By default the key is forgotten when you close the tab. Tick **Remember the key on this device** to keep it.
- A remembered key is stored unencrypted in your browser. Do not use that option on a shared computer.
- `setting/setting.js` is the only file your key should ever be in. Never put it in `setting.example.js`.
- Conversations and their files are saved in your browser on this device, unencrypted. Delete the ones you do not want to keep. Clearing your browser data removes them all.
- BEWbot is made for each person to use their own key, not for sharing one key with all visitors.

## Files

| File | What it does |
| --- | --- |
| `HANDOFF.md` | Short guide for users and for whoever continues the project |
| `index.html` | Page structure |
| `style.css` | Layout and colours |
| `app.js` | Conversations, message box and Settings screen |
| `providers.js` | Requests to each AI provider |
| `chats.js` | Saves conversations in the browser |
| `markdown.js` | Formats the replies safely |
| `setting/` | Your own key and instructions |
| `desktop/` | Windows app, with the commands and websites panel |
| `Dockerfile`, `docker-compose.yml`, `docker/` | Runs the web page on localhost with Docker |
| `package.json` | Tools for running and building the Windows app |

## Licence

[MIT](LICENSE)
