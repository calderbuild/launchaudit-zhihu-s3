import type { GlobalEvidenceItem, ReasoningEngine, ZhihuEvidenceItem } from "./types";

const ZHIHU_BASE = "https://developer.zhihu.com";
const CACHE_TTL_MS = 15 * 60 * 1000;

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const memCache = new Map<string, CacheEntry<unknown>>();

function getCache<T>(key: string): T | null {
  const hit = memCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    memCache.delete(key);
    return null;
  }
  return hit.value as T;
}

function setCache<T>(key: string, value: T, ttlMs = CACHE_TTL_MS): void {
  if (memCache.size > 200) {
    const firstKey = memCache.keys().next().value;
    if (firstKey) memCache.delete(firstKey);
  }
  memCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function getAccessSecret(): string {
  return (process.env.ZHIHU_ACCESS_SECRET || "").trim();
}

function buildHeaders(): Record<string, string> {
  const secret = getAccessSecret();
  if (!secret) {
    throw new Error("ZHIHU_ACCESS_SECRET is not configured on the server");
  }
  return {
    Authorization: `Bearer ${secret}`,
    "X-Request-Timestamp": String(Math.floor(Date.now() / 1000)),
    "Content-Type": "application/json",
  };
}

function formatUnixDate(ts: unknown): string {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return "";
  try {
    return new Date(n * 1000).toISOString().slice(0, 10);
  } catch {
    return "";
  }
}

const AGENCY_PATTERNS: { pattern: RegExp; label: string }[] = [
  { pattern: /我司可代办|提供代办|代办服务|一站式代办|全包代办/, label: "推广代办服务" },
  { pattern: /微信号|微信[:：]\s*[a-zA-Z0-9_-]{4,}|加微|咨询微信|私信领取/, label: "引流加微" },
  { pattern: /离岸专家|秘书公司|财税顾问|离岸注册代理|持牌秘书|INGSTART|美国公司注册.*代理|专业建站/i, label: "中介/机构推广" },
  { pattern: /成功率[稳高达]*\s*9[5-9]%|包过|100%\s*合规激活|三天包下/, label: "过度承诺话术" },
];

export function detectAgencySoftAd(text: string, authorName: string): { isAgency: boolean; signals: string[] } {
  const combined = `${authorName} ${text}`;
  const signals: string[] = [];
  for (const rule of AGENCY_PATTERNS) {
    if (rule.pattern.test(combined)) {
      signals.push(rule.label);
    }
  }
  return { isAgency: signals.length > 0, signals };
}

const OFFICIAL_HOSTS = new Set([
  "www.fincen.gov",
  "fincen.gov",
  "www.irs.gov",
  "irs.gov",
  "stripe.com",
  "docs.stripe.com",
  "support.stripe.com",
  "www.paddle.com",
  "paddle.com",
  "developer.paddle.com",
  "www.lemonsqueezy.com",
  "docs.lemonsqueezy.com",
  "polar.sh",
  "docs.polar.sh",
  "www.creem.io",
  "creem.io",
  "www.ird.gov.hk",
  "www.gov.hk",
  "www.cr.gov.hk",
  "www.chinatax.gov.cn",
  "fgk.chinatax.gov.cn",
  "www.safe.gov.cn",
  "support.reddithelp.com",
  "www.reddit.com",
  "reddit.com",
  "news.ycombinator.com",
]);

const LOW_QUALITY_SEO_HOSTS = [
  "bk.taobao.com",
  "hktinon.com",
  "ingstart.com",
  "hangtunggroup.com",
  "cqxunfa.com",
  "zhuanlan.zhihu.com",
  "www.zhihu.com",
];

function stripEmTags(s: string): string {
  let clean = (s || "").replace(/<\/?em>/gi, "");
  // Unwrap Stripe / help-center JSON FAQ blobs indexed verbatim by search engines
  const answerMatch = clean.match(/"answer"\s*:\s*"([\s\S]*?)(?:"\s*[,}]|$)/);
  if (clean.trim().startsWith("{") && answerMatch) {
    clean = answerMatch[1];
  }
  return clean
    .replace(/\\n|\\r|\\t/g, " ")
    .replace(/\\"/g, '"')
    .replace(/<[^>]+>/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/#{1,6}\s*/g, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function stripMarkdownToPlainText(raw: string, maxLen = 280): string {
  const withoutTables = (raw || "")
    .replace(/^\|.*\|$/gm, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*|__|~~|`/g, "")
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (withoutTables.length <= maxLen) return withoutTables;
  const cut = withoutTables.slice(0, maxLen);
  const lastPeriod = Math.max(cut.lastIndexOf("。"), cut.lastIndexOf("；"), cut.lastIndexOf("."));
  return lastPeriod > maxLen * 0.55 ? cut.slice(0, lastPeriod + 1) : `${cut}…`;
}

function extractHost(urlStr: string): string {
  try {
    return new URL(urlStr).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export async function searchZhihu(query: string, count = 6): Promise<ZhihuEvidenceItem[]> {
  const cleanQ = query.trim().slice(0, 120);
  if (!cleanQ) return [];
  const cacheKey = `zhihu:${cleanQ}:${count}`;
  const cached = getCache<ZhihuEvidenceItem[]>(cacheKey);
  if (cached) return cached;

  const url = `${ZHIHU_BASE}/api/v1/content/zhihu_search?Query=${encodeURIComponent(cleanQ)}&Count=${Math.min(10, Math.max(1, count))}`;
  const resp = await fetch(url, {
    method: "GET",
    headers: buildHeaders(),
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) {
    throw new Error(`zhihu_search HTTP ${resp.status}`);
  }
  const json = await resp.json();
  if (json.Code !== 0) {
    throw new Error(`zhihu_search Code ${json.Code}: ${json.Message || "unknown"}`);
  }
  const rawItems: Record<string, unknown>[] = json?.Data?.Items || [];
  const mapped: ZhihuEvidenceItem[] = rawItems.map((it) => {
    const title = stripEmTags(String(it.Title || ""));
    const author = String(it.AuthorName || "知乎用户");
    const contentText = stripEmTags(String(it.ContentText || ""));
    const ad = detectAgencySoftAd(`${title} ${contentText}`, author);
    return {
      title,
      author,
      voteUpCount: Number(it.VoteUpCount || 0),
      commentCount: Number(it.CommentCount || 0),
      editDate: formatUnixDate(it.EditTime),
      url: String(it.Url || ""),
      snippet: contentText.slice(0, 320),
      authorityLevel: String(it.AuthorityLevel || ""),
      isAgencySoftAd: ad.isAgency,
      agencySignals: ad.signals,
    };
  });

  // Sort genuine community practitioners ahead of agency soft ads
  mapped.sort((a, b) => {
    if (a.isAgencySoftAd !== b.isAgencySoftAd) return a.isAgencySoftAd ? 1 : -1;
    return b.voteUpCount - a.voteUpCount;
  });

  setCache(cacheKey, mapped);
  return mapped;
}

export async function searchGlobal(
  query: string,
  options?: { count?: number; filter?: string }
): Promise<GlobalEvidenceItem[]> {
  const cleanQ = query.trim().slice(0, 160);
  if (!cleanQ) return [];
  const count = Math.min(10, Math.max(1, options?.count ?? 6));
  const filter = options?.filter?.trim() || "";
  const cacheKey = `global:${cleanQ}:${count}:${filter}`;
  const cached = getCache<GlobalEvidenceItem[]>(cacheKey);
  if (cached) return cached;

  const params = new URLSearchParams({ Query: cleanQ, Count: String(count), SearchDB: "all" });
  if (filter) params.set("Filter", filter);

  const resp = await fetch(`${ZHIHU_BASE}/api/v1/content/global_search?${params.toString()}`, {
    method: "GET",
    headers: buildHeaders(),
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) {
    throw new Error(`global_search HTTP ${resp.status}`);
  }
  const json = await resp.json();
  if (json.Code !== 0) {
    throw new Error(`global_search Code ${json.Code}: ${json.Message || "unknown"}`);
  }
  const rawItems: Record<string, unknown>[] = json?.Data?.Items || [];
  const mapped: GlobalEvidenceItem[] = rawItems.map((it) => {
    const url = String(it.Url || "");
    const host = extractHost(url);
    const title = stripEmTags(String(it.Title || ""));
    const contentText = stripEmTags(String(it.ContentText || ""));
    const isOfficialPrimary = OFFICIAL_HOSTS.has(host) || host.endsWith(".gov") || host.endsWith(".gov.hk") || host.endsWith(".gov.cn");
    const isLowQualitySeo =
      LOW_QUALITY_SEO_HOSTS.some((bad) => host === bad || host.endsWith("." + bad)) ||
      detectAgencySoftAd(contentText, host).isAgency;
    return {
      title,
      host,
      editDate: formatUnixDate(it.EditTime),
      url,
      snippet: contentText.slice(0, 320),
      authorityLevel: String(it.AuthorityLevel || ""),
      isOfficialPrimary,
      isLowQualitySeo,
    };
  });

  // Prioritize official primary sources, push low-quality SEO / agency farms to bottom
  mapped.sort((a, b) => {
    if (a.isOfficialPrimary !== b.isOfficialPrimary) return a.isOfficialPrimary ? -1 : 1;
    if (a.isLowQualitySeo !== b.isLowQualitySeo) return a.isLowQualitySeo ? 1 : -1;
    return Number(b.authorityLevel || 0) - Number(a.authorityLevel || 0);
  });

  setCache(cacheKey, mapped);
  return mapped;
}

export interface QuotaSummaryItem {
  apiId: string;
  apiName: string;
  totalQuota: number;
  totalUsed: number;
  remainingQuota: number;
}

export async function fetchZhihuQuota(): Promise<QuotaSummaryItem[]> {
  const cacheKey = "quota:summary";
  const cached = getCache<QuotaSummaryItem[]>(cacheKey);
  if (cached) return cached;

  const url = `${ZHIHU_BASE}/api/v1/quota?APIIDs=zhihu_search,global_search,zhida_openai,hot_list`;
  const resp = await fetch(url, {
    method: "GET",
    headers: buildHeaders(),
    signal: AbortSignal.timeout(8000),
  });
  if (!resp.ok) throw new Error(`quota HTTP ${resp.status}`);
  const json = await resp.json();
  if (json.Code !== 0) throw new Error(`quota Code ${json.Code}`);
  const items: QuotaSummaryItem[] = (json.Data || []).map((x: Record<string, unknown>) => ({
    apiId: String(x.APIID || ""),
    apiName: String(x.APIName || ""),
    totalQuota: Number(x.TotalQuota || 0),
    totalUsed: Number(x.TotalUsed || 0),
    remainingQuota: Number(x.RemainingQuota || 0),
  }));
  setCache(cacheKey, items, 60_000);
  return items;
}

export function parseJsonObjectFromLlm(raw: string): Record<string, unknown> | null {
  if (!raw) return null;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw.trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function callDeepSeekModel(params: {
  model: "deepseek-flash" | "deepseek-v4-pro";
  systemPrompt: string;
  userPrompt: string;
}): Promise<{ text: string; engine: ReasoningEngine } | null> {
  const dsKey = (process.env.DEEPSEEK_API_KEY || "").trim();
  const dsBase = (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/$/, "");
  if (!dsKey) return null;

  try {
    const endpoint = dsBase.endsWith("/v1") ? `${dsBase}/chat/completions` : `${dsBase}/v1/chat/completions`;
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${dsKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: params.model,
        temperature: 0.2,
        messages: [
          { role: "system", content: params.systemPrompt },
          { role: "user", content: params.userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(18000),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const content = json?.choices?.[0]?.message?.content;
    if (typeof content === "string" && content.trim().length > 10) {
      return {
        text: content.trim(),
        engine: params.model === "deepseek-v4-pro" ? "deepseek_v4_pro" : "deepseek_flash",
      };
    }
  } catch {
    // Fall through cleanly to next engine
  }
  return null;
}

async function callZhidaModel(params: {
  systemPrompt: string;
  userPrompt: string;
}): Promise<{ text: string; engine: ReasoningEngine } | null> {
  if (!getAccessSecret()) return null;
  try {
    const resp = await fetch(`${ZHIHU_BASE}/v1/chat/completions`, {
      method: "POST",
      headers: buildHeaders(),
      body: JSON.stringify({
        model: "zhida-fast-1p5",
        stream: false,
        messages: [
          { role: "system", content: params.systemPrompt },
          { role: "user", content: params.userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(18000),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const content = json?.choices?.[0]?.message?.content;
    if (typeof content === "string" && content.trim().length > 10) {
      return { text: content.trim(), engine: "zhida" };
    }
  } catch {
    // Fall through cleanly
  }
  return null;
}

/**
 * Primary structured reasoning uses DeepSeek (`deepseek-flash` by default, compatible with
 * the hackathon DeepSeek key), with clean fallback to Zhihu Zhida (`zhida-fast-1p5`) and
 * finally `deterministic_only`. All results are cached in memory for 15 minutes.
 */
export async function callReasoningEngine(params: {
  cacheKey: string;
  systemPrompt: string;
  userPrompt: string;
  preferredModel?: "deepseek-flash" | "deepseek-v4-pro";
  skipZhida?: boolean;
  preferZhida?: boolean;
}): Promise<{ text: string; engine: ReasoningEngine }> {
  const cached = getCache<{ text: string; engine: ReasoningEngine }>(params.cacheKey);
  if (cached) return cached;

  const model = params.preferredModel || "deepseek-flash";

  if (params.preferZhida && !params.skipZhida) {
    const zhidaRes = await callZhidaModel(params);
    if (zhidaRes) {
      setCache(params.cacheKey, zhidaRes);
      return zhidaRes;
    }
  }

  const dsRes = await callDeepSeekModel({
    model,
    systemPrompt: params.systemPrompt,
    userPrompt: params.userPrompt,
  });
  if (dsRes) {
    setCache(params.cacheKey, dsRes);
    return dsRes;
  }

  if (!params.preferZhida && !params.skipZhida) {
    const zhidaRes = await callZhidaModel(params);
    if (zhidaRes) {
      setCache(params.cacheKey, zhidaRes);
      return zhidaRes;
    }
  }

  return { text: "", engine: "deterministic_only" };
}
