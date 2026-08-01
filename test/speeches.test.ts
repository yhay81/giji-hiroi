import { describe, expect, it } from "vitest";

import {
  buildApiUrl,
  excerptSpeech,
  normalizeDate,
  normalizeSearch,
  normalizeText,
  publicSpeech,
  type SpeechRecord,
  validateSearch,
} from "../src/domain/speeches";

const record = (overrides: Partial<SpeechRecord> = {}): SpeechRecord => ({
  speechID: "122115007X01320260707_119",
  issueID: "122115007X01320260707",
  nameOfHouse: "参議院",
  nameOfMeeting: "内閣委員会",
  issue: "第十三号",
  date: "2026-07-07",
  speechOrder: 119,
  speaker: "山田太郎",
  speakerGroup: "会派",
  speech: "生成AIについて申し上げます。国民への分かりやすい説明が必要です。",
  speechURL: "https://kokkai.ndl.go.jp/txt/example/119",
  meetingURL: "https://kokkai.ndl.go.jp/txt/example",
  pdfURL: "https://kokkai.ndl.go.jp/simple/detailPDF?minId=example",
  ...overrides,
});

describe("speech search domain", () => {
  it("normalizes Japanese search text and allowlisted houses", () => {
    expect(normalizeText("  生成ＡＩ　 政策  ")).toBe("生成AI 政策");
    expect(normalizeSearch({ q: " 生成ＡＩ ", speaker: " 山田　太郎 ", house: "参議院" })).toEqual({
      q: "生成AI",
      speaker: "山田 太郎",
      house: "参議院",
      from: "",
      until: "",
    });
    expect(normalizeSearch({ q: "政策", house: "国会" }).house).toBe("");
  });

  it("accepts real calendar dates and rejects impossible ones", () => {
    expect(normalizeDate("2024-02-29")).toBe("2024-02-29");
    expect(normalizeDate("2026-02-29")).toBe("");
    expect(normalizeDate("2026-02-31")).toBe("");
    expect(normalizeDate("1947-01-01")).toBe("1947-05-20");
  });

  it("requires a useful word or speaker and an ordered date range", () => {
    expect(validateSearch(normalizeSearch({ q: "a" }))).toBe("query_too_short");
    expect(validateSearch(normalizeSearch({ speaker: "山田" }))).toBe("");
    expect(
      validateSearch(normalizeSearch({ q: "政策", from: "2026-07-02", until: "2026-07-01" })),
    ).toBe("invalid_date_range");
  });

  it("builds a bounded official API request", () => {
    const url = buildApiUrl(
      normalizeSearch({
        q: "生成AI",
        speaker: "山田太郎",
        house: "参議院",
        from: "2025-01-01",
        until: "2026-07-31",
      }),
    );
    expect(url.origin).toBe("https://kokkai.ndl.go.jp");
    expect(url.pathname).toBe("/api/speech");
    expect(url.searchParams.get("any")).toBe("生成AI");
    expect(url.searchParams.get("speaker")).toBe("山田太郎");
    expect(url.searchParams.get("nameOfHouse")).toBe("参議院");
    expect(url.searchParams.get("maximumRecords")).toBe("20");
    expect(url.searchParams.get("recordPacking")).toBe("json");
  });

  it("returns a relevant excerpt no longer than the stated limit", () => {
    const speech = `${"前置き。".repeat(90)}生成AIの利用について議論します。${"後段。".repeat(90)}`;
    const excerpt = excerptSpeech(speech, "生成AI");
    expect(excerpt).toContain("生成AI");
    expect(excerpt).toHaveLength(320);
    expect(excerpt.startsWith("…")).toBe(true);
    expect(excerpt.endsWith("…")).toBe(true);
  });

  it("drops the full speech and refuses non-official destinations", () => {
    const safe = publicSpeech(record(), "生成AI");
    expect(safe).not.toBeNull();
    expect(safe).not.toHaveProperty("speech");
    expect(safe?.excerpt).toContain("生成AI");
    expect(safe?.speechURL).toMatch(/^https:\/\/kokkai\.ndl\.go\.jp\//u);

    expect(publicSpeech(record({ speechURL: "https://example.com/fake" }), "生成AI")).toBeNull();
    expect(publicSpeech(record({ pdfURL: "https://example.com/fake.pdf" }), "生成AI")?.pdfURL).toBe(
      undefined,
    );
  });
});
