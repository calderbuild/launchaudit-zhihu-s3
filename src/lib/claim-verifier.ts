import type {
  ClaimCounterPoint,
  ClaimVerifyResponse,
  GlobalEvidenceItem,
  VerdictStatus,
  ZhihuEvidenceItem,
} from "./types";
import {
  callReasoningEngine,
  parseJsonObjectFromLlm,
  searchGlobal,
  searchZhihu,
  stripMarkdownToPlainText,
} from "./zhihu-api";

interface TopicRouting {
  globalQuery: string;
  hostFilter?: string;
}

function routeTopicQueries(claim: string): TopicRouting {
  const c = claim.toLowerCase();
  if (/boi|fincen|受益所有权|实益所有权/.test(c)) {
    return {
      globalQuery: "FinCEN beneficial ownership reporting requirements U.S. domestic companies exempt 2025 2026",
      hostFilter: 'host=="www.fincen.gov" OR host=="fincen.gov"',
    };
  }
  if (/5472|零营收|免税州|1120|报税|irs/.test(c)) {
    return {
      globalQuery: "IRS Form 5472 foreign-owned US disregarded entity 25000 penalty instructions",
      hostFilter: 'host=="www.irs.gov" OR host=="irs.gov"',
    };
  }
  if (/paddle|lemon\s*squeezy|mor|creem|polar/.test(c)) {
    return {
      globalQuery: "Paddle acceptable use policy refund requirements Merchant of Record SaaS",
      hostFilter: 'host=="www.paddle.com" OR host=="paddle.com" OR host=="www.lemonsqueezy.com"',
    };
  }
  if (/stripe|llc|ein|虚拟地址|华美|ssn/.test(c)) {
    return {
      globalQuery: "Stripe verification requirements business address prohibited businesses non-US",
      hostFilter: 'host=="stripe.com" OR host=="support.stripe.com" OR host=="docs.stripe.com"',
    };
  }
  if (/香港|港卡|审计|ird|利得税/.test(c)) {
    return {
      globalQuery: "Hong Kong limited company profits tax return annual audit filing requirements",
      hostFilter: 'host=="www.ird.gov.hk" OR host=="www.gov.hk"',
    };
  }
  if (/结汇|5万|五万|crs|境外所得|个税|冻卡/.test(c)) {
    return {
      globalQuery: "财政部 税务总局 关于境外所得有关个人所得税政策的公告",
      hostFilter: 'host=="www.chinatax.gov.cn" OR host=="www.safe.gov.cn"',
    };
  }
  if (/reddit|product\s*hunt|shadowban|冷启动/.test(c)) {
    return {
      globalQuery: "Reddit content moderation spam self-promotion rules appeals",
      hostFilter: 'host=="support.reddithelp.com" OR host=="www.producthunt.com"',
    };
  }
  return {
    globalQuery: `${claim.slice(0, 80)} official policy 2025 2026`,
  };
}

function sanitizeCounterPoints(raw: unknown): ClaimCounterPoint[] {
  if (!Array.isArray(raw)) return [];
  const out: ClaimCounterPoint[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const point = stripMarkdownToPlainText(String(obj.point || ""), 90);
    const source = stripMarkdownToPlainText(String(obj.source || ""), 60);
    const date = stripMarkdownToPlainText(String(obj.date || "未标注"), 30);
    const implication = stripMarkdownToPlainText(String(obj.implication || ""), 120);
    if (point && source && implication) {
      out.push({ point, source, date: date || "未标注", implication });
    }
    if (out.length >= 4) break;
  }
  return out;
}

function buildDeterministicCounterPoints(
  zhihu: ZhihuEvidenceItem[],
  globalItems: GlobalEvidenceItem[]
): ClaimCounterPoint[] {
  const pts: ClaimCounterPoint[] = [];
  for (const g of globalItems.filter((x) => x.isOfficialPrimary).slice(0, 2)) {
    pts.push({
      point: g.title.slice(0, 70),
      source: g.host,
      date: g.editDate || "未标注",
      implication: g.snippet.slice(0, 95) || "请以该官方一手原文为准核对最新适用条件。",
    });
  }
  for (const z of zhihu.filter((x) => !x.isAgencySoftAd).slice(0, 1)) {
    pts.push({
      point: z.title.slice(0, 70),
      source: `知乎 · ${z.author}`,
      date: z.editDate || "未标注",
      implication: z.snippet.slice(0, 95) || "社区一线实测经验，建议与海外官方原文交叉复核。",
    });
  }
  return pts;
}

function sanitizeVerdict(v: unknown): VerdictStatus {
  const s = String(v || "").toUpperCase();
  if (s === "VALID" || s === "OUTDATED" || s === "CAVEAT" || s === "UNVERIFIED") return s;
  return "CAVEAT";
}

function hasKnownOverseasTopic(claim: string): boolean {
  return /boi|fincen|受益所有权|5472|零营收|免税州|1120|irs|paddle|lemon\s*squeezy|mor|creem|polar|stripe|llc|ein|虚拟地址|ssn|香港|港卡|审计|ird|利得税|结汇|5万|五万|crs|境外所得|个税|reddit|product\s*hunt|shadowban/i.test(
    claim
  );
}

/**
 * Checks whether the retrieved evidence actually mentions distinctive entities/keywords
 * from an unrouted/out-of-domain claim, preventing unrelated generic articles from forcing a verdict.
 */
function hasMeaningfulEvidenceOverlap(
  claim: string,
  zhihu: ZhihuEvidenceItem[],
  globalItems: GlobalEvidenceItem[]
): boolean {
  if (hasKnownOverseasTopic(claim)) return true;

  // Extract distinctive English tokens (>=4 chars) and Chinese n-grams (non-generic stop terms)
  const genericTerms = new Set([
    "独立开发",
    "开发者",
    "数字游民",
    "签证",
    "补贴",
    "政策",
    "推出",
    "专项",
    "免税",
    "软件",
    "出海",
    "2025",
    "2026",
  ]);

  const rawTokens: string[] = [];
  const enTokens = claim.toLowerCase().match(/[a-z]{4,}/g) || [];
  for (const t of enTokens) {
    if (!["with", "from", "that", "this", "official", "policy"].includes(t)) rawTokens.push(t);
  }
  const zhChunks = claim.match(/[\u4e00-\u9fa5]{2,}/g) || [];
  for (const chunk of zhChunks) {
    // Capture 2-3 char proper-noun prefixes (like 南极洲, 麦克默多)
    for (let i = 0; i <= chunk.length - 3; i += 2) {
      const sub = chunk.slice(i, i + 3);
      if (![...genericTerms].some((g) => sub.includes(g) || g.includes(sub))) {
        rawTokens.push(sub);
      }
    }
  }

  const corpus = [
    ...zhihu.map((z) => `${z.title} ${z.snippet}`),
    ...globalItems.map((g) => `${g.title} ${g.snippet}`),
  ]
    .join(" ")
    .toLowerCase();

  const distinctive = [...new Set(rawTokens)];
  if (distinctive.length === 0) return globalItems.some((g) => g.isOfficialPrimary);

  // Require at least 1 official primary source OR >= 2 distinctive claim phrases appearing together in one item
  const hasOfficialHit = globalItems.some(
    (g) => g.isOfficialPrimary && distinctive.some((tok) => `${g.title} ${g.snippet}`.toLowerCase().includes(tok))
  );
  if (hasOfficialHit) return true;

  const singleItemMultiHit = [...zhihu, ...globalItems].some((item) => {
    const text = `${item.title} ${item.snippet}`.toLowerCase();
    const hits = distinctive.filter((tok) => text.includes(tok));
    return hits.length >= 2;
  });
  return singleItemMultiHit && corpus.length > 0;
}

export async function verifyOverseasClaim(rawClaim: string): Promise<ClaimVerifyResponse> {
  const claim = (rawClaim || "").trim().slice(0, 500);
  if (claim.length < 4) {
    throw new Error("请输入至少 4 个字的出海攻略说法或疑问");
  }

  const route = routeTopicQueries(claim);
  const zhihuQuery =
    claim.length <= 24 && hasKnownOverseasTopic(claim) ? `独立开发者 出海 ${claim}` : claim.slice(0, 60);

  const [zhRes, glRes] = await Promise.allSettled([
    searchZhihu(zhihuQuery, 6),
    searchGlobal(route.globalQuery, { count: 5, filter: route.hostFilter }),
  ]);

  const zhihuEvidence: ZhihuEvidenceItem[] = zhRes.status === "fulfilled" ? zhRes.value : [];
  let globalEvidence: GlobalEvidenceItem[] = glRes.status === "fulfilled" ? glRes.value : [];

  // Fallback global search without strict host filter if host-filtered query returned 0
  if (globalEvidence.length === 0 && route.hostFilter) {
    try {
      globalEvidence = await searchGlobal(route.globalQuery, { count: 5 });
    } catch {
      globalEvidence = [];
    }
  }

  const agencyFilteredCount = zhihuEvidence.filter((z) => z.isAgencySoftAd).length;
  const agencyRatioPct =
    zhihuEvidence.length > 0 ? Math.round((agencyFilteredCount / zhihuEvidence.length) * 100) : 0;
  const cleanZhihu = zhihuEvidence.filter((z) => !z.isAgencySoftAd);
  const officialGlobal = globalEvidence.filter((g) => !g.isLowQualitySeo);
  const primaryOfficialGlobal = globalEvidence.filter((g) => g.isOfficialPrimary);
  const officialPrimaryCount = primaryOfficialGlobal.length;

  const hasRelevantEvidence = hasMeaningfulEvidenceOverlap(claim, cleanZhihu, officialGlobal);

  // Honest UNVERIFIED branch (never fabricate verdicts when evidence is missing or off-topic)
  if ((zhihuEvidence.length === 0 && officialGlobal.length === 0) || !hasRelevantEvidence) {
    return {
      verifiedAt: new Date().toISOString(),
      claim,
      verdict: "UNVERIFIED",
      verdictHeadline: "证据不足 · 需人工核验",
      staleDelta:
        "本次在知乎社区与海外官方权威域中均未检索到直接针对该具体主张的近期一手原文（仅召回泛话题或百科条目），为防止 AI 脑补编造法条，系统拒绝强行裁决。",
      actionableAdvice:
        "建议将问题拆窄到具体国家、支付通道或官方税表编号（如 Stripe、Paddle、FinCEN BOI、IRS Form 5472、香港 IRD）后重查，或直接核对对应监管机构官网。",
      counterEvidencePoints: [],
      zhihuEvidence,
      globalEvidence,
      agencyFilteredCount,
      agencyRatioPct,
      officialPrimaryCount,
      reasoningEngine: "deterministic_only",
      cached: false,
      honestNote: "严格遵守零幻觉原则：未命中与该具体主张直接匹配的官方或一手证据时，诚实输出「证据不足」。",
    };
  }

  const sysPrompt = `你是「出海对账台 LaunchAudit」的对抗式事实核查引擎，专门帮中国独立开发者识别过时的出海攻略和离岸代办软文误导。
严格基于下方提供的【知乎检索结果】与【海外权威检索结果】判断用户粘贴的说法，只输出一个合法 JSON 对象，不要附加任何 Markdown 代码块以外的解释：
{
  "verdict": "VALID" | "OUTDATED" | "CAVEAT" | "UNVERIFIED",
  "verdictHeadline": "18字以内的白话裁决标题",
  "staleDelta": "2-3句纯文本，精准对比中文旧攻略/中介话术与最新海外官方/一线实测的差异，必须点名具体机构、税表或日期，不编造未出现的数据",
  "actionableAdvice": "2句纯文本，给中国独立开发者此刻可直接执行的避坑与核验动作",
  "counterEvidencePoints": [
    {
      "point": "被反驳、修正或加前提的具体子论点（15-35字）",
      "source": "直接引用下方出现的机构域名或知乎作者（如 www.fincen.gov / www.irs.gov / 知乎·XXX）",
      "date": "对应证据中的具体日期（无日期写 未标注）",
      "implication": "对独立开发者的直接成本或合规后果（20-50字）"
    }
  ]
}
硬性规则：
- 若证据明确显示该说法已被 2025/2026 新规推翻（例如 FinCEN 已免除美国本土 LLC 的 BOI 申报），判 OUTDATED；
- 若说法遗漏高危前提或隐性成本（例如免税州零税却漏报 Form 5472 $25,000 罚单，或中介吹嘘 98% 过 Stripe），判 CAVEAT；
- counterEvidencePoints 提炼 2-3 条最扎实的交叉反证，严格只引用下方已出现的机构、日期与事实，严禁脑补未提供的 URL 或数字；
- 若所给证据不足以支撑该具体主张，必须诚实判 UNVERIFIED。`;

  const userPrompt = `待核查说法：${claim}

【知乎社区检索结果（共 ${zhihuEvidence.length} 条，其中疑似中介软文 ${agencyFilteredCount} 条 / 占比 ${agencyRatioPct}%）】：
${zhihuEvidence
  .slice(0, 5)
  .map(
    (z, idx) =>
      `${idx + 1}. [${z.isAgencySoftAd ? "疑似中介软文:" + z.agencySignals.join("/") : "社区内容"}] (${z.editDate || "日期未知"}, ${z.voteUpCount}赞) ${z.author}《${z.title}》：${z.snippet}`
  )
  .join("\n") || "无"}

【海外/官方全网检索结果（其中官方一手源 ${officialPrimaryCount} 条）】：
${officialGlobal
  .slice(0, 5)
  .map(
    (g, idx) =>
      `${idx + 1}. [${g.isOfficialPrimary ? "官方一手源" : "外部源"} ${g.host}] (${g.editDate || "日期未知"}, 权威度${g.authorityLevel}) 《${g.title}》：${g.snippet}`
  )
  .join("\n") || "无"}`;

  let reasoning = await callReasoningEngine({
    cacheKey: `claim-verify-v2:${claim.toLowerCase().slice(0, 120)}`,
    systemPrompt: sysPrompt,
    userPrompt,
    preferredModel: "deepseek-flash",
  });

  let parsed = parseJsonObjectFromLlm(reasoning.text);

  // If primary call returned non-JSON prose, retry once on Zhida or DeepSeek Flash
  if (!parsed && reasoning.engine === "zhida") {
    const dsRes = await callReasoningEngine({
      cacheKey: `claim-verify-v2-ds:${claim.toLowerCase().slice(0, 120)}`,
      systemPrompt: sysPrompt,
      userPrompt,
      preferredModel: "deepseek-flash",
      skipZhida: true,
    });
    const dsParsed = parseJsonObjectFromLlm(dsRes.text);
    if (dsParsed) {
      reasoning = dsRes;
      parsed = dsParsed;
    }
  }

  if (parsed) {
    const counterPoints = sanitizeCounterPoints(parsed.counterEvidencePoints);
    return {
      verifiedAt: new Date().toISOString(),
      claim,
      verdict: sanitizeVerdict(parsed.verdict),
      verdictHeadline: stripMarkdownToPlainText(String(parsed.verdictHeadline || "已完成双源对撞核查"), 42),
      staleDelta: stripMarkdownToPlainText(
        String(parsed.staleDelta || "请对照下方知乎实测与海外官方一手原文核对差异。"),
        320
      ),
      actionableAdvice: stripMarkdownToPlainText(
        String(parsed.actionableAdvice || "请优先核对官方一手页面并避开带利益冲突的代办承诺。"),
        240
      ),
      counterEvidencePoints:
        counterPoints.length > 0 ? counterPoints : buildDeterministicCounterPoints(zhihuEvidence, officialGlobal),
      zhihuEvidence,
      globalEvidence,
      agencyFilteredCount,
      agencyRatioPct,
      officialPrimaryCount,
      reasoningEngine: reasoning.engine,
      cached: false,
      honestNote:
        agencyFilteredCount > 0
          ? `已在知乎结果中自动识别并折叠降权 ${agencyFilteredCount}/${zhihuEvidence.length} 条疑似离岸代办软文（污染率 ${agencyRatioPct}%），优先对齐 ${officialPrimaryCount} 条海外官方一手源。`
          : `结论严格基于本次实时召回的 ${zhihuEvidence.length} 条知乎内容与 ${officialPrimaryCount} 条海外官方一手源生成，所有出处均可点击复核。`,
    };
  }

  // Deterministic fallback when both LLMs unavailable or unparseable
  const isBoi =
    /boi|fincen/i.test(claim) &&
    officialGlobal.some((g) => /ends beneficial ownership|exempt/i.test(`${g.title} ${g.snippet}`));
  const is5472 = /免税州|零营收|不用报税|5472/.test(claim);

  const detVerdict: VerdictStatus = isBoi
    ? "OUTDATED"
    : is5472 || agencyFilteredCount > 0
      ? "CAVEAT"
      : cleanZhihu.length > 0 && primaryOfficialGlobal.length > 0
        ? "CAVEAT"
        : "UNVERIFIED";

  return {
    verifiedAt: new Date().toISOString(),
    claim,
    verdict: detVerdict,
    verdictHeadline: isBoi
      ? "已过时：FinCEN 已免除美本土实体 BOI"
      : is5472
        ? "高危隐性坑：零营收也常须报 Form 5472"
        : detVerdict === "UNVERIFIED"
          ? "证据不足 · 需人工核验"
          : "存在条件前提与实操风险，请对照双源原文",
    staleDelta: isBoi
      ? "中文代理站仍在宣传 2026 年美国 LLC 强制 BOI 申报，但美国财政部 FinCEN 官方公告已永久免除美国本土设立实体的 BOI 申报义务。"
      : is5472
        ? "免税州仅免州所得税；外资单人 LLC 若当年存在股东垫付或关联交易，漏报 IRS Form 5472 起步罚款高达 $25,000。"
        : "已为你并行拉取知乎社区实测与海外权威源原文，当前处于规则引擎降级模式，请直接对照下方双栏原文判断。",
    actionableAdvice: "优先点击右侧海外官方一手链接核对生效日期，同时避开标注为「疑似中介软文」的推广话术。",
    counterEvidencePoints: buildDeterministicCounterPoints(zhihuEvidence, officialGlobal),
    zhihuEvidence,
    globalEvidence,
    agencyFilteredCount,
    agencyRatioPct,
    officialPrimaryCount,
    reasoningEngine: "deterministic_only",
    cached: false,
    honestNote: "本次推理层触发规则兜底，已保留完整原始双源检索证据供直接核验，绝不编造结论。",
  };
}
