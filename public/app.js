import { buildCalendar, parseCalendar } from "./calendar.js";

const databaseName = "genba-cho";
const databaseVersion = 1;
const maximumEvents = 500;
const maximumProjectBytes = 8_000_000;
const sessionKey = "genba-cho-session";
const seenKey = "genba-cho-last-seen";
const qaMode = new URLSearchParams(location.search).get("qa") === "1";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const allowedStatuses = new Set([
  "interest",
  "applied",
  "won",
  "paid",
  "ticketed",
  "attended",
  "cancelled",
]);
const statusOrder = ["interest", "applied", "won", "paid", "ticketed", "attended"];
const statusLabels = {
  interest: "気になる",
  applied: "申込済み",
  won: "当選",
  paid: "入金済み",
  ticketed: "発券済み",
  attended: "参加済み",
  cancelled: "見送り",
};
const exactEventKeys = [
  "createdAt",
  "deadlineAt",
  "doorAt",
  "endAt",
  "fees",
  "id",
  "merchCost",
  "note",
  "performer",
  "rating",
  "reflection",
  "seat",
  "sourceUrl",
  "startAt",
  "status",
  "ticketPrice",
  "ticketProvider",
  "title",
  "travelCost",
  "updatedAt",
  "venue",
];

let dbPromise;
let events = [];
let activeEventId = "";
let currentFilter = "upcoming";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const openDatabase = () => {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, databaseVersion);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("events")) {
        const store = database.createObjectStore("events", { keyPath: "id" });
        store.createIndex("startAt", "startAt");
        store.createIndex("updatedAt", "updatedAt");
      }
      if (!database.objectStoreNames.contains("config")) {
        database.createObjectStore("config", { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
};

const requestPromise = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const getAllEvents = async () => {
  const database = await openDatabase();
  return requestPromise(database.transaction("events").objectStore("events").getAll());
};

const putEvent = async (event) => {
  const database = await openDatabase();
  return requestPromise(
    database.transaction("events", "readwrite").objectStore("events").put(event),
  );
};

const deleteEvent = async (id) => {
  const database = await openDatabase();
  return requestPromise(
    database.transaction("events", "readwrite").objectStore("events").delete(id),
  );
};

const replaceEvents = async (nextEvents) => {
  const database = await openDatabase();
  await new Promise((resolve, reject) => {
    const transaction = database.transaction("events", "readwrite");
    const store = transaction.objectStore("events");
    store.clear();
    for (const event of nextEvents) store.put(event);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
};

const sessionId = (() => {
  const saved = localStorage.getItem(sessionKey);
  if (saved && uuidPattern.test(saved)) return saved;
  const generated = crypto.randomUUID();
  localStorage.setItem(sessionKey, generated);
  return generated;
})();

const track = (name) => {
  fetch("/api/events", {
    body: JSON.stringify({ name }),
    headers: {
      "content-type": "application/json",
      "x-genba-cho-qa": qaMode ? "1" : "0",
      "x-genba-cho-session": sessionId,
    },
    keepalive: true,
    method: "POST",
  }).catch(() => {});
};

const text = (value, maximum) =>
  String(value ?? "")
    .trim()
    .slice(0, maximum);
const money = (value) => {
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 && number <= 10_000_000 ? number : 0;
};
const dateValue = (value) => {
  const clean = String(value ?? "");
  return clean && Number.isFinite(new Date(clean).getTime()) ? clean.slice(0, 16) : "";
};
const safeUrl = (value) => {
  const clean = text(value, 500);
  if (!clean) return "";
  try {
    const url = new URL(clean);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href.slice(0, 500) : "";
  } catch {
    return "";
  }
};

const normalizeEvent = (input, { imported = false } = {}) => {
  const now = new Date().toISOString();
  return {
    createdAt: imported ? String(input.createdAt) : String(input.createdAt || now),
    deadlineAt: dateValue(input.deadlineAt),
    doorAt: dateValue(input.doorAt),
    endAt: dateValue(input.endAt),
    fees: money(input.fees),
    id: String(input.id || crypto.randomUUID()).toLowerCase(),
    merchCost: money(input.merchCost),
    note: text(input.note, 3000),
    performer: text(input.performer, 160),
    rating: Math.min(5, Math.max(0, Number.parseInt(input.rating, 10) || 0)),
    reflection: text(input.reflection, 8000),
    seat: text(input.seat, 120),
    sourceUrl: safeUrl(input.sourceUrl),
    startAt: dateValue(input.startAt),
    status: allowedStatuses.has(input.status) ? input.status : "interest",
    ticketPrice: money(input.ticketPrice),
    ticketProvider: text(input.ticketProvider, 120),
    title: text(input.title, 180),
    travelCost: money(input.travelCost),
    updatedAt: imported ? String(input.updatedAt) : now,
    venue: text(input.venue, 160),
  };
};

const validImportedEvent = (value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (Object.keys(value).sort().join("|") !== exactEventKeys.join("|")) return false;
  const normalized = normalizeEvent(value, { imported: true });
  return (
    uuidPattern.test(normalized.id) &&
    normalized.title.length > 0 &&
    normalized.startAt.length > 0 &&
    allowedStatuses.has(normalized.status) &&
    Number.isFinite(new Date(normalized.createdAt).getTime()) &&
    Number.isFinite(new Date(normalized.updatedAt).getTime()) &&
    JSON.stringify(normalized) === JSON.stringify(value)
  );
};

const formDataToEvent = (form) => {
  const values = Object.fromEntries(new FormData(form));
  const existing = events.find((event) => event.id === values.id);
  return normalizeEvent({ ...existing, ...values });
};

const formatDate = (value, withTime = true) => {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "日時未定";
  return new Intl.DateTimeFormat("ja-JP", {
    day: "numeric",
    hour: withTime ? "2-digit" : undefined,
    minute: withTime ? "2-digit" : undefined,
    month: "short",
    weekday: "short",
    year: "numeric",
  }).format(date);
};

const formatShortDate = (value) => {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return ["--", "--"];
  return [
    new Intl.DateTimeFormat("en", { month: "short" }).format(date).toUpperCase(),
    String(date.getDate()).padStart(2, "0"),
  ];
};

const eventCost = (event) => event.ticketPrice + event.fees + event.travelCost + event.merchCost;
const yen = (value) => new Intl.NumberFormat("ja-JP").format(value);
const element = (tag, className, content) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
};

const updateSummary = () => {
  const now = Date.now();
  const week = now + 7 * 86400000;
  const year = new Date().getFullYear();
  const upcoming = events.filter(
    (event) =>
      event.status !== "cancelled" &&
      event.status !== "attended" &&
      new Date(event.startAt).getTime() >= now,
  ).length;
  const deadlines = events.filter((event) => {
    const deadline = new Date(event.deadlineAt).getTime();
    return event.status !== "cancelled" && deadline >= now && deadline <= week;
  }).length;
  const attended = events.filter((event) => event.status === "attended").length;
  const total = events
    .filter((event) => new Date(event.startAt).getFullYear() === year)
    .reduce((sum, event) => sum + eventCost(event), 0);
  $("[data-upcoming-count]").textContent = String(upcoming);
  $("[data-deadline-count]").textContent = String(deadlines);
  $("[data-attended-count]").textContent = String(attended);
  $("[data-total-cost]").textContent = yen(total);
};

const filteredEvents = () => {
  const now = Date.now();
  const week = now + 7 * 86400000;
  const sorted = [...events].sort((a, b) => a.startAt.localeCompare(b.startAt));
  if (currentFilter === "upcoming") {
    return sorted.filter(
      (event) =>
        event.status !== "cancelled" &&
        event.status !== "attended" &&
        new Date(event.startAt).getTime() >= now,
    );
  }
  if (currentFilter === "deadline") {
    return sorted.filter((event) => {
      const deadline = new Date(event.deadlineAt).getTime();
      return event.status !== "cancelled" && deadline >= now && deadline <= week;
    });
  }
  if (currentFilter === "attended") {
    return sorted.filter((event) => event.status === "attended").reverse();
  }
  return sorted.reverse();
};

const createTicketCard = (event) => {
  const card = element("button", `event-ticket status-${event.status}`);
  card.type = "button";
  card.dataset.eventId = event.id;
  card.setAttribute("aria-label", `${event.title}、${formatDate(event.startAt)}`);
  const [month, day] = formatShortDate(event.startAt);
  const date = element("span", "ticket-date-block");
  date.append(element("small", "", month), element("strong", "", day));
  const body = element("span", "ticket-body");
  body.append(
    element("small", "ticket-performer", event.performer || "MY EVENT"),
    element("strong", "ticket-title", event.title),
    element(
      "span",
      "ticket-meta",
      `${formatDate(event.startAt)}${event.venue ? ` · ${event.venue}` : ""}`,
    ),
  );
  const status = element("span", "ticket-status", statusLabels[event.status]);
  const deadline = new Date(event.deadlineAt).getTime();
  if (event.deadlineAt && deadline >= Date.now() && deadline <= Date.now() + 7 * 86400000) {
    status.append(element("small", "deadline-flag", `期限 ${formatDate(event.deadlineAt)}`));
  }
  const stub = element("span", "ticket-stub");
  stub.append(element("small", "", event.ticketProvider || "PASS"), status);
  card.append(date, body, stub);
  return card;
};

const render = () => {
  updateSummary();
  const grid = $("[data-ticket-grid]");
  const visible = filteredEvents();
  grid.replaceChildren(...visible.map(createTicketCard));
  $("[data-empty-ledger]").hidden = visible.length > 0;
};

const showEditor = (event) => {
  const dialog = $("[data-editor-dialog]");
  const form = $("[data-event-form]");
  form.reset();
  $("[data-form-state]").textContent = "";
  $("[data-editor-title]").textContent = event ? "一枚を整える" : "予定をとじる";
  if (event) {
    for (const [key, value] of Object.entries(event)) {
      const control = form.elements.namedItem(key);
      if (control) control.value = String(value);
    }
  } else {
    form.elements.namedItem("id").value = "";
    const soon = new Date(Date.now() + 7 * 86400000);
    soon.setMinutes(Math.ceil(soon.getMinutes() / 15) * 15, 0, 0);
    const local = new Date(soon.getTime() - soon.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
    form.elements.namedItem("startAt").value = local;
  }
  dialog.showModal();
  form.elements.namedItem("title").focus();
};

const addDetailRow = (grid, label, value) => {
  if (!value) return;
  const row = element("div");
  row.append(element("span", "", label), element("strong", "", value));
  grid.append(row);
};

const showDetail = (event) => {
  activeEventId = event.id;
  $("[data-detail-title]").textContent = event.title;
  $("[data-detail-performer]").textContent = event.performer || "MY EVENT";
  $("[data-detail-date]").textContent =
    `${formatDate(event.startAt)}${event.venue ? ` · ${event.venue}` : ""}`;
  const trackNode = $("[data-status-track]");
  trackNode.replaceChildren();
  for (const status of statusOrder) {
    const step = element("button", status === event.status ? "active" : "", statusLabels[status]);
    step.type = "button";
    step.dataset.setStatus = status;
    if (event.status === "cancelled") step.disabled = true;
    trackNode.append(step);
  }
  if (event.status === "cancelled") {
    trackNode.append(element("span", "cancelled-label", "見送り"));
  }
  const grid = $("[data-detail-grid]");
  grid.replaceChildren();
  addDetailRow(grid, "開場", event.doorAt && formatDate(event.doorAt));
  addDetailRow(grid, "終演予定", event.endAt && formatDate(event.endAt));
  addDetailRow(grid, "次の期限", event.deadlineAt && formatDate(event.deadlineAt));
  addDetailRow(grid, "券面", event.ticketProvider);
  addDetailRow(grid, "座席・整理番号", event.seat);
  addDetailRow(grid, "チケット", event.ticketPrice ? `¥${yen(event.ticketPrice)}` : "");
  addDetailRow(grid, "手数料", event.fees ? `¥${yen(event.fees)}` : "");
  addDetailRow(grid, "交通・宿泊", event.travelCost ? `¥${yen(event.travelCost)}` : "");
  addDetailRow(grid, "物販・飲食", event.merchCost ? `¥${yen(event.merchCost)}` : "");
  addDetailRow(grid, "合計", eventCost(event) ? `¥${yen(eventCost(event))}` : "");
  addDetailRow(grid, "満足度", event.rating ? "★".repeat(event.rating) : "");
  const note = $("[data-detail-note]");
  note.hidden = !event.note;
  $("p", note).textContent = event.note;
  const reflection = $("[data-detail-reflection]");
  reflection.hidden = !event.reflection;
  $("p", reflection).textContent = event.reflection;
  const source = $("[data-detail-source]");
  source.hidden = !event.sourceUrl;
  if (event.sourceUrl) source.href = event.sourceUrl;
  else source.removeAttribute("href");
  $("[data-detail-dialog]").showModal();
};

const closeDialog = (button) => button.closest("dialog")?.close();

const download = (name, content, type) => {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const exportProject = () => {
  const payload = {
    app: "genba-cho",
    events: [...events].sort((a, b) => a.startAt.localeCompare(b.startAt)),
    exportedAt: new Date().toISOString(),
    version: 1,
  };
  download(
    `genba-cho-${new Date().toISOString().slice(0, 10)}.genbacho`,
    JSON.stringify(payload, null, 2),
    "application/json",
  );
  track("project_exported");
};

const importProject = async (file) => {
  const state = $("[data-data-state]");
  if (!file || file.size > maximumProjectBytes) {
    state.textContent = "8MB以下の現場帖ファイルを選んでください。";
    return;
  }
  try {
    const payload = JSON.parse(await file.text());
    const exactTopKeys = ["app", "events", "exportedAt", "version"];
    if (
      !payload ||
      typeof payload !== "object" ||
      Array.isArray(payload) ||
      Object.keys(payload).sort().join("|") !== exactTopKeys.join("|") ||
      payload.app !== "genba-cho" ||
      payload.version !== 1 ||
      !Number.isFinite(new Date(payload.exportedAt).getTime()) ||
      !Array.isArray(payload.events) ||
      payload.events.length > maximumEvents ||
      !payload.events.every(validImportedEvent)
    ) {
      throw new Error("invalid");
    }
    const ids = new Set(payload.events.map((event) => event.id));
    if (ids.size !== payload.events.length) throw new Error("duplicate");
    if (
      !confirm(
        `現在の${events.length}件を、ファイル内の${payload.events.length}件と入れ替えます。よろしいですか？`,
      )
    ) {
      state.textContent = "読込を取り消しました。";
      return;
    }
    await replaceEvents(payload.events);
    events = payload.events;
    state.textContent = `${events.length}件を読み込みました。`;
    render();
    track("project_imported");
  } catch {
    state.textContent = "現場帖で保存した正しい編集用ファイルではありません。";
  }
};

const importCalendarFile = async (file) => {
  const state = $("[data-data-state]");
  if (!file || file.size > 2_000_000) {
    state.textContent = "2MB以下のICSファイルを選んでください。";
    return;
  }
  try {
    const parsed = parseCalendar(await file.text());
    const signatures = new Set(events.map((event) => `${event.title}\n${event.startAt}`));
    const capacity = maximumEvents - events.length;
    const additions = parsed
      .filter((event) => !signatures.has(`${event.title}\n${event.startAt}`))
      .slice(0, capacity)
      .map((event) =>
        normalizeEvent({
          ...event,
          id: crypto.randomUUID(),
          status: "interest",
        }),
      );
    for (const event of additions) await putEvent(event);
    events.push(...additions);
    state.textContent = additions.length
      ? `${additions.length}件を下書きとして読み込みました。`
      : "追加できる新しい予定はありませんでした。";
    render();
    if (additions.length) track("calendar_imported");
  } catch {
    state.textContent = "ICSファイルを読み取れませんでした。";
  }
};

const exportCalendar = () => {
  const now = Date.now();
  const safeEvents = events.filter(
    (event) =>
      event.status !== "cancelled" &&
      event.status !== "attended" &&
      new Date(event.startAt).getTime() >= now,
  );
  download("genba-cho.ics", buildCalendar(safeEvents), "text/calendar;charset=utf-8");
  $("[data-data-state]").textContent = `${safeEvents.length}件の予定を書き出しました。`;
  track("calendar_exported");
};

const sampleEvent = () =>
  normalizeEvent({
    deadlineAt: new Date(Date.now() + 86400000).toISOString().slice(0, 16),
    fees: 990,
    performer: "星空アンサンブル",
    startAt: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 16),
    status: "applied",
    ticketPrice: 5500,
    ticketProvider: "先行抽選",
    title: "夏灯りの小劇場",
    venue: "水辺ホール",
  });

const handleAction = async (action) => {
  if (action === "new-event") showEditor();
  if (action === "open-data") {
    $("[data-data-state]").textContent = "";
    $("[data-data-dialog]").showModal();
  }
  if (action === "open-ics-import") {
    $("[data-data-dialog]").showModal();
    $("[data-calendar-file]").focus();
  }
  if (action === "edit-event") {
    const event = events.find((item) => item.id === activeEventId);
    $("[data-detail-dialog]").close();
    if (event) showEditor(event);
  }
  if (action === "delete-event") {
    const event = events.find((item) => item.id === activeEventId);
    if (event && confirm(`「${event.title}」を削除します。元に戻せません。`)) {
      await deleteEvent(event.id);
      events = events.filter((item) => item.id !== event.id);
      $("[data-detail-dialog]").close();
      render();
    }
  }
  if (action === "try-sample") {
    if (events.length >= maximumEvents) return;
    const sample = sampleEvent();
    await putEvent(sample);
    events.push(sample);
    render();
    track("event_created");
    showDetail(sample);
  }
  if (action === "export-calendar") exportCalendar();
  if (action === "export-project") exportProject();
  if (action === "clear-all") {
    if (events.length && confirm(`${events.length}件の現場をすべて削除します。元に戻せません。`)) {
      await replaceEvents([]);
      events = [];
      render();
      $("[data-data-state]").textContent = "この端末の現場を削除しました。";
    }
  }
};

document.addEventListener("click", async (event) => {
  const close = event.target.closest("[data-close-dialog]");
  if (close) closeDialog(close);
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (action) await handleAction(action);
  const ticket = event.target.closest("[data-event-id]");
  if (ticket) {
    const item = events.find((candidate) => candidate.id === ticket.dataset.eventId);
    if (item) showDetail(item);
  }
  const filter = event.target.closest("[data-filter]");
  if (filter) {
    currentFilter = filter.dataset.filter;
    for (const button of $$("[data-filter]")) {
      button.setAttribute("aria-pressed", String(button === filter));
    }
    render();
  }
  const status = event.target.closest("[data-set-status]")?.dataset.setStatus;
  if (status) {
    const item = events.find((candidate) => candidate.id === activeEventId);
    if (item && allowedStatuses.has(status) && item.status !== status) {
      const previous = item.status;
      const reflectionWasEmpty = !item.reflection;
      Object.assign(item, normalizeEvent({ ...item, status }));
      await putEvent(item);
      render();
      showDetail(item);
      track("status_advanced");
      if (status === "attended" && previous !== "attended") track("event_attended");
      if (status === "attended" && reflectionWasEmpty) {
        setTimeout(() => handleAction("edit-event"), 150);
      }
    }
  }
});

$("[data-event-form]")?.addEventListener("submit", async (submitEvent) => {
  submitEvent.preventDefault();
  const form = submitEvent.currentTarget;
  const item = formDataToEvent(form);
  const existing = events.find((event) => event.id === item.id);
  if (!item.title || !item.startAt) {
    $("[data-form-state]").textContent = "公演名と開演日時を入力してください。";
    return;
  }
  if (!existing && events.length >= maximumEvents) {
    $("[data-form-state]").textContent =
      "500件まで保存できます。不要な記録を書き出して整理してください。";
    return;
  }
  await putEvent(item);
  if (existing) Object.assign(existing, item);
  else events.push(item);
  form.closest("dialog").close();
  render();
  track(existing ? "event_updated" : "event_created");
  if (item.status === "attended" && existing?.status !== "attended") track("event_attended");
  if (item.reflection && !existing?.reflection) track("reflection_added");
});

$("[data-calendar-file]")?.addEventListener("change", async (event) => {
  await importCalendarFile(event.target.files?.[0]);
  event.target.value = "";
});

$("[data-project-file]")?.addEventListener("change", async (event) => {
  await importProject(event.target.files?.[0]);
  event.target.value = "";
});

for (const dialog of $$("dialog")) {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
}

const initialize = async () => {
  events = (await getAllEvents()).map((event) => normalizeEvent(event, { imported: true }));
  render();
  track("visited");
  const previous = Number(localStorage.getItem(seenKey) ?? 0);
  const now = Date.now();
  if (previous && now - previous >= 86400000) track("returned");
  localStorage.setItem(seenKey, String(now));
  navigator.serviceWorker?.register("/sw.js").catch(() => {});
};

initialize().catch(() => {
  const empty = $("[data-empty-ledger] p");
  if (empty) empty.textContent = "このブラウザーでは端末内保存を開始できませんでした。";
});
