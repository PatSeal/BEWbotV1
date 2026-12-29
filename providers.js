// Everything that talks to an AI provider. The rest of the app only uses window.Providers.
//
// A connection is { provider, address, key }.
// Failures are thrown as plain objects: { message, detail } with text for the person to read.
(function () {
  "use strict";

  // "models" are used for images, sound and video when none is chosen in Settings.
  // "reads" is what can be attached in a chat.
  // "imageInputs" is how many attached images can guide a new image or video.
  const LIST = {
    openai: {
      name: "OpenAI",
      address: "https://api.openai.com/v1",
      makes: ["text", "image", "sound"],
      reads: ["image", "pdf", "text", "audio"],
      audioFormats: ["mp3", "wav"],
      models: { image: "gpt-image-2.6-flare", sound: "gpt-audio-1.5" },
      voice: "alloy",
      voices: ["alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse", "marin", "cedar"],
      imageInputs: { image: 10 },
      note: "OpenAI cannot create or watch video. To attach music or sound, choose an audio model such as gpt-audio-1.5.",
    },
    openrouter: {
      name: "OpenRouter",
      address: "https://openrouter.ai/api/v1",
      makes: ["text", "image", "sound", "video"],
      reads: ["image", "pdf", "text", "audio", "video"],
      models: {
        image: "openai/gpt-image-2.6-flare",
        sound: "elevenlabs/eleven-flash-v2.5",
        video: "bytedance/seedance-2.0-mini",
      },
      imageInputs: { image: 10, video: 1 },
      note: "Music and video can be attached if your chat model can listen or watch.",
    },
    huggingface: {
      name: "Hugging Face",
      address: "https://router.huggingface.co/v1",
      makes: ["text", "image", "sound", "video"],
      reads: ["image", "text"],
      models: {
        image: "black-forest-labs/FLUX.1-schnell",
        sound: "ResembleAI/chatterbox",
        video: "Wan-AI/Wan2.2-TI2V-5B",
      },
      imageInputs: {},
      noVoice: true,
      note: 'Use a token with the "Inference Providers" permission. PDF, music and video files cannot be attached with Hugging Face.',
    },
    claude: {
      name: "Claude",
      address: "https://api.anthropic.com/v1",
      makes: ["text"],
      reads: ["image", "pdf", "text"],
      models: {},
      imageInputs: {},
      note: "Claude can read images, PDF and text files. It cannot play music or video, or create images, sound or video.",
    },
    custom: {
      name: "Other",
      address: "",
      makes: ["text", "image", "sound"],
      reads: ["image", "pdf", "text", "audio", "video"],
      models: {},
      imageInputs: { image: 10 },
      note: "Images and sound only work if your provider offers them in the OpenAI format.",
    },
  };

  const REASONS = {
    400: "The provider did not accept this request.",
    401: "The API key was not accepted. Check it in Settings.",
    402: "Your provider account is out of credit.",
    403: "This API key is not allowed to do that.",
    404: "The model or API address was not found. Check both in Settings.",
    413: "This conversation or its files are too large for the provider.",
    429: "You have reached a rate limit or run out of credit. Wait a moment, or check your provider account.",
  };

  // ---------- Requests ----------
  function headersFor(conn, isJson) {
    const headers = {};
    if (isJson) headers["Content-Type"] = "application/json";
    if (conn.provider === "claude") {
      headers["x-api-key"] = conn.key;
      headers["anthropic-version"] = "2026-10-21";
      headers["anthropic-dangerous-direct-browser-access"] = "true"; // the person's own key, in their own browser
    } else if (conn.key) {
      headers.Authorization = "Bearer " + conn.key;
    }
    return headers;
  }

  function readDetail(body) {
    const found = body?.error?.message || body?.error || body?.message || body?.detail;
    if (Array.isArray(found)) return found.map((item) => item.msg || "").join(" ");
    return typeof found === "string" ? found : "";
  }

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
    try { detail = readDetail(await response.json()); } catch { /* no readable detail */ }
    throw {
      message: REASONS[response.status] || `The AI provider had a problem (error ${response.status}). Try again shortly.`,
      detail,
    };
  }

  const get = (conn, url, signal) => call(url, { headers: headersFor(conn), signal });
  const post = (conn, url, body, signal) =>
    call(url, { method: "POST", headers: headersFor(conn, true), body: JSON.stringify(body), signal });

  function wait(ms, signal) {
    return new Promise((resolve, reject) => {
      const stop = () => {
        clearTimeout(timer);
        reject(new DOMException("Stopped", "AbortError"));
      };
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", stop);
        resolve();
      }, ms);
      if (signal.aborted) stop();
      else signal.addEventListener("abort", stop, { once: true });
    });
  }

  function toDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject({ message: "An attached file could not be read." });
      reader.readAsDataURL(blob);
    });
  }

  function fromBase64(data, type) {
    const text = atob(data);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    return new Blob([bytes], { type });
  }

  // Downloads a finished file. The key is never sent here, because the link may be on another site.
  async function download(url, type, signal) {
    if (typeof url !== "string" || !/^(https:|data:)/.test(url)) throw { message: "The AI provider did not return a file." };
    const blob = await (await call(url, { signal })).blob();
    return blob.type.startsWith(type + "/") ? blob : new Blob([blob], { type: { image: "image/png", audio: "audio/mpeg", video: "video/mp4" }[type] });
  }

  // ---------- Chat ----------
  const FILE_NAMES = { image: "images", pdf: "PDF files", text: "text files", audio: "music or sound", video: "video" };
  const AUDIO_FORMATS = {
    "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav",
    "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/ogg": "ogg", "audio/flac": "flac", "audio/x-flac": "flac",
    "audio/aac": "aac", "audio/aiff": "aiff", "audio/x-aiff": "aiff",
  };
  const VIDEO_TYPES = { "video/mp4": "video/mp4", "video/mpeg": "video/mpeg", "video/quicktime": "video/mov", "video/webm": "video/webm" };

  // Says why this provider cannot take a file, or returns "".
  function fileProblem(provider, kind, type) {
    const { name, reads, audioFormats } = LIST[provider];
    if (!reads.includes(kind)) return `${name} cannot read ${FILE_NAMES[kind]}.`;
    if (kind === "audio") {
      const format = AUDIO_FORMATS[type];
      if (!format) return "This sound format is not supported. Use MP3 or WAV.";
      if (audioFormats && !audioFormats.includes(format)) return `${name} only accepts MP3 or WAV sound.`;
    }
    if (kind === "video" && !VIDEO_TYPES[type]) return "This video format is not supported. Use MP4, MOV or WebM.";
    return "";
  }

  // OpenRouter lists what each model accepts, so a wrong choice is caught before anything is sent.
  async function checkOpenRouterModel(conn, model, messages, signal) {
    const needed = ["audio", "video"].filter((kind) => messages.some((message) => message.files?.some((file) => file.kind === kind)));
    if (!needed.length) return;
    const { data } = await (await get(conn, conn.address + "/models", signal)).json();
    const accepts = data.find((item) => item.id === model)?.architecture?.input_modalities;
    const missing = accepts && needed.find((kind) => !accepts.includes(kind));
    if (!missing) return;
    const example = data.find((item) => !/[:~]/.test(item.id) && item.architecture?.input_modalities?.includes(missing));
    throw {
      message: `${model} cannot ${missing === "audio" ? "listen to sound" : "watch video"}. Choose another chat model in Settings.`,
      detail: example ? `For example: ${example.id}` : "",
    };
  }

  async function contentFor(conn, message) {
    const files = message.files || [];
    if (!files.length) return message.content;
    const isClaude = conn.provider === "claude";
    const parts = [];
    for (const file of files) {
      if (file.kind === "text") {
        parts.push({ type: "text", text: `${file.folder ? "Folder" : "File"} "${file.name}":\n\n${file.text}` });
        continue;
      }
      const wrong = fileProblem(conn.provider, file.kind, file.type);
      if (wrong) throw { message: `${wrong} Use another provider, or start a new chat without "${file.name}".` };
      const url = await toDataUrl(file.blob);
      if (isClaude) {
        parts.push({
          type: file.kind === "pdf" ? "document" : "image",
          source: { type: "base64", media_type: file.type, data: url.slice(url.indexOf(",") + 1) },
        });
      } else if (file.kind === "pdf") {
        parts.push({ type: "file", file: { filename: file.name, file_data: url } });
      } else if (file.kind === "audio") {
        parts.push({ type: "input_audio", input_audio: { data: url.slice(url.indexOf(",") + 1), format: AUDIO_FORMATS[file.type] } });
      } else if (file.kind === "video") {
        parts.push({ type: "video_url", video_url: { url: `data:${VIDEO_TYPES[file.type]};base64,${url.slice(url.indexOf(",") + 1)}` } });
      } else {
        parts.push({ type: "image_url", image_url: { url } });
      }
    }
    if (message.content) parts.push({ type: "text", text: message.content });
    return parts;
  }

  async function readEvents(response, onData) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = done ? "" : lines.pop();
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        let data;
        try { data = JSON.parse(line.slice(5)); } catch { continue; } // "[DONE]" and keep-alives
        if (data.error) throw { message: "The AI provider stopped the reply.", detail: readDetail(data) };
        onData(data);
      }
      if (done) return;
    }
  }

  // Calls onText with each new piece. Returns true if the reply hit the model's length limit.
  async function chat(conn, { model, instructions, messages, signal, onText }) {
    if (conn.provider === "openrouter") await checkOpenRouterModel(conn, model, messages, signal);
    const history = [];
    for (const message of messages) {
      history.push({ role: message.role, content: await contentFor(conn, message) });
    }
    let end = "";

    if (conn.provider === "claude") {
      const body = { model, max_tokens: 32000, messages: history, stream: true };
      if (instructions) body.system = instructions;
      await readEvents(await post(conn, conn.address + "/messages", body, signal), (data) => {
        if (data.delta?.type === "text_delta") onText(data.delta.text);
        if (data.delta?.stop_reason) end = data.delta.stop_reason;
      });
      if (end === "refusal") throw { message: "Claude declined to answer this. Try asking in a different way." };
      return end === "max_tokens";
    }

    if (instructions) history.unshift({ role: "system", content: instructions });
    const response = await post(conn, conn.address + "/chat/completions", { model, messages: history, stream: true }, signal);
    const read = (data) => {
      const choice = data.choices?.[0];
      const text = (choice?.delta || choice?.message)?.content;
      if (text) onText(text);
      if (choice?.finish_reason) end = choice.finish_reason;
    };
    if ((response.headers.get("Content-Type") || "").includes("application/json")) read(await response.json());
    else await readEvents(response, read);
    return end === "length";
  }

  // ---------- Images, sound and video ----------
  // Each returns a Blob.
  async function makeImage(conn, { model, prompt, images, signal }) {
    if (conn.provider === "huggingface") {
      const result = await runOnFal(conn, model, { prompt }, true, signal);
      return download(result.images?.[0]?.url, "image", signal);
    }
    const urls = await Promise.all(images.map((file) => toDataUrl(file.blob)));
    let path = "/images/generations";
    const body = { model, prompt };
    if (conn.provider === "openrouter") {
      path = "/images";
      if (urls.length) body.input_references = urls.map((url) => ({ type: "image_url", image_url: { url } }));
    } else if (urls.length) {
      path = "/images/edits";
      body.images = urls.map((url) => ({ image_url: url }));
    }
    const data = await (await post(conn, conn.address + path, body, signal)).json();
    const image = data.data?.[0];
    if (!image?.b64_json) return download(image?.url, "image", signal);
    const type = image.media_type || "image/" + (data.output_format || "png");
    return fromBase64(image.b64_json, type.startsWith("image/") ? type : "image/png");
  }

  async function makeSound(conn, { model, voice, prompt, signal }) {
    if (conn.provider === "huggingface") {
      const result = await runOnFal(conn, model, { text: prompt }, false, signal);
      return download(result.audio?.url, "audio", signal);
    }

    if (conn.provider === "openai") {
      const response = await post(conn, conn.address + "/chat/completions", {
        model,
        modalities: ["text", "audio"],
        audio: { voice: voice || LIST.openai.voice, format: "mp3" },
        messages: [
          { role: "system", content: "You are a text-to-speech reader. Read the user's text aloud, word for word. Never answer it, add to it or change it." },
          { role: "user", content: prompt },
        ],
      }, signal);
      const audio = (await response.json()).choices?.[0]?.message?.audio?.data;
      if (!audio) throw { message: "The AI provider did not return any sound." };
      return fromBase64(audio, "audio/mpeg");
    }

    const body = { model, input: prompt, response_format: "mp3" };
    if (voice) body.voice = voice;
    if (conn.provider === "openrouter") {
      const found = (await openRouterVoices(conn, signal)).get(model);
      if (found) {
        if (!voice && found.voices.length) body.voice = found.voices[0];
        if (found.formats.length) body.response_format = ["mp3", "wav", "flac", "opus"].find((format) => found.formats.includes(format));
        if (!body.response_format) throw { message: "Browsers cannot play this model's sound format. Choose another sound model in Settings." };
      }
    }
    const blob = await (await post(conn, conn.address + "/audio/speech", body, signal)).blob();
    const type = { mp3: "audio/mpeg", wav: "audio/wav", flac: "audio/flac", opus: "audio/ogg" }[body.response_format];
    return new Blob([blob], { type });
  }

  async function makeVideo(conn, { model, prompt, images, signal }) {
    if (conn.provider === "huggingface") {
      const result = await runOnFal(conn, model, { prompt }, true, signal);
      return download(result.video?.url, "video", signal);
    }
    const body = { model, prompt };
    if (images.length) {
      body.frame_images = [{ type: "image_url", image_url: { url: await toDataUrl(images[0].blob) }, frame_type: "first_frame" }];
    }
    let job = await (await post(conn, conn.address + "/videos", body, signal)).json();
    const address = conn.address + "/videos/" + encodeURIComponent(job.id);
    while (job.status !== "completed") {
      if (["failed", "cancelled", "expired"].includes(job.status)) {
        throw { message: "The video could not be made.", detail: readDetail(job) };
      }
      await wait(10000, signal);
      job = await (await get(conn, address, signal)).json();
    }
    const blob = await (await get(conn, address + "/content?index=0", signal)).blob();
    return new Blob([blob], { type: "video/mp4" });
  }

  // Hugging Face passes image, sound and video work to a partner. fal.ai covers all three.
  async function runOnFal(conn, model, body, queued, signal) {
    const path = model.split("/").map(encodeURIComponent).join("/");
    const info = await (await call(`https://huggingface.co/api/models/${path}?expand[]=inferenceProviderMapping`, { signal })).json();
    const mapping = info.inferenceProviderMapping || {};
    const partner = Array.isArray(mapping) ? mapping.find((item) => item.provider === "fal-ai") : mapping["fal-ai"];
    if (!partner) throw { message: "This model is not available for this on Hugging Face. Load the models in Settings and choose another." };

    const root = new URL(conn.address).origin + "/fal-ai";
    const start = `${root}/${partner.providerId}`;
    if (!queued) return (await post(conn, start, body, signal)).json();

    const queue = "?_subdomain=queue";
    let job = await (await post(conn, start + queue, body, signal)).json();
    if (!job.response_url) throw { message: "Hugging Face did not start this request." };
    // Only the path is used, so the key always stays with Hugging Face.
    const address = root + new URL(job.response_url).pathname;
    while (job.status !== "COMPLETED") {
      await wait(3000, signal);
      job = await (await get(conn, address + "/status" + queue, signal)).json();
    }
    return (await get(conn, address + queue, signal)).json();
  }

  // ---------- Model lists ----------
  async function openRouterVoices(conn, signal) {
    const { data } = await (await get(conn, conn.address + "/audio/speech/models", signal)).json();
    return new Map(data.map((model) => {
      const options = model.output_modalities?.[0]?.supported_parameters || {};
      return [model.id, { voices: options.voice?.values || [], formats: options.response_format?.values || [] }];
    }));
  }

  // Returns { text, image, sound, video, voices } where voices is a Map of model name to voice names.
  async function listModels(conn) {
    const ids = async (url) => {
      const body = await (await get(conn, url)).json();
      return (body.data || body).map((model) => model.id).sort();
    };
    const all = ids(conn.address + "/models" + (conn.provider === "claude" ? "?limit=1000" : ""));
    // Extra lists are a bonus: if one fails, the others still load.
    const extra = (promise) => promise.catch(() => []);

    if (conn.provider === "openrouter") {
      const speech = await openRouterVoices(conn).catch(() => new Map());
      return {
        text: await all,
        image: await extra(ids(conn.address + "/images/models")),
        sound: [...speech.keys()].sort(),
        video: await extra(ids(conn.address + "/videos/models")),
        voices: new Map([...speech].map(([id, found]) => [id, found.voices])),
      };
    }
    if (conn.provider === "huggingface") {
      const text = await all;
      const hub = async (task) => {
        const response = await call(`https://huggingface.co/api/models?pipeline_tag=${task}&inference_provider=fal-ai&limit=100`);
        return (await response.json()).map((model) => model.id).sort();
      };
      const [image, sound, video] = await Promise.all(["text-to-image", "text-to-speech", "text-to-video"].map((task) => extra(hub(task))));
      return { text, image, sound, video, voices: new Map() };
    }
    const list = await all;
    if (conn.provider === "openai") {
      const other = /image|audio|realtime|live|tts|whisper|transcribe|translate|embedding|moderation|dall-e|sora/;
      return {
        text: list.filter((id) => !other.test(id) || id.startsWith("gpt-audio")),
        image: list.filter((id) => id.startsWith("gpt-image")),
        sound: list.filter((id) => id.startsWith("gpt-audio")),
        video: [],
        voices: new Map(),
      };
    }
    const same = conn.provider === "custom" ? list : [];
    return { text: list, image: same, sound: same, video: [], voices: new Map() };
  }

  window.Providers = {
    list: LIST,
    fileProblem,
    chat,
    make: (conn, kind, options) => ({ image: makeImage, sound: makeSound, video: makeVideo })[kind](conn, options),
    listModels,
  };
})();
