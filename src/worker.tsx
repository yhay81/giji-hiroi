import { Hono } from "hono";
import type { Context } from "hono";
import { requestId } from "hono/request-id";

import {
  buildApiUrl,
  HOUSES,
  normalizeSearch,
  publicSpeech,
  validateSearch,
  type PublicSpeech,
  type SpeechApiResponse,
} from "./domain/speeches";

export type Bindings = {
  ASSETS: Fetcher;
  DB: D1Database;
  NDL_GATE: DurableObjectNamespace;
};
type Variables = { requestId: string };
type AppContext = Context<{ Bindings: Bindings; Variables: Variables }>;
type SearchResult = { total: number; results: PublicSpeech[] };

class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: 400 | 403 | 413 | 415 | 502 | 503,
  ) {
    super(code);
  }
}

const canonicalOrigin = "https://giji-hiroi.yhay81.com";
const sessionPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const telemetryNames = new Set([
  "visited",
  "searched",
  "no_result",
  "official_opened",
  "citation_copied",
  "saved",
  "returned",
]);
const nowSeconds = () => Math.floor(Date.now() / 1000);

const sha256 = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

const enforceSameOrigin = (c: AppContext) => {
  const fetchSite = c.req.header("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") throw new ApiError("cross_site_request", 403);
  const origin = c.req.header("origin");
  if (origin && origin !== new URL(c.req.url).origin) throw new ApiError("cross_site_request", 403);
};

const parseJson = async (c: AppContext, maximumBytes = 1024) => {
  if (!(c.req.header("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    throw new ApiError("unsupported_media_type", 415);
  }
  const raw = await c.req.text();
  if (new TextEncoder().encode(raw).byteLength > maximumBytes)
    throw new ApiError("payload_too_large", 413);
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new ApiError("invalid_json", 400);
  }
};

const objectPayload = (payload: unknown) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ApiError("invalid_request", 400);
  }
  return payload as Record<string, unknown>;
};

const recordEvent = async (c: AppContext, name: string) => {
  const session = (c.req.header("x-giji-session") ?? "").toLowerCase();
  if (!sessionPattern.test(session)) return;
  await c.env.DB.prepare(
    "INSERT INTO product_events (session_hash,event_name,is_qa,created_at) VALUES (?,?,?,?)",
  )
    .bind(await sha256(session), name, c.req.header("x-giji-qa") === "1" ? 1 : 0, nowSeconds())
    .run();
};

const Layout = ({
  canonical,
  children,
  description,
  noindex = false,
  title,
}: {
  canonical: string;
  children: unknown;
  description: string;
  noindex?: boolean;
  title: string;
}) => (
  <html lang="ja">
    <head>
      <meta charset="utf-8" />
      <meta content="width=device-width,initial-scale=1" name="viewport" />
      <title>{title}</title>
      <meta content={description} name="description" />
      {noindex ? <meta content="noindex,nofollow" name="robots" /> : null}
      <link href={canonical} rel="canonical" />
      <meta content="website" property="og:type" />
      <meta content="議事ひろい" property="og:site_name" />
      <meta content={title} property="og:title" />
      <meta content={description} property="og:description" />
      <meta content={canonical} property="og:url" />
      <meta content={`${canonicalOrigin}/og.svg`} property="og:image" />
      <meta content="summary_large_image" name="twitter:card" />
      <meta content="#ece8dc" name="theme-color" />
      <link href="/favicon.svg" rel="icon" type="image/svg+xml" />
      <link href="/manifest.webmanifest" rel="manifest" />
      <link href="/styles.css" rel="stylesheet" />
      <script defer src="/app.js" />
    </head>
    <body>
      <a class="skip-link" href="#main">
        本文へ
      </a>
      <header class="site-header">
        <a aria-label="議事ひろい ホーム" class="wordmark" href="/">
          <span aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <b>議事ひろい</b>
        </a>
        <nav aria-label="サイト案内">
          <a href="/guide">使い方</a>
          <a href="/source">出典</a>
          <a href="/privacy">取扱い</a>
        </nav>
      </header>
      {children}
      <footer class="site-footer">
        <span>議事ひろい</span>
        <span>国会会議録検索システムAPIから検索</span>
        <a href="https://github.com/yhay81/giji-hiroi">GitHub</a>
      </footer>
    </body>
  </html>
);

const Chamber = () => (
  <div aria-hidden="true" class="chamber">
    <div class="seat-row row-a">
      {Array.from({ length: 11 }, (_, index) => (
        <i data-seat={index} />
      ))}
    </div>
    <div class="seat-row row-b">
      {Array.from({ length: 9 }, (_, index) => (
        <i data-seat={index} />
      ))}
    </div>
    <div class="seat-row row-c">
      {Array.from({ length: 7 }, (_, index) => (
        <i data-seat={index} />
      ))}
    </div>
    <div class="podium">
      <span />
      <b>議</b>
      <i />
    </div>
    <div class="chamber-line" />
  </div>
);

const SearchForm = () => (
  <form class="search-form" id="search-form" novalidate>
    <div class="main-query">
      <label for="query">ことば</label>
      <div class="query-slot">
        <span aria-hidden="true">「</span>
        <input
          autocomplete="off"
          id="query"
          maxlength={80}
          name="q"
          placeholder="例：生成AI / 選択的夫婦別姓"
          type="search"
        />
        <span aria-hidden="true">」</span>
        <button type="submit">拾う</button>
      </div>
    </div>
    <div class="filter-grid">
      <label>
        <span>発言者</span>
        <input
          autocomplete="off"
          id="speaker"
          maxlength={40}
          name="speaker"
          placeholder="氏名の一部"
        />
      </label>
      <label>
        <span>院</span>
        <select id="house" name="house">
          {HOUSES.map((house) => (
            <option value={house}>{house || "両院"}</option>
          ))}
        </select>
      </label>
      <label>
        <span>いつから</span>
        <input id="from" min="1947-05-20" name="from" type="date" />
      </label>
      <label>
        <span>いつまで</span>
        <input id="until" min="1947-05-20" name="until" type="date" />
      </label>
    </div>
    <div class="examples" aria-label="検索例">
      <button data-example="生成AI" type="button">
        生成AI
      </button>
      <button data-example="子どもの貧困" type="button">
        子どもの貧困
      </button>
      <button data-example="防災" type="button">
        防災
      </button>
    </div>
    <p class="search-status" id="search-status" role="status">
      ことばか発言者を入れると、最近の発言から拾います
    </p>
  </form>
);

const SavedBox = () => (
  <aside class="saved-box" aria-labelledby="saved-heading">
    <div class="box-tab">
      <span aria-hidden="true">控</span>
      <h2 id="saved-heading">発言ふせん</h2>
      <b id="saved-count">0</b>
    </div>
    <div class="saved-stack" id="saved-stack">
      <p class="empty-saved">残した発言は、この端末だけの小箱に入ります。</p>
    </div>
    <button class="clear-button" hidden id="clear-saved" type="button">
      小箱を空にする
    </button>
  </aside>
);

const HomePage = () => {
  const description =
    "国会会議録をことば、発言者、院、期間から検索し、短い該当箇所から公式発言へ進める無料の発言検索です。";
  return (
    <Layout
      canonical={`${canonicalOrigin}/`}
      description={description}
      title="議事ひろい｜ことばから、国会の発言へ"
    >
      <main class="home" id="main">
        <section class="search-chamber" aria-labelledby="product-title">
          <div class="product-heading">
            <p>ことばから、国会の発言へ。</p>
            <h1 id="product-title">議事ひろい</h1>
            <div class="coverage-mark">
              <b>1947</b>
              <span>第1回国会から</span>
              <i>衆議院・参議院</i>
            </div>
          </div>
          <Chamber />
          <SearchForm />
        </section>
        <div class="source-strip">
          <span aria-hidden="true">速</span>
          <p>表示は短い該当箇所です。文脈と正確な表記は、必ず公式会議録で確認してください。</p>
          <a href="/source">収録と注意</a>
        </div>
        <div class="work-area">
          <section class="results" aria-labelledby="results-heading">
            <div class="section-heading">
              <h2 id="results-heading">発言席</h2>
              <span id="result-count">検索すると発言札が並びます</span>
            </div>
            <div class="result-list" id="results">
              <div class="empty-result">
                <div class="empty-podium">
                  <span />
                  <b>議</b>
                </div>
                <p>発言者と日付の付いた札から、公式の発言へ進めます。</p>
              </div>
            </div>
          </section>
          <SavedBox />
        </div>
      </main>
    </Layout>
  );
};

const GuidePage = () => (
  <Layout
    canonical={`${canonicalOrigin}/guide`}
    description="議事ひろいで国会会議録を検索し、短い該当箇所から公式発言へ進む方法。"
    title="使い方｜議事ひろい"
  >
    <main class="content-page" id="main">
      <header class="content-heading">
        <span aria-hidden="true">議</span>
        <h1>使い方</h1>
      </header>
      <div class="instruction-grid">
        <section>
          <b>一</b>
          <h2>ことばを置く</h2>
          <p>政策名、社会課題、固有名詞を入れます。発言者だけでも探せます。</p>
        </section>
        <section>
          <b>二</b>
          <h2>席を絞る</h2>
          <p>発言者、衆参、開催期間を組み合わせると候補を絞れます。</p>
        </section>
        <section>
          <b>三</b>
          <h2>公式で読む</h2>
          <p>短い該当箇所で見当を付け、発言固定URLから前後の文脈を確認します。</p>
        </section>
      </div>
      <a class="page-cta" href="/">
        発言を拾う
      </a>
    </main>
  </Layout>
);

const SourcePage = () => (
  <Layout
    canonical={`${canonicalOrigin}/source`}
    description="議事ひろいが使う国会会議録検索システムAPI、収録範囲、更新遅延、著作権と表示境界。"
    title="出典｜議事ひろい"
  >
    <main class="content-page" id="main">
      <header class="content-heading">
        <span aria-hidden="true">速</span>
        <h1>出典</h1>
      </header>
      <div class="source-grid">
        <section class="source-ledger">
          <h2>公式データ</h2>
          <dl>
            <div>
              <dt>提供</dt>
              <dd>国立国会図書館・衆参両院</dd>
            </div>
            <div>
              <dt>範囲</dt>
              <dd>第1回国会から</dd>
            </div>
            <div>
              <dt>取得</dt>
              <dd>発言単位API</dd>
            </div>
            <div>
              <dt>表示</dt>
              <dd>短い該当箇所</dd>
            </div>
          </dl>
          <a href="https://kokkai.ndl.go.jp/" rel="noopener noreferrer">
            国会会議録検索システム
          </a>
        </section>
        <section>
          <h2>検索の仕組み</h2>
          <p>
            公式の発言単位APIへ条件を送り、最新20件までを受け取ります。呼出しは一列に並べ、前回取得から3秒以上空け、同じ条件は短時間だけメモリで再利用します。
          </p>
        </section>
        <section>
          <h2>正確さ</h2>
          <p>
            古い会議録や末尾部分には画像から機械生成したテキストがあり、誤字・脱字を含む場合があります。最近の会議録もテキスト収録まで数週間かかることがあります。
          </p>
        </section>
        <section>
          <h2>著作権</h2>
          <p>
            発言の権利は原則として個々の発言者に帰属します。議事ひろいは全文を保存・再配布せず、検索時の短い該当箇所と公式固定URLだけを表示します。引用等は利用者自身で条件を確認してください。
          </p>
        </section>
        <section>
          <h2>運営</h2>
          <p>
            個人が運営する非公式サービスです。国立国会図書館、衆議院、参議院による提供、監修、推奨を受けたものではありません。
          </p>
        </section>
      </div>
    </main>
  </Layout>
);

const PrivacyPage = () => (
  <Layout
    canonical={`${canonicalOrigin}/privacy`}
    description="議事ひろいの検索語、発言ふせん、短時間キャッシュ、匿名利用計測の取扱い。"
    title="取扱い｜議事ひろい"
  >
    <main class="content-page" id="main">
      <header class="content-heading">
        <span aria-hidden="true">控</span>
        <h1>取扱い</h1>
      </header>
      <div class="privacy-grid">
        <section>
          <h2>検索内容</h2>
          <p>
            検索条件はPOSTで受け、国会会議録検索システムAPIへ送ります。URL、D1、利用計測、ログへ明示的に保存しません。
          </p>
        </section>
        <section>
          <h2>短時間キャッシュ</h2>
          <p>
            同じ検索による公式APIへの重複負荷を避けるため、条件のハッシュと結果を実行中メモリだけで最大15分再利用します。永続ストレージには残しません。
          </p>
        </section>
        <section>
          <h2>発言ふせん</h2>
          <p>
            保存した短い該当箇所と書誌情報は、このブラウザのlocalStorageだけに最大60件残ります。アカウントやCookieは使いません。
          </p>
        </section>
        <section>
          <h2>利用計測</h2>
          <p>
            ランダム端末IDのハッシュ、操作名、時刻だけを35日保存します。検索語、発言者、発言ID、保存内容、外部解析、広告識別子は含みません。
          </p>
        </section>
      </div>
    </main>
  </Layout>
);

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();
app.use("*", requestId());
app.use("*", async (c, next) => {
  await next();
  c.header(
    "Content-Security-Policy",
    "default-src 'self'; base-uri 'self'; connect-src 'self'; font-src 'self'; form-action 'self'; frame-ancestors 'none'; img-src 'self' data:; object-src 'none'; script-src 'self'; style-src 'self'; upgrade-insecure-requests",
  );
  c.header("Cross-Origin-Opener-Policy", "same-origin");
  c.header("Cross-Origin-Resource-Policy", "same-origin");
  c.header("Permissions-Policy", "camera=(), geolocation=(), microphone=(), payment=(), usb=()");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("X-Request-Id", c.get("requestId"));
});

app.get("/", (c) => {
  c.header("Cache-Control", "public,max-age=60,s-maxage=300");
  return c.html(<HomePage />);
});
app.get("/guide", (c) => c.html(<GuidePage />));
app.get("/source", (c) => c.html(<SourcePage />));
app.get("/privacy", (c) => c.html(<PrivacyPage />));

app.post("/api/search", async (c) => {
  enforceSameOrigin(c);
  const search = normalizeSearch(objectPayload(await parseJson(c)));
  const validationError = validateSearch(search);
  if (validationError) throw new ApiError(validationError, 400);
  const id = c.env.NDL_GATE.idFromName("official-api");
  const response = await c.env.NDL_GATE.get(id).fetch("https://gate.internal/search", {
    body: JSON.stringify(search),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });
  if (!response.ok)
    throw new ApiError("official_api_unavailable", response.status === 503 ? 503 : 502);
  const result = await response.json<SearchResult>();
  await recordEvent(c, result.results.length ? "searched" : "no_result");
  c.header("Cache-Control", "no-store");
  return c.json(result);
});

app.post("/api/telemetry", async (c) => {
  enforceSameOrigin(c);
  const payload = objectPayload(await parseJson(c, 256));
  const name = typeof payload.name === "string" ? payload.name : "";
  if (!telemetryNames.has(name)) throw new ApiError("invalid_event", 400);
  await recordEvent(c, name);
  return c.body(null, 202);
});

app.get("/health", async (c) => {
  const database = await c.env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
  return c.json({
    api: "https://kokkai.ndl.go.jp/api/speech",
    ok: database?.ok === 1,
    service: "giji-hiroi",
  });
});

app.get("/sitemap.xml", (c) => {
  const paths = ["/", "/guide", "/source", "/privacy"];
  const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((path) => `<url><loc>${canonicalOrigin}${path}</loc></url>`).join("")}</urlset>`;
  c.header("Cache-Control", "public,max-age=3600,s-maxage=86400");
  c.header("Content-Type", "application/xml; charset=utf-8");
  return c.body(xml);
});

app.notFound((c) => {
  c.status(404);
  return c.html(
    <Layout
      canonical={`${canonicalOrigin}/404`}
      description="指定されたページは見つかりません。"
      noindex
      title="見つかりません｜議事ひろい"
    >
      <main class="not-found" id="main">
        <Chamber />
        <h1>その発言席は見つかりません</h1>
        <p>検索席へ戻って、ことばや発言者から探してください。</p>
        <a href="/">発言を拾う</a>
      </main>
    </Layout>,
  );
});

app.onError((error, c) => {
  if (error instanceof ApiError)
    return c.json({ error: error.code, requestId: c.get("requestId") }, error.status);
  console.error(
    "request_failed",
    c.get("requestId"),
    error instanceof Error ? error.message : "unknown",
  );
  return c.json({ error: "internal_error", requestId: c.get("requestId") }, 500);
});

export const scheduled = async (_event: ScheduledEvent, env: Bindings, _ctx: ExecutionContext) => {
  await env.DB.prepare("DELETE FROM product_events WHERE created_at < ?")
    .bind(nowSeconds() - 35 * 86400)
    .run();
};

type MemoryEntry = { expiresAt: number; result: SearchResult };

export class NdlGate {
  private readonly cache = new Map<string, MemoryEntry>();
  constructor(private readonly state: DurableObjectState) {}

  async fetch(request: Request) {
    if (request.method !== "POST") return new Response("method_not_allowed", { status: 405 });
    return this.state.blockConcurrencyWhile(async () => {
      const payload = (await request.json()) as Record<string, unknown>;
      const search = normalizeSearch(payload);
      if (validateSearch(search))
        return Response.json({ error: "invalid_search" }, { status: 400 });
      const key = await sha256(JSON.stringify(search));
      const cached = this.cache.get(key);
      if (cached && cached.expiresAt > Date.now()) return Response.json(cached.result);
      if (this.cache.size >= 100) this.cache.delete(this.cache.keys().next().value ?? "");

      const lastFinishedAt =
        (await this.state.storage.get<number>("last_upstream_finished_at")) ?? 0;
      const waitMilliseconds = Math.max(0, 3000 - (Date.now() - lastFinishedAt));
      if (waitMilliseconds) await new Promise((resolve) => setTimeout(resolve, waitMilliseconds));

      let data: SpeechApiResponse;
      try {
        const upstream = await fetch(buildApiUrl(search), {
          headers: {
            Accept: "application/json",
            "User-Agent": "GijiHiroi/1.0 (+https://github.com/yhay81/giji-hiroi)",
          },
        });
        if (!upstream.ok) return Response.json({ error: "upstream_failed" }, { status: 503 });
        data = await upstream.json<SpeechApiResponse>();
      } catch {
        return Response.json({ error: "upstream_failed" }, { status: 503 });
      } finally {
        await this.state.storage.put("last_upstream_finished_at", Date.now());
      }
      const results = (data.speechRecord ?? [])
        .map((record) => publicSpeech(record, search.q))
        .filter((record): record is PublicSpeech => record !== null);
      const result = { results, total: Number(data.numberOfRecords) || 0 };
      this.cache.set(key, { expiresAt: Date.now() + 15 * 60 * 1000, result });
      return Response.json(result);
    });
  }
}

export { app };
export default { fetch: app.fetch, scheduled };
