// Server-side speech-to-text for call captions.
//
// The browser sends the call's own microphone audio (16 kHz, 16-bit mono PCM, echo-cancelled) and we
// stream it to Deepgram. This avoids running the browser's speech recognition next to a WebRTC call,
// which phones (iOS Safari, Android Chrome) handle badly: both want the microphone.
//
// STT=deepgram (default when DEEPGRAM_API_KEY is set) | mock (fake transcripts, for tests) | off
import WebSocket from "ws";

const KEY = process.env.DEEPGRAM_API_KEY;
const MODE = (process.env.STT || (KEY ? "deepgram" : "off")).toLowerCase();
const MODEL = process.env.DEEPGRAM_MODEL || "nova-3";
const SAMPLE_RATE = 16_000;
const BYTES_PER_SECOND = SAMPLE_RATE * 2;
// Cost guard: total audio minutes per day (Korea/Japan date) sent to Deepgram. 0 = unlimited.
const DAILY_MINUTES = Number(process.env.DAILY_STT_MINUTES ?? 600);

export const sttInfo = { mode: MODE === "deepgram" && !KEY ? "off" : MODE, model: MODEL };

// Each stream recognises one language: the one the speaker picked in the call screen (their own by default).
// Deepgram's "multi" mode heard Korean/Japanese calls as Persian, Telugu or Indonesian, so it is opt-in
// only (STT_LANGUAGES=multi). If Deepgram refuses it, fall back for good to one language per stream.
let multiRefused = process.env.STT_LANGUAGES !== "multi";
export const speechLanguages = () => (multiRefused ? "native" : "ko+ja");

function streamUrl(lang, multi) {
  const params = new URLSearchParams({
    model: MODEL,
    language: multi ? "multi" : lang,
    encoding: "linear16",
    sample_rate: String(SAMPLE_RATE),
    channels: "1",
    interim_results: "true",
    punctuate: "true",
    // ms of silence that ends a sentence. Korean and Japanese speakers pause mid-thought
    // ("그래서… 어제 그 가게에…"); at 400 ms those halves were translated on their own and came out odd.
    endpointing: "1000",
    utterance_end_ms: "1500", // backup end-of-sentence signal for noisy audio
    vad_events: "true",
  });
  if (multi) {
    params.append("language_hint", "ko");
    params.append("language_hint", "ja");
  } else {
    params.set("smart_format", "true");
  }
  return `${process.env.DEEPGRAM_URL || "wss://api.deepgram.com/v1/listen"}?${params}`;
}

/** Check once at startup whether Deepgram accepts the multilingual stream (no audio, so nothing is billed). */
export function probeSpeechLanguages() {
  if (sttInfo.mode !== "deepgram" || multiRefused) return Promise.resolve(speechLanguages());
  return new Promise((resolve) => {
    const ws = new WebSocket(streamUrl("ko", true), { headers: { Authorization: `Token ${KEY}` } });
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.terminate();
      } catch {}
      resolve(result);
    };
    const timer = setTimeout(() => done("unknown (timeout)"), 8000);
    ws.on("open", () => {
      ws.send(JSON.stringify({ type: "CloseStream" }));
      done(speechLanguages());
    });
    ws.on("unexpected-response", (req, res) => {
      req.destroy();
      if (res.statusCode === 400) multiRefused = true;
      done(res.statusCode === 400 ? speechLanguages() : `unknown (HTTP ${res.statusCode})`);
    });
    ws.on("error", () => done("unknown (network)"));
  });
}
export const sttEnabled = sttInfo.mode === "deepgram" || sttInfo.mode === "mock";

const usage = { day: "", bytes: 0 };
const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
function addUsage(bytes) {
  const d = today();
  if (usage.day !== d) Object.assign(usage, { day: d, bytes: 0 });
  usage.bytes += bytes;
}
function overDailyLimit() {
  if (usage.day !== today()) return false;
  return DAILY_MINUTES > 0 && usage.bytes >= DAILY_MINUTES * 60 * BYTES_PER_SECOND;
}

/**
 * One live transcription stream (one speaker).
 * @param {{lang: "ko"|"ja", onInterim: (t: string) => void, onFinal: (t: string) => void, onError: (code: string) => void}} h
 */
export function openStream(h) {
  if (!sttEnabled) return null;
  if (overDailyLimit()) {
    queueMicrotask(() => h.onError("daily_limit"));
    return null;
  }
  return sttInfo.mode === "mock" ? new MockStream(h) : new DeepgramStream(h);
}

// Text in a script that is neither Korean, Japanese nor Latin is a misrecognition: drop it rather than
// show and translate it (Arabic/Persian, Hebrew, Cyrillic, Greek, Indic scripts, Thai, …).
const FOREIGN = /[\u0370-\u03ff\u0400-\u04ff\u0590-\u05ff\u0600-\u06ff\u0700-\u08ff\u0900-\u0dff\u0e00-\u0eff\u1000-\u109f\u10a0-\u10ff]/;
export const isMisheard = (text) => FOREIGN.test(text);

// Japanese has no spaces between words, but transcripts can come back space-separated.
const CJK = "\\u3000-\\u30ff\\u3400-\\u9fff\\uff00-\\uffef";
const CJK_GAP = new RegExp(`(?<=[${CJK}])\\s+(?=[${CJK}])`, "g");

// A piece that ends like this is the first half of a thought ("어제 그 가게에 갔는데", "昨日行ったけど",
// "음…", "えっと"): hold it for a moment and translate it together with what the speaker says next.
// Short complete replies ("응", "そうだね") are not held, so they show up as fast as before.
const UNFINISHED = {
  ko: /(?:는데|은데|인데|한데|던데|근데|고|서|면|니까|지만|거나|다가|려고|면서|도록|랑|하고|에서|한테|에게|부터|까지|그리고|그러면|그럼|아니면|그래도)$/,
  ja: /(?:けど|けれど|けども|ので|たら|れば|ながら|そして|それで|だから|とか)$/,
};
// Fillers on their own ("음", "그러니까", "えっと"). Only the whole piece: "했어" is a finished sentence.
const FILLER = {
  ko: /^(?:음+|어+|그+|저기|저|그러니까|그니까|아니)$/,
  ja: /^(?:あの|えっと|えーと|えー|その|なんか|でも|まあ)$/,
};
const HOLD_MS = 1500; // how long to wait for the rest
const HOLD_MAX_MS = 6000; // never hold one thought longer than this
const HOLD_MAX_CHARS = 80;
export function looksUnfinished(text, lang) {
  if (/[?？!！]\s*$/.test(text)) return false;
  const bare = text.replace(/[\s.,。、…~〜ー-]+$/u, "");
  const l = lang === "ja" ? "ja" : "ko";
  return Boolean(bare) && (UNFINISHED[l].test(bare) || FILLER[l].test(bare));
}

class DeepgramStream {
  constructor(h) {
    this.h = h;
    this.closed = false;
    this.pending = []; // audio that arrived before the socket opened
    this.finals = []; // finished segments of the sentence being spoken
    this.held = ""; // an unfinished thought waiting for its second half
    this.heldSince = 0;
    this.holdTimer = null;
    this.lastAudio = Date.now();
    this.finalized = true; // no audio since the last Finalize
    // Removes spaces only between Japanese characters, so it is safe for Korean (Hangul is not in CJK).
    this.join = (parts) => parts.join(" ").trim().replace(CJK_GAP, "");
    this.#connect(!multiRefused);
    this.lastKeepAlive = 0;
    this.keepAlive = setInterval(() => {
      if (this.ws.readyState !== WebSocket.OPEN) return;
      const idle = Date.now() - this.lastAudio;
      // The browser only sends audio while someone speaks. When it stops, ask Deepgram to finish the
      // sentence now instead of waiting for more audio.
      // (The browser already sends 1.2 s of trailing silence, so Deepgram has had the chance to end it.)
      if (!this.finalized && idle > 700) {
        this.finalized = true;
        this.ws.send(JSON.stringify({ type: "Finalize" }));
      }
      // Deepgram closes a stream after ~10 s without data (silence, or muted).
      if (idle > 7000 && Date.now() - this.lastKeepAlive > 7000) {
        this.lastKeepAlive = Date.now();
        this.ws.send(JSON.stringify({ type: "KeepAlive" }));
      }
    }, 500);
  }

  #connect(multi) {
    const ws = new WebSocket(streamUrl(this.h.lang, multi), { headers: { Authorization: `Token ${KEY}` } });
    this.ws = ws;
    const current = () => ws === this.ws; // ignore events from a socket we already replaced
    ws.on("open", () => {
      if (!current()) return;
      for (const chunk of this.pending) ws.send(chunk);
      this.pending = [];
    });
    ws.on("message", (data) => current() && this.#onMessage(data));
    ws.on("unexpected-response", (req, res) => {
      req.destroy();
      if (!current()) return;
      if (multi && res.statusCode === 400) {
        multiRefused = true;
        console.warn("[stt] Deepgram refused the Korean+Japanese stream (400); using each speaker's own language");
        return this.#connect(false);
      }
      // 401: bad key, 402: out of credit, 400: unsupported model/language.
      const code = res.statusCode === 402 ? "no_credit" : res.statusCode === 401 || res.statusCode === 403 ? "auth" : `http_${res.statusCode}`;
      console.error(`[stt] Deepgram refused the stream: ${res.statusCode}`);
      this.#fail(code);
    });
    ws.on("error", (e) => {
      if (!current()) return;
      console.error("[stt] Deepgram socket error:", e.message);
      this.#fail("network");
    });
    ws.on("close", (code, reason) => {
      if (!current()) return;
      if (!this.closed && code !== 1000) {
        console.error(`[stt] Deepgram closed the stream: ${code} ${reason}`);
        this.#fail("closed");
      }
      this.closed = true;
      clearInterval(this.keepAlive);
    });
  }

  write(chunk) {
    if (this.closed) return;
    if (overDailyLimit()) return this.#fail("daily_limit");
    this.lastAudio = Date.now();
    this.finalized = false;
    addUsage(chunk.length);
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(chunk);
    else if (this.ws.readyState === WebSocket.CONNECTING && this.pending.length < 50) this.pending.push(chunk);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.keepAlive);
    this.#flush(true);
    try {
      if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: "CloseStream" }));
      setTimeout(() => this.ws.terminate(), 1500);
    } catch {}
  }

  #onMessage(data) {
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (msg.type === "UtteranceEnd") return this.#flush();
    if (msg.type !== "Results") return;
    const text = msg.channel?.alternatives?.[0]?.transcript?.trim() ?? "";
    if (text && isMisheard(text)) return; // never show or translate it
    // Talking again while a half thought waits: keep waiting (with a safety limit) for the end of it.
    if (text && this.held) this.#hold(HOLD_MAX_MS);
    const shown = (parts) => this.join([this.held, ...parts].filter(Boolean));
    if (msg.is_final) {
      if (text) this.finals.push(text);
      if (msg.speech_final || msg.from_finalize) this.#flush();
      else if (this.finals.length) this.h.onInterim(shown(this.finals));
    } else if (text) {
      this.h.onInterim(shown([...this.finals, text]));
    }
  }

  /** The speaker paused: hand over the sentence, or hold it if it sounds like only half of one. */
  #flush(force = false) {
    const text = this.join([this.held, ...this.finals].filter(Boolean));
    this.finals = [];
    if (!text) return;
    const now = Date.now();
    if (!this.held) this.heldSince = now;
    this.held = text;
    if (!force && now - this.heldSince < HOLD_MAX_MS && text.length < HOLD_MAX_CHARS && looksUnfinished(text, this.h.lang)) {
      this.#hold(HOLD_MS);
      return;
    }
    this.#release();
  }

  #hold(ms) {
    clearTimeout(this.holdTimer);
    this.holdTimer = setTimeout(() => this.#release(), ms);
  }

  #release() {
    clearTimeout(this.holdTimer);
    const text = this.held;
    this.held = "";
    if (text) this.h.onFinal(text);
  }

  #fail(code) {
    if (this.closed) return;
    this.#release(); // a half thought that was waiting still gets its caption
    this.closed = true;
    clearInterval(this.keepAlive);
    try {
      this.ws.terminate();
    } catch {}
    this.h.onError(code);
  }
}

/** Fake recognizer for tests: one sentence for every 2 seconds of audio received. */
class MockStream {
  constructor(h) {
    this.h = h;
    this.bytes = 0;
    this.n = 0;
    this.closed = false;
  }
  write(chunk) {
    if (this.closed) return;
    addUsage(chunk.length);
    this.bytes += chunk.length;
    if (this.bytes >= BYTES_PER_SECOND && this.bytes - chunk.length < BYTES_PER_SECOND) {
      this.h.onInterim(this.h.lang === "ko" ? "테스트 음성" : "テスト音声");
    }
    if (this.bytes >= 2 * BYTES_PER_SECOND) {
      this.bytes = 0;
      this.n++;
      this.h.onFinal(this.h.lang === "ko" ? `테스트 음성 ${this.n}번` : `テスト音声 ${this.n}番`);
    }
  }
  close() {
    this.closed = true;
  }
}
