import * as cheerio from "cheerio";
import type {
  AuditCheckItem,
  FounderProfile,
  GeneratedPatch,
  PageCrawlSnapshot,
  SiteAuditResponse,
} from "./types";
import { callReasoningEngine, searchGlobal, searchZhihu, stripMarkdownToPlainText } from "./zhihu-api";

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^0\./,
  /^\[?::1\]?$/,
  /^\[?fe80:/i,
  /^\[?fc00:/i,
  /^\[?fd/i,
  /\.local$/i,
  /\.internal$/i,
];

export function validatePublicUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return { ok: false, error: "请输入产品官网 URL" };
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProto);
  } catch {
    return { ok: false, error: "URL 格式不正确，请输入如 https://example.com" };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "仅支持 http 或 https 公网链接" };
  }
  const host = parsed.hostname.toLowerCase();
  if (!host.includes(".") || PRIVATE_HOST_PATTERNS.some((p) => p.test(host))) {
    return { ok: false, error: "出于安全限制，不允许抓取内网或本机地址" };
  }
  return { ok: true, url: parsed };
}

async function fetchHtmlSnapshot(
  url: string,
  role: PageCrawlSnapshot["role"]
): Promise<{ snapshot: PageCrawlSnapshot; html: string; bodyText: string }> {
  try {
    const resp = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; LaunchAuditBot/1.0; +https://hackathon-s3.event.zhihu.com)",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(7000),
    });

    const contentType = resp.headers.get("content-type") || "";
    if (!resp.ok) {
      return {
        html: "",
        bodyText: "",
        snapshot: {
          role,
          url: resp.url || url,
          status: resp.status,
          ok: false,
          blockedReason: resp.status === 403 || resp.status === 429 ? "触发反爬或访问拦截" : `HTTP ${resp.status}`,
          title: "",
          textLength: 0,
          excerpt: "",
        },
      };
    }
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml")) {
      return {
        html: "",
        bodyText: "",
        snapshot: {
          role,
          url: resp.url || url,
          status: resp.status,
          ok: false,
          blockedReason: "非 HTML 页面",
          title: "",
          textLength: 0,
          excerpt: "",
        },
      };
    }

    const html = (await resp.text()).slice(0, 350_000);
    const spacedHtml = html
      .replace(/<\/(p|div|li|h[1-6]|td|th|tr|section|article|header|footer|a|span|dt|dd)>/gi, "</$1> ")
      .replace(/<br\s*\/?>/gi, " ");
    const $ = cheerio.load(spacedHtml);
    $("script, style, noscript, svg").remove();
    const title = $("title").first().text().replace(/\s+/g, " ").trim().slice(0, 120);
    const bodyText = $("body").text().replace(/\s+/g, " ").trim();

    const looksLikeChallenge =
      /just a moment|attention required|verify you are human|cf-browser-verification|captcha/i.test(
        `${title} ${bodyText.slice(0, 500)}`
      );

    if (looksLikeChallenge) {
      return {
        html: "",
        bodyText: "",
        snapshot: {
          role,
          url: resp.url || url,
          status: resp.status,
          ok: false,
          blockedReason: "检测到 Cloudflare/人机验证页（不绕过反爬，请使用下方手动粘贴文本模式）",
          title,
          textLength: 0,
          excerpt: "",
        },
      };
    }

    return {
      html,
      bodyText: bodyText.slice(0, 60_000),
      snapshot: {
        role,
        url: resp.url || url,
        status: resp.status,
        ok: true,
        title,
        textLength: bodyText.length,
        excerpt: bodyText.slice(0, 600),
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "抓取超时";
    return {
      html: "",
      bodyText: "",
      snapshot: {
        role,
        url,
        status: null,
        ok: false,
        blockedReason: msg.includes("abort") || msg.includes("timeout") ? "页面响应超时（>7s）" : `连接失败：${msg.slice(0, 60)}`,
        title: "",
        textLength: 0,
        excerpt: "",
      },
    };
  }
}

function discoverSubpageUrls(origin: string, homeHtml: string): Record<Exclude<PageCrawlSnapshot["role"], "home">, string> {
  const defaults: Record<Exclude<PageCrawlSnapshot["role"], "home">, string> = {
    pricing: `${origin}/pricing`,
    terms: `${origin}/terms`,
    privacy: `${origin}/privacy`,
    refund: `${origin}/refund`,
    about: `${origin}/about`,
  };

  if (!homeHtml) return defaults;
  const $ = cheerio.load(homeHtml);
  const found: Partial<Record<Exclude<PageCrawlSnapshot["role"], "home">, string>> = {};

  $("a[href]").each((_, el) => {
    const rawHref = ($(el).attr("href") || "").trim();
    const linkText = $(el).text().trim().toLowerCase();
    if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("javascript:")) return;
    let abs: string;
    try {
      const u = new URL(rawHref, origin);
      if (u.origin !== origin) return;
      abs = u.toString();
    } catch {
      return;
    }
    const combined = `${abs.toLowerCase()} ${linkText}`;
    if (!found.pricing && /pricing|plans|价格|定价|订阅/.test(combined)) found.pricing = abs;
    if (!found.refund && /refund|cancel|return-policy|退款|退订/.test(combined)) found.refund = abs;
    if (!found.terms && /terms|tos|legal\/terms|服务条款|使用条款/.test(combined)) found.terms = abs;
    if (!found.privacy && /privacy|隐私/.test(combined)) found.privacy = abs;
    if (!found.about && /about|contact|company|关于|联系/.test(combined)) found.about = abs;
  });

  return {
    pricing: found.pricing || defaults.pricing,
    terms: found.terms || defaults.terms,
    privacy: found.privacy || defaults.privacy,
    refund: found.refund || defaults.refund,
    about: found.about || defaults.about,
  };
}

function buildPatches(
  siteName: string,
  origin: string,
  checks: AuditCheckItem[],
  processor: FounderProfile["targetProcessor"]
): GeneratedPatch[] {
  const patches: GeneratedPatch[] = [];
  const today = new Date().toISOString().slice(0, 10);
  const domain = origin.replace(/^https?:\/\//, "");
  const isPaddle = processor === "paddle";

  const needsRefund = checks.find((c) => c.id === "refund_policy" && (c.status === "FAIL" || c.status === "WARN"));
  if (needsRefund) {
    patches.push({
      id: "patch-refund",
      filename: "refund-policy.md",
      title: `退款与取消政策补丁（适配 ${isPaddle ? "Paddle 14 天强审" : "Stripe / MoR 审核"}）`,
      reason: needsRefund.finding,
      markdown: `# Refund & Cancellation Policy

Last updated: ${today}

## 1. Subscription Cancellation
You may cancel your ${siteName} (${domain}) subscription at any time from your account billing portal. Your access will continue through the end of your current billing period, and you will not be charged again after cancellation.

## 2. Refund Eligibility
${
  isPaddle
    ? `In compliance with Paddle's Buyer Terms, customers may request a full refund within **14 calendar days** of the initial purchase date without giving a reason. Refunds are processed back to the original payment method within 5–10 business days.`
    : `If ${siteName} does not work as described or you experience a billing error, please contact us within **14 days** of purchase for a full refund review. Approved refunds are returned to your original payment method within 5–10 business days.`
}

## 3. How to Request a Refund
Email **[REPLACE_WITH_SUPPORT_EMAIL@${domain}]** with your account email and order/invoice ID. We respond to all billing requests within 2 business days.

## 4. Operator Information
Operated by: **[REPLACE_WITH_LEGAL_ENTITY_OR_OPERATOR_NAME]**
Support Email: **[REPLACE_WITH_SUPPORT_EMAIL@${domain}]**
Website: ${origin}
`,
    });
  }

  const needsTerms = checks.find((c) => c.id === "terms_of_service" && (c.status === "FAIL" || c.status === "WARN"));
  if (needsTerms) {
    patches.push({
      id: "patch-terms",
      filename: "terms-of-service.md",
      title: "服务条款补丁（含 AI 输出免责与禁止滥用条款）",
      reason: needsTerms.finding,
      markdown: `# Terms of Service

Last updated: ${today}

Welcome to **${siteName}** (${origin}), operated by **[REPLACE_WITH_LEGAL_ENTITY_OR_OPERATOR_NAME]** ("we", "us").

## 1. Service Description
${siteName} provides software tools and AI-assisted workflows as described on ${origin}. Features, usage limits, and pricing tiers are transparently listed on our Pricing page (${origin}/pricing).

## 2. Billing, Auto-Renewal & Cancellation
Paid plans renew automatically at the end of each billing cycle unless canceled prior to renewal. You can cancel anytime via the billing settings page or by emailing **[REPLACE_WITH_SUPPORT_EMAIL@${domain}]**. Refunds are governed by our Refund Policy (${origin}/refund).

## 3. Acceptable Use & AI Disclaimer
You agree not to use ${siteName} for unlawful, fraudulent, deceptive, or rights-infringing activity. AI-generated outputs are provided for informational assistance only and do not constitute legal, tax, financial, or medical advice.

## 4. Contact
For legal notices or billing questions, contact **[REPLACE_WITH_SUPPORT_EMAIL@${domain}]**.
`,
    });
  }

  const needsPrivacy = checks.find((c) => c.id === "privacy_policy" && (c.status === "FAIL" || c.status === "WARN"));
  if (needsPrivacy) {
    patches.push({
      id: "patch-privacy",
      filename: "privacy-policy.md",
      title: "隐私政策补丁（明确支付商与数据删除通道）",
      reason: needsPrivacy.finding,
      markdown: `# Privacy Policy

Last updated: ${today}

**${siteName}** (${origin}), operated by **[REPLACE_WITH_LEGAL_ENTITY_OR_OPERATOR_NAME]**, respects your privacy.

## 1. Data We Collect
- Account & contact details you provide (such as email address).
- Billing metadata processed securely by our payment provider (**${processor.toUpperCase()}**). We never store full payment card numbers on our servers.
- Product usage logs required to operate, secure, and improve the service.

## 2. Third-Party Processors
We share only the minimum data necessary with infrastructure, AI model, and payment providers to deliver the service.

## 3. Data Deletion & Contact
You may request export or deletion of your account data at any time by emailing **[REPLACE_WITH_SUPPORT_EMAIL@${domain}]**.
`,
    });
  }

  return patches;
}

export async function runSiteAudit(params: {
  rawUrl: string;
  profile: FounderProfile;
  manualText?: string;
}): Promise<SiteAuditResponse> {
  const valid = validatePublicUrl(params.rawUrl);
  if (!valid.ok) {
    throw new Error(valid.error);
  }
  const targetUrl = valid.url.toString();
  const origin = valid.url.origin;
  const host = valid.url.hostname;

  // Step 1: Real homepage crawl
  const homeRes = await fetchHtmlSnapshot(targetUrl, "home");
  const subUrls = discoverSubpageUrls(origin, homeRes.html);

  // Step 2: Concurrent crawl of legal & pricing pages (only if homepage didn't hard-fail with DNS/timeout)
  const subRoles: Exclude<PageCrawlSnapshot["role"], "home">[] = ["pricing", "terms", "privacy", "refund", "about"];
  const subResults = await Promise.all(subRoles.map((role) => fetchHtmlSnapshot(subUrls[role], role)));

  const allResults = [homeRes, ...subResults];
  const pages: PageCrawlSnapshot[] = allResults.map((r) => r.snapshot);
  const manualText = (params.manualText || "").trim();
  const usedManualFallback = manualText.length >= 40;

  const fullText = [
    ...allResults.filter((r) => r.snapshot.ok).map((r) => `[${r.snapshot.role}] ${r.snapshot.title} ${r.bodyText}`),
    manualText ? `[manual] ${manualText}` : "",
  ].join("\n");

  const fullHtml = [homeRes.html, ...subResults.map((r) => r.html)].join("\n");
  const okPages = pages.filter((p) => p.ok);
  const homeBlocked = !homeRes.snapshot.ok || homeRes.snapshot.textLength < 100;
  const crawlBlocked = homeBlocked && !usedManualFallback;

  const siteName = homeRes.snapshot.title.split(/[|\-–—·:]/)[0]?.trim() || host;

  // Step 3: 10 Deterministic Payment-Underwriter Checks
  const checks: AuditCheckItem[] = [];

  // 1. HTTPS & Reachability
  checks.push({
    id: "https_live",
    label: "公网 HTTPS 与可正常访问性",
    category: "technical",
    status: !valid.url.protocol.startsWith("https")
      ? "FAIL"
      : homeRes.snapshot.ok && homeRes.snapshot.textLength >= 100
        ? "PASS"
        : usedManualFallback
          ? "WARN"
          : "FAIL",
    finding: !valid.url.protocol.startsWith("https")
      ? "当前链接为 HTTP，未启用 HTTPS SSL 证书"
      : homeRes.snapshot.ok && homeRes.snapshot.textLength >= 100
        ? `首页返回 HTTP ${homeRes.snapshot.status}，已抓取 ${homeRes.snapshot.textLength} 字符公开正文`
        : homeRes.snapshot.blockedReason || "首页正文过短（疑似纯客户端渲染未输出 SSR 文本或空壳页）",
    impact: "Paddle 与 Stripe 审核员/风控爬虫强制要求公网 HTTPS 可直达且可见清晰产品介绍。",
    fixAction: "启用正式 HTTPS 域名并确保首页服务端渲染（SSR）出核心产品描述与条款入口。",
    affectedProcessors: ["paddle", "stripe", "lemonsqueezy", "creem"],
    evidenceUrl: homeRes.snapshot.url,
  });

  // 2. Pricing page & transparent billing
  const pricingPage = pages.find((p) => p.role === "pricing");
  const hasPriceDigits = /(\$|USD|EUR|¥|£|\/mo|\/month|per month|免费|月付|年付|pricing)/i.test(fullText);
  checks.push({
    id: "pricing_transparency",
    label: "独立定价页与计费周期透明度",
    category: "pricing",
    status: crawlBlocked
      ? "UNVERIFIED"
      : pricingPage?.ok && hasPriceDigits
        ? "PASS"
        : hasPriceDigits
          ? "WARN"
          : "FAIL",
    finding: crawlBlocked
      ? "目标站抓取受阻，未能核验定价页"
      : pricingPage?.ok && hasPriceDigits
        ? `检测到可访问的定价页（${pricingPage.url}）并包含明确货币/计费周期文案`
        : hasPriceDigits
          ? "首页提及价格，但未发现独立 /pricing 页面，易被 Paddle 要求补全计费与续费说明"
          : "未在公开页面检测到清晰的价格金额与订阅周期说明",
    impact: "Paddle 与 Stripe 明确要求无需登录即可查看完整定价与自动续费规则，隐藏价格极易触发拒审。",
    fixAction: "公开免登录 /pricing 页，写清币种、周期、自动续费与免费/付费边界。",
    affectedProcessors: ["paddle", "stripe", "lemonsqueezy", "creem"],
    evidenceUrl: pricingPage?.url,
  });

  // 3. Refund & cancellation policy
  const refundPage = pages.find((p) => p.role === "refund");
  const termsPage = pages.find((p) => p.role === "terms");
  const hasRefundWords = /(refund policy|refunds?|14[- ]day|money[- ]back|cancel anytime|cancellation|non-refundable|退款政策|取消订阅|退款说明)/i.test(fullText);
  checks.push({
    id: "refund_policy",
    label: "独立退款政策与取消订阅路径",
    category: "legal",
    status: crawlBlocked
      ? "UNVERIFIED"
      : refundPage?.ok && refundPage.textLength > 80 && hasRefundWords
        ? "PASS"
        : hasRefundWords
          ? "WARN"
          : "FAIL",
    finding: crawlBlocked
      ? "抓取受阻，无法核验退款政策"
      : refundPage?.ok && refundPage.textLength > 80 && hasRefundWords
        ? `检测到独立退款政策页（${refundPage.url}）`
        : hasRefundWords
          ? "服务条款或正文中已提及退款/取消订阅说明，但未找到独立 /refund 页面（Paddle 审核常单独核查退款页链接）"
          : "未检测到退款与取消订阅政策（Paddle / Lemon Squeezy 最高频秒拒原因）",
    impact: "Paddle 要求至少 14 天买家退款口径一致；缺失或写「概不退款」会直接被 MoR 拒审。",
    fixAction: "部署独立 /refund 页面并在页脚挂链（可直接下载下方生成的 refund-policy.md 补丁）。",
    affectedProcessors: ["paddle", "lemonsqueezy", "stripe", "creem"],
    evidenceUrl: refundPage?.ok && refundPage.textLength > 80 ? refundPage.url : termsPage?.url,
  });

  // 4. Terms of Service
  const hasTermsWords = /(terms of service|terms of use|terms and conditions|服务条款|使用协议)/i.test(`${fullText} ${fullHtml}`);
  checks.push({
    id: "terms_of_service",
    label: "服务条款（Terms of Service）公开可达",
    category: "legal",
    status: crawlBlocked
      ? "UNVERIFIED"
      : termsPage?.ok
        ? "PASS"
        : hasTermsWords
          ? "WARN"
          : "FAIL",
    finding: crawlBlocked
      ? "抓取受阻，无法核验服务条款"
      : termsPage?.ok
        ? `已检测到可访问的服务条款页（${termsPage.url}）`
        : hasTermsWords
          ? "页面中出现条款文字或外链，但标准路径 /terms 不可直接打开"
          : "全站未找到公开的服务条款页面",
    impact: "全部主流支付通道在域名审核阶段均强查 Terms of Service，用于界定服务交付与争议责任。",
    fixAction: "上线独立 /terms 页面并在页脚全局展示（可直接套用下方 terms-of-service.md 补丁）。",
    affectedProcessors: ["paddle", "stripe", "lemonsqueezy", "creem"],
    evidenceUrl: termsPage?.url,
  });

  // 5. Privacy Policy
  const privacyPage = pages.find((p) => p.role === "privacy");
  const hasPrivacyWords = /(privacy policy|personal data|gdpr|隐私政策)/i.test(`${fullText} ${fullHtml}`);
  checks.push({
    id: "privacy_policy",
    label: "隐私政策（Privacy Policy）公开可达",
    category: "legal",
    status: crawlBlocked
      ? "UNVERIFIED"
      : privacyPage?.ok
        ? "PASS"
        : hasPrivacyWords
          ? "WARN"
          : "FAIL",
    finding: crawlBlocked
      ? "抓取受阻，无法核验隐私政策"
      : privacyPage?.ok
        ? `已检测到可访问的隐私政策页（${privacyPage.url}）`
        : hasPrivacyWords
          ? "出现隐私提及，但未发现独立 /privacy 页面"
          : "全站未检测到隐私政策页",
    impact: "欧美支付商与 GDPR/CCPA 合规要求必须说明支付数据与用户邮箱的收集及删除渠道。",
    fixAction: "补充 /privacy 页面并写明支付由第三方处理及数据删除联系邮箱。",
    affectedProcessors: ["paddle", "stripe", "lemonsqueezy", "creem"],
    evidenceUrl: privacyPage?.url,
  });

  // 6. Operator Identity & Support Email
  const emailMatch = fullText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const hasMailto = /mailto:[a-zA-Z0-9._%+-]+@/i.test(fullHtml);
  const hasDomainEmail = Boolean(emailMatch && emailMatch[0].toLowerCase().includes(host.replace(/^www\./, "")));
  checks.push({
    id: "operator_contact",
    label: "明确运营主体与域名客服邮箱",
    category: "identity",
    status: crawlBlocked
      ? "UNVERIFIED"
      : hasDomainEmail
        ? "PASS"
        : emailMatch || hasMailto
          ? "WARN"
          : "FAIL",
    finding: crawlBlocked
      ? "抓取受阻，未能核验客服邮箱"
      : hasDomainEmail
        ? `检测到自有域名联系邮箱（${emailMatch?.[0]}），主体可信度高`
        : emailMatch || hasMailto
          ? `检测到联系邮箱（${emailMatch?.[0] || "mailto 链接"}），建议升级为同域名 support@${host.replace(/^www\./, "")}`
          : "公开页面未发现任何可读客服邮箱或主体说明",
    impact: "Paddle/Stripe 极看重争议发生时买家能否直接联系到运营方；匿名站点常被直接判高风险拒审。",
    fixAction: `在页脚与条款页写明运营主体名称，并配置同域名邮箱 support@${host.replace(/^www\./, "")}。`,
    affectedProcessors: ["paddle", "stripe", "lemonsqueezy", "creem"],
  });

  // 7. Anti-Placeholder / Real Product Proof
  const hasPlaceholder = /(lorem ipsum|coming soon|under construction|waitlist only|敬请期待)/i.test(fullText);
  checks.push({
    id: "anti_placeholder",
    label: "真实可交付产品度（防 Waitlist / 占位页拒审）",
    category: "technical",
    status: crawlBlocked
      ? "UNVERIFIED"
      : hasPlaceholder
        ? "WARN"
        : fullText.length >= 400
          ? "PASS"
          : "WARN",
    finding: crawlBlocked
      ? "抓取受阻，未能核验页面完整度"
      : hasPlaceholder
        ? "页面包含 Coming soon / Waitlist / 占位符文案，支付商通常拒绝给未上线产品开收单"
        : fullText.length >= 400
          ? "公开页面内容充实，包含明确产品功能说明"
          : "公开页面文本偏少（<400 字符），审核员可能难以判断具体交付物",
    impact: "知乎高赞实测与 Stripe/Paddle 规则一致：必须在产品可访问上线后再提交支付审核。",
    fixAction: "清理占位文案，在首页放清晰的产品功能截图/交互演示，明确写出用户付费后立刻得到什么。",
    affectedProcessors: ["paddle", "stripe", "lemonsqueezy", "creem"],
  });

  // 8. High-risk AI / Restricted Category Scan (AUP)
  const highRiskHits = fullText.match(
    /(face\s*swap|deepfake|nsfw|undress|guaranteed profit|get rich|bypass|scrape.*private|adult\s*ai|换脸|裸照|稳赚|保收益|爬虫绕过|博彩|成人)/gi
  );
  const uniqueRiskHits = [...new Set((highRiskHits || []).map((x) => x.toLowerCase()))];
  const isRiskyCategory = params.profile.category === "ai_media" || uniqueRiskHits.length > 0;
  checks.push({
    id: "aup_high_risk",
    label: "高危 AI / 支付通道禁售类目（AUP）排雷",
    category: "risk_policy",
    status: uniqueRiskHits.length > 0 ? "FAIL" : params.profile.category === "ai_media" ? "WARN" : "PASS",
    finding:
      uniqueRiskHits.length > 0
        ? `页面命中高危风控敏感词：${uniqueRiskHits.slice(0, 5).join("、")}（极易触发一刀切拒审）`
        : params.profile.category === "ai_media"
          ? "所选品类为 AI 图像/音视频生成：Stripe/Creem/Paddle 对肖像/换脸类风控极严，须在页面明示内容审核与禁止生成违规内容机制"
          : "未在已抓取文本中检测到常见支付通道 AUP 禁售关键词",
    impact: "知乎实测与 Paddle AUP 均证实：一旦命中成人/换脸/金融保收益等高危词，几乎无申诉余地。",
    fixAction: isRiskyCategory
      ? "立即移除敏感词，并在首页与条款页增加「内容安全过滤与版权合规声明」。"
      : "保持产品定位清晰，避免使用「稳赚」「绝对准确」等夸大承诺词。",
    affectedProcessors: ["paddle", "stripe", "lemonsqueezy", "creem"],
  });

  // 9. Founder Residency + Revenue + Processor Fit Check
  const mainlandStripeLowRev =
    params.profile.residency === "mainland_cn" &&
    !params.profile.hasSsn &&
    params.profile.targetProcessor === "stripe" &&
    params.profile.monthlyRevenueUsd < 3000;
  checks.push({
    id: "entity_processor_fit",
    label: "创始人身份 × 营收阶段 × 目标通道匹配度",
    category: "identity",
    status: mainlandStripeLowRev
      ? "FAIL"
      : params.profile.residency === "mainland_cn" && params.profile.targetProcessor === "stripe"
        ? "WARN"
        : "PASS",
    finding: mainlandStripeLowRev
      ? `中国大陆无 SSN 且月流水仅 $${params.profile.monthlyRevenueUsd} 却直冲 Stripe：须先开美/港公司（3 年固定成本 $1,920–$3,250）且面临 Form 5472 $25,000 漏报罚单与 2026 实体地址二审风险`
      : params.profile.residency === "mainland_cn" && params.profile.targetProcessor === "stripe"
        ? "月流水已具规模，可规划香港/美国主体接 Stripe，但务必把实体经营凭证、年审与 Form 5472 报税纳入预算"
        : `当前阶段选择 ${params.profile.targetProcessor.toUpperCase()} 与你的身份和营收体量匹配，避免未盈利先背离岸固定年费`,
    impact: "绝大多数独立开发者踩的最大坑不是通道费多 1%，而是 0 流水阶段听信中介软文盲目开美国 LLC。",
    fixAction: mainlandStripeLowRev
      ? "建议先切轻量 MoR（Paddle / Creem / Polar）零主体跑通首笔收款，月流水稳定超过 $3,000–$5,000 再考虑主体迁移。"
      : "保留当前通道策略，并同步下载合规日历防税务漏报。",
    affectedProcessors: ["stripe", "paddle", "lemonsqueezy", "creem"],
  });

  // 10. Footer Navigation Completeness
  const footerLinks = homeRes.html
    ? (() => {
        const $ = cheerio.load(homeRes.html);
        const f = $("footer, [role='contentinfo']").text().toLowerCase();
        const footerHrefs = $("footer a[href], [role='contentinfo'] a[href]")
          .map((_, el) => `${$(el).attr("href") || ""} ${$(el).text()}`.toLowerCase())
          .get()
          .join(" ");
        const allHomeHrefs = $("a[href]")
          .map((_, el) => `${$(el).attr("href") || ""} ${$(el).text()}`.toLowerCase())
          .get()
          .join(" ");
        return {
          hasFooter: f.length > 10,
          hasLegalInFooter:
            /terms|privacy|refund|legal|条款|隐私|退款/.test(`${f} ${footerHrefs}`) ||
            (/\/terms/.test(allHomeHrefs) && /\/privacy/.test(allHomeHrefs)),
        };
      })()
    : { hasFooter: false, hasLegalInFooter: false };

  checks.push({
    id: "footer_legal_nav",
    label: "页脚全局合规导航可达性",
    category: "legal",
    status: crawlBlocked
      ? "UNVERIFIED"
      : footerLinks.hasLegalInFooter
        ? "PASS"
        : "WARN",
    finding: crawlBlocked
      ? "抓取受阻，无法核验页脚链接"
      : footerLinks.hasLegalInFooter
        ? "首页页脚区域包含 Terms / Privacy / Refund 类合规入口"
        : "首页页脚未明显呈现 Terms / Privacy / Refund 入口，审核员常直接拉到页脚检查",
    impact: "支付审核员的固定检查动线是：首页首屏 → Pricing → 滑到 Footer 点开 Terms & Refund。",
    fixAction: "在全局页脚固定并排放置 Pricing、Terms、Privacy、Refund 与 Support Email 链接。",
    affectedProcessors: ["paddle", "stripe", "lemonsqueezy", "creem"],
  });

  // Step 4: Live Zhihu × Global evidence cross-check tailored to processor + category
  const procMap: Record<FounderProfile["targetProcessor"], { zh: string; gl: string; flt: string }> = {
    paddle: {
      zh: "独立开发者 Paddle 拒审 审核 退款政策 AI",
      gl: "Paddle domain verification acceptable use policy refund requirements",
      flt: 'host=="www.paddle.com" OR host=="paddle.com" OR host=="developer.paddle.com"',
    },
    stripe: {
      zh: "独立开发者 出海 美国 LLC 开通 Stripe 封号 审核",
      gl: "Stripe prohibited restricted businesses verification requirements",
      flt: 'host=="stripe.com" OR host=="support.stripe.com" OR host=="docs.stripe.com"',
    },
    lemonsqueezy: {
      zh: "独立开发者 Lemon Squeezy 审核 拒审 提现",
      gl: "Lemon Squeezy store approval requirements prohibited products refund",
      flt: 'host=="www.lemonsqueezy.com" OR host=="docs.lemonsqueezy.com" OR host=="stripe.com"',
    },
    creem: {
      zh: "独立开发者 出海 收款 Creem Polar 审核 个人",
      gl: "Merchant of Record SaaS approval compliance Paddle Creem Polar",
      flt: 'host=="www.paddle.com" OR host=="polar.sh" OR host=="www.creem.io"',
    },
  };

  const qConf = procMap[params.profile.targetProcessor];
  const [zhRes, glRes] = await Promise.allSettled([
    searchZhihu(qConf.zh, 5),
    searchGlobal(qConf.gl, { count: 4, filter: qConf.flt }),
  ]);

  const zhihuEvidence = zhRes.status === "fulfilled" ? zhRes.value : [];
  let globalEvidence = glRes.status === "fulfilled" ? glRes.value : [];
  if (globalEvidence.length === 0) {
    try {
      globalEvidence = await searchGlobal(qConf.gl, { count: 4 });
    } catch {
      globalEvidence = [];
    }
  }
  const agencyFilteredCount = zhihuEvidence.filter((x) => x.isAgencySoftAd).length;

  // Step 5: Score & Verdict
  const failCount = checks.filter((c) => c.status === "FAIL").length;
  const warnCount = checks.filter((c) => c.status === "WARN").length;
  const passCount = checks.filter((c) => c.status === "PASS").length;
  const unverifiedCount = checks.filter((c) => c.status === "UNVERIFIED").length;

  const readinessScore = crawlBlocked
    ? Math.max(15, 100 - failCount * 18 - unverifiedCount * 10)
    : Math.max(0, Math.min(100, Math.round((passCount * 10 + warnCount * 5) / checks.length * 10)));

  const overallVerdict: SiteAuditResponse["overallVerdict"] = crawlBlocked
    ? "INCOMPLETE_CRAWL"
    : failCount >= 3 || checks.some((c) => c.id === "aup_high_risk" && c.status === "FAIL")
      ? "HIGH_RISK_REJECT"
      : failCount >= 1 || warnCount >= 3
        ? "FIX_BEFORE_SUBMIT"
        : "READY";

  const patches = buildPatches(siteName, origin, checks, params.profile.targetProcessor);

  // Step 6: Concise Zhida adversarial underwriter synthesis (strict plain prose, zero Markdown walls)
  const sysPrompt =
    "你是出海支付风控审计官。基于下方已核查的官网体检结果、知乎真实开发者经验与海外官方条款，只输出一段 2–3 句的简练中文纯文本（总字数不超过 160 字），说明核心裁决和最先要改的两件事。禁止使用 Markdown 标题（#）、加粗（**）、表格（|）或编号列表，禁止编造未提供的链接或法规。";
  const userPrompt = `目标站：${targetUrl}（抓取成功页数 ${okPages.length}/${pages.length}，是否被拦：${crawlBlocked}）
创始人画像：${params.profile.residency === "mainland_cn" ? "中国大陆居民" : "海外/香港"}，SSN=${params.profile.hasSsn}，品类=${params.profile.category}，月流水=$${params.profile.monthlyRevenueUsd}，目标通道=${params.profile.targetProcessor}
不通过项：${checks.filter((c) => c.status === "FAIL").map((c) => `${c.label}(${c.finding})`).join("；") || "无"}
警告项：${checks.filter((c) => c.status === "WARN").map((c) => c.label).join("；") || "无"}
知乎实测参考：${zhihuEvidence.filter((z) => !z.isAgencySoftAd).slice(0, 2).map((z) => `${z.author}《${z.title}》`).join("；") || "无"}
海外官方参考：${globalEvidence.slice(0, 2).map((g) => `[${g.host}] ${g.title}`).join("；") || "无"}`;

  const reasoning = await callReasoningEngine({
    cacheKey: `site-reason:${origin}:${params.profile.targetProcessor}:${params.profile.residency}:${failCount}:${warnCount}`,
    systemPrompt: sysPrompt,
    userPrompt,
  });

  const fallbackSummary = crawlBlocked
    ? `目标站首页抓取受阻（${homeRes.snapshot.blockedReason || "反爬/纯客户端渲染"}），当前仅完成基础身份与通道匹配评估。请将首页、Pricing 与条款正文粘贴到下方降级框重新审计，避免在条款未核验的情况下提交 ${params.profile.targetProcessor.toUpperCase()} 审核。`
    : failCount > 0
      ? `本次实抓 ${okPages.length} 个公开页面，共检出 ${failCount} 项高危阻断与 ${warnCount} 项警告。建议在提交 ${params.profile.targetProcessor.toUpperCase()} 审核前，优先补齐缺失的独立退款/条款页与同域名客服邮箱，并直接套用下方生成的合规补丁文件。`
      : `本次实抓 ${okPages.length} 个公开页面，未发现硬性阻断项（${warnCount} 项可优化）。建议送审前复核真实产品演示路径与发票/续费文案一致性。`;

  const recommendedPath = mainlandStripeLowRev
    ? {
        primary: "优先用 MoR（Paddle / Creem / Polar）免公司冷启动",
        reason: `月流水 $${params.profile.monthlyRevenueUsd} 阶段免去美国 LLC 3 年 ~$1,920 维护与 Form 5472 报税负担`,
        avoid: "避免听信中介软文在 0 流水阶段注册空壳怀俄明 LLC + 虚拟地址硬闯 Stripe",
      }
    : {
        primary: `沿用 ${params.profile.targetProcessor.toUpperCase()}，先修齐 ${failCount} 项必改条款再送审`,
        reason: "公开站点合规基建是支付审核第一道硬闸，补齐后再提交可显著降低人工复核与拒审率",
        avoid: "避免在只有 Waitlist / 缺少退款政策时提交审核，以免消耗有限申诉机会",
      };

  const honestLimitations = [
    "本工具基于公网页面实抓、知乎公开问答与海外官方公开条款进行初筛，不能替代持牌律师或 CPA 税务意见。",
    "支付通道内部风控评分属平台非公开黑盒，通过全部 10 项公开检查仅代表消除常见硬伤，不构成 100% 过审保证。",
  ];
  if (crawlBlocked) {
    honestLimitations.unshift("目标站触发访问拦截或未输出 SSR 静态正文，本工具遵守合规原则不绕过反爬，缺失项已诚实标为「未核验」。");
  }

  return {
    auditedAt: new Date().toISOString(),
    targetUrl,
    normalizedOrigin: origin,
    crawlBlocked,
    crawlSummary: `尝试抓取 ${pages.length} 个关键路径，成功读取 ${okPages.length} 页${usedManualFallback ? "（已合并手动粘贴正文）" : ""}`,
    usedManualFallback,
    readinessScore,
    overallVerdict,
    recommendedPath,
    pages,
    checks,
    patches,
    zhihuEvidence,
    globalEvidence,
    agencyFilteredCount,
    reasoningSummary: reasoning.text ? stripMarkdownToPlainText(reasoning.text, 240) : fallbackSummary,
    reasoningEngine: reasoning.engine,
    honestLimitations,
  };
}
