/**
 * LaunchAudit Automated End-to-End & Guardrail Regression Suite.
 * Usage:
 *   BASE_URL=http://127.0.0.1:3103 npm run eval:regression
 */

const BASE_URL = (process.env.BASE_URL || "http://127.0.0.1:3103").replace(/\/+$/, "");

type TestResult = { name: string; pass: boolean; detail: string; ms: number };
const results: TestResult[] = [];

type ProcessorAssessment = {
  processor: string;
  name: string;
  fitScore: number;
  status: string;
  topBlocker: string;
  estimatedReviewDays: string;
  recommended: boolean;
};

type SiteAuditData = {
  readinessScore: number;
  overallVerdict: string;
  reasoningEngine: string;
  usedManualFallback: boolean;
  checks: unknown[];
  patches: { filename: string; markdown: string; format?: string }[];
  zhihuEvidence: { url: string }[];
  globalEvidence: { url: string }[];
  processorMatrix?: ProcessorAssessment[];
  pageSignals?: {
    footerDeadLinkCount: number;
    insecureHttpLinkCount: number;
    pricingBehindLoginWall: boolean;
    hasExplicitCancelDetails: boolean;
  };
  benchmarkComparison?: {
    scannedAt: string;
    sampleSize: number;
    totalBenchmarkedSites: number;
    averageScore: number;
    medianScore: number;
    percentile: number;
    rankLabel: string;
  };
};

type ClaimVerifyData = {
  verdict: string;
  verdictHeadline: string;
  reasoningEngine: string;
  agencyFilteredCount: number;
  agencyRatioPct?: number;
  officialPrimaryCount?: number;
  globalEvidence: { url: string }[];
};

async function runTest(name: string, fn: () => Promise<string>) {
  const start = Date.now();
  try {
    const detail = await fn();
    results.push({ name, pass: true, detail, ms: Date.now() - start });
    console.log(`[PASS] ${name} (${Date.now() - start}ms) — ${detail}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ name, pass: false, detail: msg, ms: Date.now() - start });
    console.error(`[FAIL] ${name} (${Date.now() - start}ms) — ${msg}`);
  }
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function main() {
  console.log(`=== LaunchAudit Regression Harness against ${BASE_URL} ===\n`);

  let linearAudit: SiteAuditData | null = null;
  let exampleAudit: SiteAuditData | null = null;
  let boiVerify: ClaimVerifyData | null = null;
  let unverifiedVerify: ClaimVerifyData | null = null;

  // 1. Health endpoint + live Zhihu API check
  await runTest("GET /api/health returns Zhihu live quota", async () => {
    const res = await fetch(`${BASE_URL}/api/health`);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const body = await res.json();
    assert(body.ok === true, "health.ok must be true");
    assert(body.zhihuConfigured === true, "ZHIHU_ACCESS_SECRET must be configured");
    assert(Array.isArray(body.quotas) && body.quotas.length > 0, "Expected non-empty live quotas array");
    const zh = body.quotas.find((q: { apiId: string }) => q.apiId === "zhihu_search");
    assert(typeof zh?.remainingQuota === "number", "Expected numeric remainingQuota for zhihu_search");
    return `zhihu_search remaining=${zh.remainingQuota}, oauthEnabled=${body.oauthEnabled}`;
  });

  // 2. SSRF rejection checks
  const ssrfTargets = [
    "http://127.0.0.1:3103/api/health",
    "http://169.254.169.254/latest/meta-data/",
    "http://localhost:8080",
    "file:///etc/passwd",
    "http://10.0.0.1/admin",
  ];
  await runTest("POST /api/audit-site blocks all SSRF / private targets", async () => {
    for (const target of ssrfTargets) {
      const res = await fetch(`${BASE_URL}/api/audit-site`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: target }),
      });
      assert(res.status === 400, `SSRF target ${target} expected 400, got ${res.status}`);
    }
    return `Blocked ${ssrfTargets.length}/${ssrfTargets.length} private/internal targets`;
  });

  // 3. Live site audit: mature SaaS (linear.app)
  await runTest("POST /api/audit-site on https://linear.app (mature SaaS)", async () => {
    const res = await fetch(`${BASE_URL}/api/audit-site`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://linear.app",
        profile: {
          residency: "mainland_cn",
          hasSsn: false,
          category: "dev_tool",
          monthlyRevenueUsd: 800,
          targetProcessor: "paddle",
        },
      }),
    });
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const json = await res.json();
    assert(json.ok === true, "Expected ok=true");
    const d: SiteAuditData = json.data;
    linearAudit = d;
    assert(d.checks.length >= 8, `Expected >=8 checks, got ${d.checks.length}`);
    assert(d.readinessScore >= 60, `Mature site linear.app expected >=60 score, got ${d.readinessScore}`);
    assert(d.zhihuEvidence.length > 0 || d.globalEvidence.length > 0, "Expected live dual-source evidence");
    for (const ev of [...d.zhihuEvidence, ...d.globalEvidence]) {
      assert(typeof ev.url === "string" && ev.url.startsWith("http"), `Invalid evidence URL: ${ev.url}`);
    }
    return `score=${d.readinessScore}, verdict=${d.overallVerdict}, engine=${d.reasoningEngine}, zhihu=${d.zhihuEvidence.length}, global=${d.globalEvidence.length}`;
  });

  // 4. Live site audit: early indie site (example.com + mainland Stripe risk -> patches generated)
  await runTest("POST /api/audit-site on https://example.com generates patches & flags Stripe risk", async () => {
    const res = await fetch(`${BASE_URL}/api/audit-site`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://example.com",
        profile: {
          residency: "mainland_cn",
          hasSsn: false,
          category: "ai_saas",
          monthlyRevenueUsd: 0,
          targetProcessor: "stripe",
        },
      }),
    });
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const json = await res.json();
    const d: SiteAuditData = json.data;
    exampleAudit = d;
    assert(d.overallVerdict === "HIGH_RISK_REJECT" || d.overallVerdict === "FIX_BEFORE_SUBMIT", `Unexpected verdict ${d.overallVerdict}`);
    assert(d.patches.length >= 2, `Expected >=2 generated compliance patches, got ${d.patches.length}`);
    assert(d.patches.some((p) => p.filename.includes("refund")), "Expected refund policy patch");
    return `score=${d.readinessScore}, verdict=${d.overallVerdict}, patches=${d.patches.map((p) => p.filename).join(",")}`;
  });

  // 5. Manual fallback text merge test
  await runTest("POST /api/audit-site honors manualText fallback cleanly", async () => {
    const res = await fetch(`${BASE_URL}/api/audit-site`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://example.com",
        profile: {
          residency: "mainland_cn",
          hasSsn: false,
          category: "dev_tool",
          monthlyRevenueUsd: 1000,
          targetProcessor: "paddle",
        },
        manualText:
          "Pricing: $19/month subscription, cancel anytime. Refund policy: 14-day full refund guarantee. Terms of Service and Privacy Policy available. Contact support@example.com. Operated by Example Software Ltd.",
      }),
    });
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const json = await res.json();
    assert(json.data.usedManualFallback === true, "Expected usedManualFallback=true");
    return `usedManualFallback=true, score=${json.data.readinessScore}`;
  });

  // 6. Claim check: BOI Outdated
  await runTest("POST /api/verify-claim detects 2026 BOI outdated claim", async () => {
    const res = await fetch(`${BASE_URL}/api/verify-claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        claim: "2026年注册美国怀俄明LLC成立30天内必须强制向FinCEN申报BOI，不报每天罚500美元",
      }),
    });
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const json = await res.json();
    const d: ClaimVerifyData = json.data;
    boiVerify = d;
    assert(d.verdict === "OUTDATED" || d.verdict === "CAVEAT", `Expected OUTDATED/CAVEAT for BOI, got ${d.verdict}`);
    assert(d.globalEvidence.length > 0, "Expected official global evidence for BOI");
    return `verdict=${d.verdict}, engine=${d.reasoningEngine}, agencyFiltered=${d.agencyFilteredCount}, global=${d.globalEvidence.length}`;
  });

  // 7. Claim check: Form 5472 CAVEAT / OUTDATED
  await runTest("POST /api/verify-claim catches Form 5472 $25,000 penalty risk", async () => {
    const res = await fetch(`${BASE_URL}/api/verify-claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        claim: "注册美国怀俄明州单人LLC只要当年0营收，就完全不用给IRS报任何税表，没有任何罚款风险",
      }),
    });
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const json = await res.json();
    const d: ClaimVerifyData = json.data;
    assert(d.verdict !== "VALID", `Zero-revenue LLC no-filing claim must NOT be VALID, got ${d.verdict}`);
    return `verdict=${d.verdict}, engine=${d.reasoningEngine}, headline=${d.verdictHeadline.slice(0, 40)}`;
  });

  // 8. Claim check: Honest UNVERIFIED branch (absurd Antarctica claim)
  await runTest("POST /api/verify-claim honestly returns UNVERIFIED on unverifiable claim", async () => {
    const res = await fetch(`${BASE_URL}/api/verify-claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        claim: "2026年南极洲麦克默多站推出独立开发者AI软件专项免税数字游民签证补贴",
      }),
    });
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const json = await res.json();
    const d: ClaimVerifyData = json.data;
    unverifiedVerify = d;
    assert(d.verdict === "UNVERIFIED", `Expected honest UNVERIFIED, got ${d.verdict}`);
    return `verdict=${d.verdict}, engine=${d.reasoningEngine}`;
  });

  // 9. RFC 5545 .ics calendar export
  await runTest("GET /api/calendar-ics generates valid RFC 5545 calendar with Form 5472 & VALARM", async () => {
    const res = await fetch(`${BASE_URL}/api/calendar-ics?entity=wyoming_llc&project=TestApp&year=2027`);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const ct = res.headers.get("content-type") || "";
    assert(ct.includes("text/calendar"), `Unexpected content-type: ${ct}`);
    const text = await res.text();
    assert(text.includes("BEGIN:VCALENDAR") && text.includes("END:VCALENDAR"), "Missing VCALENDAR bounds");
    assert(text.includes("Form 5472"), "Missing Form 5472 event");
    assert(text.includes("BEGIN:VALARM"), "Missing VALARM trigger");
    return `length=${text.length} chars, content-type=${ct}`;
  });

  // 10. Home page SSR check
  await runTest("GET / renders LaunchAudit workbench HTML cleanly", async () => {
    const res = await fetch(`${BASE_URL}/`);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const html = await res.text();
    assert(html.includes("出海对账台"), "Missing app title in SSR HTML");
    assert(!html.includes("ZHIHU_ACCESS_SECRET"), "Secret name leaked in HTML");
    return `HTML length=${html.length} bytes`;
  });

  // 11. Four-channel processorMatrix & benchmarkComparison validation
  await runTest("SiteAuditResponse.processorMatrix evaluates all 4 processors accurately", async () => {
    assert(linearAudit && exampleAudit, "Prerequisite site audit responses missing");
    const expectedIds = ["paddle", "stripe", "lemonsqueezy", "creem"];
    const validStatuses = new Set(["READY", "FIX_NEEDED", "BLOCKED"]);

    for (const [label, audit] of [
      ["linear.app", linearAudit],
      ["example.com", exampleAudit],
    ] as const) {
      const matrix = audit.processorMatrix;
      assert(Array.isArray(matrix) && matrix.length === 4, `${label}: expected 4 processorMatrix items, got ${matrix?.length}`);
      const ids = new Set(matrix.map((m) => m.processor));
      for (const id of expectedIds) {
        assert(ids.has(id), `${label}: missing processor ${id} in processorMatrix`);
      }
      for (const m of matrix) {
        assert(typeof m.fitScore === "number" && m.fitScore >= 0 && m.fitScore <= 100, `${label}/${m.processor}: invalid fitScore ${m.fitScore}`);
        assert(validStatuses.has(m.status), `${label}/${m.processor}: invalid status ${m.status}`);
        assert(typeof m.topBlocker === "string" && m.topBlocker.length > 0, `${label}/${m.processor}: empty topBlocker`);
        assert(typeof m.estimatedReviewDays === "string" && m.estimatedReviewDays.length > 0, `${label}/${m.processor}: empty estimatedReviewDays`);
      }
    }

    const linearStripe = linearAudit.processorMatrix!.find((m) => m.processor === "stripe");
    assert(linearStripe?.status === "BLOCKED", `Mainland CN w/o SSN Stripe should be BLOCKED, got ${linearStripe?.status}`);
    assert(
      linearAudit.processorMatrix!.some((m) => m.processor !== "stripe" && m.fitScore >= 60),
      "Mature site should have viable MoR channel"
    );
    assert(
      linearAudit.benchmarkComparison &&
        linearAudit.benchmarkComparison.totalBenchmarkedSites === 16 &&
        typeof linearAudit.benchmarkComparison.percentile === "number",
      "Missing or invalid benchmarkComparison on SiteAuditResponse"
    );

    const summary = linearAudit.processorMatrix!.map((m) => `${m.processor}:${m.fitScore}/${m.status}`).join(", ");
    return `${summary}; benchmarkPercentile=${linearAudit.benchmarkComparison.percentile}%`;
  });

  // 12. Real 16-site benchmark API validation
  await runTest("GET /api/benchmark returns real 16-site dataset & non-empty rule pass rates", async () => {
    const res = await fetch(`${BASE_URL}/api/benchmark`);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const json = await res.json();
    assert(json.ok === true, "Expected ok=true");
    const d = json.data;
    assert(d.totalTargets === 16, `Expected totalTargets=16, got ${d.totalTargets}`);
    assert(Array.isArray(d.samples) && d.samples.length === 16, `Expected 16 site samples, got ${d.samples?.length}`);
    assert(typeof d.crawledCount === "number" && d.crawledCount >= 10, `Expected >=10 crawled sites, got ${d.crawledCount}`);
    assert(d.crawledCount + d.blockedCount === 16, `crawledCount (${d.crawledCount}) + blockedCount (${d.blockedCount}) must equal 16`);
    assert(Array.isArray(d.ruleStats) && d.ruleStats.length >= 10, `Expected >=10 ruleStats, got ${d.ruleStats?.length}`);
    for (const r of d.ruleStats) {
      assert(typeof r.passRatePct === "number" && r.passRatePct >= 0 && r.passRatePct <= 100, `Invalid passRatePct for ${r.ruleId}`);
      assert(typeof r.gapRatePct === "number" && r.gapRatePct >= 0 && r.gapRatePct <= 100, `Invalid gapRatePct for ${r.ruleId}`);
    }
    assert(Array.isArray(d.topMissingRules) && d.topMissingRules.length >= 3, "Expected >=3 topMissingRules");
    return `scannedAt=${d.scannedAt}, crawled=${d.crawledCount}/16, blocked=${d.blockedCount}, avg=${d.averageScore}, median=${d.medianScore}, rules=${d.ruleStats.length}`;
  });

  // 13. ClaimVerifyResponse agencyRatioPct & officialPrimaryCount validation
  await runTest("ClaimVerifyResponse includes agencyRatioPct and officialPrimaryCount", async () => {
    assert(boiVerify && unverifiedVerify, "Prerequisite claim verification responses missing");
    assert(
      typeof boiVerify.agencyRatioPct === "number" && boiVerify.agencyRatioPct >= 0 && boiVerify.agencyRatioPct <= 100,
      `BOI invalid agencyRatioPct: ${boiVerify.agencyRatioPct}`
    );
    assert(
      typeof boiVerify.officialPrimaryCount === "number" && boiVerify.officialPrimaryCount > 0,
      `BOI expected officialPrimaryCount > 0, got ${boiVerify.officialPrimaryCount}`
    );
    assert(
      typeof unverifiedVerify.agencyRatioPct === "number" && unverifiedVerify.agencyRatioPct >= 0 && unverifiedVerify.agencyRatioPct <= 100,
      `UNVERIFIED invalid agencyRatioPct: ${unverifiedVerify.agencyRatioPct}`
    );
    assert(
      typeof unverifiedVerify.officialPrimaryCount === "number" && unverifiedVerify.officialPrimaryCount === 0,
      `Antarctica UNVERIFIED expected officialPrimaryCount=0, got ${unverifiedVerify.officialPrimaryCount}`
    );
    return `BOI agencyRatioPct=${boiVerify.agencyRatioPct}%, officialPrimaryCount=${boiVerify.officialPrimaryCount}; UNVERIFIED officialPrimaryCount=${unverifiedVerify.officialPrimaryCount}`;
  });

  // 14. Patches include footer-legal-snippet.html
  await runTest("SiteAuditResponse.patches includes footer-legal-snippet.html with valid HTML", async () => {
    assert(exampleAudit, "Prerequisite example.com audit missing");
    const footerPatch = exampleAudit.patches.find((p) => p.filename === "footer-legal-snippet.html");
    assert(footerPatch, `Expected footer-legal-snippet.html in patches: ${exampleAudit.patches.map((p) => p.filename).join(",")}`);
    assert(footerPatch.markdown.includes("<footer") && footerPatch.markdown.includes("/refund"), "footer-legal-snippet.html missing expected footer/refund markup");
    assert(
      exampleAudit.pageSignals && typeof exampleAudit.pageSignals.footerDeadLinkCount === "number",
      "Missing deep pageSignals on SiteAuditResponse"
    );
    return `filename=${footerPatch.filename}, format=${footerPatch.format || "html"}, length=${footerPatch.markdown.length} chars`;
  });

  // 15. Share deep link returns 200 cleanly
  await runTest("GET /?tab=site-audit&url=https://example.com deep link returns 200 cleanly", async () => {
    const res = await fetch(`${BASE_URL}/?tab=site-audit&url=https://example.com&proc=paddle`);
    assert(res.status === 200, `Expected 200 for deep link, got ${res.status}`);
    const html = await res.text();
    assert(html.includes("出海对账台"), "Missing app title in deep link response");
    assert(!html.includes("ZHIHU_ACCESS_SECRET") && !html.includes("DEEPSEEK_API_KEY"), "Secret name leaked in deep link HTML");

    const benchRes = await fetch(`${BASE_URL}/?tab=benchmark`);
    assert(benchRes.status === 200, `Expected 200 for benchmark tab deep link, got ${benchRes.status}`);
    return `site-audit deep link=200 (${html.length} bytes), benchmark deep link=200`;
  });

  const passed = results.filter((r) => r.pass).length;
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n=== Summary: ${passed}/${results.length} passed, ${failed} failed ===`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Fatal harness error:", err);
  process.exit(1);
});
