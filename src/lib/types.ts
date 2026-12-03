export type VerdictStatus = "VALID" | "OUTDATED" | "CAVEAT" | "UNVERIFIED";

export type CheckSeverity = "PASS" | "FAIL" | "WARN" | "UNVERIFIED";

export type TargetProcessor = "paddle" | "stripe" | "lemonsqueezy" | "creem";

export type ProductCategory = "ai_saas" | "dev_tool" | "digital_goods" | "ai_media";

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
  pages: PageCrawlSnapshot[];
  checks: AuditCheckItem[];
  patches: GeneratedPatch[];
  zhihuEvidence: ZhihuEvidenceItem[];
  globalEvidence: GlobalEvidenceItem[];
  agencyFilteredCount: number;
  reasoningSummary: string;
  reasoningEngine: "zhida" | "deepseek_fallback" | "deterministic_only";
  honestLimitations: string[];
};

export type ClaimVerifyResponse = {
  verifiedAt: string;
  claim: string;
  verdict: VerdictStatus;
  verdictHeadline: string;
  staleDelta: string;
  actionableAdvice: string;
  zhihuEvidence: ZhihuEvidenceItem[];
  globalEvidence: GlobalEvidenceItem[];
  agencyFilteredCount: number;
  reasoningEngine: "zhida" | "deepseek_fallback" | "deterministic_only";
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
