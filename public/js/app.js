import "./inapp.js";
import { STRINGS, SPEECH_LANG, FLAG } from "./i18n.js";
import { Call } from "./rtc.js";
import { Recognizer, speechSupported, speak, isSpeaking } from "./speech.js";
import { ServerSTT } from "./stt.js";
import * as pwa from "./pwa.js";

/* global io */
const socket = io();
const $ = (sel) => document.querySelector(sel);

const state = {
  me: null,
  rooms: new Map(), // roomId -> summary {id, partner, last, unread}
  roomId: null, // the room shown on screen
  users: [],
  translator: "claude",
  stt: null,
  vapid: null,
  auth: { email: false, google: false },
  googleClientId: null,
  account: null, // {email, google} of the signed-in user
  modal: null, // { kind, data }
  mic: true,
  speakLang: load("speakLang", null), // the language I speak on calls (my own unless I switch, e.g. to practise)
};
const speakLang = () => state.speakLang ?? state.me?.lang ?? "ko";
let T = STRINGS.ko;
let call = null;
let recognizer = null;
const messageEls = new Map();

function load(key, fallback) {
  try {
    const v = localStorage.getItem(`koja:${key}`);
    return v === null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}
function save(key, value) {
  try {
    if (value === null) localStorage.removeItem(`koja:${key}`);
    else localStorage.setItem(`koja:${key}`, JSON.stringify(value));
  } catch {}
}

// Things to do once we are signed in, taken from the URL:
//   ?room=CODE         invite link        ?open=ROOM(&call=1)  opened from a notification
//   ?t=TOKEN           first launch of the Home Screen app (sign in as the user it was installed from)
const params = new URLSearchParams(location.search);
let pendingJoin = params.get("room");
let pendingOpen = params.get("open");
let pendingToken = params.get("t");
let pendingTicket = params.get("gticket"); // back from Google sign-in (redirect mode)
const loginFailed = params.get("login") === "failed";
if ([...params.keys()].length) history.replaceState(null, "", location.pathname);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function show(screen) {
  if (screen !== "home") closeSheet();
  document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("active", s.id === `screen-${screen}`));
  document.body.classList.toggle("room-open", screen === "room");
}

function applyI18n() {
  document.documentElement.lang = state.me?.lang ?? "ko";
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const v = T[el.dataset.i18n];
    if (typeof v === "string") el.textContent = v;
  });
  document.querySelectorAll("[data-i18n-label]").forEach((el) => {
    const v = T[el.dataset.i18nLabel];
    if (typeof v === "string") (el.title = v), el.setAttribute("aria-label", v);
  });
  $("#msg-input").placeholder = T.typeMessage;
  renderSpeakBtn();
}

// ---- Bottom sheets (invite, notifications/install, my profile) ------------------------------------
// The contents live in #sheet-store and are moved into the sheet while it is open.
let sheetName = null;
function openSheet(name) {
  closeSheet();
  sheetName = name;
  $("#sheet-slot").append($(`#sheet-${name}`));
  $("#sheet").hidden = false;
}
function closeSheet(name) {
  if (!sheetName || (name && name !== sheetName)) return;
  $("#sheet-store").append($(`#sheet-${sheetName}`));
  sheetName = null;
  $("#sheet").hidden = true;
}
$("#sheet-close").addEventListener("click", () => closeSheet());
$("#sheet").addEventListener("click", (e) => e.target.id === "sheet" && closeSheet());
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  closeSheet();
  if (["message-menu", "room-menu"].includes(state.modal?.kind)) closeModal();
});

let toastTimer;
function toast(text, ms = 3200) {
  const el = $("#toast");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), ms);
}

function openModal(kind, text, buttons, data = null, { column = false } = {}) {
  state.modal = { kind, data };
  $("#modal-text").textContent = text;
  $("#modal-actions").classList.toggle("column", column);
  $("#modal-actions").replaceChildren(
    ...buttons.map(({ label, cls = "", onClick }) => {
      const b = document.createElement("button");
      b.className = `btn ${cls}`;
      b.textContent = label;
      b.onclick = () => {
        closeModal();
        onClick?.();
      };
      return b;
    }),
  );
  $("#modal").hidden = false;
}
function closeModal(kind) {
  if (kind && state.modal?.kind !== kind) return;
  state.modal = null;
  $("#modal").hidden = true;
}

function avatar(user, cls = "avatar") {
  const el = document.createElement("div");
  el.className = `${cls} ${user.lang}`;
  el.textContent = [...user.name][0]?.toUpperCase() ?? "?";
  return el;
}

function langBadge(lang) {
  const el = document.createElement("span");
  el.className = `lang-badge ${lang}`;
  el.textContent = `${FLAG[lang]} ${STRINGS[lang].langName}`;
  return el;
}

const locale = () => (state.me?.lang === "ja" ? "ja-JP" : "ko-KR");
function timeStr(ts) {
  return new Date(ts).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
}
function shortWhen(ts) {
  const d = new Date(ts);
  return d.toDateString() === new Date().toDateString() ? timeStr(ts) : d.toLocaleDateString(locale(), { month: "numeric", day: "numeric" });
}
function ago(ts) {
  const min = Math.floor((Date.now() - ts) / 60000);
  if (min < 1) return T.justNow;
  if (min < 60) return T.minutesAgo(min);
  if (min < 60 * 24) return T.hoursAgo(Math.floor(min / 60));
  return T.daysAgo(Math.floor(min / 1440));
}
function statusText(p, tone = "auto") {
  const base = p.online ? `● ${T.statusOnline}` : p.lastSeen ? T.lastSeen(ago(p.lastSeen)) : T.statusOffline;
  return T.toneShort[tone] ? `${base} · ${T.toneShort[tone]}` : base;
}

const linkUrl = (code) => `${location.origin}/?room=${code}&openExternalBrowser=1`;

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = Object.assign(document.createElement("textarea"), { value: text });
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

// ---------------------------------------------------------------------------
// Sign-in. The server knows us by a secret key kept in localStorage.
// ---------------------------------------------------------------------------
const saved = load("profile", null);
if (saved) {
  $("#nickname").value = saved.name ?? "";
  const radio = document.querySelector(`input[name=lang][value="${saved.lang}"]`);
  if (radio) radio.checked = true;
}

if (pendingJoin) {
  fetch(`/api/link/${encodeURIComponent(pendingJoin)}`)
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((info) => {
      const banner = $("#invite-banner");
      if (info?.host) {
        const { name, lang } = info.host;
        banner.textContent = `💌 ${name}님이 초대했어요 · ${name}さんから招待が届きました`;
        if (!load("profile", null)) {
          const radio = document.querySelector(`input[name=lang][value="${lang === "ko" ? "ja" : "ko"}"]`);
          if (radio) radio.checked = true;
        }
      } else if (info?.ok) {
        banner.textContent = "💌 초대 링크로 들어왔어요 · 招待リンクから入りました";
      } else {
        banner.textContent = `⚠️ ${STRINGS.ko.linkExpired} / ${STRINGS.ja.linkExpired}`;
      }
      banner.hidden = false;
    });
}

fetch("/api/config")
  .then((r) => r.json())
  .then((c) => {
    state.stt = c.stt ?? null;
    state.vapid = c.vapidPublicKey ?? null;
    state.auth = c.auth ?? state.auth;
    state.googleClientId = c.googleClientId ?? null;
    renderAppCard();
    renderLoginOptions();
    initGoogle();
  })
  .catch(() => {});
if (loginFailed) setTimeout(() => toast(`⚠️ ${both("loginFailed")}`, 5000), 500);

const getIceServers = () =>
  fetch("/api/config")
    .then((r) => r.json())
    .then((c) => c.iceServers);

// ---------------------------------------------------------------------------
// Accounts: sign in / link with an email code or Google
// ---------------------------------------------------------------------------
const both = (k) => `${STRINGS.ko[k]} · ${STRINGS.ja[k]}`;
const onSetup = () => $("#screen-setup").classList.contains("active");
const authText = (k, ...a) => {
  if (!onSetup()) return typeof T[k] === "function" ? T[k](...a) : T[k];
  const ko = STRINGS.ko[k];
  const ja = STRINGS.ja[k];
  return typeof ko === "function" ? `${ko(...a)} · ${ja(...a)}` : `${ko} · ${ja}`;
};
const authError = (code) => {
  if (onSetup()) return `${STRINGS.ko.authErrors[code] ?? STRINGS.ko.loginFailed} · ${STRINGS.ja.authErrors[code] ?? STRINGS.ja.loginFailed}`;
  return T.authErrors[code] ?? T.loginFailed;
};

/** Nickname and language from the setup form, used when signing in creates a new account. */
function setupProfile() {
  const draft = load("draft", null);
  const name = $("#nickname").value.trim() || draft?.name || "";
  const lang = document.querySelector("input[name=lang]:checked")?.value || draft?.lang || "ko";
  return { name, lang };
}
// Remember what was typed: Google's redirect flow reloads the page.
$("#setup-form").addEventListener("input", () => save("draft", setupProfile()));

function afterSignIn(res) {
  if (!res?.ok) {
    if (res?.error === "need_profile") $("#nickname").focus();
    return toast(`⚠️ ${authError(res?.error)}`, 5000);
  }
  if (res.key) {
    save("key", res.key);
    save("draft", null);
    hello();
    setTimeout(() => toast(`✅ ${T.signedIn}`), 600);
  } else if (res.linked) {
    state.account = res.account ?? state.account;
    renderAccount();
    toast(`✅ ${T.linkedToast}`);
  }
}

function renderLoginOptions() {
  const any = state.auth.email || state.auth.google;
  $("#login-setup").hidden = !any;
  $("#email-open-setup").hidden = !state.auth.email;
  $("#email-open-home").hidden = !state.auth.email;
}

function renderAccount() {
  const card = $("#account-card");
  if (!state.me || !(state.auth.email || state.auth.google)) return (card.hidden = true);
  card.hidden = false;
  const linked = state.account && (state.account.email || state.account.google);
  $("#account-title").textContent = linked ? T.accountTitle : T.accountTitleLink;
  $("#account-desc").textContent = linked
    ? state.account.email
      ? T.accountLinkedEmail(state.account.email)
      : T.accountLinkedGoogle
    : T.accountDescLink;
  $("#account-actions").hidden = Boolean(linked);
  $("#email-open-home").textContent = T.continueEmail;
  $("#logout-btn").hidden = !linked;
  $("#logout-btn").textContent = T.logout;
  if (!linked) renderGoogleButtons();
}

$("#logout-btn").addEventListener("click", () => {
  openModal("logout", T.logoutConfirm, [
    { label: T.cancel },
    {
      label: T.logout,
      cls: "primary",
      onClick: () => {
        socket.emit("auth:logout", { key: load("key", null) }, () => {
          ["key", "profile", "draft", "roomCode"].forEach((k) => save(k, null));
          location.href = "/";
        });
      },
    },
  ]);
});

// Email: type the address → get a 6-digit code → type the code.
function mountEmailBox(box) {
  box.hidden = false;
  box.replaceChildren();
  const row = document.createElement("div");
  row.className = "row";
  const input = Object.assign(document.createElement("input"), { type: "email", autocomplete: "email", inputMode: "email", placeholder: authText("emailPh") });
  input.value = load("lastEmail", "") || "";
  const send = Object.assign(document.createElement("button"), { type: "button", className: "btn primary", textContent: authText("sendCode") });
  row.append(input, send);
  box.append(row);
  input.focus();

  const requestCode = (email) =>
    new Promise((resolve) => {
      send.disabled = true;
      socket.emit("auth:email:start", { email }, (res) => {
        send.disabled = false;
        if (!res?.ok) toast(`⚠️ ${authError(res?.error)}`, 5000);
        resolve(res?.ok ? res.email : null);
      });
    });

  send.onclick = async () => {
    const email = await requestCode(input.value);
    if (!email) return;
    save("lastEmail", email);
    showCodeStep(email);
  };
  input.onkeydown = (e) => e.key === "Enter" && send.click();

  function showCodeStep(email) {
    box.replaceChildren();
    const hint = Object.assign(document.createElement("p"), { className: "hint", textContent: authText("codeSentTo", email) });
    const row2 = document.createElement("div");
    row2.className = "row";
    const code = Object.assign(document.createElement("input"), {
      className: "code",
      inputMode: "numeric",
      autocomplete: "one-time-code",
      maxLength: 6,
      placeholder: "000000",
    });
    const ok = Object.assign(document.createElement("button"), { type: "button", className: "btn primary", textContent: authText("verify") });
    row2.append(code, ok);
    const links = document.createElement("div");
    links.className = "links";
    const again = Object.assign(document.createElement("button"), { type: "button", textContent: authText("resendCode") });
    const change = Object.assign(document.createElement("button"), { type: "button", textContent: authText("changeEmail") });
    links.append(again, change);
    box.append(hint, row2, links);
    code.focus();

    ok.onclick = () => {
      ok.disabled = true;
      const profile = onSetup() ? setupProfile() : {};
      socket.emit("auth:email:verify", { email, code: code.value, ...profile }, (res) => {
        ok.disabled = false;
        if (res?.ok) box.hidden = true;
        afterSignIn(res);
      });
    };
    code.oninput = () => code.value.replace(/\D/g, "").length === 6 && ok.click();
    again.onclick = () => requestCode(email);
    change.onclick = () => mountEmailBox(box);
  }
}
$("#email-open-setup").addEventListener("click", () => mountEmailBox($("#email-box-setup")));
$("#email-open-home").addEventListener("click", () => mountEmailBox($("#email-box-home")));

// Google: "Sign in with Google" button. Popup normally; redirect in the iPhone Home Screen app,
// where popups are unreliable (the server then hands back a one-time ticket).
let googleReady = false;
function initGoogle() {
  if (!state.googleClientId || googleReady || document.querySelector("#gsi-script")) return;
  const script = Object.assign(document.createElement("script"), { id: "gsi-script", src: "https://accounts.google.com/gsi/client", async: true });
  script.onload = () => {
    const redirect = pwa.isIOS && pwa.isStandalone;
    window.google.accounts.id.initialize({
      client_id: state.googleClientId,
      callback: (r) => socket.emit("auth:google", { credential: r.credential, ...(onSetup() ? setupProfile() : {}) }, afterSignIn),
      ux_mode: redirect ? "redirect" : "popup",
      login_uri: `${location.origin}/auth/google/callback`,
      auto_select: false,
      itp_support: true,
    });
    googleReady = true;
    renderGoogleButtons();
  };
  document.head.append(script);
}
function renderGoogleButtons() {
  if (!googleReady) return;
  for (const id of ["#g-btn-setup", "#g-btn-home"]) {
    const el = $(id);
    if (el.childElementCount) continue;
    window.google.accounts.id.renderButton(el, {
      theme: "outline",
      size: "large",
      shape: "pill",
      text: "continue_with",
      width: 280,
      locale: state.me?.lang ?? "ko",
    });
  }
}

$("#setup-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("#nickname").value.trim();
  const lang = document.querySelector("input[name=lang]:checked").value;
  if (!name) return;
  save("profile", { name, lang });
  hello();
});

$("#code-form").addEventListener("submit", (e) => {
  e.preventDefault();
  redeem($("#code-input").value.trim(), true);
});

/** Exchange a 6-digit code (typed) or token (from the Home Screen app's start URL) for this user's key. */
function redeem(code, typed = false) {
  socket.emit("transfer:redeem", { code }, (res) => {
    if (res?.ok) {
      save("key", res.key);
      hello();
    } else {
      if (typed) toast(`⚠️ ${STRINGS.ko.codeInvalid} · ${STRINGS.ja.codeInvalid}`, 5000);
      else hello();
    }
  });
}

function hello() {
  const key = load("key", null);
  const profile = load("profile", null);
  if (!key && pendingTicket) {
    // Back from Google with no account on this device yet: sign in (or create one from the setup form).
    const ticket = pendingTicket;
    pendingTicket = null;
    return socket.emit("auth:google", { ticket, ...setupProfile() }, afterSignIn);
  }
  if (!key && pendingToken) {
    const token = pendingToken;
    pendingToken = null;
    return redeem(token);
  }
  if (!key && !profile) return show("setup");
  socket.emit("hello", { key, name: profile?.name, lang: profile?.lang }, (res) => {
    if (res?.needProfile) {
      save("key", null);
      return show("setup");
    }
    if (!res?.ok) return toast("⚠️");
    const reconnect = Boolean(state.me);
    if (res.key) save("key", res.key);
    state.me = res.me;
    state.translator = res.translator;
    save("profile", { name: res.me.name, lang: res.me.lang });
    T = STRINGS[res.me.lang];
    state.rooms = new Map(res.rooms.map((r) => [r.id, r]));
    if (!call) setupCall();
    applyI18n();
    renderMe();
    renderRooms();
    renderAppCard();
    state.account = res.account ?? null;
    renderAccount();
    $("#mock-banner").hidden = state.translator !== "mock";
    if (pendingTicket) {
      // Back from Google while signed in: link Google to this account (or switch to the Google account).
      const ticket = pendingTicket;
      pendingTicket = null;
      socket.emit("auth:google", { ticket }, afterSignIn);
    }
    sendPresence();
    pwa.subscribePush(state.vapid).then(sendSubscription).catch(() => {});
    if (reconnect) setOffline(false);

    if (state.roomId) {
      // Reconnected while a room is open: re-sync it (and keep any ongoing call).
      openRoom(state.roomId, { resync: true });
      call?.recover();
      restartServerStt();
    } else if (pendingJoin) {
      joinByLink();
    } else if (pendingOpen) {
      const id = pendingOpen;
      pendingOpen = null;
      openRoom(id);
    } else {
      show("home");
    }
  });
}

function joinByLink() {
  const code = pendingJoin.toLowerCase();
  pendingJoin = null;
  socket.emit("link:join", { code }, (res) => {
    if (!res?.ok) {
      show("home");
      return toast(res?.error === "full" ? T.linkFull : T.linkExpired, 5000);
    }
    if (res.waiting) show("home");
    else openRoom(res.roomId);
  });
}

socket.on("connect", hello);
socket.on("disconnect", () => {
  if (state.me) setOffline(true);
});

let offlineTimer = null;
function setOffline(on) {
  clearTimeout(offlineTimer);
  document.body.classList.toggle("offline", on);
  // Short blips are common on phones: only say something if it lasts.
  if (on) offlineTimer = setTimeout(() => toast(`📶 ${T.disconnected}`, 60000), 2500);
  else if ($("#toast").textContent.includes(T.disconnected)) toast(`✅ ${T.reconnected}`);
}

function sendPresence() {
  socket.emit("presence", { visible: document.visibilityState === "visible" });
}
document.addEventListener("visibilitychange", () => {
  sendPresence();
  if (document.visibilityState === "visible" && state.roomId) socket.emit("room:read", { roomId: state.roomId });
});

function sendSubscription(sub) {
  if (sub) socket.emit("push:subscribe", { subscription: sub });
}

// Opened from a notification while the app was already running.
navigator.serviceWorker?.addEventListener("message", (e) => {
  if (e.data?.type !== "open") return;
  const id = new URL(e.data.url, location.origin).searchParams.get("open");
  if (id && state.me) openRoom(id);
});

// ---------------------------------------------------------------------------
// Home: my rooms, invite link, app install / notifications, people online
// ---------------------------------------------------------------------------
function renderMe() {
  const chip = $("#me-chip");
  chip.replaceChildren(avatar(state.me));
  chip.title = T.myProfile;
  chip.setAttribute("aria-label", T.myProfile);
  const name = document.createElement("b");
  name.textContent = state.me.name;
  $("#me-head").replaceChildren(avatar(state.me, "avatar xl"), name, langBadge(state.me.lang));
  const v = document.querySelector('meta[name="app-version"]')?.content;
  $("#me-version").textContent = v ? T.version(v.slice(0, 7)) : "";
}
$("#me-chip").addEventListener("click", () => openSheet("me"));
$("#invite-open").addEventListener("click", () => openSheet("invite"));
$("#empty-invite").addEventListener("click", () => openSheet("invite"));
$("#app-banner").addEventListener("click", () => openSheet("app"));

function sortedRooms() {
  return [...state.rooms.values()].sort((a, b) => (b.last?.ts ?? 0) - (a.last?.ts ?? 0));
}

function renderRooms() {
  if (!state.me) return;
  const rooms = sortedRooms();
  const paired = rooms.filter((r) => r.partner);
  const waiting = rooms.find((r) => !r.partner);

  $("#rooms-empty").hidden = paired.length > 0 || Boolean(waiting);
  const waitingRow = [];
  if (waiting) {
    // A link I sent that my friend has not opened yet: one tap shows it again.
    const li = document.createElement("li");
    li.className = "room-row waiting-row";
    li.onclick = () => openSheet("invite");
    const av = document.createElement("div");
    av.className = "avatar waiting";
    av.textContent = "⏳";
    const mid = document.createElement("div");
    mid.className = "room-mid";
    const b = document.createElement("b");
    b.textContent = T.waitingFriend;
    const small = document.createElement("small");
    small.textContent = T.tapForLink;
    mid.append(b, small);
    li.append(av, mid);
    waitingRow.push(li);
  }
  $("#room-list").replaceChildren(
    ...waitingRow,
    ...paired.map((r) => {
      const li = document.createElement("li");
      li.className = "room-row";
      li.onclick = () => openRoom(r.id);
      onLongPress(li, () => askHideRoom(r));
      const av = avatar(r.partner);
      if (r.partner.online) av.classList.add("online");
      const mid = document.createElement("div");
      mid.className = "room-mid";
      const name = document.createElement("b");
      name.textContent = r.partner.name;
      const last = document.createElement("small");
      last.textContent = r.last ? `${r.last.kind === "caption" ? "🎙️ " : ""}${r.last.text}` : statusText(r.partner);
      mid.append(name, last);
      const side = document.createElement("div");
      side.className = "room-side";
      const when = document.createElement("small");
      when.textContent = r.last ? shortWhen(r.last.ts) : "";
      side.append(when);
      if (r.unread) {
        const badge = document.createElement("span");
        badge.className = "unread";
        badge.textContent = r.unread > 99 ? "99+" : String(r.unread);
        side.append(badge);
      }
      li.append(av, mid, side);
      return li;
    }),
  );

  // The invite link of a room that is still waiting for my friend.
  $("#link-btn").hidden = Boolean(waiting);
  $("#link-box").hidden = !waiting;
  if (waiting) $("#link-url").value = linkUrl(waiting.id);

  pwa.setBadge(paired.reduce((n, r) => n + (r.unread || 0), 0));
  renderUsers(); // a new friend leaves the "online" list
}

socket.on("room:summary", (summary) => {
  state.rooms.set(summary.id, summary);
  renderRooms();
  if (summary.id === state.roomId) renderPartner();
});

socket.on("presence", ({ userId, online, lastSeen }) => {
  for (const r of state.rooms.values()) {
    if (r.partner?.id === userId) Object.assign(r.partner, { online, lastSeen });
  }
  renderRooms();
  renderPartner();
});

socket.on("room:joined-by", ({ roomId, user }) => {
  closeSheet("invite");
  toast(`🎉 ${T.friendJoined(user.name)}`, 5000);
  if (!state.roomId && $("#screen-home").classList.contains("active")) openRoom(roomId);
});

socket.on("room:start", ({ roomId }) => {
  closeModal();
  openRoom(roomId);
});

$("#link-btn").addEventListener("click", () => {
  socket.emit("link:create", { code: load("roomCode", null) }, (res) => {
    if (!res?.ok) return toast("⚠️");
    save("roomCode", null); // legacy single saved code: no longer needed
  });
});
$("#copy-btn").addEventListener("click", async () => {
  await copyText($("#link-url").value);
  toast(T.copied);
});
if (navigator.share) {
  $("#share-btn").hidden = false;
  $("#share-btn").addEventListener("click", () =>
    navigator.share({ title: "Ondo", text: T.shareText, url: $("#link-url").value }).catch(() => {}),
  );
}

// ---- App card: install on the Home Screen, turn on notifications ----------------------------------
let transferCode = null;

function renderAppCardBody() {
  const card = $("#app-card");
  if (!state.me) return;
  const notif = pwa.notificationState();
  const body = $("#app-card-body");
  const actions = $("#app-card-actions");
  actions.replaceChildren();

  if (pwa.isIOS && !pwa.isStandalone) {
    // iPhone: notifications only work in the Home Screen app, which has its own storage → give it a code.
    card.hidden = false;
    $("#app-card-title").textContent = `📲 ${T.installTitle}`;
    body.innerHTML = "";
    const steps = document.createElement("ol");
    steps.className = "steps";
    for (const s of [T.iosStep1, T.iosStep2, T.iosStep3]) {
      const li = document.createElement("li");
      li.innerHTML = s;
      steps.append(li);
    }
    const code = document.createElement("div");
    code.className = "transfer-code";
    code.textContent = transferCode ?? "······";
    body.append(steps, code);
    if (!transferCode) requestTransferCode();
    return;
  }

  if (notif === "default" && state.vapid) {
    card.hidden = false;
    $("#app-card-title").textContent = `🔔 ${T.notifTitle}`;
    body.textContent = T.notifDesc;
    const b = document.createElement("button");
    b.className = "btn primary";
    b.textContent = T.notifOn;
    b.onclick = async () => {
      const sub = await pwa.subscribePush(state.vapid, { ask: true }).catch(() => null);
      if (sub) {
        sendSubscription(sub);
        toast(`🔔 ${T.notifEnabled}`);
      } else if (pwa.notificationState() === "denied") toast(T.notifDenied, 6000);
      renderAppCard();
    };
    actions.append(b);
    return;
  }

  if (notif === "denied") {
    card.hidden = false;
    $("#app-card-title").textContent = `🔕 ${T.notifTitle}`;
    body.textContent = T.notifDenied;
    return;
  }

  if (pwa.installPrompt && !pwa.isStandalone) {
    card.hidden = false;
    $("#app-card-title").textContent = `📲 ${T.installTitle}`;
    body.textContent = T.installDesc;
    const b = document.createElement("button");
    b.className = "btn primary";
    b.textContent = T.install;
    b.onclick = () => pwa.installPrompt.prompt();
    actions.append(b);
    return;
  }

  card.hidden = true;
}
// The card lives in a sheet; a slim banner on the home screen opens it.
function renderAppCard() {
  renderAppCardBody();
  const card = $("#app-card");
  $("#app-banner").hidden = card.hidden || !state.me;
  $("#app-banner-text").textContent = $("#app-card-title").textContent;
  if (card.hidden) closeSheet("app");
}
window.addEventListener("koja:installable", () => renderAppCard());

function requestTransferCode() {
  const key = load("key", null);
  if (!key) return;
  socket.emit("transfer:create", { key }, (res) => {
    if (!res?.ok) return;
    transferCode = res.code;
    pwa.setManifestToken(res.token);
    renderAppCard();
  });
}

// ---- People online, invites -------------------------------------------------------------------------
socket.on("users:update", (list) => {
  state.users = list;
  renderUsers();
});

function renderUsers() {
  if (!state.me) return;
  const friends = new Map([...state.rooms.values()].filter((r) => r.partner).map((r) => [r.partner.id, r.id]));
  // Friends already show a green dot in the chat list: list only other people, and hide the card when there are none.
  const others = state.users
    .filter((u) => u.id !== state.me.id && !friends.has(u.id))
    .sort((a, b) => (a.lang === state.me.lang) - (b.lang === state.me.lang));
  $("#online-card").hidden = others.length === 0;
  $("#online-count").textContent = others.length ? `${others.length}` : "";
  $("#nobody").hidden = others.length > 0;
  $("#user-list").replaceChildren(
    ...others.map((u) => {
      const li = document.createElement("li");
      const who = document.createElement("div");
      who.className = "who";
      const b = document.createElement("b");
      b.textContent = u.name;
      const small = document.createElement("small");
      small.textContent = `${FLAG[u.lang]} ${u.lang === state.me.lang ? T.langName : T.otherLangName}`;
      who.append(b, small);
      const btn = document.createElement("button");
      btn.className = "btn primary";
      const roomId = friends.get(u.id);
      const same = u.lang === state.me.lang;
      btn.textContent = roomId ? T.openChat : same ? T.sameLang : T.invite;
      btn.disabled = !roomId && same;
      btn.onclick = () => (roomId ? openRoom(roomId) : sendInvite(u));
      li.append(avatar(u), who, btn);
      return li;
    }),
  );
}

function sendInvite(user) {
  socket.emit("invite:send", { to: user.id }, (res) => {
    if (!res?.ok) return toast(T.partnerBusy);
    openModal("outgoing-invite", T.inviting(user.name), [{ label: T.cancel, onClick: () => socket.emit("invite:cancel") }]);
  });
}

socket.on("invite:received", ({ from }) => {
  if (state.modal) return socket.emit("invite:respond", { from: from.id, accept: false });
  openModal(
    "incoming-invite",
    T.inviteFrom(from.name),
    [
      { label: T.decline, onClick: () => socket.emit("invite:respond", { from: from.id, accept: false }) },
      { label: T.accept, cls: "primary", onClick: () => socket.emit("invite:respond", { from: from.id, accept: true }) },
    ],
    from,
  );
});
socket.on("invite:cancelled", ({ from }) => {
  if (state.modal?.kind === "incoming-invite" && state.modal.data?.id === from) closeModal();
});
socket.on("invite:declined", () => {
  closeModal("outgoing-invite");
  toast(T.declined);
});

// ---------------------------------------------------------------------------
// Room: chat history + live chat
// ---------------------------------------------------------------------------
function openRoom(roomId, { resync = false } = {}) {
  socket.emit("room:open", { roomId }, (res) => {
    if (!res?.ok) {
      if (state.roomId === roomId) leaveRoomScreen();
      return show("home");
    }
    const switching = state.roomId !== roomId;
    if (switching && call && call.state !== "idle" && call.roomId !== roomId) call.hangup();
    state.roomId = roomId;
    state.rooms.set(roomId, res.room);
    renderRooms();
    renderPartner();
    messageEls.clear();
    $("#messages").replaceChildren();
    for (const m of res.messages) {
      renderEntry(m, m.kind);
      if (m.ok !== null && m.ok !== undefined) applyTranslation({ id: m.id, text: m.translation, ok: m.ok, lang: m.tlang, error: m.error });
    }
    if (!res.messages.length && res.room.partner) systemMessage(T.roomStart(res.room.partner.name));
    if (!res.room.partner) systemMessage(T.alone);
    setRoomEnabled(Boolean(res.room.partner));
    const list = $("#messages");
    list.scrollTop = list.scrollHeight;
    show("room");
    if (!resync && switching && !matchMedia("(pointer: coarse)").matches) $("#msg-input").focus();
  });
}

function leaveRoomScreen() {
  if (call && call.state !== "idle") call.hangup();
  socket.emit("room:close");
  state.roomId = null;
  show("home");
  renderRooms();
  renderUsers();
}

const currentRoom = () => (state.roomId ? state.rooms.get(state.roomId) : null);

function renderPartner() {
  const room = currentRoom();
  if (!room) return;
  const info = $("#partner-info");
  if (!room.partner) {
    info.replaceChildren(document.createTextNode(T.waitingFriend));
    return;
  }
  const p = room.partner;
  const av = avatar(p);
  av.style.cssText = "width:30px;height:30px;font-size:13px";
  if (p.online) av.classList.add("online");
  const text = document.createElement("div");
  text.className = "partner-text";
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = p.name;
  const status = document.createElement("small");
  status.className = `status ${p.online ? "on" : ""}`;
  status.textContent = statusText(p, room.tone);
  text.append(name, status);
  info.replaceChildren(av, text, langBadge(p.lang));
}
setInterval(() => {
  // keep "3분 전 접속" fresh
  if (state.roomId) renderPartner();
}, 60_000);

function setRoomEnabled(on) {
  $("#msg-input").disabled = !on;
  updateSendBtn();
  $("#call-btn").disabled = !on;
  $("#typing").hidden = true;
}

$("#leave-btn").addEventListener("click", leaveRoomScreen);

// Hide a chat from my list (e.g. a second room with the same friend). The friend keeps it.
// From ⋯ in the chat header, or by long-pressing the chat in the list.
function askHideRoom(room) {
  if (!room?.partner) return;
  openModal("hide-room", T.hideRoomAsk(room.partner.name), [
    { label: T.cancel },
    { label: T.hideRoom, cls: "danger", onClick: () => socket.emit("room:hide", { roomId: room.id }, (res) => res?.ok && toast(T.roomHidden)) },
  ]);
}
// ⋯ in the chat header: how this room is translated (both people share it), and hiding the room.
function openRoomMenu(room) {
  if (!room?.partner) return;
  const current = room.tone ?? "auto";
  const tones = ["auto", "casual", "polite"].map((tone) => ({
    label: `${tone === current ? "✓ " : ""}${T.tones[tone]}`,
    cls: tone === current ? "primary" : "",
    onClick: () => tone !== current && setTone(room, tone),
  }));
  openModal("room-menu", `${T.roomMenu}\n${T.roomMenuHelp}`, [
    ...tones,
    { label: T.hideRoom, cls: "danger", onClick: () => askHideRoom(room) },
    { label: T.close, cls: "ghost" },
  ], null, { column: true });
}
function setTone(room, tone) {
  socket.emit("room:tone", { roomId: room.id, tone }, (res) => {
    if (!res?.ok) toast(T.reconnecting);
  });
}
socket.on("room:tone", ({ roomId, tone, by }) => {
  const room = state.rooms.get(roomId);
  if (!room) return;
  room.tone = tone;
  if (roomId === state.roomId) renderPartner();
  const label = T.tones[tone].replace(/\s*[(（].*$/, "");
  if (by === state.me?.id) toast(T.toneChanged(label));
  else if (roomId === state.roomId) toast(T.toneChangedBy(room.partner?.name ?? "", label));
});
$("#room-menu-btn").addEventListener("click", () => openRoomMenu(currentRoom()));
function onLongPress(el, fn) {
  let timer = null;
  let pressed = false;
  const cancel = () => clearTimeout(timer);
  el.addEventListener("touchstart", () => {
    pressed = false;
    cancel();
    timer = setTimeout(() => ((pressed = true), navigator.vibrate?.(15), fn()), 550);
  }, { passive: true });
  for (const ev of ["touchend", "touchmove", "touchcancel"]) el.addEventListener(ev, cancel, { passive: true });
  el.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    if (!pressed) fn();
  });
  // Swallow the tap that ends a long press.
  el.addEventListener("click", (e) => {
    if (pressed) {
      pressed = false;
      e.stopImmediatePropagation();
    }
  }, true);
}

// A new version was deployed while this app stayed open: reload when nothing would be interrupted.
const BUILD = document.querySelector('meta[name="app-version"]')?.content;
let updateReady = false;
function reloadIfIdle() {
  if (!updateReady) return;
  const busy = (call && call.state !== "idle") || state.modal || $("#msg-input").value.trim() || document.activeElement?.tagName === "INPUT";
  if (busy) return;
  try {
    if (sessionStorage.getItem("koja.reloadedFor") === updateReady) return; // never loop
    sessionStorage.setItem("koja.reloadedFor", updateReady);
  } catch {}
  location.replace(state.roomId ? `/?open=${state.roomId}` : location.href);
}
socket.on("server:version", (v) => {
  if (!BUILD || !v || v === BUILD) return;
  updateReady = v;
  reloadIfIdle();
});
setInterval(reloadIfIdle, 10_000);
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && reloadIfIdle());
socket.on("room:hidden", ({ roomId }) => {
  state.rooms.delete(roomId);
  if (state.roomId === roomId) leaveRoomScreen();
  else renderRooms();
});

function systemMessage(text) {
  const li = document.createElement("li");
  li.className = "msg system";
  li.textContent = text;
  appendMessage(li);
}

function appendMessage(el) {
  const list = $("#messages");
  const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 120;
  list.append(el);
  if (nearBottom || el.classList.contains("mine")) list.scrollTop = list.scrollHeight;
}

// ---- Grouping: a date line when the day changes; messages sent in a row share one time and one avatar ----
const dayKey = (ts) => new Date(ts).toDateString();
function dayLabel(ts) {
  const d = new Date(ts);
  const today = new Date();
  const yest = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return T.today;
  if (d.toDateString() === yest.toDateString()) return T.yesterday;
  return d.toLocaleDateString(locale(), {
    ...(d.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}),
    month: "long",
    day: "numeric",
    weekday: "short",
  });
}
function lastEntryEl() {
  const items = $("#messages").children;
  for (let i = items.length - 1; i >= 0; i--) {
    const el = items[i];
    if (el.dataset.from) return el;
    if (el.classList.contains("date-sep")) return null; // a new day starts a new group
  }
  return null;
}
/** Before a message is added: a date line if needed; whether it continues the previous person's run. */
function groupBefore(entry) {
  const list = $("#messages");
  const key = dayKey(entry.ts);
  const lastSep = [...list.querySelectorAll(".date-sep")].pop();
  if (!lastSep || lastSep.dataset.day !== key) {
    const sep = document.createElement("li");
    sep.className = "msg date-sep";
    sep.dataset.day = key;
    const span = document.createElement("span");
    span.textContent = dayLabel(entry.ts);
    sep.append(span);
    list.append(sep);
  }
  const prev = lastEntryEl();
  const cont = Boolean(prev && prev.dataset.from === entry.from && entry.ts - Number(prev.dataset.ts) < 5 * 60_000);
  // Same person within the same minute: only the last one shows the time.
  if (cont && timeStr(Number(prev.dataset.ts)) === timeStr(entry.ts)) prev.classList.add("no-time");
  return cont;
}

function ttsButton(getText, lang) {
  const b = document.createElement("button");
  b.className = "tts";
  b.type = "button";
  b.title = T.listen;
  b.textContent = "🔊";
  b.onclick = () => speak(getText(), SPEECH_LANG[lang], { rate: 0.95 });
  return b;
}

/**
 * Render a chat message or a call caption.
 * Their messages show the translation big and the original small (with 🔊 to hear the real pronunciation).
 * My messages show what I wrote big and the translation my partner sees small (with 🔊 to learn how to say it).
 */
function renderEntry(entry, kind) {
  const mine = entry.from === state.me.id;
  const cont = groupBefore(entry);
  const li = document.createElement("li");
  li.className = `msg ${mine ? "mine" : "theirs"}${cont ? " cont" : ""}`;
  li.dataset.from = entry.from;
  li.dataset.ts = String(entry.ts);
  if (!mine) {
    // Their first message in a run gets their avatar; the rest line up beside it.
    const p = currentRoom()?.partner;
    const av = cont || !p ? document.createElement("div") : avatar(p, "avatar msg-av");
    if (cont || !p) av.className = "msg-av spacer";
    li.append(av);
  }
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  const main = document.createElement("div");
  main.className = "main";
  const sub = document.createElement("div");
  sub.className = "sub";
  const label = document.createElement("span");
  label.className = "label";
  const subText = document.createElement("span");
  subText.className = "sub-text";
  const pending = document.createElement("span");
  pending.innerHTML = '<span class="spinner"></span>';
  pending.append(T.translating);
  subText.append(pending);
  sub.append(label, subText);

  main.textContent = entry.text;
  if (!mine) main.classList.add("pending");
  // A flag says which language the small line is in (the old words are kept as a tooltip).
  const other = entry.lang === "ko" ? "ja" : "ko";
  label.textContent = mine ? FLAG[other] : FLAG[entry.lang];
  label.title = mine ? T.theySee : T.original;

  bubble.append(main, sub);
  const meta = document.createElement("div");
  meta.className = "meta";
  if (kind === "caption") {
    const k = document.createElement("span");
    k.className = "kind";
    k.textContent = `🎙️ ${T.callTranscript}`;
    meta.append(k);
  }
  meta.append(timeStr(entry.ts));
  const body = document.createElement("div");
  body.className = "msg-body";
  body.append(bubble, meta);
  li.append(body);
  appendMessage(li);

  const record = { entry, mine, kind, main, sub, subText, label, translation: null };
  messageEls.set(entry.id, record);
  onLongPress(bubble, () => openMessageMenu(record));
  return record;
}

// Long press (right click on a computer) on a message: copy, listen, translate again.
function openMessageMenu(r) {
  const buttons = [{ label: `📋 ${T.copyText}`, onClick: () => copyText(r.main.textContent).then(() => toast(T.copiedText, 1500)) }];
  const otherText = r.subText.textContent;
  const otherLangCode = r.otherLang;
  if (r.translation !== null && otherText && otherLangCode) {
    const flag = FLAG[otherLangCode];
    buttons.push({ label: `📋 ${T.copyOther(flag)}`, onClick: () => copyText(otherText).then(() => toast(T.copiedText, 1500)) });
    buttons.push({ label: T.listenOther(flag), onClick: () => speak(otherText, SPEECH_LANG[otherLangCode], { rate: 0.95 }) });
  }
  if (!r.main.classList.contains("pending")) buttons.push({ label: `🔄 ${T.retranslate}`, onClick: () => retranslate(r) });
  buttons.push({ label: T.close, cls: "ghost" });
  const preview = r.main.textContent.length > 60 ? `${r.main.textContent.slice(0, 60)}…` : r.main.textContent;
  openModal("message-menu", preview, buttons, null, { column: true });
}
function retranslate(r) {
  const pending = document.createElement("span");
  pending.innerHTML = '<span class="spinner"></span>';
  pending.append(T.retranslating);
  const before = [...r.subText.childNodes];
  r.subText.replaceChildren(pending);
  socket.emit("chat:retranslate", { roomId: state.roomId, id: r.entry.id }, (res) => {
    if (res?.ok) return;
    if (r.subText.contains(pending)) r.subText.replaceChildren(...before);
    const why = { daily_limit: T.dailyLimit, no_credit: T.noCredit, rate_limited: "⏳" }[res?.error] ?? T.translateFailed;
    toast(`⚠️ ${why}`);
  });
}

function applyTranslation({ id, text, ok, lang, error }) {
  const r = messageEls.get(id);
  if (!r) return null;
  r.sub.querySelector(".tts")?.remove(); // translated again: one listen button only
  r.translation = ok ? text : null;
  r.main.classList.remove("pending");
  const original = r.entry.text;
  if (!ok) {
    const why = { daily_limit: T.dailyLimit, no_credit: T.noCredit }[error] ?? T.translateFailed;
    r.subText.replaceChildren(`⚠️ ${why}`);
    return r;
  }
  // The direction follows the language actually used (r.entry.lang = language of the original,
  // lang = language of the translation), so someone may write in either language.
  if (r.mine) {
    // Big: what I wrote. Small: what my partner reads, or (if I wrote in their language) its meaning in mine.
    r.label.textContent = FLAG[lang];
    r.label.title = lang === state.me.lang ? T.meaning : T.theySee;
    r.otherLang = lang;
    r.subText.replaceChildren(text);
    r.sub.append(ttsButton(() => text, lang));
  } else if (r.entry.lang === state.me.lang) {
    // They wrote in my language: keep their own words big, the translation into their language small.
    r.label.textContent = FLAG[lang];
    r.label.title = T.translationLabel;
    r.otherLang = lang;
    r.subText.replaceChildren(text);
    r.sub.append(ttsButton(() => text, lang));
  } else {
    // Big: the translation into my language. Small: the original, with its pronunciation.
    r.main.textContent = text;
    r.label.textContent = FLAG[r.entry.lang];
    r.otherLang = r.entry.lang;
    r.subText.replaceChildren(original);
    r.sub.append(ttsButton(() => original, r.entry.lang));
  }
  return r;
}

socket.on("chat:message", (msg) => {
  if (msg.roomId !== state.roomId) return;
  renderEntry(msg, "chat");
  if (msg.from !== state.me.id) $("#typing").hidden = true;
});
socket.on("chat:translation", (t) => t.roomId === state.roomId && applyTranslation(t));

let typingSent = false;
let typingTimer;
const sendTyping = (typing) => state.roomId && socket.emit("chat:typing", { roomId: state.roomId, typing });
// Tapping ↑ must not take the focus from the text box (on iPhone that closes the keyboard).
$("#send-btn").addEventListener("pointerdown", (e) => e.preventDefault());
function updateSendBtn() {
  const input = $("#msg-input");
  $("#send-btn").disabled = input.disabled || !input.value.trim();
}
$("#msg-input").addEventListener("input", (e) => {
  const el = e.target;
  updateSendBtn();
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  if (!typingSent) {
    sendTyping(true);
    typingSent = true;
  }
  clearTimeout(typingTimer);
  typingTimer = setTimeout(() => {
    sendTyping(false);
    typingSent = false;
  }, 1800);
});
$("#msg-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $("#composer").requestSubmit();
  }
});
$("#composer").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("#msg-input");
  const text = input.value.trim();
  if (!text || !state.roomId) return;
  socket.emit("chat:send", { roomId: state.roomId, text }, (res) => {
    if (res?.error === "rate_limited") toast("⏳");
    else if (res?.error === "alone") toast(T.alone);
  });
  input.value = "";
  input.style.height = "auto";
  updateSendBtn();
  input.focus(); // keep the keyboard up after tapping ↑
  clearTimeout(typingTimer);
  sendTyping(false);
  typingSent = false;
});
socket.on("chat:typing", ({ roomId, typing }) => {
  if (roomId === state.roomId) $("#typing").hidden = !typing;
});

// ---------------------------------------------------------------------------
// Room: voice call + live translated captions
//   - My real voice goes to my partner over WebRTC (no synthetic voice).
//   - My speech becomes text (server STT, or the browser's), the server translates it,
//     and my partner sees it on screen in their language.
// ---------------------------------------------------------------------------
const remoteAudio = $("#remote-audio");
let callTimer = null;
// Lines in the call's caption feed, by caption id.
const capLines = new Map();

function setupCall() {
  call = new Call(socket, getIceServers);

  call.addEventListener("incoming", ({ detail }) => {
    const ring = () => {
      const room = state.rooms.get(detail.roomId);
      const name = room?.partner?.name ?? "";
      openModal("incoming-call", `📞 ${T.incomingCall(name)}`, [
        { label: T.decline, onClick: () => call.decline() },
        {
          label: T.accept,
          cls: "primary",
          onClick: () => {
            getServerStt()?.prime();
            call.accept().catch(() => toast(T.mediaError));
          },
        },
      ]);
    };
    if (state.roomId !== detail.roomId) openRoom(detail.roomId); // the call is for a room that is not on screen
    ring();
  });

  call.addEventListener("local-stream", () => openStage());
  call.addEventListener("remote-stream", ({ detail }) => {
    remoteAudio.srcObject = detail.stream;
    remoteAudio.play().catch(() => {});
  });
  call.addEventListener("state", ({ detail }) => {
    $("#call-status").textContent = T.calling;
    if (detail.state === "active") startRecognition();
  });
  call.addEventListener("ringing", ({ detail }) => {
    if (call.state === "outgoing") $("#call-status").textContent = detail.notified ? T.notifiedPartner : T.calling;
  });
  call.addEventListener("connection", ({ detail }) => {
    if (detail.state === "connected") {
      if (!callTimer) startTimer();
      $("#stage").classList.remove("reconnecting");
    } else if (detail.state === "reconnecting" || detail.state === "disconnected") {
      $("#stage").classList.add("reconnecting");
    }
  });
  call.addEventListener("ended", ({ detail }) => {
    closeModal("incoming-call");
    closeStage();
    if (detail.reason === "declined" || detail.reason === "no_answer") toast(T.callDeclined);
    else if (detail.reason === "media_error") toast(T.mediaError);
    if (detail.was === "active") systemMessage(`📞 ${T.callEnded}`);
  });
}

// ---- Caption feed: everything said on this call, newest (and biggest) at the bottom ----
function resetCapFeed() {
  capLines.clear();
  const hint = document.createElement("div");
  hint.id = "cap-partner";
  hint.className = "cap-hint";
  hint.textContent = T.captionHint;
  $("#cap-feed").replaceChildren(hint);
}
function addCapLine(cap, mine) {
  $("#cap-partner")?.remove();
  const feed = $("#cap-feed");
  const line = document.createElement("div");
  line.className = `cap-line ${mine ? "mine" : "theirs"} pending`;
  const main = document.createElement("div");
  main.className = "cap-main";
  main.textContent = cap.text;
  const sub = document.createElement("div");
  sub.className = "cap-sub";
  line.append(main, sub);
  feed.querySelectorAll(".cap-line.latest").forEach((el) => el.classList.remove("latest"));
  line.classList.add("latest");
  feed.append(line);
  capLines.set(cap.id, { line, main, sub, cap, mine });
  while (feed.children.length > 40) {
    const first = feed.firstElementChild;
    first.remove();
  }
  feed.scrollTop = feed.scrollHeight;
}
function translateCapLine(t) {
  const c = capLines.get(t.id);
  if (!c) return;
  c.line.classList.remove("pending");
  if (!t.ok) return;
  // Mine: what I said, then what they read. Theirs: the version in my language big, the other one small.
  if (c.mine || c.cap.lang === state.me.lang) c.sub.textContent = t.text;
  else {
    c.main.textContent = t.text;
    c.sub.textContent = c.cap.text;
  }
  const feed = $("#cap-feed");
  feed.scrollTop = feed.scrollHeight;
}

// ---- Full-screen call, folded down to a bar to look at the chat ----
function setCallFolded(on) {
  document.body.classList.toggle("call-folded", on);
  $("#call-return").hidden = !on;
  if (on) {
    const list = $("#messages");
    requestAnimationFrame(() => (list.scrollTop = list.scrollHeight));
  }
}
$("#fold-btn").addEventListener("click", () => setCallFolded(true));
$("#call-return").addEventListener("click", () => setCallFolded(false));

function openStage() {
  $("#stage").hidden = false;
  $("#call-btn").hidden = true;
  const av = $("#remote-avatar");
  const p = currentRoom()?.partner;
  if (p) {
    av.className = `avatar-big ${p.lang}`;
    av.textContent = [...p.name][0]?.toUpperCase() ?? "?";
    $("#call-name").textContent = p.name;
  }
  resetCapFeed();
  setCallFolded(false);
  document.body.classList.add("in-call");
  $("#call-return-text").textContent = `${T.callOngoing} · ${T.backToCall}`;
  ["#cap-partner-interim", "#cap-me", "#cap-me-translated"].forEach((sel) => ($(sel).textContent = ""));
  state.mic = true;
  $("#mic-btn").classList.add("on");
  keepAwake(true);
}

// Keep the screen on during a call: on phones a locked screen can pause the mic and the page.
let wakeLock = null;
async function keepAwake(on) {
  if (!on) {
    wakeLock?.release().catch(() => {});
    wakeLock = null;
    return;
  }
  try {
    wakeLock = (await navigator.wakeLock?.request("screen")) ?? null;
  } catch {
    wakeLock = null;
  }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && !$("#stage").hidden) keepAwake(true);
});

function closeStage() {
  serverSttFailed = false;
  $("#stage").hidden = true;
  $("#stage").classList.remove("reconnecting", "speaking");
  document.body.classList.remove("in-call");
  setCallFolded(false);
  $("#call-btn").hidden = false;
  keepAwake(false);
  stopRecognition();
  window.speechSynthesis?.cancel();
  clearInterval(callTimer);
  callTimer = null;
  $("#call-status").textContent = "";
  remoteAudio.srcObject = null;
}

function startTimer() {
  const started = Date.now();
  clearInterval(callTimer);
  const tick = () => {
    const s = Math.floor((Date.now() - started) / 1000);
    const mm = String(Math.floor(s / 60)).padStart(2, "0");
    const ss = String(s % 60).padStart(2, "0");
    const live = $("#stage").classList.contains("reconnecting")
      ? ` · 📶 ${T.reconnecting}`
      : !state.mic
        ? ` · 🔇 ${T.mutedHint}`
        : recognizer?.running || serverStt?.running
          ? ` · 🎙️ ${T.listening}`
          : "";
    $("#call-status").textContent = `${mm}:${ss}${live}`;
    $("#call-return-text").textContent = `${T.callOngoing} ${mm}:${ss} · ${T.backToCall}`;
  };
  tick();
  callTimer = setInterval(tick, 1000);
}

// What I am saying right now (it moves into the feed once the sentence is done).
function showMyCaption(text) {
  $("#cap-me").textContent = text;
  $("#cap-me-translated").textContent = "";
  $("#stage").classList.toggle("me-speaking", Boolean(text));
}

// Captions: prefer server-side recognition (works on phones, uses the echo-cancelled call audio);
// fall back to the browser's own speech recognition when the server has none or it fails.
let serverStt = null;
let serverSttFailed = false;

function getServerStt() {
  if (!state.stt) return null;
  serverStt ??= new ServerSTT(socket, {
    shouldPause: () => isSpeaking() || !state.mic,
    lang: speakLang,
    onInterim: (text) => showMyCaption(text),
    onError: (code) => {
      serverSttFailed = true;
      if (code === "no_credit") toast(`⚠️ ${T.sttNoCredit}`, 6000);
      else if (code === "daily_limit") toast(`⚠️ ${T.sttDailyLimit}`, 6000);
      if (!$("#stage").hidden && state.mic) startBrowserRecognition();
    },
  });
  return serverStt;
}

async function startRecognition() {
  if (!state.mic || !call?.roomId) return;
  const stt = !serverSttFailed && call.localStream ? getServerStt() : null;
  if (stt) {
    if (stt.running) return;
    if (await stt.start(call.localStream, call.roomId)) {
      if (!state.mic || $("#stage").hidden) stt.stop();
      else showHeadphoneTip();
      return;
    }
    serverSttFailed = true;
  }
  startBrowserRecognition();
}

function showHeadphoneTip() {
  if (!load("tipShown", false)) {
    toast(`🎧 ${T.headphoneTip}`, 6000);
    save("tipShown", true);
  }
}

function startBrowserRecognition() {
  if (!speechSupported) return toast(T.speechUnsupported, 6000);
  if (!state.mic) return;
  if (!recognizer) {
    let lastInterim = 0;
    recognizer = new Recognizer(SPEECH_LANG[speakLang()], {
      // Ignore the mic while a 🔊 pronunciation sample is playing, or while muted.
      shouldIgnore: () => isSpeaking() || !state.mic,
      onInterim: (text) => {
        showMyCaption(text);
        const now = Date.now();
        if (now - lastInterim > 350) {
          lastInterim = now;
          socket.emit("speech:interim", { roomId: call?.roomId, text });
        }
      },
      onFinal: (text) => {
        showMyCaption(text);
        socket.emit("speech:final", { roomId: call?.roomId, text });
      },
      onState: (st) => {
        if (st === "denied") toast(T.speechDenied);
      },
    });
  }
  recognizer.lang = SPEECH_LANG[speakLang()];
  recognizer.start();
  showHeadphoneTip();
}
function stopRecognition() {
  recognizer?.stop();
  serverStt?.stop();
}

/** After a reconnect the server has forgotten our speech stream: open a new one. */
function restartServerStt() {
  if (!serverStt?.running) return;
  serverStt.stop();
  startRecognition();
}

// Partner is speaking: show their words live (original language) until the translation arrives.
socket.on("speech:interim", ({ roomId, text }) => {
  if (roomId !== state.roomId) return;
  $("#cap-partner-interim").textContent = text ? `${text}…` : "";
  $("#stage").classList.toggle("speaking", Boolean(text));
});

socket.on("caption", (cap) => {
  if (cap.roomId !== state.roomId) return;
  renderEntry(cap, "caption");
  addCapLine(cap, cap.from === state.me.id);
  if (cap.from === state.me.id) {
    showMyCaption("");
  } else {
    $("#cap-partner-interim").textContent = "";
    $("#stage").classList.remove("speaking");
  }
});

socket.on("caption:translation", (t) => {
  if (t.roomId !== state.roomId) return;
  applyTranslation(t);
  if (!t.again) translateCapLine(t);
});

$("#call-btn").addEventListener("click", () => {
  if (!state.roomId) return;
  getServerStt()?.prime(); // iOS only allows audio processing to start from a tap
  call?.start(state.roomId).catch(() => toast(T.mediaError));
});
$("#hangup-btn").addEventListener("click", () => call?.hangup());

// The language I am speaking on this call. Speech recognition listens for one language at a time: listening
// for "any language" heard Korean and Japanese as Persian or Indonesian.
function renderSpeakBtn() {
  const lang = speakLang();
  $("#speak-flag").textContent = FLAG[lang];
  $("#speak-label").textContent = T.langNames[lang];
  $("#speak-btn").title = T.speakLang;
  $("#speak-btn").classList.toggle("other", lang !== state.me?.lang);
}
$("#speak-btn").addEventListener("click", () => {
  const lang = speakLang() === "ko" ? "ja" : "ko";
  state.speakLang = lang;
  save("speakLang", lang);
  renderSpeakBtn();
  toast(T.speakSwitched(T.langNames[lang]), 2000);
  if (serverStt?.running) serverStt.setLang(lang);
  else if (recognizer) {
    recognizer.stop();
    recognizer.lang = SPEECH_LANG[lang];
    if (state.mic && !$("#stage").hidden) recognizer.start();
  }
});

$("#mic-btn").addEventListener("click", () => {
  state.mic = !state.mic;
  call?.setMicEnabled(state.mic);
  $("#mic-btn").classList.toggle("on", state.mic);
  if (state.mic) startRecognition();
  else {
    stopRecognition();
    showMyCaption("");
  }
});

// iPhone keyboard: keep the room fitted to the visible area above the keyboard, and show the latest message
// when the keyboard opens. (Safari slides the page up under the keyboard instead of shrinking it.)
(() => {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement;
  const typing = () => /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? "");
  let full = vv.height; // visible height without the keyboard
  let wasOpen = false;
  const fit = () => {
    if (!typing()) full = vv.height;
    root.style.setProperty("--vv-h", `${Math.round(vv.height)}px`);
    root.style.setProperty("--vv-top", `${Math.round(vv.offsetTop)}px`);
    const open = typing() && vv.height < full * 0.8;
    document.body.classList.toggle("kb-open", open);
    if (open && !wasOpen && state.roomId) {
      const list = $("#messages");
      requestAnimationFrame(() => (list.scrollTop = list.scrollHeight));
    }
    wasOpen = open;
  };
  vv.addEventListener("resize", fit);
  vv.addEventListener("scroll", fit);
  window.addEventListener("orientationchange", () => setTimeout(() => ((full = vv.height), fit()), 300));
  document.addEventListener("focusout", () => setTimeout(fit, 50));
  fit();
})();

// Hooks for automated tests and debugging.
window.__koja = {
  sendSpeech: (text) => socket.emit("speech:final", { roomId: state.roomId, text }),
  dropConnection: () => socket.io.engine.close(), // simulates a network blip; socket.io reconnects by itself
  setVisible: (visible) => socket.emit("presence", { visible }),
  state,
};
