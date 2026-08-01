export const HOUSES = ["", "衆議院", "参議院"] as const;
export type House = (typeof HOUSES)[number];

export type SpeechSearch = {
  q: string;
  speaker: string;
  house: House;
  from: string;
  until: string;
};

export type SpeechRecord = {
  speechID: string;
  issueID: string;
  nameOfHouse: string;
  nameOfMeeting: string;
  issue: string;
  date: string;
  speechOrder: number;
  speaker: string;
  speakerYomi?: string;
  speakerGroup?: string;
  speakerPosition?: string;
  speakerRole?: string;
  speech: string;
  speechURL: string;
  meetingURL: string;
  pdfURL?: string;
};

export type PublicSpeech = Omit<SpeechRecord, "speech"> & { excerpt: string };
export type SpeechApiResponse = {
  numberOfRecords: number;
  numberOfReturn: number;
  startRecord: number;
  nextRecordPosition?: number;
  speechRecord?: SpeechRecord[];
};

const datePattern = /^\d{4}-\d{2}-\d{2}$/u;
const earliestDate = "1947-05-20";

export const normalizeText = (value: string, maximum = 80) =>
  value
    .normalize("NFKC")
    .trim()
    .replace(/[\s　]+/gu, " ")
    .slice(0, maximum);

export const normalizeDate = (value: string) => {
  const date = normalizeText(value, 10);
  if (!date) return "";
  if (!datePattern.test(date)) return "";
  const [year, month, day] = date.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() + 1 !== month ||
    parsed.getUTCDate() !== day
  )
    return "";
  return date < earliestDate ? earliestDate : date;
};

export const normalizeSearch = (input: Record<string, unknown>): SpeechSearch => {
  const q = typeof input.q === "string" ? normalizeText(input.q) : "";
  const speaker = typeof input.speaker === "string" ? normalizeText(input.speaker, 40) : "";
  const requestedHouse = typeof input.house === "string" ? input.house : "";
  const house = HOUSES.includes(requestedHouse as House) ? (requestedHouse as House) : "";
  const from = typeof input.from === "string" ? normalizeDate(input.from) : "";
  const until = typeof input.until === "string" ? normalizeDate(input.until) : "";
  return { q, speaker, house, from, until };
};

export const validateSearch = (search: SpeechSearch) => {
  if (search.q.length < 2 && search.speaker.length < 2) return "query_too_short";
  if (search.from && search.until && search.from > search.until) return "invalid_date_range";
  return "";
};

export const buildApiUrl = (search: SpeechSearch) => {
  const url = new URL("https://kokkai.ndl.go.jp/api/speech");
  if (search.q) url.searchParams.set("any", search.q);
  if (search.speaker) url.searchParams.set("speaker", search.speaker);
  if (search.house) url.searchParams.set("nameOfHouse", search.house);
  if (search.from) url.searchParams.set("from", search.from);
  if (search.until) url.searchParams.set("until", search.until);
  url.searchParams.set("maximumRecords", "20");
  url.searchParams.set("recordPacking", "json");
  return url;
};

const compactSpeech = (value: string) => value.normalize("NFKC").replace(/\s+/gu, " ").trim();

export const excerptSpeech = (speech: string, query: string, maximum = 320) => {
  const compact = compactSpeech(speech);
  if (compact.length <= maximum) return compact;
  const tokens = normalizeText(query)
    .split(" ")
    .filter((token) => token.length >= 2);
  const firstMatch = tokens
    .map((token) => compact.indexOf(token))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0];
  const start = firstMatch === undefined ? 0 : Math.max(0, firstMatch - 90);
  const prefix = start > 0 ? "…" : "";
  const suffix = start + maximum < compact.length ? "…" : "";
  const contentLength = maximum - prefix.length - suffix.length;
  const end = Math.min(compact.length, start + contentLength);
  return `${prefix}${compact.slice(start, end)}${suffix}`;
};

const officialUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "kokkai.ndl.go.jp" ? url.toString() : "";
  } catch {
    return "";
  }
};

export const publicSpeech = (record: SpeechRecord, query: string): PublicSpeech | null => {
  if (!record.speechID || !record.date || !record.speaker) return null;
  const speechURL = officialUrl(record.speechURL);
  const meetingURL = officialUrl(record.meetingURL);
  if (!speechURL || !meetingURL) return null;
  const { speech, ...metadata } = record;
  return {
    ...metadata,
    meetingURL,
    pdfURL: record.pdfURL ? officialUrl(record.pdfURL) || undefined : undefined,
    speechURL,
    excerpt: excerptSpeech(speech, query),
  };
};
