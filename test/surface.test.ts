import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("product surface", () => {
  const worker = read("src/worker.tsx");
  const domain = read("src/domain/speeches.ts");
  const client = read("public/app.js");
  const css = read("public/styles.css");
  const migration = read("migrations/0001_telemetry.sql");
  const source = read("SOURCE.md");

  it("communicates through a chamber visual system without oversized type", () => {
    expect(worker).toContain('class="chamber"');
    expect(worker).toContain('class="podium"');
    expect(worker).toContain('class="saved-box"');
    expect(client).toContain('card.className = "speech-card"');
    expect(css.toLowerCase()).not.toContain("gradient");
    expect(css).not.toMatch(/h1\s*\{[^}]*font-size:\s*(?:[4-9]\d|[1-9]\d{2})px/su);
  });

  it("keeps search conditions and speech identifiers out of telemetry and product URLs", () => {
    expect(worker).toContain('app.post("/api/search"');
    expect(worker).toContain('c.header("Cache-Control", "no-store")');
    expect(worker).not.toContain("search_query");
    expect(migration).not.toMatch(/query|speaker|speech_id|email|phone|advertising/iu);
    expect(migration).toContain("CHECK(event_name IN");
    expect(client).not.toMatch(/history\.(?:pushState|replaceState)|location\.search\s*=/u);
  });

  it("serializes official API calls and waits from response completion", () => {
    expect(worker).toContain("blockConcurrencyWhile");
    expect(worker).toContain('storage.get<number>("last_upstream_finished_at")');
    expect(worker).toContain('storage.put("last_upstream_finished_at", Date.now())');
    expect(worker).toContain("3000 - (Date.now() - lastFinishedAt)");
    expect(worker).not.toContain("last_upstream_at");
    expect(source).toContain("取得終了後から次の公式APIリクエストまで3秒以上");
  });

  it("returns only bounded short excerpts from official destinations", () => {
    expect(domain).toContain('url.searchParams.set("maximumRecords", "20")');
    expect(domain).toContain("excerptSpeech(speech, query)");
    expect(domain).toContain('url.hostname === "kokkai.ndl.go.jp"');
    expect(client).not.toContain("innerHTML");
    expect(worker).not.toContain("dangerouslySetInnerHTML");
  });

  it("uses local-only saved notes without an account layer", () => {
    expect(client).toContain("localStorage");
    expect(client).toContain("saved.slice(0, 60)");
    expect(`${worker}\n${client}`).not.toMatch(/better-auth|betterAuth/iu);
  });
});
