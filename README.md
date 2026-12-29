# BEWbot

A simple AI chatbot that runs in your browser. Add your own API key, choose a model, tell the bot how to behave, and chat.

There is nothing to install and no server to run.

## Start

1. Download or clone this project.
2. Open `index.html` in your browser.
3. Click **Add your API key** and choose your provider.
4. Paste your key, click **Load models**, choose a chat model and save.

You can also host the folder on any static web host, such as GitHub Pages.

## The setting folder

Instead of using the Settings screen, you can keep your key and instructions in a file:

1. In the `setting` folder, copy `setting.example.js` and name the copy `setting.js`.
2. Fill in your provider, key, model and bot instructions.
3. Save the file and reload BEWbot.

Anything you fill in there is used first. Anything you leave empty can still be set on the Settings screen.

Git ignores `setting.js`, so your key is not uploaded with the project. If you put BEWbot on a website another way, leave `setting.js` out, because every visitor could read it.

## Providers

| Provider | What you need |
| --- | --- |
| OpenAI | An OpenAI API key |
| OpenRouter | An OpenRouter API key |
| Other | The address of any OpenAI-compatible API, including one on your own computer |

An "Other" provider must allow requests from web pages (CORS). If BEWbot cannot reach it, check that setting first.

Your provider may charge you for the messages you send.

## Your key

- Your key goes from your browser straight to the provider you chose.
- By default it is forgotten when you close the tab. Tick **Remember the key on this device** to keep it.
- A remembered key is stored unencrypted in your browser. Do not use that option on a shared computer.
- `setting/setting.js` is the only file your key should ever be in. Never put it in `setting.example.js`.
- BEWbot is made for each person to use their own key, not for sharing one key with all visitors.

## Files

| File | What it does |
| --- | --- |
| `index.html` | Page structure |
| `style.css` | Layout and colours |
| `app.js` | Chat, settings and AI requests |
| `markdown.js` | Formats the replies safely |
| `setting/` | Your own key and instructions |

## Licence

[MIT](LICENSE)
