// Korean <-> Japanese translation.
// Default backend is the Claude API. Set TRANSLATOR=mock to run without an API key
// (useful for local UI development and automated tests).
import Anthropic from "@anthropic-ai/sdk";

export const LANGS = {
  ko: { name: "Korean", native: "한국어", speech: "ko-KR" },
  ja: { name: "Japanese", native: "日本語", speech: "ja-JP" },
};

// Chat messages are read closely (and are few): a stronger model. Call captions are most of the volume and
// flash by: a fast, inexpensive model. Chosen after comparing Opus / Sonnet / Haiku on 50 everyday and
// emotional ko<->ja lines (src/compare.js).
// Sonnet for both chat and call captions: in testing it carried feelings and register best, and Haiku
// occasionally added content that was not said (e.g. an "I hate you" that the speaker never said), which is
// not acceptable for an app about getting close to someone. CAPTION_MODEL can still point captions elsewhere.
const CHAT_MODEL = process.env.CHAT_MODEL || process.env.CLAUDE_MODEL || "claude-sonnet-5-5";
const CAPTION_MODEL = process.env.CAPTION_MODEL || CHAT_MODEL;
const MODE = (process.env.TRANSLATOR || "claude").toLowerCase();
const MAX_INPUT_CHARS = 1000;
// Cost guard: at most this many API calls per day (Korea/Japan date). 0 = unlimited.
const DAILY_LIMIT = Number(process.env.DAILY_TRANSLATION_LIMIT ?? 2000);

const usage = { day: "", count: 0, warned: false };
const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10); // UTC+9
function takeDailyQuota() {
  const d = today();
  if (usage.day !== d) Object.assign(usage, { day: d, count: 0, warned: false });
  if (DAILY_LIMIT > 0 && usage.count >= DAILY_LIMIT) return false;
  usage.count++;
  return true;
}

// v1: the original interpreter prompt.
export const PROMPT_V1 = `You are a real-time interpreter inside a Korean–Japanese language exchange app.
Two people are chatting or talking on a call; each speaks their native language and reads your translation.

Rules:
- Translate the text in <text> from the source language into the target language.
- Output ONLY the translation. No quotes, notes, romanization, or explanations.
- Keep the speaker's tone and politeness level (반말/존댓말, タメ口/敬語). Casual stays casual, polite stays polite.
- Keep names, emoji, URLs and numbers as they are. Translate slang and internet expressions into natural equivalents.
- Speech-recognition text may lack punctuation or contain small recognition errors: translate the most likely intended meaning and add natural punctuation.
- If the text is already in the target language, return it unchanged.
- Use the <context> (recent conversation) only to resolve pronouns, omitted subjects and tone. Never translate the context itself.`;

// v2: also asks for the feeling and the way friends actually talk, not only the meaning.
export const PROMPT_V2 = `You are the interpreter between two friends, one Korean and one Japanese, who chat and call each other in a language exchange app. They are getting to know each other and sharing their feelings, so how something is said matters as much as what is said.

Translate the text in <text> from the source language into the target language, the way a native speaker of the target language would say it to a friend in the same situation.

- Output ONLY the translation: no quotes, notes, romanization or explanations.
- Keep the relationship and register: 반말 ↔ タメ口, 존댓말 ↔ 敬語. Casual lines stay just as casual, including greetings and reactions; never make a friendly line stiff or textbook-like.
- Keep the feeling and its strength: joy, excitement, teasing, sulking, comfort, apology, loneliness, affection. Do not soften, flatten or exaggerate it.
- Slang, internet expressions, interjections and laughter become what people of the same age would really use in the target language (e.g. 킹받네 → ムカつく〜 / ㄹㅇ → ガチで / 草 → ㅋㅋㅋ / エモい → 감성 터진다). Keep emoji as they are.
- Keep fillers and hesitations (음, 어, 아, えっと, あの, まあ) as natural equivalents; they are part of how the person sounds.
- Translate meaning, not words: avoid literal calques that a native speaker would not say. Do not add or drop content.
- Keep names and numbers. Speech-recognition text may lack punctuation or contain small errors: translate the most likely intended meaning and punctuate naturally.
- If the text is already in the target language, return it unchanged.
- Use the <context> (recent lines) only to understand who is meant, what was left out and the mood. Never translate the context itself.`;

// v3: v2 plus two rules found in testing (pronouns that sound rude or distant; laughter/crying marks).
export const PROMPT_V3 = `${PROMPT_V2}
- Pronouns: Japanese usually leaves "you" out; between friends use 君 or the person's name if one is needed, and never お前, あんた or あなた unless the source is just as rough or distant. In Korean, friends say 너 (or nothing), never 당신.
- Laughter and crying marks become the target language's own (ㅋㅋ, ㅎㅎ, ㅠㅠ ↔ w, 笑, 泣, (泣)); never leave the other language's marks untranslated.
- Put the translation, and nothing else, in the "translation" field.`;

// v4: the speaker and listener are named, and the relationship is read from the conversation instead of
// being assumed to be two casual friends. Adds the Korean/Japanese points that most often come out stiff.
export const PROMPT_V4 = `You interpret between two people, one Korean-speaking and one Japanese-speaking, who chat and call each other in a messaging app. Often they are friends or getting to know each other; sometimes one is teaching the other or they are still polite strangers. Read the relationship from how they talk.

Each request names who wrote the line and who reads it, and may include recent lines of their conversation in <context>. Translate the line in <text> into the target language the way the speaker would have said it themselves if they were a native speaker of it, talking to this person in this moment.

Meaning
- Korean and Japanese leave out subjects and objects. Use <context> and who is speaking to whom to work out who did what, and keep it just as implicit when the target language allows. Never guess a subject the original does not imply.
- Translate meaning, not words: no literal calques, no textbook phrasing a native speaker would not use in a chat. Do not add or drop content, and do not explain.
- Speech-recognition text may lack punctuation or have small errors: translate the most likely intended meaning and punctuate naturally.

Voice
- Register follows the speaker: 반말 ↔ タメ口, 해요체 ↔ です・ます, 합쇼체/very formal ↔ 敬語. If they switch, switch with them.
- Sentence endings carry the mood; carry it over: 〜ね/〜よね ↔ -네/-지/-지?, 〜よ ↔ -거든/-어(요), 〜じゃん ↔ -잖아, 〜かな ↔ -려나/-까?, 〜の？ ↔ -어?/-는 거야?, 〜っけ ↔ -더라?. Keep softeners (ちょっと, なんか, 좀, 그냥) when they soften.
- Feelings keep their strength: joy, teasing, sulking, comfort, apology, loneliness, affection. Do not soften, flatten or exaggerate.
- Slang, interjections, fillers and laughter become what people of the same age really use (ㅋㅋ/ㅎㅎ ↔ w/笑, ㅠㅠ ↔ 泣/😭, 헐 ↔ えっ/マジ, 대박 ↔ ヤバい/すごっ). Keep emoji.
- Address: Japanese usually drops "you"; between friends use the name or nothing, never お前/あんた/あなた unless the source is just as rough or distant. Korean friends say 너 or nothing, never 당신. Name suffixes: さん ↔ 씨 (님 when polite to someone above), ちゃん/くん ↔ the name with -아/-야 or the bare name. Japanese "I": leave it out when natural. When it is needed, use the one this speaker already uses in <context> (私, 僕, 俺, うち, あたし); with no clue, 私 in polite speech and the speaker's likely choice in casual speech, never switching mid-conversation. Korean family-style terms (오빠, 언니, 형, 누나) used to address the reader become the reader's name with a fitting suffix unless context shows the pair already uses those words.

Output
- If the text is already in the target language, return it unchanged.
- Never translate the <context>. Put the translation, and nothing else, in the "translation" field.`;

// The answer comes back as {"translation": "..."} so that nothing but the translation can reach the screen.
const OUTPUT_FORMAT = {
  type: "json_schema",
  schema: {
    type: "object",
    properties: { translation: { type: "string" } },
    required: ["translation"],
    additionalProperties: false,
  },
};

const PROMPTS = { v1: PROMPT_V1, v2: PROMPT_V2, v3: PROMPT_V3, v4: PROMPT_V4 };
const PROMPT_VERSION = PROMPTS[process.env.TRANSLATION_PROMPT] ? process.env.TRANSLATION_PROMPT : "v4";
const SYSTEM_PROMPT = PROMPTS[PROMPT_VERSION];
// v3 and v4 ask for {"translation": ...}; v1/v2 answer in plain text.
const USE_JSON = PROMPT_VERSION === "v3" || PROMPT_VERSION === "v4";
// How hard the model thinks (Sonnet 5.5: low/medium/high). Round 5 of the comparison: at "low", v4 once turned
// 韓国語の先生 into 일본어 선생님; "medium" did not, at the same speed (~1.5 s) and cost.
const EFFORT = ["low", "medium", "high"].includes(process.env.TRANSLATION_EFFORT) ? process.env.TRANSLATION_EFFORT : "medium";

let client = null;
function getClient() {
  // The SDK resolves credentials from ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, or an `ant auth login` profile.
  if (!client) client = new Anthropic();
  return client;
}

// Small LRU cache so repeated phrases ("ㅋㅋㅋ", "ありがとう") don't cost an API call each time.
const cache = new Map();
const CACHE_MAX = 500;
function cacheGet(key) {
  if (!cache.has(key)) return undefined;
  const value = cache.get(key);
  cache.delete(key);
  cache.set(key, value);
  return value;
}
function cacheSet(key, value) {
  cache.set(key, value);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}

function escapeXml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Translate text between Korean and Japanese.
 * @param {string} text
 * @param {"ko"|"ja"} from
 * @param {"ko"|"ja"} to
 * @param {{speaker: string, text: string}[]} [context] recent lines of the conversation (oldest first)
 * @param {{kind?: "chat"|"caption"}} [options]
 * @returns {Promise<{text: string, ok: boolean, error?: string}>}
 */
export async function translate(text, from, to, context = [], { kind = "chat", speaker, listener, tone = "auto", fresh = false } = {}) {
  const input = String(text || "").trim().slice(0, MAX_INPUT_CHARS);
  if (!input) return { text: "", ok: true };
  if (from === to) return { text: input, ok: true };

  // Only cache context-free lookups for short phrases; longer lines depend on context.
  // The speaker is part of the key: "나도" can become 僕も or 私も depending on who says it.
  const cacheKey = input.length <= 20 ? `${kind}:${from}>${to}:${speaker ?? ""}:${tone}:${input}` : null;
  if (cacheKey && !fresh) {
    // fresh: asked to translate again, so a cached answer would only repeat the one they did not like
    const hit = cacheGet(cacheKey);
    if (hit !== undefined) return { text: hit, ok: true };
  }

  if (MODE === "mock") {
    const out = `[${from}→${to}] ${input}`;
    if (cacheKey) cacheSet(cacheKey, out);
    return { text: out, ok: true };
  }

  if (!takeDailyQuota()) {
    if (!usage.warned) console.warn(`[translate] daily limit of ${DAILY_LIMIT} reached`);
    usage.warned = true;
    return { text: "", ok: false, error: "daily_limit" };
  }

  const model = kind === "caption" ? CAPTION_MODEL : CHAT_MODEL;
  const result = await callModel(model, input, from, to, context, { system: SYSTEM_PROMPT, json: USE_JSON, effort: EFFORT, speaker, listener, tone });
  if (result.ok && cacheKey && result.text) cacheSet(cacheKey, result.text);
  return { text: result.text, ok: result.ok, ...(result.error ? { error: result.error } : {}) };
}

// The register a pair picked for their chat room (⋯ menu). It overrides reading the register from the
// source, so one person's polite or casual habit does not decide how the other is spoken to. Sent with each
// request (not in the cached system prompt).
const TONE_LINES = {
  casual:
    "The two of them chose to talk casually with each other: translate into casual speech (Korean 반말, Japanese タメ口, plain forms without です/ます), even if the original is polite.",
  polite:
    "The two of them chose to talk politely with each other: translate into polite speech (Korean 존댓말 in 해요체, Japanese です/ます), even if the original is casual. Polite, not stiff: no 합쇼체 or 敬語 unless the original is that formal.",
};

// Models with the server-side refusal fallback. Claude Haiku 5.5 has none (sending it would fail).
const HAS_FALLBACK = /^claude-(opus|sonnet|fable)-/;

/**
 * One translation request to a given model (no cache, no daily quota). Also used by the model comparison.
 * @returns {Promise<{text: string, ok: boolean, error?: string, usage?: {input: number, output: number}, ms: number}>}
 */
export async function callModel(
  model,
  input,
  from,
  to,
  context = [],
  { system = SYSTEM_PROMPT, json = false, effort = "low", speaker = null, listener = null, tone = "auto" } = {},
) {
  const contextBlock = context.length
    ? `<context>\n${context.map((c) => `${escapeXml(c.speaker)}: ${escapeXml(c.text)}`).join("\n")}\n</context>\n\n`
    : "";
  // Who says it to whom: needed to resolve the subjects Korean and Japanese leave out.
  const whoBlock = speaker ? `Written by ${escapeXml(speaker)}${listener ? ` to ${escapeXml(listener)}` : ""}.\n` : "";
  const toneBlock = TONE_LINES[tone] ? `${TONE_LINES[tone]}\n` : "";
  const started = Date.now();
  try {
    const response = await getClient().beta.messages.create({
      model,
      max_tokens: 4000,
      // Translation is latency-sensitive and simple: keep effort low.
      output_config: { effort, ...(json ? { format: OUTPUT_FORMAT } : {}) },
      // If the model declines, the API retries the same request on a fallback model.
      ...(HAS_FALLBACK.test(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {}),
      // The instructions are the same on every request: cache them (reads cost 5-10% of normal input).
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      messages: [
        {
          role: "user",
          content:
            `${contextBlock}${whoBlock}${toneBlock}Source language: ${LANGS[from].name}\nTarget language: ${LANGS[to].name}\n\n` +
            `<text>\n${escapeXml(input)}\n</text>`,
        },
      ],
    });
    const ms = Date.now() - started;
    const usage = {
      input: response.usage?.input_tokens ?? 0,
      output: response.usage?.output_tokens ?? 0,
      cacheRead: response.usage?.cache_read_input_tokens ?? 0,
      cacheWrite: response.usage?.cache_creation_input_tokens ?? 0,
    };

    if (response.stop_reason === "refusal") return { text: "", ok: false, error: "refusal", usage, ms };

    let out = response.content
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim();
    if (json) {
      try {
        out = String(JSON.parse(out).translation ?? "").trim();
      } catch {
        return { text: "", ok: false, error: "bad_output", usage, ms };
      }
    }
    return { text: out, ok: true, usage, ms };
  } catch (error) {
    let reason = "unknown";
    if (error instanceof Anthropic.AuthenticationError) reason = "auth";
    else if (error instanceof Anthropic.RateLimitError) reason = "rate_limit";
    else if (error instanceof Anthropic.BadRequestError) reason = /credit balance/i.test(error.message) ? "no_credit" : "bad_request";
    else if (error instanceof Anthropic.APIError && error.status === 402) reason = "no_credit";
    else if (error instanceof Anthropic.APIError) reason = `api_${error.status ?? "error"}`;
    else if (error instanceof Anthropic.AnthropicError) reason = "config"; // e.g. no credentials configured
    console.error(`[translate] ${model} ${reason}:`, error?.message || error);
    return { text: "", ok: false, error: reason, ms: Date.now() - started };
  }
}

export const translatorInfo = {
  mode: MODE,
  model: MODE === "mock" ? null : `chat ${CHAT_MODEL}, captions ${CAPTION_MODEL}, prompt ${PROMPT_VERSION}, effort ${EFFORT}`,
  dailyLimit: DAILY_LIMIT,
  usage,
};
