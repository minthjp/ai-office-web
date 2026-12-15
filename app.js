"use strict";

const CFG = window.AI_OFFICE_CONFIG || {};
const BASE = (CFG.RELAY_BASE_URL || "").replace(/\/$/, "");
const $ = (id) => document.getElementById(id);

const SPEAKERS = {
  me: { name: "밍님", avatar: "🙋", cls: "me" },
  pickle: { name: "피클 AI", avatar: "🥒", cls: "pickle" },
  muse: { name: "메타 뮤즈", avatar: "✨", cls: "muse" },
};

// Office 채팅방 참여자
const OFFICE_AIS = {
  pickle: { name: "PICLE", avatar: "🥒", cls: "pickle" },
  claude: { name: "Claude", avatar: "🦊", cls: "claude" },
  muse: { name: "Muse", avatar: "✨", cls: "muse" },
  chatgpt: { name: "ChatGPT", avatar: "🌀", cls: "chatgpt" },
  gemini: { name: "Gemini", avatar: "💎", cls: "gemini" },
};

function esc(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// --- 세션 (sessionStorage에만 저장) --------------------------------------
const session = {
  get token() { return sessionStorage.getItem("aiOfficeSession"); },
  set token(v) {
    if (v) sessionStorage.setItem("aiOfficeSession", v);
    else sessionStorage.removeItem("aiOfficeSession");
  },
};

async function api(path, options = {}) {
  const res = await fetch(BASE + path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(session.token ? { Authorization: `Bearer ${session.token}` } : {}),
      ...(options.headers || {}),
    },
  });
  if (res.status === 401) {
    logout();
    throw new Error("unauthorized");
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function showApp() {
  $("loginView").classList.add("hidden");
  $("appView").classList.remove("hidden");
  $("logoutBtn").classList.remove("hidden");
  startPolling();
}

function logout() {
  session.token = null;
  stopPolling();
  $("appView").classList.add("hidden");
  $("logoutBtn").classList.add("hidden");
  $("loginView").classList.remove("hidden");
  initGoogleButton();
}
$("logoutBtn").addEventListener("click", logout);

// --- Google 로그인 ---------------------------------------------------------
async function onGoogleCredential(response) {
  try {
    const data = await fetch(BASE + "/api/auth/google", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id_token: response.credential }),
    }).then(async (r) => {
      if (!r.ok) { const t = await r.text(); throw new Error(`HTTP ${r.status} ${t}`); }
      return r.json();
    });
    session.token = data.session_token;
    $("loginError").textContent = "";
    showApp();
  } catch (e) {
    $("loginError").textContent = "로그인에 실패했어요. (" + (e.message||e) + ")";
  }
}

function initGoogleButton() {
  if (!CFG.GOOGLE_CLIENT_ID || CFG.GOOGLE_CLIENT_ID === "YOUR_GOOGLE_CLIENT_ID") {
    $("loginError").textContent = "config.js에 GOOGLE_CLIENT_ID를 넣어 주세요.";
    return;
  }
  if (!window.google?.accounts?.id) {
    setTimeout(initGoogleButton, 300); // GIS 스크립트 로딩 대기
    return;
  }
  google.accounts.id.initialize({
    client_id: CFG.GOOGLE_CLIENT_ID,
    callback: onGoogleCredential,
  });
  google.accounts.id.renderButton($("googleBtn"), {
    theme: "outline", size: "large", text: "signin_with",
  });
}

// --- 탭 --------------------------------------------------------------------
let currentTab = "desk";
function switchTab(tab) {
  currentTab = tab;
  $("tabDesk").classList.toggle("active", tab === "desk");
  $("tabRoom").classList.toggle("active", tab === "room");
  $("tabOffice").classList.toggle("active", tab === "office");
  $("deskView").classList.toggle("hidden", tab !== "desk");
  $("roomView").classList.toggle("hidden", tab !== "room");
  $("officeView").classList.toggle("hidden", tab !== "office");
  if (tab === "room") syncFeed();
  else if (tab === "office") syncOffice();
  else pollReplies();
}
$("tabDesk").addEventListener("click", () => switchTab("desk"));
$("tabRoom").addEventListener("click", () => switchTab("room"));
$("tabOffice").addEventListener("click", () => switchTab("office"));

// --- 탭 1: 비서실 지시 ------------------------------------------------------
const deskSent = new Map(); // id -> {message, target, reply}

function renderDesk() {
  const list = $("deskList");
  list.innerHTML = [...deskSent.values()].reverse().map((it) => `
    <div class="desk-item">
      <div class="q">${esc(it.message)}</div>
      <div class="meta">${it.target === "pickle" ? "🥒 피클 AI" : "✨ 메타 뮤즈"}에게 · ${it.reply ? "답변 도착" : "답변 대기 중"}</div>
      ${it.reply ? `<div class="a">${esc(it.reply)}</div>` : ""}
    </div>`).join("");
}

$("deskSend").addEventListener("click", async () => {
  const message = $("deskMessage").value.trim();
  if (!message) return;
  const target = $("deskTarget").value;
  try {
    const item = await api("/api/muse-chat/send", {
      method: "POST",
      body: JSON.stringify({ message, target, meeting_turns: 1 }),
    });
    deskSent.set(item.id, { message, target, reply: null });
    $("deskMessage").value = "";
    $("deskStatus").textContent = "보냈어요. 답변이 오면 여기에 표시돼요.";
    renderDesk();
  } catch (e) {
    $("deskStatus").textContent = "전송에 실패했어요. 잠시 뒤 다시 시도해 주세요.";
  }
});

async function pollReplies() {
  if (!session.token) return;
  try {
    const { items } = await api("/api/muse-chat/replies");
    if (!items.length) return;
    for (const it of items) {
      const known = deskSent.get(it.id);
      if (known) known.reply = it.reply;
      else deskSent.set(it.id, {
        message: it.message,
        target: it.source === "pickle" ? "pickle" : "agent-room",
        reply: it.reply,
      });
    }
    renderDesk();
    // 화면에 띄웠으니 즉시 ack
    await api("/api/muse-chat/ack", {
      method: "POST",
      body: JSON.stringify({ ids: items.map((it) => it.id) }),
    });
  } catch (e) { /* 다음 폴링에서 재시도 */ }
}

// --- 탭 2: 에이전트 채팅방 --------------------------------------------------
let feedItems = [];
let lastFeedCount = 0;

function hiddenBefore() {
  return sessionStorage.getItem("aiOfficeHiddenBefore") || "";
}

function bubble(speakerKey, text, badge) {
  const s = SPEAKERS[speakerKey];
  return `<div class="msg ${s.cls}">
    <div class="avatar">${s.avatar}</div>
    <div class="bubble-wrap">
      <div class="name">${s.name}</div>
      ${badge ? `<div><span class="badge">${esc(badge)}</span></div>` : ""}
      <div class="bubble">${esc(text)}</div>
    </div>
  </div>`;
}

function renderFeed() {
  const cutoff = hiddenBefore();
  $("undoBtn").classList.toggle("hidden", !cutoff);
  const visible = feedItems.filter((it) => !cutoff || it.created_at > cutoff);
  const html = [];
  let waiting = null;

  for (const it of visible) {
    const isMeeting = Boolean(it.meeting_id);
    const badge = isMeeting ? `회의 ${it.turn_index}/${it.max_turns}` : "";
    if (isMeeting && it.turn_index >= 2) {
      // 중계문은 가운데 한 줄 배지로 접음
      const to = it.source === "pickle" ? "피클 AI" : "메타 뮤즈";
      html.push(`<div class="relay-badge">🤝 회의 ${it.turn_index}/${it.max_turns} · ${to}에게 전달 중</div>`);
    } else {
      // 1회 질문 또는 회의 1턴: 주제 원문만 (머리말 제거)
      const text = isMeeting
        ? (it.topic || it.message.replace(/^\[자동 회의 \d+\/\d+\] 주제:\s*/, ""))
        : it.message;
      html.push(bubble("me", text, badge));
    }
    if (it.reply) {
      const speaker = it.source === "pickle" ? "pickle" : "muse";
      html.push(bubble(speaker, it.reply, badge));
    } else if (it.status === "pending") {
      waiting = it;
    }
  }

  const feed = $("chatFeed");
  feed.innerHTML = html.join("") || `<p class="status center">아직 대화가 없어요. 아래에서 질문하거나 회의를 시작해 보세요.</p>`;
  if (visible.length !== lastFeedCount) {
    feed.scrollTop = feed.scrollHeight;
    lastFeedCount = visible.length;
  }
  $("roomStatus").textContent = waiting
    ? `다음 답변을 기다려요 · ${waiting.source === "pickle" ? "🥒 피클 AI" : "✨ 메타 뮤즈"} 차례`
    : "";
}

async function syncFeed() {
  if (!session.token) return;
  try {
    const { items } = await api("/api/agent-chat/feed");
    feedItems = items;
    renderFeed();
  } catch (e) { /* 다음 동기화에서 재시도 */ }
}

$("tidyBtn").addEventListener("click", () => {
  // 화면에서만 정리 (서버 데이터는 그대로)
  sessionStorage.setItem("aiOfficeHiddenBefore", new Date().toISOString());
  lastFeedCount = 0;
  renderFeed();
});
$("undoBtn").addEventListener("click", () => {
  sessionStorage.removeItem("aiOfficeHiddenBefore");
  lastFeedCount = 0;
  renderFeed();
});

// 모드 토글 + 턴 알약
let mode = sessionStorage.getItem("aiOfficeChatMode") || "single";
let meetingTurns = Number(sessionStorage.getItem("aiOfficeMeetingTurns") || 4);

function renderMode() {
  $("modeSingle").classList.toggle("active", mode === "single");
  $("modeMeeting").classList.toggle("active", mode === "meeting");
  $("turnPills").classList.toggle("hidden", mode !== "meeting");
  $("roomTarget").classList.toggle("hidden", mode === "meeting");
  document.querySelectorAll(".pill").forEach((p) =>
    p.classList.toggle("active", Number(p.dataset.turns) === meetingTurns));
  if (mode === "meeting") {
    $("modeGuide").textContent =
      `🤝 자동 회의 ${meetingTurns}턴: 메타 뮤즈와 피클 AI가 번갈아 의견을 나눠요.`;
    $("roomMessage").placeholder = `회의 주제를 입력하세요 (${meetingTurns}턴)`;
  } else {
    $("modeGuide").textContent = "💬 1회 질문: 고른 대상에게 한 번만 물어봐요.";
    $("roomMessage").placeholder = "질문을 입력하세요";
  }
  sessionStorage.setItem("aiOfficeChatMode", mode);
  sessionStorage.setItem("aiOfficeMeetingTurns", String(meetingTurns));
}
$("modeSingle").addEventListener("click", () => { mode = "single"; renderMode(); });
$("modeMeeting").addEventListener("click", () => { mode = "meeting"; renderMode(); });
document.querySelectorAll(".pill").forEach((p) =>
  p.addEventListener("click", () => { meetingTurns = Number(p.dataset.turns); renderMode(); }));

$("roomSend").addEventListener("click", async () => {
  const message = $("roomMessage").value.trim();
  if (!message) return;
  const body = mode === "meeting"
    ? { message, topic: message, meeting_turns: meetingTurns }
    : { message, target: $("roomTarget").value, meeting_turns: 1 };
  try {
    await api("/api/muse-chat/send", { method: "POST", body: JSON.stringify(body) });
    $("roomMessage").value = "";
    await syncFeed();
  } catch (e) {
    $("roomStatus").textContent = "전송에 실패했어요. 잠시 뒤 다시 시도해 주세요.";
  }
});
$("roomMessage").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("roomSend").click();
  }
});

// --- 탭 3: Office 채팅방 -----------------------------------------------------
let officeItems = [];
let officeParticipants = [];
let officeRules = null;
let officeRoles = [];
let lastOfficeCount = 0;

function renderOfficeRoles() {
  $("officeRoles").innerHTML = officeRoles.map((r) => {
    const s = OFFICE_AIS[r.ai] || { avatar: "🤖", cls: "muse" };
    return `<div class="role-card ${s.cls}">
      <div class="role-head">${s.avatar} ${esc(r.name)} <span class="role-title">${esc(r.title)}</span></div>
      <div class="role-strengths">${r.strengths.map((x) => `<span class="strength">${esc(x)}</span>`).join("")}</div>
    </div>`;
  }).join("");
}

function renderOfficeRules() {
  const max = officeRules?.max_replies_per_ai ?? 3;
  const base = officeRules?.rule_text
    || `방 규칙: AI당 최대 ${max}회까지만 답해요`;
  $("officeRules").textContent = `${base} (입찰 답장은 제외)`;
}

function officeBubble(who, text) {
  if (who === "user") return bubble("me", text, "");
  const s = OFFICE_AIS[who] || { name: who, avatar: "🤖", cls: "muse" };
  return `<div class="msg ${s.cls}">
    <div class="avatar">${s.avatar}</div>
    <div class="bubble-wrap">
      <div class="name">${s.name}</div>
      <div class="bubble">${esc(text)}</div>
    </div>
  </div>`;
}

function renderOfficeChips() {
  const byAi = Object.fromEntries(officeParticipants.map((p) => [p.ai, p]));
  $("officeChips").innerHTML = Object.entries(OFFICE_AIS).map(([ai, s]) => {
    const p = byAi[ai];
    const online = p?.last_seen
      && Date.now() - new Date(p.last_seen).getTime() < 3 * 60_000;
    const pending = p?.pending_count ? ` · 대기 ${p.pending_count}` : "";
    return `<button class="chip ${s.cls}" data-ai="${ai}">
      <span class="dot ${online ? "on" : ""}"></span>${s.avatar} ${s.name}${pending}
    </button>`;
  }).join("") + `<button class="chip" data-ai="all">📣 @all 전원</button>`;
  document.querySelectorAll("#officeChips .chip").forEach((chip) =>
    chip.addEventListener("click", () => {
      const input = $("officeMessage");
      const mention = `@${chip.dataset.ai} `;
      input.value = input.value.includes(mention)
        ? input.value
        : mention + input.value;
      input.focus();
    }));
}

function renderOfficeFeed() {
  const ids = new Set(officeItems.map((it) => it.id));
  const html = officeItems.map((it) => {
    if (it.kind === "task") {
      // 하위 업무는 부모 보드 안에 표시되므로 따로 그리지 않는다
      if (it.parent_item_id && ids.has(it.parent_item_id)) return "";
      const to = OFFICE_AIS[it.to]?.name || it.to;
      const done = it.status === "done";
      const left = typeof it.replies_left === "number"
        ? ` · 남은 답변 ${it.replies_left}회`
        : "";
      let board = "";
      if (it.bidding) {
        const b = it.bidding;
        const rows = b.bids.map((bid) => {
          const who = OFFICE_AIS[bid.ai] || { name: bid.ai, avatar: "🤖" };
          const arrived = bid.status === "done";
          const conf = bid.confidence ? ` · 자신감 ${bid.confidence}/5` : "";
          const text = arrived
            ? esc(bid.reply || "").replaceAll("\n", "<br>")
            : "입찰 대기 중";
          return `<div class="assign-row bid-row">
            <span class="badge ${arrived ? "done" : "pending"}">${arrived ? "도착" : "대기"}</span>
            <span class="assign-who">${who.avatar} ${esc(who.name)}${conf}</span>
            <span class="assign-task">${text}</span>
          </div>`;
        }).join("");
        board += `<div class="assign-board bid-board">
          <div class="assign-head">🗳️ 역할 입찰
            <span class="badge ${b.status === "입찰 중" ? "pending" : "done"}">${esc(b.status)}</span>
            <span class="assign-progress">${b.arrived}/${b.total} 도착</span>
          </div>${rows}</div>`;
      }
      if (it.assignment) {
        const a = it.assignment;
        const rows = a.subtasks.map((s) => {
          const who = OFFICE_AIS[s.ai] || { name: s.ai, avatar: "🤖" };
          const sDone = s.status === "done";
          return `<div class="assign-row">
            <span class="badge ${sDone ? "done" : "pending"}">${sDone ? "완료" : "대기"}</span>
            <span class="assign-who">${who.avatar} ${esc(who.name)}</span>
            <span class="assign-task">${esc(s.task)}</span>
          </div>`;
        }).join("");
        board += `<div class="assign-board">
          <div class="assign-head">🧭 Muse 분배 현황
            <span class="badge ${a.status === "진행 중" ? "pending" : "done"}">${esc(a.status)}</span>
            <span class="assign-progress">${a.progress.done}/${a.progress.total} 완료</span>
          </div>${rows}</div>`;
      }
      return `<div class="task-line">
        <span class="badge ${done ? "done" : "pending"}">${done ? "완료" : "대기"}</span>
        📌 @${esc(it.to)} (${esc(to)}) 업무${left}
      </div>${board}`;
    }
    return officeBubble(it.from, it.message);
  });
  const feed = $("officeFeed");
  feed.innerHTML = html.join("")
    || `<p class="status center">아직 대화가 없어요. @이름을 붙여 업무를 나눠 보세요.</p>`;
  if (officeItems.length !== lastOfficeCount) {
    feed.scrollTop = feed.scrollHeight;
    lastOfficeCount = officeItems.length;
  }
}

async function syncOffice() {
  if (!session.token) return;
  try {
    const [feed, parts, rulesRes, rolesRes] = await Promise.all([
      api("/api/office/feed"),
      api("/api/office/participants"),
      api("/api/office/rules"),
      api("/api/office/roles"),
    ]);
    officeItems = feed.items;
    officeParticipants = parts.participants;
    officeRules = rulesRes.rules || feed.rules || parts.rules;
    officeRoles = rolesRes.roles || [];
    renderOfficeRules();
    renderOfficeRoles();
    renderOfficeChips();
    renderOfficeFeed();
  } catch (e) { /* 다음 동기화에서 재시도 */ }
}

$("officeSend").addEventListener("click", async () => {
  const message = $("officeMessage").value.trim();
  if (!message) return;
  try {
    const { tasks } = await api("/api/office/send", {
      method: "POST",
      body: JSON.stringify({ from: "user", message }),
    });
    $("officeMessage").value = "";
    $("officeStatus").textContent = tasks.length
      ? `${tasks.map((t) => "@" + t.to).join(", ")}에게 업무를 나눴어요.`
      : "메시지를 보냈어요. (@이름을 붙이면 업무가 배정돼요)";
    await syncOffice();
  } catch (e) {
    $("officeStatus").textContent = "전송에 실패했어요. 잠시 뒤 다시 시도해 주세요.";
  }
});
$("officeMessage").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("officeSend").click();
  }
});

// --- 폴링 --------------------------------------------------------------------
let timers = [];
function startPolling() {
  stopPolling();
  pollReplies();
  syncFeed();
  syncOffice();
  timers.push(setInterval(pollReplies, 25_000)); // 비서실 지시 25초
  timers.push(setInterval(syncFeed, 28_000));    // 채팅방 피드 28초
  timers.push(setInterval(syncOffice, 15_000));  // Office 피드 15초
}
function stopPolling() {
  timers.forEach(clearInterval);
  timers = [];
}

// --- 시작 ----------------------------------------------------------------------
renderMode();
if (session.token) showApp();
else initGoogleButton();
