// BEWbot settings
//
// 1. Copy this file and name the copy "setting.js" (same folder).
// 2. Fill in what you want between the quotes.
// 3. Save, then reload BEWbot.
//
// Anything left empty can be filled in on the Settings screen instead.
// Never share or upload setting.js after you put your key in it.

window.BEWBOT_SETTING = {
  // "openai", "openrouter", "huggingface", "claude" or "custom"
  provider: "openai",

  // Only for "custom", for example "http://localhost:11434/v1"
  baseUrl: "",

  apiKey: "",

  // The chat model
  model: "",

  // Optional. Left empty, BEWbot uses a common model from your provider.
  imageModel: "",
  soundModel: "",
  voice: "",
  videoModel: "",

  // How the bot should behave. You can use as many lines as you like.
  // Keep the ` marks at the start and end, and do not use ` inside the text.
  instructions: `

`,
};
