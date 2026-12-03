import * as cheerio from "cheerio";
import { computeBenchmarkComparison } from "../data/benchmark-stats";
import type {
  AiUnderwriterBrief,
  AuditCheckItem,
  DeepPageSignals,
  FounderProfile,
  GeneratedPatch,
  PageCrawlSnapshot,
  ProcessorFitAssessment,
  ProcessorFitStatus,
  SiteAuditResponse,
  TargetProcessor,
} from "./types";
import {
  callReasoningEngine,
  parseJsonObjectFromLlm,
  searchGlobal,
  searchZhihu,
  stripMarkdownToPlainText,
} from "./zhihu-api";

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

function stripWww(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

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
  role: PageCrawlSnapshot["role"],
  timeoutMs = 10000
): Promise<{ snapshot: PageCrawlSnapshot; html: string; bodyText: string }> {
  try {
    const resp = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; LaunchAuditBot/1.0; +https://hackathon-s3.event.zhihu.com)",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(timeoutMs),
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

    const html = (await resp.text()).slice(0, 1_200_000);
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
        blockedReason: msg.includes("abort") || msg.includes("timeout") ? `页面响应超时（>${Math.round(timeoutMs / 1000)}s）` : `连接失败：${msg.slice(0, 60)}`,
        title: "",
        textLength: 0,
        excerpt: "",
      },
    };
  }
}

type SubRole = Exclude<PageCrawlSnapshot["role"], "home">;

function discoverSubpageUrls(
  origin: string,
  homeHtml: string
): {
  urls: Record<SubRole, string>;
  discoveredInHome: Partial<Record<SubRole, string>>;
} {
  const defaults: Record<SubRole, string> = {
    pricing: `${origin}/pricing`,
    terms: `${origin}/terms`,
    privacy: `${origin}/privacy`,
    refund: `${origin}/refund`,
    about: `${origin}/about`,
  };

  if (!homeHtml) return { urls: defaults, discoveredInHome: {} };
  const baseHost = stripWww(new URL(origin).hostname);
  const $ = cheerio.load(homeHtml);
  const found: Partial<Record<SubRole, string>> = {};

  $("a[href]").each((_, el) => {
    const rawHref = ($(el).attr("href") || "").trim();
    const linkText = $(el).text().trim().toLowerCase();
    if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("javascript:")) return;
    let parsed: URL;
    try {
      parsed = new URL(rawHref, origin);
      if (stripWww(parsed.hostname) !== baseHost) return;
    } catch {
      return;
    }
    const pathname = parsed.pathname.toLowerCase();
    // Avoid blog/changelog posts hijacking core legal/pricing slots
    if (/\/(blog|changelog|news|posts|articles)\//.test(pathname)) return;
    const abs = parsed.toString();
    const combined = `${pathname} ${linkText}`;

    if (!found.pricing && /(^|\/)(pricing|plans)(\/|$)|pricing|plans|价格|定价|订阅/.test(combined)) {
      found.pricing = abs;
    }
    if (!found.refund && /refund|cancel|return-policy|billing-policy|退款|退订/.test(combined)) {
      found.refund = abs;
    }
    if (!found.terms && /terms|tos|user-agreement|服务条款|使用条款/.test(combined)) {
      found.terms = abs;
    }
    if (!found.privacy && /privacy|隐私/.test(combined)) {
      found.privacy = abs;
    }
    if (!found.about && /(^|\/)(about|contact|company)(\/|$)|about us|contact us|关于|联系/.test(combined)) {
      found.about = abs;
    }
  });

  return {
    urls: {
      pricing: found.pricing || defaults.pricing,
      terms: found.terms || defaults.terms,
      privacy: found.privacy || defaults.privacy,
      refund: found.refund || defaults.refund,
      about: found.about || defaults.about,
    },
    discoveredInHome: found,
  };
}

function extractDeepPageSignals(params: {
  targetUrl: URL;
  homeHtml: string;
  allHtmls: string[];
  pages: PageCrawlSnapshot[];
  discoveredInHome: Partial<Record<SubRole, string>>;
  fullText: string;
}): DeepPageSignals {
  const { targetUrl, homeHtml, allHtmls, pages, discoveredInHome, fullText } = params;
  const deadSamples: string[] = [];
  const seenDead = new Set<string>();
  const siteHost = stripWww(targetUrl.hostname);

  const pushDead = (sample: string) => {
    const clean = sample.trim().slice(0, 60);
    if (!clean || seenDead.has(clean)) return;
    seenDead.add(clean);
    deadSamples.push(clean);
  };

  // 1. Inspect homepage footer for empty, placeholder, or broken links
  if (homeHtml) {
    const $ = cheerio.load(homeHtml);
    const footerAnchors = $("footer a, [role='contentinfo'] a");
    const footerHrefs = new Set<string>();

    footerAnchors.each((_, el) => {
      const rawHref = ($(el).attr("href") ?? "").trim();
      const label = $(el).text().replace(/\s+/g, " ").trim() || "未命名链接";
      const lowerHref = rawHref.toLowerCase();

      if (
        !rawHref ||
        lowerHref === "#" ||
        lowerHref === "#top" ||
        lowerHref === "#!" ||
        lowerHref.startsWith("javascript:") ||
        /\/(404|todo|coming-soon|placeholder)(\/|$)/i.test(lowerHref) ||
        (siteHost !== "example.com" && /^https?:\/\/(www\.)?example\.com(\/|$)/i.test(lowerHref))
      ) {
        pushDead(`${label} (${rawHref || "空href"})`);
        return;
      }

      try {
        footerHrefs.add(new URL(rawHref, targetUrl.origin).toString());
      } catch {
        pushDead(`${label} (非法URL)`);
      }
    });

    // Cross-check discovered legal/pricing links referenced from homepage/footer that returned 404/410
    for (const pg of pages) {
      if (pg.role === "home") continue;
      const wasLinked = Boolean(discoveredInHome[pg.role]) || footerHrefs.has(pg.url);
      if (wasLinked && (pg.status === 404 || pg.status === 410)) {
        pushDead(`${pg.role} -> HTTP ${pg.status}`);
      }
    }
  }

  // 2. Check exposed plain HTTP same-site links or insecure HTTP forms
  const insecureHrefs = new Set<string>();
  if (targetUrl.protocol === "http:") {
    insecureHrefs.add(targetUrl.toString());
  }
  for (const html of allHtmls) {
    if (!html) continue;
    const $ = cheerio.load(html);
    $("form[action^='http://']").each((_, el) => {
      const val = ($(el).attr("action") || "").trim();
      if (val) insecureHrefs.add(val);
    });
    $("a[href^='http://']").each((_, el) => {
      const val = ($(el).attr("href") || "").trim();
      if (!val) return;
      try {
        const parsed = new URL(val);
        const h = stripWww(parsed.hostname);
        if (h === siteHost || h.endsWith(`.${siteHost}`)) {
          insecureHrefs.add(val);
        }
      } catch {
        // Ignore malformed external refs
      }
    });
  }

  // 3. Detect SaaS login wall blocking pricing page
  const pricingPage = pages.find((p) => p.role === "pricing");
  let pricingBehindLoginWall = false;
  if (pricingPage) {
    const redirectedToLogin = /\/(login|signin|sign-in|log-in|auth|oauth)(\/|\?|$)/i.test(pricingPage.url);
    const hasPriceTextOnPricing = /(\$|USD|EUR|¥|£|\/mo|\/month|per month|free|pro|starter|月付|年付)/i.test(
      `${pricingPage.title} ${pricingPage.excerpt}`
    );
    const loginWallCopy =
      /(sign in to view|log in to view|login required|please sign in|create an account to view pricing|登录后查看价格|请先登录)/i.test(
        `${pricingPage.title} ${pricingPage.excerpt}`
      );
    if (redirectedToLogin || pricingPage.status === 401 || (!hasPriceTextOnPricing && loginWallCopy)) {
      pricingBehindLoginWall = true;
    }
  }

  // 4. Detect explicit subscription cancellation mechanics
  const hasExplicitCancelDetails =
    /(cancel anytime|cancel (your |the )?subscription|cancel at any time|terminate (your |the )?subscription|billing portal|manage (your )?subscription|account settings.{0,40}cancel|prior to (the )?(end of|renewal)|end of (your |the )?(current |then-current )?(billing|subscription) (period|cycle|term)|stop auto[- ]?renew|auto[- ]?renew.{0,60}cancel|取消订阅|随时取消|取消自动续费|退订流程)/i.test(
      fullText
    );

  return {
    footerDeadLinkCount: deadSamples.length,
    footerDeadLinkSamples: deadSamples.slice(0, 5),
    insecureHttpLinkCount: insecureHrefs.size,
    pricingBehindLoginWall,
    hasExplicitCancelDetails,
  };
}

function buildPatches(
  siteName: string,
  origin: string,
  checks: AuditCheckItem[],
  processor: FounderProfile["targetProcessor"],
  pageSignals: DeepPageSignals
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
      format: "markdown",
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
      format: "markdown",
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
      format: "markdown",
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

  const footerCheck = checks.find((c) => c.id === "footer_legal_nav");
  const contactCheck = checks.find((c) => c.id === "operator_contact");
  const needsFooterSnippet =
    footerCheck?.status !== "PASS" ||
    contactCheck?.status !== "PASS" ||
    pageSignals.footerDeadLinkCount > 0 ||
    patches.length > 0;

  if (needsFooterSnippet) {
    patches.push({
      id: "patch-footer-html",
      filename: "footer-legal-snippet.html",
      title: "全局页脚合规导航代码片段（可直接粘贴进 Next.js / HTML）",
      reason:
        pageSignals.footerDeadLinkCount > 0
          ? `检测到首页页脚存在 ${pageSignals.footerDeadLinkCount} 处死链或空占位链接，需替换为可直达的合规入口`
          : footerCheck?.finding || "在全局页脚并排展示定价、服务条款、隐私、退款与同域名支持邮箱",
      format: "html",
      markdown: `<!-- Drop directly into your global layout / Next.js Footer component -->
<footer role="contentinfo" style="border-top: 1px solid #e2e8f0; padding: 24px 16px; font-size: 13px; color: #475569;">
  <div style="max-width: 1120px; margin: 0 auto; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 16px;">
    <div>
      <strong style="color: #0f172a;">${siteName}</strong>
      <span style="margin-left: 8px;">Operated by [REPLACE_WITH_LEGAL_ENTITY_OR_OPERATOR_NAME]</span>
    </div>
    <nav aria-label="Legal and Billing Links" style="display: flex; flex-wrap: wrap; gap: 16px;">
      <a href="${origin}/pricing" style="color: #1d4ed8; text-decoration: none;">Pricing</a>
      <a href="${origin}/terms" style="color: #1d4ed8; text-decoration: none;">Terms of Service</a>
      <a href="${origin}/privacy" style="color: #1d4ed8; text-decoration: none;">Privacy Policy</a>
      <a href="${origin}/refund" style="color: #1d4ed8; text-decoration: none;">Refund Policy</a>
      <a href="mailto:[REPLACE_WITH_SUPPORT_EMAIL@${domain}]" style="color: #1d4ed8; text-decoration: none;">Support</a>
    </nav>
  </div>
</footer>
`,
    });
  }

  return patches;
}

export function evaluateProcessorMatrix(
  checks: AuditCheckItem[],
  profile: FounderProfile,
  crawlBlocked: boolean,
  pageSignals: DeepPageSignals
): ProcessorFitAssessment[] {
  const byId = new Map(checks.map((c) => [c.id, c]));
  const statusOf = (id: string) => byId.get(id)?.status || "UNVERIFIED";

  const isMainlandNoSsn = profile.residency === "mainland_cn" && !profile.hasSsn;
  const isLowRev = profile.monthlyRevenueUsd < 3000;
  const isAiMedia = profile.category === "ai_media";

  const specs: {
    processor: TargetProcessor;
    name: string;
    modelType: "MoR" | "PSP";
    needsEntity: boolean;
    estimatedReviewDays: string;
    feeSummary: string;
    weights: Record<string, { fail: number; warn: number; unverified: number }>;
    entityPenalty: number;
    entityBlocker?: string;
    aiMediaPenalty: number;
    aiMediaNote?: string;
  }[] = [
    {
      processor: "paddle",
      name: "Paddle",
      modelType: "MoR",
      needsEntity: false,
      estimatedReviewDays: "1–3 个工作日",
      feeSummary: "5% + $0.50",
      weights: {
        https_live: { fail: 30, warn: 12, unverified: 25 },
        pricing_transparency: { fail: 22, warn: 9, unverified: 14 },
        refund_policy: { fail: 25, warn: 12, unverified: 14 },
        terms_of_service: { fail: 20, warn: 8, unverified: 12 },
        privacy_policy: { fail: 16, warn: 6, unverified: 10 },
        operator_contact: { fail: 16, warn: 5, unverified: 8 },
        anti_placeholder: { fail: 16, warn: 8, unverified: 8 },
        aup_high_risk: { fail: 65, warn: 12, unverified: 0 },
        footer_legal_nav: { fail: 12, warn: 6, unverified: 6 },
      },
      entityPenalty: 0,
      aiMediaPenalty: isAiMedia ? 12 : 0,
      aiMediaNote: "Paddle 对 AI 图像/音视频生成审核偏严，须在首页与条款页写明内容安全审核机制",
    },
    {
      processor: "stripe",
      name: "Stripe",
      modelType: "PSP",
      needsEntity: true,
      estimatedReviewDays: isMainlandNoSsn ? "主体注册+开户 7–21 天" : "1–2 个工作日",
      feeSummary: "2.9% + $0.30（外卡 +1.5%）",
      weights: {
        https_live: { fail: 28, warn: 10, unverified: 22 },
        pricing_transparency: { fail: 20, warn: 7, unverified: 12 },
        refund_policy: { fail: 14, warn: 4, unverified: 8 },
        terms_of_service: { fail: 20, warn: 7, unverified: 12 },
        privacy_policy: { fail: 15, warn: 5, unverified: 10 },
        operator_contact: { fail: 18, warn: 6, unverified: 10 },
        anti_placeholder: { fail: 18, warn: 8, unverified: 8 },
        aup_high_risk: { fail: 70, warn: 10, unverified: 0 },
        footer_legal_nav: { fail: 10, warn: 4, unverified: 5 },
      },
      entityPenalty: isMainlandNoSsn ? (isLowRev ? 52 : 22) : 0,
      entityBlocker: isMainlandNoSsn
        ? isLowRev
          ? `中国大陆无 SSN 且月流水 $${profile.monthlyRevenueUsd} < $3,000：需先设美/港主体并承担年审与 Form 5472 风险`
          : "中国大陆无 SSN 接 Stripe 需配置香港/美国公司主体、真实实体经营地址证明及 Form 5472 年度报税"
        : undefined,
      aiMediaPenalty: isAiMedia ? 10 : 0,
      aiMediaNote: "Stripe 受限业务条款对 AI 生成肖像/音视频风控严格，建议准备合规审核说明",
    },
    {
      processor: "lemonsqueezy",
      name: "Lemon Squeezy",
      modelType: "MoR",
      needsEntity: false,
      estimatedReviewDays: "2–5 个工作日",
      feeSummary: "5% + $0.50（提现另计）",
      weights: {
        https_live: { fail: 28, warn: 10, unverified: 22 },
        pricing_transparency: { fail: 18, warn: 7, unverified: 12 },
        refund_policy: { fail: 20, warn: 8, unverified: 12 },
        terms_of_service: { fail: 18, warn: 7, unverified: 10 },
        privacy_policy: { fail: 14, warn: 5, unverified: 8 },
        operator_contact: { fail: 14, warn: 5, unverified: 8 },
        anti_placeholder: { fail: 18, warn: 8, unverified: 8 },
        aup_high_risk: { fail: 65, warn: 14, unverified: 0 },
        footer_legal_nav: { fail: 10, warn: 5, unverified: 5 },
      },
      entityPenalty: 0,
      aiMediaPenalty: isAiMedia ? 14 : 0,
      aiMediaNote: "Lemon Squeezy 对 AI 图像/视频类产品审核周期较长且拒审率偏高",
    },
    {
      processor: "creem",
      name: "Creem",
      modelType: "MoR",
      needsEntity: false,
      estimatedReviewDays: "1–2 个工作日",
      feeSummary: "3.9% + $0.40",
      weights: {
        https_live: { fail: 28, warn: 10, unverified: 22 },
        pricing_transparency: { fail: 18, warn: 6, unverified: 12 },
        refund_policy: { fail: 16, warn: 5, unverified: 10 },
        terms_of_service: { fail: 18, warn: 6, unverified: 10 },
        privacy_policy: { fail: 14, warn: 4, unverified: 8 },
        operator_contact: { fail: 14, warn: 4, unverified: 8 },
        anti_placeholder: { fail: 14, warn: 6, unverified: 6 },
        aup_high_risk: { fail: 65, warn: 10, unverified: 0 },
        footer_legal_nav: { fail: 8, warn: 3, unverified: 4 },
      },
      entityPenalty: 0,
      aiMediaPenalty: isAiMedia ? 8 : 0,
      aiMediaNote: "AI 音视频产品需明确内容安全策略，防止触发卡组合规拦截",
    },
  ];

  const assessments: ProcessorFitAssessment[] = specs.map((spec) => {
    let score = 100;
    const blockers: { severity: number; message: string }[] = [];
    let hardBlockers = 0;

    if (spec.entityPenalty > 0 && spec.entityBlocker) {
      score -= spec.entityPenalty;
      const isHardEntityBlock = spec.processor === "stripe" && isMainlandNoSsn && isLowRev;
      if (isHardEntityBlock) hardBlockers += 1;
      blockers.push({ severity: isHardEntityBlock ? 100 : 60, message: spec.entityBlocker });
    }

    for (const [ruleId, w] of Object.entries(spec.weights)) {
      const st = statusOf(ruleId);
      const item = byId.get(ruleId);
      if (st === "FAIL") {
        score -= w.fail;
        hardBlockers += 1;
        blockers.push({
          severity: ruleId === "aup_high_risk" ? 110 : 80 + w.fail,
          message: item ? `${item.label}未通过：${item.finding}` : `${ruleId} 未通过`,
        });
      } else if (st === "WARN") {
        score -= w.warn;
        // Don't double-count aiMediaNote when aup_high_risk is already WARN solely due to ai_media
        if (ruleId === "aup_high_risk" && spec.aiMediaNote) {
          blockers.push({ severity: 45, message: spec.aiMediaNote });
        } else {
          blockers.push({
            severity: 40 + w.warn,
            message: item ? `${item.label}待完善：${item.finding}` : `${ruleId} 待完善`,
          });
        }
      } else if (st === "UNVERIFIED") {
        score -= w.unverified;
      }
    }

    if (pageSignals.pricingBehindLoginWall) {
      score -= 10;
      blockers.push({
        severity: 88,
        message: "定价页疑似被登录墙遮挡，审核员无法免登录核验价格与订阅条款",
      });
    }

    if (pageSignals.footerDeadLinkCount > 0) {
      score -= Math.min(8, pageSignals.footerDeadLinkCount * 3);
    }

    if (crawlBlocked) {
      score = Math.min(score, 42);
      blockers.push({
        severity: 95,
        message: "公网抓取受阻（反爬或 SPA 无静态文本），请粘贴正文复检后再送审",
      });
    }

    if (spec.processor === "stripe" && isMainlandNoSsn && isLowRev) {
      score = Math.min(score, 35);
    }

    const fitScore = Math.max(5, Math.min(100, Math.round(score)));
    blockers.sort((a, b) => b.severity - a.severity);

    const aupFail = statusOf("aup_high_risk") === "FAIL";
    const httpsFail = statusOf("https_live") === "FAIL";

    let status: ProcessorFitStatus;
    if (
      aupFail ||
      httpsFail ||
      (spec.processor === "stripe" && isMainlandNoSsn && isLowRev) ||
      hardBlockers >= 3 ||
      fitScore < 45
    ) {
      status = "BLOCKED";
    } else if (crawlBlocked || hardBlockers >= 1 || fitScore < 80) {
      status = "FIX_NEEDED";
    } else {
      status = "READY";
    }

    const topBlocker =
      blockers.length > 0
        ? blockers[0].message.slice(0, 72)
        : status === "READY"
          ? "核心合规项齐备，符合该通道当前送审基线"
          : "存在轻微优化项，补齐后可提升首审通过率";

    return {
      processor: spec.processor,
      name: spec.name,
      modelType: spec.modelType,
      fitScore,
      status,
      needsEntity: spec.needsEntity,
      topBlocker,
      estimatedReviewDays: spec.estimatedReviewDays,
      feeSummary: spec.feeSummary,
      recommended: false,
      blockerCount: hardBlockers,
    };
  });

  // Mark the single strongest practical recommendation
  const nonBlocked = assessments.filter((a) => a.status !== "BLOCKED");
  const pool = nonBlocked.length > 0 ? nonBlocked : assessments;
  const best = [...pool].sort((a, b) => {
    if (b.fitScore !== a.fitScore) return b.fitScore - a.fitScore;
    if (a.processor === profile.targetProcessor) return -1;
    if (b.processor === profile.targetProcessor) return 1;
    return 0;
  })[0];

  if (best) {
    best.recommended = true;
  }

  return assessments;
}

export interface DeterministicSiteScanResult {
  targetUrl: string;
  normalizedOrigin: string;
  host: string;
  siteName: string;
  crawlBlocked: boolean;
  crawlSummary: string;
  usedManualFallback: boolean;
  readinessScore: number;
  overallVerdict: SiteAuditResponse["overallVerdict"];
  recommendedPath: SiteAuditResponse["recommendedPath"];
  processorMatrix: ProcessorFitAssessment[];
  pageSignals: DeepPageSignals;
  pages: PageCrawlSnapshot[];
  checks: AuditCheckItem[];
  patches: GeneratedPatch[];
  homeExcerpt: string;
  pricingExcerpt: string;
  okPagesCount: number;
}

/**
 * Pure deterministic multi-page crawl + 10-rule payment compliance audit +
 * 4-processor matrix + patch generator. Consumes ZERO Zhihu or LLM quota.
 */
export async function runDeterministicSiteScan(params: {
  rawUrl: string;
  profile: FounderProfile;
  manualText?: string;
  timeoutMs?: number;
}): Promise<DeterministicSiteScanResult> {
  const valid = validatePublicUrl(params.rawUrl);
  if (!valid.ok) {
    throw new Error(valid.error);
  }
  const timeoutMs = params.timeoutMs ?? 10000;
  const targetUrl = valid.url.toString();
  const initialOrigin = valid.url.origin;
  const host = valid.url.hostname;

  // Step 1: Real homepage crawl
  const homeRes = await fetchHtmlSnapshot(targetUrl, "home", timeoutMs);
  let resolvedOrigin = initialOrigin;
  if (homeRes.snapshot.ok && homeRes.snapshot.url) {
    try {
      const resolvedUrl = new URL(homeRes.snapshot.url);
      if (stripWww(resolvedUrl.hostname) === stripWww(host)) {
        resolvedOrigin = resolvedUrl.origin;
      }
    } catch {
      resolvedOrigin = initialOrigin;
    }
  }
  const { urls: subUrls, discoveredInHome } = discoverSubpageUrls(resolvedOrigin, homeRes.html);

  // Step 2: Concurrent crawl of legal & pricing pages
  const subRoles: SubRole[] = ["pricing", "terms", "privacy", "refund", "about"];
  const subResults = await Promise.all(subRoles.map((role) => fetchHtmlSnapshot(subUrls[role], role, timeoutMs)));

  const allResults = [homeRes, ...subResults];
  const pages: PageCrawlSnapshot[] = allResults.map((r) => r.snapshot);
  const manualText = (params.manualText || "").trim();
  const usedManualFallback = manualText.length >= 40;

  const fullText = [
    ...allResults.filter((r) => r.snapshot.ok).map((r) => `[${r.snapshot.role}] ${r.snapshot.title} ${r.bodyText}`),
    manualText ? `[manual] ${manualText}` : "",
  ].join("\n");

  const allHtmls = [homeRes.html, ...subResults.map((r) => r.html)];
  const fullHtml = allHtmls.join("\n");
  const okPages = pages.filter((p) => p.ok);
  const homeBlocked = !homeRes.snapshot.ok || homeRes.snapshot.textLength < 100;
  const crawlBlocked = homeBlocked && !usedManualFallback;

  const siteName = homeRes.snapshot.title.split(/[|\-–—·:]/)[0]?.trim() || host;

  const pageSignals = extractDeepPageSignals({
    targetUrl: valid.url,
    homeHtml: homeRes.html,
    allHtmls,
    pages,
    discoveredInHome,
    fullText,
  });

  // Step 3: 10 Deterministic Payment-Underwriter Checks
  const checks: AuditCheckItem[] = [];

  // 1. HTTPS & Reachability (with mixed HTTP link check)
  const isHttps = valid.url.protocol.startsWith("https");
  const httpsDowngraded = homeRes.snapshot.ok && homeRes.snapshot.url.startsWith("http://");
  checks.push({
    id: "https_live",
    label: "公网 HTTPS 与可正常访问性",
    category: "technical",
    status: !isHttps || httpsDowngraded
      ? "FAIL"
      : homeRes.snapshot.ok && homeRes.snapshot.textLength >= 100
        ? pageSignals.insecureHttpLinkCount > 0
          ? "WARN"
          : "PASS"
        : usedManualFallback
          ? "WARN"
          : "FAIL",
    finding: !isHttps || httpsDowngraded
      ? "当前链接为 HTTP 或重定向降级为非 HTTPS，未全链路启用 SSL"
      : homeRes.snapshot.ok && homeRes.snapshot.textLength >= 100
        ? pageSignals.insecureHttpLinkCount > 0
          ? `首页返回 HTTP ${homeRes.snapshot.status}（抓取 ${homeRes.snapshot.textLength} 字符），但页面暴露 ${pageSignals.insecureHttpLinkCount} 处明文 http:// 跳转链接`
          : `首页返回 HTTP ${homeRes.snapshot.status}，已抓取 ${homeRes.snapshot.textLength} 字符公开正文且无非 HTTPS 混合跳转`
        : homeRes.snapshot.blockedReason || "首页正文过短（疑似纯客户端渲染未输出 SSR 文本或空壳页）",
    impact: "Paddle 与 Stripe 审核员/风控爬虫强制要求公网 HTTPS 可直达且避免不安全明文跳转。",
    fixAction: "全站启用正式 HTTPS 域名、将页面内 http:// 外链统一升级为 https://，并确保首页输出 SSR 正文。",
    affectedProcessors: ["paddle", "stripe", "lemonsqueezy", "creem"],
    evidenceUrl: homeRes.snapshot.url,
  });

  // 2. Pricing page & transparent billing (with login-wall check)
  const pricingPage = pages.find((p) => p.role === "pricing");
  const hasPriceDigits = /(\$|USD|EUR|¥|£|\/mo|\/month|per month|免费|月付|年付|pricing)/i.test(fullText);
  checks.push({
    id: "pricing_transparency",
    label: "独立定价页与计费周期透明度",
    category: "pricing",
    status: crawlBlocked
      ? "UNVERIFIED"
      : pageSignals.pricingBehindLoginWall
        ? "FAIL"
        : pricingPage?.ok && hasPriceDigits
          ? "PASS"
          : hasPriceDigits
            ? "WARN"
            : "FAIL",
    finding: crawlBlocked
      ? "目标站抓取受阻，未能核验定价页"
      : pageSignals.pricingBehindLoginWall
        ? `定价页（${pricingPage?.url || `${resolvedOrigin}/pricing`}）疑似跳转登录墙或要求登录后才能查看价格`
        : pricingPage?.ok && hasPriceDigits
          ? `检测到免登录可访问的定价页（${pricingPage.url}）并包含明确货币/计费周期文案`
          : hasPriceDigits
            ? "首页提及价格，但未发现独立 /pricing 页面，易被 Paddle 要求补全计费与续费说明"
            : "未在公开页面检测到清晰的价格金额与订阅周期说明",
    impact: "Paddle 与 Stripe 明确要求无需登录即可查看完整定价与自动续费规则，登录墙遮挡定价极易触发拒审。",
    fixAction: "公开免登录 /pricing 页，写清币种、周期、自动续费与免费/付费边界。",
    affectedProcessors: ["paddle", "stripe", "lemonsqueezy", "creem"],
    evidenceUrl: pricingPage?.url,
  });

  // 3. Refund & cancellation policy (with explicit cancellation mechanics check)
  const refundPage = pages.find((p) => p.role === "refund");
  const termsPage = pages.find((p) => p.role === "terms");
  const hasRefundWords =
    /(refund policy|refunds?|14[- ]day|money[- ]back|cancel anytime|cancellation|non-refundable|退款政策|取消订阅|退款说明)/i.test(
      fullText
    );
  checks.push({
    id: "refund_policy",
    label: "独立退款政策与取消订阅路径",
    category: "legal",
    status: crawlBlocked
      ? "UNVERIFIED"
      : refundPage?.ok && refundPage.textLength > 80 && hasRefundWords
        ? pageSignals.hasExplicitCancelDetails
          ? "PASS"
          : "WARN"
        : hasRefundWords
          ? "WARN"
          : "FAIL",
    finding: crawlBlocked
      ? "抓取受阻，无法核验退款政策"
      : refundPage?.ok && refundPage.textLength > 80 && hasRefundWords
        ? pageSignals.hasExplicitCancelDetails
          ? `检测到独立退款政策页（${refundPage.url}），且包含明确的订阅取消操作说明`
          : `检测到独立退款政策页（${refundPage.url}），但未明确写出自助取消订阅路径与生效周期`
        : hasRefundWords
          ? pageSignals.hasExplicitCancelDetails
            ? "服务条款或正文中已写明退款与取消订阅说明，但未找到独立 /refund 页面（Paddle 审核常单独核查退款页链接）"
            : "正文中出现零星退款提及，但既缺少独立 /refund 页，也未写清取消订阅与自动续费终止流程"
          : "未检测到退款与取消订阅政策（Paddle / Lemon Squeezy 最高频秒拒原因）",
    impact: "Paddle 要求至少 14 天买家退款口径一致并明示订阅取消方式；缺失或写「概不退款」会直接被 MoR 拒审。",
    fixAction: "部署独立 /refund 页面并在页脚挂链，写清 14 天退款窗口与自助取消订阅步骤（可直接套用下方 refund-policy.md）。",
    affectedProcessors: ["paddle", "lemonsqueezy", "stripe", "creem"],
    evidenceUrl: refundPage?.ok && refundPage.textLength > 80 ? refundPage.url : termsPage?.url,
  });

  // 4. Terms of Service
  const hasTermsWords = /(terms of service|terms of use|terms and conditions|服务条款|使用协议)/i.test(
    `${fullText} ${fullHtml}`
  );
  checks.push({
    id: "terms_of_service",
    label: "服务条款（Terms of Service）公开可达",
    category: "legal",
    status: crawlBlocked ? "UNVERIFIED" : termsPage?.ok ? "PASS" : hasTermsWords ? "WARN" : "FAIL",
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
    status: crawlBlocked ? "UNVERIFIED" : privacyPage?.ok ? "PASS" : hasPrivacyWords ? "WARN" : "FAIL",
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
  const rootDomain = stripWww(host);
  const allEmails = [
    ...(fullText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []),
    ...([...fullHtml.matchAll(/mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi)].map((m) => m[1])),
  ];
  const uniqueEmails = [...new Set(allEmails.map((e) => e.toLowerCase()))];
  const domainEmail = uniqueEmails.find((e) => e.endsWith(`@${rootDomain}`) || e.endsWith(`.${rootDomain}`));
  const anyEmail = domainEmail || uniqueEmails[0];
  checks.push({
    id: "operator_contact",
    label: "明确运营主体与域名客服邮箱",
    category: "identity",
    status: crawlBlocked ? "UNVERIFIED" : domainEmail ? "PASS" : anyEmail ? "WARN" : "FAIL",
    finding: crawlBlocked
      ? "抓取受阻，未能核验客服邮箱"
      : domainEmail
        ? `检测到自有域名联系邮箱（${domainEmail}），主体可信度高`
        : anyEmail
          ? `检测到联系邮箱（${anyEmail}），建议升级为同域名 support@${rootDomain}`
          : "公开页面未发现任何可读客服邮箱或主体说明",
    impact: "Paddle/Stripe 极看重争议发生时买家能否直接联系到运营方；匿名站点常被直接判高风险拒审。",
    fixAction: `在页脚与条款页写明运营主体名称，并配置同域名邮箱 support@${rootDomain}。`,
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
  // Scan product-facing pages (home, pricing, about, manual) so legal ToS prohibition lists
  // ("You may not use our service for deepfakes or to bypass security") do not trigger false positives.
  const productFacingText = [
    ...allResults
      .filter((r) => r.snapshot.ok && (r.snapshot.role === "home" || r.snapshot.role === "pricing" || r.snapshot.role === "about"))
      .map((r) => `${r.snapshot.title} ${r.bodyText}`),
    manualText,
  ].join("\n");
  const highRiskHits = productFacingText.match(
    /(face\s*swap|deepfake|nsfw|undress\s*ai|ai\s*undress|nudify|guaranteed\s+profit|get\s+rich\s+quick|bypass\s+(paywall|captcha|kyc|verification|ai\s*detect|geo[- ]?block)|scrape\s+private|adult\s*ai|online\s+casino|换脸|脱衣|裸照|稳赚|保收益|爬虫绕过|博彩|成人色情)/gi
  );
  const uniqueRiskHits = [...new Set((highRiskHits || []).map((x) => x.toLowerCase()))];
  const isRiskyCategory = params.profile.category === "ai_media" || uniqueRiskHits.length > 0;
  checks.push({
    id: "aup_high_risk",
    label: "高危 AI / 支付通道禁售类目（AUP）排雷",
    category: "risk_policy",
    status:
      uniqueRiskHits.length > 0
        ? "FAIL"
        : crawlBlocked
          ? params.profile.category === "ai_media"
            ? "WARN"
            : "UNVERIFIED"
          : params.profile.category === "ai_media"
            ? "WARN"
            : "PASS",
    finding:
      uniqueRiskHits.length > 0
        ? `产品展示页命中高危风控敏感词：${uniqueRiskHits.slice(0, 5).join("、")}（极易触发一刀切拒审）`
        : crawlBlocked
          ? params.profile.category === "ai_media"
            ? "首页抓取受阻，但所选品类为 AI 图像/音视频生成，送审前须补充内容审核声明"
            : "抓取受阻，无法核验页面文案是否触碰支付通道 AUP 禁售红线"
          : params.profile.category === "ai_media"
            ? "所选品类为 AI 图像/音视频生成：Stripe/Creem/Paddle 对肖像/换脸类风控极严，须在页面明示内容审核与禁止生成违规内容机制"
            : "未在产品展示页检测到常见支付通道 AUP 禁售关键词",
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

  // 10. Footer Navigation Completeness & Dead-Link Inspection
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

  const deadCount = pageSignals.footerDeadLinkCount;
  checks.push({
    id: "footer_legal_nav",
    label: "页脚全局合规导航可达性与死链体检",
    category: "legal",
    status: crawlBlocked
      ? "UNVERIFIED"
      : footerLinks.hasLegalInFooter && deadCount === 0
        ? "PASS"
        : !footerLinks.hasLegalInFooter && deadCount > 0
          ? "FAIL"
          : "WARN",
    finding: crawlBlocked
      ? "抓取受阻，无法核验页脚链接"
      : footerLinks.hasLegalInFooter && deadCount === 0
        ? "首页页脚区域包含 Terms / Privacy / Refund 合规入口，且未检出空链或 404 死链"
        : footerLinks.hasLegalInFooter && deadCount > 0
          ? `首页页脚已放合规入口，但检出 ${deadCount} 处死链/空链接（${pageSignals.footerDeadLinkSamples.slice(0, 3).join("、")}），易被审核员点开报错`
          : deadCount > 0
            ? `首页页脚既缺合规导航入口，又检出 ${deadCount} 处空链/死链（${pageSignals.footerDeadLinkSamples.slice(0, 3).join("、")}）`
            : "首页页脚未明显呈现 Terms / Privacy / Refund 入口，审核员常直接拉到页脚检查",
    impact: "支付审核员的固定检查动线是：首页首屏 -> Pricing -> 滑到 Footer 点开 Terms & Refund，空链或 404 会直接拉低可信度。",
    fixAction: "套用下方生成的 footer-legal-snippet.html，在全局页脚并排放置 Pricing、Terms、Privacy、Refund 与 Support 真实链接并清理死链。",
    affectedProcessors: ["paddle", "stripe", "lemonsqueezy", "creem"],
  });

  // Score & Verdict
  const failCount = checks.filter((c) => c.status === "FAIL").length;
  const warnCount = checks.filter((c) => c.status === "WARN").length;
  const passCount = checks.filter((c) => c.status === "PASS").length;
  const unverifiedCount = checks.filter((c) => c.status === "UNVERIFIED").length;

  const readinessScore = crawlBlocked
    ? Math.max(15, 100 - failCount * 18 - unverifiedCount * 10)
    : Math.max(0, Math.min(100, Math.round(((passCount * 10 + warnCount * 5) / checks.length) * 10)));

  const overallVerdict: SiteAuditResponse["overallVerdict"] = crawlBlocked
    ? "INCOMPLETE_CRAWL"
    : failCount >= 3 || checks.some((c) => c.id === "aup_high_risk" && c.status === "FAIL")
      ? "HIGH_RISK_REJECT"
      : failCount >= 1 || warnCount >= 3
        ? "FIX_BEFORE_SUBMIT"
        : "READY";

  const processorMatrix = evaluateProcessorMatrix(checks, params.profile, crawlBlocked, pageSignals);
  const patches = buildPatches(siteName, resolvedOrigin, checks, params.profile.targetProcessor, pageSignals);

  const bestProcessor = processorMatrix.find((p) => p.recommended) || processorMatrix[0];
  const recommendedPath = mainlandStripeLowRev
    ? {
        primary: `优先用 ${bestProcessor ? bestProcessor.name : "MoR（Paddle / Creem）"} 免公司冷启动`,
        reason: `月流水 $${params.profile.monthlyRevenueUsd} 阶段免去美国 LLC 3 年 ~$1,920 维护与 Form 5472 报税负担`,
        avoid: "避免听信中介软文在 0 流水阶段注册空壳怀俄明 LLC + 虚拟地址硬闯 Stripe",
      }
    : {
        primary:
          failCount > 0
            ? `沿用 ${params.profile.targetProcessor.toUpperCase()}，先修齐 ${failCount} 项必改条款再送审`
            : `优先推进 ${bestProcessor ? bestProcessor.name : params.profile.targetProcessor.toUpperCase()}（适配分 ${bestProcessor?.fitScore ?? readinessScore}）`,
        reason: "公开站点合规基建是支付审核第一道硬闸，补齐后再提交可显著降低人工复核与拒审率",
        avoid: "避免在只有 Waitlist / 缺少退款政策或存在页脚死链时提交审核，以免消耗有限申诉机会",
      };

  return {
    targetUrl,
    normalizedOrigin: resolvedOrigin,
    host,
    siteName,
    crawlBlocked,
    crawlSummary: `尝试抓取 ${pages.length} 个关键路径，成功读取 ${okPages.length} 页${usedManualFallback ? "（已合并手动粘贴正文）" : ""}`,
    usedManualFallback,
    readinessScore,
    overallVerdict,
    recommendedPath,
    processorMatrix,
    pageSignals,
    pages,
    checks,
    patches,
    homeExcerpt: homeRes.snapshot.excerpt.slice(0, 450),
    pricingExcerpt: (pricingPage?.excerpt || "").slice(0, 350),
    okPagesCount: okPages.length,
  };
}

function sanitizeBrief(raw: Record<string, unknown> | null): {
  summary: string;
  brief?: AiUnderwriterBrief;
} {
  if (!raw) return { summary: "" };
  const summary = stripMarkdownToPlainText(String(raw.reasoningSummary || raw.summary || ""), 240);
  const siteBusinessModel = stripMarkdownToPlainText(String(raw.siteBusinessModel || ""), 120);
  const priorityFixes = Array.isArray(raw.priorityFixes)
    ? raw.priorityFixes
        .map((x) => stripMarkdownToPlainText(String(x || ""), 100))
        .filter(Boolean)
        .slice(0, 3)
    : [];
  const customClauseFocus = Array.isArray(raw.customClauseFocus)
    ? raw.customClauseFocus
        .map((x) => stripMarkdownToPlainText(String(x || ""), 100))
        .filter(Boolean)
        .slice(0, 2)
    : [];

  const brief =
    siteBusinessModel && (priorityFixes.length > 0 || customClauseFocus.length > 0)
      ? { siteBusinessModel, priorityFixes, customClauseFocus }
      : undefined;

  return { summary, brief };
}

export async function runSiteAudit(params: {
  rawUrl: string;
  profile: FounderProfile;
  manualText?: string;
}): Promise<SiteAuditResponse> {
  const scan = await runDeterministicSiteScan(params);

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
  const benchmarkComparison = computeBenchmarkComparison(scan.readinessScore);

  const failCount = scan.checks.filter((c) => c.status === "FAIL").length;
  const warnCount = scan.checks.filter((c) => c.status === "WARN").length;

  // Step 5: Structured DeepSeek Flash tailored underwriter synthesis (falls back to Zhida -> deterministic)
  const sysPrompt = `你是「出海对账台 LaunchAudit」的海外支付风控审计官。
基于下方真实抓取的官网页面摘要、10 项风控体检结果、四通道适配分、知乎实测与海外官方条款，输出一个合法 JSON 对象，针对这个具体产品给出不可替代的定制整改建议（严禁写泛泛套话，严禁编造未提供的链接或法规，禁止使用 Markdown 符号）：
{
  "reasoningSummary": "2-3句简练中文纯文本（不超过170字），点出该站点的核心送审瓶颈与立刻要做的两件事",
  "siteBusinessModel": "一句话（25-60字）概括该站点实际卖什么产品以及它在支付审核中的风控画像",
  "priorityFixes": ["结合该站具体缺口与产品定位的 2-3 条可立即落地的整改动作，每条 20-55 字"],
  "customClauseFocus": ["针对该产品的 1-2 条定制法律条款要点（如订阅续费/API限额/AI输出免责/退款窗口），每条 20-55 字"]
}`;

  const userPrompt = `目标站：${scan.targetUrl}（标题：${scan.siteName}，抓取成功 ${scan.okPagesCount}/${scan.pages.length}，受阻=${scan.crawlBlocked}，总分=${scan.readinessScore}）
首页摘录：${scan.homeExcerpt || "无正文"}
定价页摘录：${scan.pricingExcerpt || "未抓取到独立定价页"}
深度信号：页脚死链=${scan.pageSignals.footerDeadLinkCount}，明文HTTP外链=${scan.pageSignals.insecureHttpLinkCount}，定价登录墙=${scan.pageSignals.pricingBehindLoginWall}，明确取消说明=${scan.pageSignals.hasExplicitCancelDetails}
四通道适配分：${scan.processorMatrix.map((m) => `${m.name}=${m.fitScore}(${m.status})`).join("，")}
创始人画像：${params.profile.residency === "mainland_cn" ? "中国大陆居民" : "海外/香港"}，SSN=${params.profile.hasSsn}，品类=${params.profile.category}，月流水=$${params.profile.monthlyRevenueUsd}，目标通道=${params.profile.targetProcessor}
不通过项：${scan.checks.filter((c) => c.status === "FAIL").map((c) => `${c.label}(${c.finding})`).join("；") || "无"}
警告项：${scan.checks.filter((c) => c.status === "WARN").map((c) => `${c.label}(${c.finding})`).join("；") || "无"}
知乎实测参考：${zhihuEvidence.filter((z) => !z.isAgencySoftAd).slice(0, 2).map((z) => `${z.author}《${z.title}》`).join("；") || "无"}
海外官方参考：${globalEvidence.slice(0, 2).map((g) => `[${g.host}] ${g.title}`).join("；") || "无"}`;

  const reasoning = await callReasoningEngine({
    cacheKey: `site-reason-v2:${scan.normalizedOrigin}:${params.profile.targetProcessor}:${params.profile.residency}:${params.profile.category}:${failCount}:${warnCount}`,
    systemPrompt: sysPrompt,
    userPrompt,
    preferredModel: "deepseek-flash",
  });

  const parsedLlm = parseJsonObjectFromLlm(reasoning.text);
  const { summary: llmSummary, brief: aiUnderwriterBrief } = sanitizeBrief(parsedLlm);

  const fallbackSummary = scan.crawlBlocked
    ? `目标站首页抓取受阻（${scan.pages[0]?.blockedReason || "反爬/纯客户端渲染"}），当前仅完成基础身份与四通道匹配评估。请将首页、Pricing 与条款正文粘贴到下方降级框重新审计，避免在条款未核验的情况下提交 ${params.profile.targetProcessor.toUpperCase()} 审核。`
    : failCount > 0
      ? `本次实抓 ${scan.okPagesCount} 个公开页面，共检出 ${failCount} 项高危阻断与 ${warnCount} 项警告。建议在提交 ${params.profile.targetProcessor.toUpperCase()} 审核前，优先补齐缺失的独立退款/条款页与同域名客服邮箱，并直接套用下方生成的合规补丁文件。`
      : `本次实抓 ${scan.okPagesCount} 个公开页面，未发现硬性阻断项（${warnCount} 项可优化）。建议送审前复核真实产品演示路径与发票/续费文案一致性。`;

  const reasoningSummary =
    llmSummary || (reasoning.text && !parsedLlm ? stripMarkdownToPlainText(reasoning.text, 240) : fallbackSummary);

  const honestLimitations = [
    "本工具基于公网页面实抓、知乎公开问答与海外官方公开条款进行初筛，不能替代持牌律师或 CPA 税务意见。",
    "支付通道内部风控评分属平台非公开黑盒，通过全部 10 项公开检查仅代表消除常见硬伤，不构成 100% 过审保证。",
  ];
  if (scan.crawlBlocked) {
    honestLimitations.unshift(
      "目标站触发访问拦截或未输出 SSR 静态正文，本工具遵守合规原则不绕过反爬，缺失项已诚实标为「未核验」。"
    );
  }

  return {
    auditedAt: new Date().toISOString(),
    targetUrl: scan.targetUrl,
    normalizedOrigin: scan.normalizedOrigin,
    crawlBlocked: scan.crawlBlocked,
    crawlSummary: scan.crawlSummary,
    usedManualFallback: scan.usedManualFallback,
    readinessScore: scan.readinessScore,
    overallVerdict: scan.overallVerdict,
    recommendedPath: scan.recommendedPath,
    processorMatrix: scan.processorMatrix,
    pageSignals: scan.pageSignals,
    benchmarkComparison,
    pages: scan.pages,
    checks: scan.checks,
    patches: scan.patches,
    zhihuEvidence,
    globalEvidence,
    agencyFilteredCount,
    reasoningSummary,
    reasoningEngine: reasoning.engine,
    aiUnderwriterBrief,
    honestLimitations,
  };
}
