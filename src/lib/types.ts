export type VerdictStatus = "VALID" | "OUTDATED" | "CAVEAT" | "UNVERIFIED";

export type CheckSeverity = "PASS" | "FAIL" | "WARN" | "UNVERIFIED";

export type TargetProcessor = "paddle" | "stripe" | "lemonsqueezy" | "creem";

export type ProductCategory = "ai_saas" | "dev_tool" | "digital_goods" | "ai_media";

export type ReasoningEngine =
  | "deepseek_flash"
  | "deepseek_v4_pro"
  | "zhida"
  | "deepseek_fallback"
  | "deterministic_only";

export type AiUnderwriterBrief = {
  siteBusinessModel: string;
  priorityFixes: string[];
  customClauseFocus: string[];
};

export type ClaimCounterPoint = {
  point: string;
  source: string;
  date: string;
  implication: string;
};

export type FounderProfile = {
  residency: "mainland_cn" | "hk_overseas";
  hasSsn: boolean;
  category: ProductCategory;
  monthlyRevenueUsd: number;
  targetProcessor: TargetProcessor;
};

export type ZhihuEvidenceItem = {
  title: string;
  author: string;
  voteUpCount: number;
  commentCount: number;
  editDate: string;
  url: string;
  snippet: string;
  authorityLevel: string;
  isAgencySoftAd: boolean;
  agencySignals: string[];
};

export type GlobalEvidenceItem = {
  title: string;
  host: string;
  editDate: string;
  url: string;
  snippet: string;
  authorityLevel: string;
  isOfficialPrimary: boolean;
  isLowQualitySeo: boolean;
};

export type PageCrawlSnapshot = {
  role: "home" | "pricing" | "terms" | "privacy" | "refund" | "about";
  url: string;
  status: number | null;
  ok: boolean;
  blockedReason?: string;
  title: string;
  textLength: number;
  excerpt: string;
};

export type AuditCheckItem = {
  id: string;
  label: string;
  category: "legal" | "pricing" | "identity" | "risk_policy" | "technical";
  status: CheckSeverity;
  finding: string;
  impact: string;
  fixAction: string;
  affectedProcessors: TargetProcessor[];
  evidenceUrl?: string;
};

export type GeneratedPatch = {
  id: string;
  filename: string;
  title: string;
  reason: string;
  markdown: string;
  format?: "markdown" | "html";
};

export type ProcessorFitStatus = "READY" | "FIX_NEEDED" | "BLOCKED";

export type ProcessorFitAssessment = {
  processor: TargetProcessor;
  name: string;
  modelType: "MoR" | "PSP";
  fitScore: number;
  status: ProcessorFitStatus;
  needsEntity: boolean;
  topBlocker: string;
  estimatedReviewDays: string;
  feeSummary: string;
  recommended: boolean;
  blockerCount: number;
};

export type DeepPageSignals = {
  footerDeadLinkCount: number;
  footerDeadLinkSamples: string[];
  insecureHttpLinkCount: number;
  pricingBehindLoginWall: boolean;
  hasExplicitCancelDetails: boolean;
};

export type BenchmarkRuleStat = {
  ruleId: string;
  label: string;
  category: AuditCheckItem["category"];
  passCount: number;
  warnCount: number;
  failCount: number;
  unverifiedCount: number;
  passRatePct: number;
  passOrWarnRatePct: number;
  gapRatePct: number;
};

export type BenchmarkSiteSample = {
  host: string;
  url: string;
  segment: string;
  crawledOk: boolean;
  crawlBlocked: boolean;
  pagesOkCount: number;
  pagesTotalCount: number;
  readinessScore: number;
  overallVerdict: "READY" | "FIX_BEFORE_SUBMIT" | "HIGH_RISK_REJECT" | "INCOMPLETE_CRAWL";
  passCount: number;
  warnCount: number;
  failCount: number;
  missingRules: string[];
  footerDeadLinkCount: number;
};

export type BenchmarkDataset = {
  scannedAt: string;
  methodology: string;
  totalTargets: number;
  crawledCount: number;
  blockedCount: number;
  averageScore: number;
  medianScore: number;
  scoreDistribution: {
    bucket: string;
    count: number;
  }[];
  ruleStats: BenchmarkRuleStat[];
  topMissingRules: {
    ruleId: string;
    label: string;
    failCount: number;
    warnCount: number;
    gapRatePct: number;
  }[];
  samples: BenchmarkSiteSample[];
};

export type BenchmarkComparison = {
  scannedAt: string;
  sampleSize: number;
  totalBenchmarkedSites: number;
  averageScore: number;
  medianScore: number;
  percentile: number;
  rankLabel: string;
};

export type SiteAuditResponse = {
  auditedAt: string;
  targetUrl: string;
  normalizedOrigin: string;
  crawlBlocked: boolean;
  crawlSummary: string;
  usedManualFallback: boolean;
  readinessScore: number;
  overallVerdict: "READY" | "FIX_BEFORE_SUBMIT" | "HIGH_RISK_REJECT" | "INCOMPLETE_CRAWL";
  recommendedPath: {
    primary: string;
    reason: string;
    avoid: string;
  };
  processorMatrix: ProcessorFitAssessment[];
  pageSignals: DeepPageSignals;
  benchmarkComparison: BenchmarkComparison;
  pages: PageCrawlSnapshot[];
  checks: AuditCheckItem[];
  patches: GeneratedPatch[];
  zhihuEvidence: ZhihuEvidenceItem[];
  globalEvidence: GlobalEvidenceItem[];
  agencyFilteredCount: number;
  reasoningSummary: string;
  reasoningEngine: ReasoningEngine;
  aiUnderwriterBrief?: AiUnderwriterBrief;
  honestLimitations: string[];
};

export type ClaimVerifyResponse = {
  verifiedAt: string;
  claim: string;
  verdict: VerdictStatus;
  verdictHeadline: string;
  staleDelta: string;
  actionableAdvice: string;
  counterEvidencePoints?: ClaimCounterPoint[];
  zhihuEvidence: ZhihuEvidenceItem[];
  globalEvidence: GlobalEvidenceItem[];
  agencyFilteredCount: number;
  agencyRatioPct: number;
  officialPrimaryCount: number;
  reasoningEngine: ReasoningEngine;
  cached: boolean;
  honestNote: string;
};

export type RadarEntry = {
  id: string;
  topic: string;
  category: "payment" | "tax_entity" | "growth" | "fx_compliance";
  commonClaim: string;
  verdict: VerdictStatus;
  verdictHeadline: string;
  timelineShift: string;
  costOfMistake: string;
  zhihuSource: {
    title: string;
    author: string;
    date: string;
    votes: number;
    url: string;
    excerpt: string;
    isAgencySoftAd: boolean;
  };
  officialSource: {
    title: string;
    host: string;
    date: string;
    authorityLevel: string;
    url: string;
    excerpt: string;
  };
  actionableRule: string;
};

export type TcoRouteResult = {
  id: "mor_creem_polar" | "mor_paddle" | "us_wyoming_llc_stripe" | "hk_ltd_stripe";
  name: string;
  tag: string;
  needsEntity: boolean;
  year1CostUsd: number;
  year3TotalCostUsd: number;
  effectiveFeeRatePct: number;
  setupDays: string;
  hiddenRiskUsd: number;
  hiddenRiskLabel: string;
  fitVerdict: "BEST_FIT" | "VIABLE" | "OVERKILL" | "HIGH_RISK";
  summary: string;
  breakdown: { label: string; amountUsd: number; note: string }[];
};
