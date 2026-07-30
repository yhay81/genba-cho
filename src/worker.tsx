/** @jsxImportSource hono/jsx */
import { Hono } from "hono";
import { html } from "hono/html";
import { jsxRenderer } from "hono/jsx-renderer";
import type { Child } from "hono/jsx";
import { secureHeaders } from "hono/secure-headers";

export type Bindings = {
  ASSETS: Fetcher;
  DB: D1Database;
};

type Variables = {
  requestId: string;
};

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();
const canonicalOrigin = "https://genba-cho.yhay81.com";
const eventLifetime = 45 * 86400;
const eventNames = new Set([
  "visited",
  "event_created",
  "event_updated",
  "status_advanced",
  "event_attended",
  "reflection_added",
  "calendar_imported",
  "calendar_exported",
  "project_exported",
  "project_imported",
  "returned",
]);
const sessionPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const requestIdPattern = /^[0-9a-f-]{36}$/i;
const allowedOrigins = new Set([canonicalOrigin]);

const nowSeconds = () => Math.floor(Date.now() / 1000);

const containsControlCharacter = (value: string) =>
  Array.from(value).some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code < 32 || code === 127;
  });

const singleLine = (value: unknown, maximum: number) =>
  typeof value === "string" && !containsControlCharacter(value) && value.length <= maximum;

const parseSmallJson = async (request: Request, maximum = 1024): Promise<unknown> => {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > maximum) throw new Error("body_too_large");
  return JSON.parse(raw);
};

const Logo = () => (
  <span class="logo-mark" aria-hidden="true">
    <span class="logo-ticket"></span>
    <span class="logo-ring"></span>
  </span>
);

const StageScene = () => (
  <div class="stage-scene" aria-label="照明の下にライブチケット、リストバンド、ステージ予定が並ぶ">
    <span class="spotlight left"></span>
    <span class="spotlight right"></span>
    <span class="truss"></span>
    <div class="stage-board">
      <span class="board-date">08.12</span>
      <span class="board-lines">
        <i></i>
        <i></i>
        <i></i>
      </span>
      <span class="board-status">TICKETED</span>
    </div>
    <div class="hero-ticket">
      <span class="ticket-hole h1"></span>
      <span class="ticket-hole h2"></span>
      <span class="ticket-day">SAT</span>
      <span class="ticket-date">12</span>
      <span class="ticket-copy">
        <i></i>
        <i></i>
        <i></i>
      </span>
      <span class="ticket-seat">2F · B-14</span>
      <span class="ticket-code"></span>
    </div>
    <div class="wristband">
      <span>ENTRY</span>
    </div>
    <div class="stage-floor">
      <i></i>
      <i></i>
      <i></i>
    </div>
  </div>
);

const Layout = (props: { children: Child; title: string; description: string; path?: string }) => {
  const url = `${canonicalOrigin}${props.path ?? "/"}`;
  return (
    <html lang="ja">
      <head>
        <meta charset="utf-8" />
        <meta content="width=device-width, initial-scale=1" name="viewport" />
        <meta content="#17131f" name="theme-color" />
        <meta content={props.description} name="description" />
        <meta content="website" property="og:type" />
        <meta content={props.title} property="og:title" />
        <meta content={props.description} property="og:description" />
        <meta content={`${canonicalOrigin}/og.svg`} property="og:image" />
        <meta
          content="暗いステージの照明にライブチケット、リストバンド、抽選から終演までの予定が浮かぶ現場帖"
          property="og:image:alt"
        />
        <meta content={url} property="og:url" />
        <meta content="現場帖" property="og:site_name" />
        <meta content="summary_large_image" name="twitter:card" />
        <link href={url} rel="canonical" />
        <link href="/favicon.svg" rel="icon" type="image/svg+xml" />
        <link href="/manifest.webmanifest" rel="manifest" />
        <link href="/styles.css" rel="stylesheet" />
        <title>{props.title}</title>
      </head>
      <body>
        <a class="skip-link" href="#main">
          本文へ移動
        </a>
        <header class="site-header">
          <a class="brand" href="/" aria-label="現場帖 ホーム">
            <Logo />
            <span>現場帖</span>
          </a>
          <nav aria-label="ページ">
            <a href="/guide">使い方</a>
            <a href="/privacy">保存先</a>
          </nav>
        </header>
        {props.children}
        <footer>
          <a class="footer-brand" href="/">
            <Logo />
            <span>現場帖</span>
          </a>
          <p>申し込みから余韻まで、一枚ずつ。</p>
          <nav aria-label="フッター">
            <a href="/guide">使い方</a>
            <a href="/privacy">保存先とプライバシー</a>
            <a href="https://github.com/yhay81/genba-cho">GitHub</a>
          </nav>
        </footer>
        <script src="/app.js" type="module"></script>
      </body>
    </html>
  );
};

const EventForm = () => (
  <form class="event-form" data-event-form>
    <input name="id" type="hidden" />
    <div class="form-grid">
      <label class="span-two">
        <span>公演・イベント名</span>
        <input maxLength={180} name="title" required />
      </label>
      <label>
        <span>出演者・推し</span>
        <input maxLength={160} name="performer" />
      </label>
      <label>
        <span>会場</span>
        <input maxLength={160} name="venue" />
      </label>
      <label>
        <span>開演</span>
        <input name="startAt" required type="datetime-local" />
      </label>
      <label>
        <span>終演予定</span>
        <input name="endAt" type="datetime-local" />
      </label>
      <label>
        <span>開場</span>
        <input name="doorAt" type="datetime-local" />
      </label>
      <label>
        <span>現在地</span>
        <select name="status">
          <option value="interest">気になる</option>
          <option value="applied">申込済み</option>
          <option value="won">当選</option>
          <option value="paid">入金済み</option>
          <option value="ticketed">発券済み</option>
          <option value="attended">参加済み</option>
          <option value="cancelled">見送り</option>
        </select>
      </label>
      <label>
        <span>次の期限</span>
        <input name="deadlineAt" type="datetime-local" />
      </label>
      <label>
        <span>券面</span>
        <input maxLength={120} name="ticketProvider" placeholder="例：e+、FC先行" />
      </label>
      <label>
        <span>座席・整理番号</span>
        <input maxLength={120} name="seat" />
      </label>
      <label>
        <span>チケット</span>
        <div class="money-input">
          <span>¥</span>
          <input inputmode="numeric" max="10000000" min="0" name="ticketPrice" type="number" />
        </div>
      </label>
      <label>
        <span>手数料</span>
        <div class="money-input">
          <span>¥</span>
          <input inputmode="numeric" max="10000000" min="0" name="fees" type="number" />
        </div>
      </label>
      <label>
        <span>交通・宿泊</span>
        <div class="money-input">
          <span>¥</span>
          <input inputmode="numeric" max="10000000" min="0" name="travelCost" type="number" />
        </div>
      </label>
      <label>
        <span>物販・飲食</span>
        <div class="money-input">
          <span>¥</span>
          <input inputmode="numeric" max="10000000" min="0" name="merchCost" type="number" />
        </div>
      </label>
      <label class="span-two">
        <span>公式・チケットURL</span>
        <input inputmode="url" maxLength={500} name="sourceUrl" placeholder="https://" type="url" />
      </label>
      <label class="span-two">
        <span>同行・持ち物・自分用メモ</span>
        <textarea maxLength={3000} name="note" rows={3}></textarea>
      </label>
      <label class="span-two">
        <span>終演後の余韻</span>
        <textarea
          maxLength={8000}
          name="reflection"
          placeholder="よかった場面、セットリストの記憶、次に残したいこと"
          rows={5}
        ></textarea>
      </label>
      <label>
        <span>満足度</span>
        <select name="rating">
          <option value="0">つけない</option>
          <option value="1">★</option>
          <option value="2">★★</option>
          <option value="3">★★★</option>
          <option value="4">★★★★</option>
          <option value="5">★★★★★</option>
        </select>
      </label>
    </div>
    <p class="form-state" data-form-state aria-live="polite"></p>
    <div class="dialog-actions">
      <button class="quiet-button" data-close-dialog type="button">
        閉じる
      </button>
      <button class="primary-button" type="submit">
        一枚とじる
      </button>
    </div>
  </form>
);

const Home = () => (
  <Layout
    description="ライブやイベントの申込、入金、発券、座席、費用、参加履歴、感想を公開せず端末内に残す登録不要の現場ノート。"
    title="現場帖｜申し込みから余韻まで、一枚ずつ"
  >
    <main id="main">
      <section class="hero">
        <div class="hero-copy">
          <p class="eyebrow">自分だけの現場記録</p>
          <h1>次の現場も、終演後も。</h1>
          <p>
            抽選、入金、発券、座席、使った金額。ばらばらな記憶を、チケット一枚の流れにまとめます。
          </p>
          <div class="hero-actions">
            <button class="primary-button" data-action="new-event" type="button">
              予定をとじる
            </button>
            <button class="quiet-button" data-action="try-sample" type="button">
              見本で試す
            </button>
          </div>
          <ul class="trust-row" aria-label="特徴">
            <li>
              <span></span>登録なし
            </li>
            <li>
              <span></span>座席・メモは端末内
            </li>
            <li>
              <span></span>広告・通知なし
            </li>
          </ul>
        </div>
        <StageScene />
      </section>

      <section class="ledger" data-ledger>
        <header class="ledger-header">
          <div>
            <p class="section-kicker">MY LIVE BOOK</p>
            <h2>わたしの現場</h2>
          </div>
          <div class="header-actions">
            <button class="data-button" data-action="open-data" type="button">
              <span>⇩</span>保存・読込
            </button>
            <button class="round-button" data-action="new-event" type="button">
              <span>＋</span>予定
            </button>
          </div>
        </header>

        <div class="summary-board" aria-live="polite">
          <article>
            <span class="summary-icon calendar"></span>
            <div>
              <strong data-upcoming-count>0</strong>
              <small>これから</small>
            </div>
          </article>
          <article class="deadline">
            <span class="summary-icon bell"></span>
            <div>
              <strong data-deadline-count>0</strong>
              <small>7日内の期限</small>
            </div>
          </article>
          <article>
            <span class="summary-icon stamp"></span>
            <div>
              <strong data-attended-count>0</strong>
              <small>参加した</small>
            </div>
          </article>
          <article>
            <span class="summary-icon yen">¥</span>
            <div>
              <strong data-total-cost>0</strong>
              <small>今年の合計</small>
            </div>
          </article>
        </div>

        <div class="ledger-tabs" role="group" aria-label="現場を絞り込む">
          <button aria-pressed="true" data-filter="upcoming" type="button">
            これから
          </button>
          <button aria-pressed="false" data-filter="deadline" type="button">
            期限あり
          </button>
          <button aria-pressed="false" data-filter="attended" type="button">
            参加済み
          </button>
          <button aria-pressed="false" data-filter="all" type="button">
            すべて
          </button>
        </div>

        <div class="ticket-grid" data-ticket-grid></div>
        <div class="empty-ledger" data-empty-ledger>
          <div class="empty-ticket" aria-hidden="true">
            <span></span>
            <i></i>
          </div>
          <h3>最初の予定を一枚</h3>
          <p>公演名と日時だけでも始められます。後から当落、座席、費用、感想を足せます。</p>
          <div>
            <button class="primary-button small" data-action="new-event" type="button">
              予定をとじる
            </button>
            <button class="text-button" data-action="open-ics-import" type="button">
              カレンダーから読込
            </button>
          </div>
        </div>
      </section>
    </main>

    <dialog class="editor-dialog" data-editor-dialog>
      <div class="dialog-heading">
        <div>
          <p class="section-kicker">TICKET NOTE</p>
          <h2 data-editor-title>予定をとじる</h2>
        </div>
        <button aria-label="閉じる" class="dialog-close" data-close-dialog type="button">
          ×
        </button>
      </div>
      <EventForm />
    </dialog>

    <dialog class="detail-dialog" data-detail-dialog>
      <article class="event-detail">
        <header>
          <div>
            <p data-detail-performer></p>
            <h2 data-detail-title></h2>
            <span data-detail-date></span>
          </div>
          <button aria-label="閉じる" class="dialog-close" data-close-dialog type="button">
            ×
          </button>
        </header>
        <div class="status-track" data-status-track></div>
        <div class="detail-grid" data-detail-grid></div>
        <section class="detail-note" data-detail-note hidden>
          <span>自分用メモ</span>
          <p></p>
        </section>
        <section class="detail-reflection" data-detail-reflection hidden>
          <span>余韻</span>
          <p></p>
        </section>
        <div class="detail-actions">
          <a
            class="source-link"
            data-detail-source
            hidden
            rel="noopener noreferrer"
            target="_blank"
          >
            公式・チケットページを開く
          </a>
          <button class="quiet-button small" data-action="edit-event" type="button">
            編集
          </button>
          <button class="danger-button" data-action="delete-event" type="button">
            削除
          </button>
        </div>
      </article>
    </dialog>

    <dialog class="data-dialog" data-data-dialog>
      <div class="dialog-heading">
        <div>
          <p class="section-kicker">YOUR ARCHIVE</p>
          <h2>保存と持ち出し</h2>
        </div>
        <button aria-label="閉じる" class="dialog-close" data-close-dialog type="button">
          ×
        </button>
      </div>
      <div class="data-grid">
        <section>
          <span class="data-illustration calendar" aria-hidden="true">
            31
          </span>
          <h3>カレンダーへ</h3>
          <p>これからの予定をICSにします。座席、費用、メモ、感想は入れません。</p>
          <button class="primary-button small" data-action="export-calendar" type="button">
            予定.icsを保存
          </button>
        </section>
        <section>
          <span class="data-illustration import" aria-hidden="true">
            ⇧
          </span>
          <h3>ICSから予定を読込</h3>
          <p>手元のカレンダーファイルから、公演名、日時、会場、URLだけを下書きにします。</p>
          <label class="file-button">
            .icsを選ぶ
            <input accept=".ics,text/calendar" data-calendar-file type="file" />
          </label>
        </section>
        <section>
          <span class="data-illustration archive" aria-hidden="true">
            ⇩
          </span>
          <h3>編集用ファイルを保存</h3>
          <p>座席、費用、メモ、感想を含む全記録です。自分で安全に保管してください。</p>
          <button class="quiet-button small" data-action="export-project" type="button">
            .genbachoを保存
          </button>
        </section>
        <section>
          <span class="data-illustration restore" aria-hidden="true">
            ↥
          </span>
          <h3>別の端末で続ける</h3>
          <p>現場帖で保存した編集用ファイルだけを、確認してから現在の記録と入れ替えます。</p>
          <label class="file-button">
            .genbachoを選ぶ
            <input accept=".genbacho,application/json" data-project-file type="file" />
          </label>
        </section>
      </div>
      <p class="form-state" data-data-state aria-live="polite"></p>
      <div class="data-danger">
        <div>
          <strong>この端末の現場を消す</strong>
          <span>元に戻せません。先に編集用ファイルを保存できます。</span>
        </div>
        <button class="danger-button" data-action="clear-all" type="button">
          すべて消す
        </button>
      </div>
    </dialog>
  </Layout>
);

const Guide = () => (
  <Layout
    description="現場帖でライブやイベントの予定、当落、入金、発券、費用、感想を管理する手順。"
    path="/guide"
    title="使い方｜現場帖"
  >
    <main class="simple-page" id="main">
      <header class="page-intro">
        <div class="mini-ticket" aria-hidden="true">
          <span>12</span>
          <i></i>
        </div>
        <div>
          <p class="eyebrow">使い方</p>
          <h1>一つの現場を、一枚の流れへ。</h1>
        </div>
      </header>
      <div class="guide-track">
        <article>
          <span>1</span>
          <div>
            <h2>予定をとじる</h2>
            <p>
              公演名と日時だけで始められます。手元のICSから予定をまとめて下書きにすることもできます。
            </p>
          </div>
        </article>
        <article>
          <span>2</span>
          <div>
            <h2>当落から発券まで進める</h2>
            <p>
              気になる、申込済み、当選、入金済み、発券済みをチケットの流れで更新します。次の期限は7日前から目立ちます。
            </p>
          </div>
        </article>
        <article>
          <span>3</span>
          <div>
            <h2>お金と座席は自分だけ</h2>
            <p>
              チケット、手数料、交通・宿泊、物販を分けて残せます。座席とメモを含め、内容はサーバーへ送りません。
            </p>
          </div>
        </article>
        <article>
          <span>4</span>
          <div>
            <h2>余韻を残す</h2>
            <p>
              終演後に参加済みへ進め、よかった場面や次に持っていきたいことを自分用の記録にします。
            </p>
          </div>
        </article>
      </div>
      <section class="ticket-anatomy">
        <div class="anatomy-ticket">
          <span class="a-date">08.12</span>
          <span class="a-title"></span>
          <span class="a-venue"></span>
          <span class="a-seat">B-14</span>
        </div>
        <div class="anatomy-labels">
          <p>
            <span>01</span>日時と会場
          </p>
          <p>
            <span>02</span>当落・入金・発券
          </p>
          <p>
            <span>03</span>費用と座席
          </p>
          <p>
            <span>04</span>終演後の余韻
          </p>
        </div>
      </section>
    </main>
  </Layout>
);

const Privacy = () => (
  <Layout
    description="現場帖が保存する公演、チケット、座席、費用、メモと匿名計測について。"
    path="/privacy"
    title="保存先とプライバシー｜現場帖"
  >
    <main class="simple-page" id="main">
      <header class="page-intro">
        <div class="privacy-pass" aria-hidden="true">
          <span>PRIVATE</span>
        </div>
        <div>
          <p class="eyebrow">保存先とプライバシー</p>
          <h1>座席も余韻も、自分の端末へ。</h1>
        </div>
      </header>
      <div class="privacy-grid">
        <article>
          <span class="privacy-icon ticket"></span>
          <h2>内容は端末内</h2>
          <p>
            公演名、出演者、日時、会場、当落、期限、券面、座席、費用、URL、メモ、感想、評価はIndexedDBだけに保存します。
          </p>
        </article>
        <article>
          <span class="privacy-icon pulse"></span>
          <h2>内容なしの利用計測</h2>
          <p>
            改善のため、訪問、予定作成、状態更新、参加済み、ICS入出力など許可した操作名だけを45日保存します。
          </p>
        </article>
        <article>
          <span class="privacy-icon eye"></span>
          <h2>公開機能なし</h2>
          <p>
            チケット画像、バーコード、座席、同行者、感想を公開・共有する機能はありません。ICS書出にも秘密の内容を含めません。
          </p>
        </article>
      </div>
      <section class="privacy-details">
        <h2>送らないもの</h2>
        <p>
          公演名、出演者名、会場、日時、座席、費用、URL、メモ、感想、評価、ファイル名、IPアドレスを匿名計測へ含めません。
        </p>
        <ul>
          <li>Cookie、広告SDK、外部アクセス解析、会員アカウントは使いません。</li>
          <li>位置情報、通知、カメラ、マイク、決済の権限は求めません。</li>
          <li>ブラウザーのサイトデータを消す前に、編集用ファイルを保存してください。</li>
          <li>
            公式サイトやチケット販売サイトで購入・本人確認を完了してください。現場帖はチケットそのものではありません。
          </li>
        </ul>
      </section>
    </main>
  </Layout>
);

app.use(
  "*",
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", "data:"],
      connectSrc: ["'self'"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
    },
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: "same-origin",
    crossOriginResourcePolicy: "same-origin",
    referrerPolicy: "no-referrer",
    strictTransportSecurity: "max-age=31536000; includeSubDomains",
    xContentTypeOptions: "nosniff",
    xFrameOptions: "DENY",
  }),
);

app.use("*", async (c, next) => {
  const incoming = c.req.header("cf-ray")?.split("-")[0] ?? "";
  c.set("requestId", requestIdPattern.test(incoming) ? incoming : crypto.randomUUID());
  await next();
  c.header("Permissions-Policy", "camera=(), geolocation=(), microphone=(), payment=()");
  c.header("X-Request-Id", c.get("requestId"));
  if (c.req.path.startsWith("/api/")) c.header("Cache-Control", "no-store");
});

app.use(
  "*",
  jsxRenderer(({ children }) => html`${children}`),
);

app.get("/", (c) => c.render(<Home />));
app.get("/guide", (c) => c.render(<Guide />));
app.get("/privacy", (c) => c.render(<Privacy />));
app.get("/health", (c) => {
  c.header("Cache-Control", "no-store");
  return c.json({ ok: true });
});

app.post("/api/events", async (c) => {
  const origin = c.req.header("origin");
  const contentType = c.req.header("content-type") ?? "";
  const contentLength = Number(c.req.header("content-length") ?? "0");
  if (
    (origin && !allowedOrigins.has(origin)) ||
    !contentType.toLowerCase().startsWith("application/json") ||
    !Number.isFinite(contentLength) ||
    contentLength > 1024
  ) {
    return c.json({ error: "invalid_event" }, 400);
  }

  let body: unknown;
  try {
    body = await parseSmallJson(c.req.raw);
  } catch {
    return c.json({ error: "invalid_event" }, 400);
  }
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).length !== 1 ||
    !("name" in body)
  ) {
    return c.json({ error: "invalid_event" }, 400);
  }

  const name = (body as { name?: unknown }).name;
  const sessionId = c.req.header("x-genba-cho-session") ?? "";
  if (
    typeof name !== "string" ||
    !eventNames.has(name) ||
    !sessionPattern.test(sessionId) ||
    !singleLine(name, 64)
  ) {
    return c.json({ error: "invalid_event" }, 400);
  }

  const timestamp = nowSeconds();
  await c.env.DB.prepare(
    `INSERT INTO product_events (name, session_id, day, created_at, is_qa)
     VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(
      name,
      sessionId.toLowerCase(),
      new Date(timestamp * 1000).toISOString().slice(0, 10),
      timestamp,
      c.req.header("x-genba-cho-qa") === "1" ? 1 : 0,
    )
    .run();
  return c.json({ ok: true }, 202);
});

app.notFound((c) => {
  if (c.req.path.startsWith("/api/")) return c.json({ error: "not_found" }, 404);
  c.status(404);
  return c.render(
    <Layout
      description="お探しのページは現場帖にありません。"
      path={c.req.path}
      title="見つかりません｜現場帖"
    >
      <main class="not-found" id="main">
        <StageScene />
        <div>
          <p class="eyebrow">404</p>
          <h1>そのチケットは、帖にありません。</h1>
          <p>現場帖へ戻って、次の予定を確かめましょう。</p>
          <a class="primary-button small" href="/">
            現場帖へ戻る
          </a>
        </div>
      </main>
    </Layout>,
  );
});

const scheduled: ExportedHandlerScheduledHandler<Bindings> = async (_event, env) => {
  await env.DB.prepare("DELETE FROM product_events WHERE created_at <= ?")
    .bind(nowSeconds() - eventLifetime)
    .run();
};

export { app, eventNames, scheduled };

export default {
  fetch: app.fetch,
  scheduled,
} satisfies ExportedHandler<Bindings>;
