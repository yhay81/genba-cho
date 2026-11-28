import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { Miniflare } from "miniflare";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { buildCalendar, escapeIcsText, formatIcsDate, parseCalendar } from "../public/calendar.js";
import { app, eventNames, scheduled, type Bindings } from "../src/worker";

const pathOf = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
const migrationPath = pathOf("../migrations/0001_events.sql");
const workerPath = pathOf("../src/worker.tsx");
const appPath = pathOf("../public/app.js");
const calendarPath = pathOf("../public/calendar.js");
const serviceWorkerPath = pathOf("../public/sw.js");
const stylesPath = pathOf("../public/styles.css");
const manifestPath = pathOf("../public/manifest.webmanifest");
const sitemapPath = pathOf("../public/sitemap.xml");
const robotsPath = pathOf("../public/robots.txt");
const ogPath = pathOf("../public/og.svg");
const metricsPath = pathOf("../ops/product-metrics.sql");
const origin = "https://genba-cho.yhay81.com";
const session = "a2d0e2f2-66fd-4fd4-8e87-b0ef67ad194a";

let miniflare: Miniflare;
let bindings: Bindings;

const eventRequest = (
  name: string,
  options: {
    body?: string;
    contentLength?: number;
    contentType?: string;
    origin?: string;
    qa?: boolean;
    session?: string;
  } = {},
) => {
  const body = options.body ?? JSON.stringify({ name });
  return {
    body,
    headers: {
      "content-length": String(options.contentLength ?? new TextEncoder().encode(body).byteLength),
      "content-type": options.contentType ?? "application/json",
      origin: options.origin ?? origin,
      "x-genba-cho-qa": options.qa ? "1" : "0",
      "x-genba-cho-session": options.session ?? session,
    },
    method: "POST",
  };
};

beforeEach(async () => {
  miniflare = new Miniflare({
    workers: [
      {
        config: {
          name: "",
          compatibilityDate: "2026-07-27",
          env: { DB: { type: "d1", id: "genba-cho-test" } },
          manifest: {
            mainModule: "index.mjs",
            modules: {
              "index.mjs": {
                type: "esm",
                contents: "export default { fetch() { return new Response('test') } }",
              },
            },
          },
        },
      },
    ],
  });
  const database = await miniflare.getD1Database("DB");
  const migration = await readFile(migrationPath, "utf8");
  for (const statement of migration
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)) {
    await database.prepare(statement).run();
  }
  bindings = {
    ASSETS: { fetch: async () => new Response("asset", { status: 200 }) } as unknown as Fetcher,
    DB: database as unknown as D1Database,
  };
});

afterEach(async () => {
  await miniflare.dispose();
});

describe("public pages", () => {
  it.each([
    ["/", 'class="stage-scene"', `${origin}/`],
    ["/guide", 'class="guide-track"', `${origin}/guide`],
    ["/privacy", 'class="privacy-grid"', `${origin}/privacy`],
  ])("%s は製品固有の画面を返す", async (path, marker, canonical) => {
    const response = await app.request(path, undefined, bindings);
    const body = await response.text();
    expect(response.status).toBe(200);
    expect(body).toContain(marker);
    expect(body).toContain(`href="${canonical}" rel="canonical"`);
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(response.headers.get("permissions-policy")).toContain("camera=()");
    expect(response.headers.get("permissions-policy")).toContain("geolocation=()");
    expect(response.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/i);
    expect(body).not.toMatch(/成功条件|市場スコア|公開実験|収益性|技術選定/);
  });

  it("照明、チケット、リストバンド、状態と費用を画面で示す", async () => {
    const response = await app.request("/", undefined, bindings);
    const body = await response.text();
    for (const marker of [
      'class="stage-scene"',
      'class="hero-ticket"',
      'class="wristband"',
      'class="stage-board"',
      'class="summary-board"',
      'class="ticket-grid"',
      'class="status-track"',
    ]) {
      expect(body).toContain(marker);
    }
    expect(body).toContain("座席・メモは端末内");
    expect(body).toMatch(/<script src="\/app\.js" type="module"><\/script>/);
  });

  it("予定内容とチケットの安全境界を明記する", async () => {
    const privacy = await app.request("/privacy", undefined, bindings);
    const body = await privacy.text();
    expect(body).toContain("IndexedDBだけに保存");
    expect(body).toContain("チケット画像、バーコード");
    expect(body).toContain("ICS書出にも秘密の内容を含めません");
    expect(body).toContain("現場帖はチケットそのものではありません");
  });

  it("使い方は4段階のチケットライフサイクルを示す", async () => {
    const guide = await app.request("/guide", undefined, bindings);
    const body = await guide.text();
    expect(body).toContain("予定をとじる");
    expect(body).toContain("当落から発券まで進める");
    expect(body).toContain("お金と座席は自分だけ");
    expect(body).toContain("余韻を残す");
  });

  it("未知のページは製品固有の404を返す", async () => {
    const response = await app.request("/missing", undefined, bindings);
    expect(response.status).toBe(404);
    expect(await response.text()).toContain("そのチケットは、帖にありません");
  });

  it("healthはキャッシュしない", async () => {
    const response = await app.request("/health", undefined, bindings);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true });
  });
});

describe("anonymous events", () => {
  it.each([...eventNames])("%s を許可する", async (name) => {
    const response = await app.request("/api/events", eventRequest(name), bindings);
    expect(response.status, await response.clone().text()).toBe(202);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const row = await bindings.DB.prepare(
      "SELECT name, session_id, is_qa FROM product_events ORDER BY id DESC LIMIT 1",
    ).first<{ name: string; session_id: string; is_qa: number }>();
    expect(row).toEqual({ is_qa: 0, name, session_id: session });
  });

  it("QAイベントを分離する", async () => {
    const response = await app.request(
      "/api/events",
      eventRequest("event_created", { qa: true }),
      bindings,
    );
    expect(response.status).toBe(202);
    const row = await bindings.DB.prepare("SELECT is_qa FROM product_events").first<{
      is_qa: number;
    }>();
    expect(row?.is_qa).toBe(1);
  });

  it.each([
    ["未知の名前", eventRequest("ticket_scanned")],
    ["他Origin", eventRequest("visited", { origin: "https://evil.example" })],
    ["不正なUUID", eventRequest("visited", { session: "not-a-uuid" })],
    ["余分なフィールド", eventRequest("visited", { body: '{"name":"visited","title":"secret"}' })],
    ["配列", eventRequest("visited", { body: '["visited"]' })],
    ["不正JSON", eventRequest("visited", { body: "{" })],
    ["異なるContent-Type", eventRequest("visited", { contentType: "text/plain" })],
    ["大きいContent-Length", eventRequest("visited", { contentLength: 1025 })],
  ])("%s を拒否する", async (_label, request) => {
    const response = await app.request("/api/events", request, bindings);
    expect(response.status).toBe(400);
  });

  it("未知のAPIはJSON 404を返す", async () => {
    const response = await app.request("/api/missing", undefined, bindings);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found" });
  });

  it("45日を超えたイベントだけを削除する", async () => {
    const now = Math.floor(Date.now() / 1000);
    await bindings.DB.prepare(
      "INSERT INTO product_events (name, session_id, day, created_at, is_qa) VALUES (?, ?, ?, ?, 0), (?, ?, ?, ?, 0)",
    )
      .bind(
        "visited",
        session,
        "2026-01-01",
        now - 46 * 86400,
        "returned",
        session,
        "2026-07-30",
        now,
      )
      .run();
    await scheduled({} as ScheduledController, bindings, {} as ExecutionContext);
    const rows = await bindings.DB.prepare("SELECT name FROM product_events ORDER BY id").all<{
      name: string;
    }>();
    expect(rows.results.map((row) => row.name)).toEqual(["returned"]);
  });
});

describe("calendar interchange", () => {
  it("ICS特殊文字をエスケープする", () => {
    expect(escapeIcsText("A\\B, C; D\nE")).toBe("A\\\\B\\, C\\; D\\nE");
  });

  it("日時をUTCのICS形式へ変換する", () => {
    expect(formatIcsDate("2026-08-12T18:30:00+09:00")).toBe("20260812T093000Z");
  });

  it("予定を書き出して再読込できる", () => {
    const text = buildCalendar(
      [
        {
          endAt: "2026-08-12T21:00",
          id: session,
          sourceUrl: "https://example.com/live",
          startAt: "2026-08-12T18:30",
          title: "夏、灯り;公演",
          venue: "水辺ホール",
        },
      ],
      new Date("2026-07-30T00:00:00Z"),
    );
    expect(text).toContain("BEGIN:VCALENDAR");
    expect(text).toContain("SUMMARY:夏、灯り\\;公演");
    expect(text).toContain("LOCATION:水辺ホール");
    expect(text).toContain("URL:https://example.com/live");
    const parsed = parseCalendar(text);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      sourceUrl: "https://example.com/live",
      title: "夏、灯り;公演",
      venue: "水辺ホール",
    });
  });

  it("折り返された行を連結する", () => {
    const parsed = parseCalendar(
      "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20260812T183000\r\nSUMMARY:とても長い\r\n 公演名\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n",
    );
    expect(parsed[0].title).toBe("とても長い公演名");
  });

  it("日付のみの予定を正午の下書きにする", () => {
    const parsed = parseCalendar(
      "BEGIN:VEVENT\nDTSTART;VALUE=DATE:20260812\nSUMMARY:一日イベント\nEND:VEVENT",
    );
    expect(parsed[0].startAt).toBe("2026-08-12T12:00");
  });

  it("不正または必須項目のないVEVENTを除外する", () => {
    const parsed = parseCalendar(
      [
        "BEGIN:VEVENT",
        "DTSTART:bad",
        "SUMMARY:bad",
        "END:VEVENT",
        "BEGIN:VEVENT",
        "DTSTART:20260812T180000",
        "END:VEVENT",
      ].join("\n"),
    );
    expect(parsed).toEqual([]);
  });

  it("危険なURLを取り込まない", () => {
    const parsed = parseCalendar(
      "BEGIN:VEVENT\nDTSTART:20260812T180000\nSUMMARY:test\nURL:javascript:alert(1)\nEND:VEVENT",
    );
    expect(parsed[0].sourceUrl).toBeUndefined();
  });

  it("2MBを超える入力を拒否する", () => {
    expect(() => parseCalendar("A".repeat(2_000_001))).toThrow("calendar_too_large");
  });

  it("500件で打ち切る", () => {
    const event = "BEGIN:VEVENT\nDTSTART:20260812T180000\nSUMMARY:test\nEND:VEVENT\n";
    expect(parseCalendar(event.repeat(510))).toHaveLength(500);
  });

  it("書出しに秘密フィールドの語彙がない", async () => {
    const source = await readFile(calendarPath, "utf8");
    expect(source).not.toMatch(
      /seat|ticketPrice|fees|travelCost|merchCost|note|reflection|rating/i,
    );
  });
});

describe("release contract", () => {
  it("クライアントの外向き通信は匿名イベント1箇所だけ", async () => {
    const source = await readFile(appPath, "utf8");
    expect(source.match(/\bfetch\s*\(/g)).toHaveLength(1);
    expect(source).toContain('fetch("/api/events"');
    expect(source).not.toMatch(/innerHTML|eval\(|new Function/);
  });

  it("500件・2MB・8MBの境界を持つ", async () => {
    const source = await readFile(appPath, "utf8");
    expect(source).toContain("const maximumEvents = 500");
    expect(source).toContain("const maximumProjectBytes = 8_000_000");
    expect(source).toContain("file.size > 2_000_000");
  });

  it("厳格な全置換バックアップ復元を実装する", async () => {
    const source = await readFile(appPath, "utf8");
    expect(source).toContain("validImportedEvent");
    expect(source).toContain("Object.keys(payload).sort()");
    expect(source).toContain("ids.size !== payload.events.length");
    expect(source).toContain("await replaceEvents(payload.events)");
  });

  it("IndexedDBへ内容を保存する", async () => {
    const source = await readFile(appPath, "utf8");
    expect(source).toContain("indexedDB.open(databaseName");
    expect(source).toContain('createObjectStore("events"');
    expect(source).toContain('createObjectStore("config"');
  });

  it("テレメトリDBに予定内容を持たない", async () => {
    const migration = await readFile(migrationPath, "utf8");
    expect(migration).toContain("CHECK(name IN");
    expect(migration).toContain("is_qa");
    expect(migration).not.toMatch(
      /\b(title|performer|venue|seat|cost|url|note|reflection|rating|filename|email|user_agent|ip_address)\b/i,
    );
  });

  it("計測SQLはQAを除外し深さを判定する", async () => {
    const source = await readFile(metricsPath, "utf8");
    expect(source).toContain("WHERE is_qa = 0");
    expect(source).toContain("events_created >= 5");
    expect(source).toContain("active_days >= 3");
    expect(source).toContain("span_days >= 7");
  });

  it("Service WorkerはAPIをキャッシュしない", async () => {
    const source = await readFile(serviceWorkerPath, "utf8");
    expect(source).toContain('const cacheName = "genba-cho-v1"');
    expect(source).toContain('"/calendar.js"');
    expect(source).toContain('!event.request.url.includes("/api/")');
  });

  it("見出しを32px以下に保つ", async () => {
    const source = await readFile(stylesPath, "utf8");
    expect(source).toContain("clamp(1.75rem, 3.2vw, 2rem)");
    expect(source).not.toMatch(/h1\s*\{[^}]*font-size:\s*(?:[4-9]\d|[1-9]\d{2})px/s);
  });

  it("PWAと検索向けメタデータが製品固有", async () => {
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const sitemap = await readFile(sitemapPath, "utf8");
    const robots = await readFile(robotsPath, "utf8");
    expect(manifest.name).toBe("現場帖");
    expect(manifest.description).toContain("参加履歴");
    expect(sitemap.match(/<url>/g)).toHaveLength(3);
    expect(sitemap).toContain(origin);
    expect(robots).toContain(`${origin}/sitemap.xml`);
  });

  it("OGは用途を絵で示す十分なSVG", async () => {
    const source = await readFile(ogPath, "utf8");
    expect(Buffer.byteLength(source)).toBeGreaterThan(2500);
    expect(source).toContain("MY LIVE BOOK");
    expect(source).toContain("リストバンド");
  });

  it("ワーカーは単一書込APIと45日保持だけを持つ", async () => {
    const source = await readFile(workerPath, "utf8");
    expect(source.match(/app\.(?:post|put|patch|delete)\("\/api\//g)).toHaveLength(1);
    expect(source.match(/INSERT INTO product_events/g)).toHaveLength(1);
    expect(source).toContain("45 * 86400");
    expect(source).toContain("DELETE FROM product_events WHERE created_at <= ?");
  });
});
