"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  Search,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Copy,
  Check,
  Download,
  FileCode2,
  Globe,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  Loader2,
  Printer,
  Package,
  Link2,
  BarChart3,
} from "lucide-react";
import { SITE_AUDIT_PRESETS } from "@/data/preset-audits";
import {
  buildCombinedPatchesMarkdown,
  buildPrintableReportHtml,
} from "@/lib/audit-report-export";
import type {
  FounderProfile,
  ProductCategory,
  ReasoningEngine,
  SiteAuditResponse,
  TargetProcessor,
} from "@/lib/types";
import { AgencyAdStamp, CheckStamp } from "./VerdictBadge";
import { MultiProcessorMatrix } from "./MultiProcessorMatrix";
import {
  AuditDiffBanner,
  AuditHistoryBar,
  clearAllAuditHistory,
  computeDiffForResult,
  loadAuditHistory,
  removeAuditHistoryEntry,
  saveAuditToHistory,
  type AuditDiffSummary,
  type AuditHistoryEntry,
} from "./AuditHistoryBar";
import type { UserBenchmarkSite } from "./BenchmarkTab";

export interface SiteAuditDeepLink {
  url: string;
  proc?: TargetProcessor;
  seq: number;
}

interface SiteAuditTabProps {
  deepLink?: SiteAuditDeepLink | null;
  onAuditCompleted?: (site: UserBenchmarkSite) => void;
  onOpenBenchmark?: () => void;
}

const LOADING_STEPS = [
  "正在公网抓取目标站首页、定价与法律条款页（已启用 SSRF 防护）",
  "正在并行测算 Paddle / Stripe / Lemon Squeezy / Creem 四通道适配分",
  "正在检索知乎社区实测原帖并过滤离岸代办软文",
  "正在交叉比对海外支付与监管机构一手条款",
  "正在生成可直接部署的合规条款补丁与页脚 HTML 代码",
];

const PAGE_ROLE_LABELS: Record<string, string> = {
  home: "首页",
  pricing: "定价页",
  terms: "服务条款",
  privacy: "隐私政策",
  refund: "退款政策",
  about: "关于/联系",
};

const CATEGORY_LABELS: Record<string, string> = {
  legal: "法律条款",
  pricing: "定价透明",
  identity: "主体身份",
  risk_policy: "风控适配",
  technical: "基础可用",
};

const OVERALL_VERDICT_MAP: Record<
  SiteAuditResponse["overallVerdict"],
  { label: string; cls: string; scoreColor: string }
> = {
  READY: {
    label: "结构齐备 · 可准备提交审核",
    cls: "bg-emerald-50 text-emerald-900 border-emerald-200",
    scoreColor: "text-emerald-800",
  },
  FIX_BEFORE_SUBMIT: {
    label: "存在缺口 · 建议先补齐必改项再送审",
    cls: "bg-amber-50 text-amber-950 border-amber-200",
    scoreColor: "text-amber-800",
  },
  HIGH_RISK_REJECT: {
    label: "高拒审风险 · 存在阻断红线",
    cls: "bg-red-50 text-red-900 border-red-200",
    scoreColor: "text-red-800",
  },
  INCOMPLETE_CRAWL: {
    label: "公网抓取受限 · 需粘贴页面文本补充核验",
    cls: "bg-slate-100 text-slate-800 border-slate-300",
    scoreColor: "text-slate-700",
  },
};

const ENGINE_LABELS: Record<ReasoningEngine, string> = {
  deepseek_flash: "DeepSeek Flash 结构化深度研判",
  deepseek_v4_pro: "DeepSeek V4 Pro 深度研判",
  zhida: "知乎直答 zhida-fast-1p5 研判",
  deepseek_fallback: "DeepSeek 降级兜底研判",
  deterministic_only: "确定性风控规则引擎",
};

const DEFAULT_PROFILE: FounderProfile = {
  residency: "mainland_cn",
  hasSsn: false,
  category: "ai_saas",
  monthlyRevenueUsd: 0,
  targetProcessor: "paddle",
};

function extractHost(originOrUrl: string): string {
  try {
    return new URL(originOrUrl).host;
  } catch {
    return originOrUrl.replace(/^https?:\/\//, "").split("/")[0] || originOrUrl;
  }
}

export function SiteAuditTab({
  deepLink,
  onAuditCompleted,
  onOpenBenchmark,
}: SiteAuditTabProps) {
  const [url, setUrl] = useState("");
  const [profile, setProfile] = useState<FounderProfile>(DEFAULT_PROFILE);
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [result, setResult] = useState<SiteAuditResponse | null>(null);
  const [showOnlyIssues, setShowOnlyIssues] = useState(false);
  const [activePatchIdx, setActivePatchIdx] = useState(0);
  const [copiedPatchId, setCopiedPatchId] = useState<string | null>(null);
  const [copiedShareLink, setCopiedShareLink] = useState(false);
  const [downloadedPack, setDownloadedPack] = useState(false);
  const [manualText, setManualText] = useState("");
  const [showManualBox, setShowManualBox] = useState(false);
  const [showAgencyAds, setShowAgencyAds] = useState(false);
  const [history, setHistory] = useState<AuditHistoryEntry[]>([]);
  const [auditDiff, setAuditDiff] = useState<AuditDiffSummary | null>(null);

  const historyRef = useRef<AuditHistoryEntry[]>([]);
  const profileRef = useRef<FounderProfile>(DEFAULT_PROFILE);
  const handledDeepLinkSeqRef = useRef<number | null>(null);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    const stored = loadAuditHistory();
    setHistory(stored);
    historyRef.current = stored;
    if (stored.length > 0 && onAuditCompleted) {
      const latest = stored[0];
      onAuditCompleted({
        score: latest.readinessScore,
        host: latest.host,
        origin: latest.normalizedOrigin,
        processor: latest.targetProcessor,
        auditedAt: latest.auditedAt,
      });
    }
  }, [onAuditCompleted]);

  useEffect(() => {
    if (!loading) {
      setLoadingStep(0);
      return;
    }
    const timer = setInterval(() => {
      setLoadingStep((prev) => (prev + 1 < LOADING_STEPS.length ? prev + 1 : prev));
    }, 1800);
    return () => clearInterval(timer);
  }, [loading]);

  const runAudit = useCallback(
    async (targetUrl: string, targetProfile: FounderProfile, fallbackText = "") => {
      const cleaned = targetUrl.trim();
      if (!cleaned) {
        setError("请输入准备送审的产品官网网址（例如 https://your-saas.com），或点击下方样例直接实测。");
        return;
      }
      setError(null);
      setActionNotice(null);
      setLoading(true);
      setActivePatchIdx(0);
      setShowAgencyAds(false);
      try {
        const resp = await fetch("/api/audit-site", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: cleaned,
            profile: targetProfile,
            manualText: fallbackText.trim() || undefined,
          }),
        });
        const json = await resp.json();
        if (!resp.ok || !json.ok) {
          setError(json.error || "官网体检请求失败，请检查网址格式后重试。");
          return;
        }
        const data: SiteAuditResponse = json.data;
        setResult(data);
        if (data.crawlBlocked && !fallbackText.trim()) {
          setShowManualBox(true);
        }

        const { entries: nextEntries, diff } = saveAuditToHistory(
          historyRef.current,
          data,
          targetProfile
        );
        historyRef.current = nextEntries;
        setHistory(nextEntries);
        setAuditDiff(diff);

        onAuditCompleted?.({
          score: data.readinessScore,
          host: extractHost(data.normalizedOrigin),
          origin: data.normalizedOrigin,
          processor: targetProfile.targetProcessor,
          auditedAt: data.auditedAt,
        });
      } catch (e) {
        setError(
          e instanceof Error
            ? `网络请求中断（${e.message}）。请确认服务在线后重试。`
            : "网络请求中断，请稍后重试。"
        );
      } finally {
        setLoading(false);
      }
    },
    [onAuditCompleted]
  );

  useEffect(() => {
    if (!deepLink || !deepLink.url) return;
    if (handledDeepLinkSeqRef.current === deepLink.seq) return;
    handledDeepLinkSeqRef.current = deepLink.seq;

    const nextProfile: FounderProfile = {
      ...profileRef.current,
      targetProcessor: deepLink.proc || profileRef.current.targetProcessor,
    };
    setUrl(deepLink.url);
    setProfile(nextProfile);
    profileRef.current = nextProfile;
    setManualText("");
    setShowManualBox(false);
    runAudit(deepLink.url, nextProfile, "");
  }, [deepLink, runAudit]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    runAudit(url, profile, "");
  }

  function handlePreset(presetIdx: number) {
    const preset = SITE_AUDIT_PRESETS[presetIdx];
    if (!preset) return;
    setUrl(preset.url);
    setProfile(preset.profile);
    setManualText("");
    setShowManualBox(false);
    runAudit(preset.url, preset.profile, "");
  }

  function handleSwitchProcessorFromMatrix(nextProc: TargetProcessor) {
    const nextProfile: FounderProfile = { ...profile, targetProcessor: nextProc };
    setProfile(nextProfile);
    const targetUrl = result?.targetUrl || url;
    if (targetUrl) {
      runAudit(targetUrl, nextProfile, manualText);
    }
  }

  function handleSelectHistoryEntry(entry: AuditHistoryEntry) {
    setUrl(entry.targetUrl);
    setProfile(entry.profile);
    setError(null);
    setActionNotice(null);
    setActivePatchIdx(0);
    setShowAgencyAds(false);

    if (entry.snapshot) {
      setResult(entry.snapshot);
      // Compare against records older than this entry in the history array
      const entryIdx = history.findIndex((h) => h.id === entry.id);
      const olderEntries = entryIdx >= 0 ? history.slice(entryIdx + 1) : [];
      setAuditDiff(computeDiffForResult(olderEntries, entry.snapshot, entry.targetProcessor));
      onAuditCompleted?.({
        score: entry.readinessScore,
        host: entry.host,
        origin: entry.normalizedOrigin,
        processor: entry.targetProcessor,
        auditedAt: entry.auditedAt,
      });
    } else {
      runAudit(entry.targetUrl, entry.profile, "");
    }
  }

  function handleReauditHistoryEntry(entry: AuditHistoryEntry) {
    setUrl(entry.targetUrl);
    setProfile(entry.profile);
    setManualText("");
    setShowManualBox(false);
    runAudit(entry.targetUrl, entry.profile, "");
  }

  function handleRemoveHistoryEntry(id: string) {
    const next = removeAuditHistoryEntry(history, id);
    historyRef.current = next;
    setHistory(next);
  }

  function handleClearHistory() {
    clearAllAuditHistory();
    historyRef.current = [];
    setHistory([]);
    setAuditDiff(null);
  }

  function triggerDownload(filename: string, content: string, mimeType: string) {
    const blob = new Blob([content], { type: mimeType });
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objectUrl);
  }

  async function handleCopyPatch(id: string, markdown: string) {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopiedPatchId(id);
      setTimeout(() => setCopiedPatchId(null), 2000);
    } catch {
      setError("浏览器剪贴板受限，请直接点击「下载文件」获取补丁。");
    }
  }

  function handleDownloadPatch(filename: string, content: string, format?: "markdown" | "html") {
    const isHtml = format === "html" || filename.endsWith(".html");
    triggerDownload(
      filename,
      content,
      isHtml ? "text/html;charset=utf-8" : "text/markdown;charset=utf-8"
    );
  }

  function handleExportPdfReport() {
    if (!result) return;
    setActionNotice(null);
    const html = buildPrintableReportHtml(result, profile);
    const printWin = window.open("", "_blank");
    if (printWin) {
      printWin.document.open();
      printWin.document.write(html);
      printWin.document.close();
      printWin.focus();
      setTimeout(() => {
        try {
          printWin.print();
        } catch {
          // User can still click the toolbar print button inside the report window
        }
      }, 280);
      setActionNotice("已在新窗口生成正式审计报告，请在打印对话框中选择「另存为 PDF」。");
    } else {
      const hostSlug = extractHost(result.normalizedOrigin).replace(/[^a-zA-Z0-9.-]/g, "-");
      triggerDownload(
        `launchaudit-report-${hostSlug}.html`,
        html,
        "text/html;charset=utf-8"
      );
      setActionNotice("浏览器拦截了打印新窗，已改为下载可打印 HTML 报告，打开后按 Ctrl/Cmd+P 即可另存为 PDF。");
    }
  }

  function handleDownloadCompliancePack() {
    if (!result) return;
    const packMarkdown = buildCombinedPatchesMarkdown(result, profile);
    triggerDownload(
      "launchaudit-compliance-pack.md",
      packMarkdown,
      "text/markdown;charset=utf-8"
    );
    setDownloadedPack(true);
    setTimeout(() => setDownloadedPack(false), 2400);
  }

  async function handleCopyShareLink() {
    if (!result || typeof window === "undefined") return;
    const shareUrl = `${window.location.origin}/?tab=site-audit&url=${encodeURIComponent(
      result.targetUrl
    )}&proc=${encodeURIComponent(profile.targetProcessor)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShareLink(true);
      setActionNotice(`已复制体检直达链接，评委或团队成员打开即可自动复跑：${shareUrl}`);
      setTimeout(() => setCopiedShareLink(false), 2400);
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = shareUrl;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
        setCopiedShareLink(true);
        setActionNotice(`已复制体检直达链接：${shareUrl}`);
        setTimeout(() => setCopiedShareLink(false), 2400);
      } catch {
        setActionNotice(`直达链接已生成（请手动复制）：${shareUrl}`);
      }
    }
  }

  const severityOrder: Record<string, number> = { FAIL: 0, WARN: 1, UNVERIFIED: 2, PASS: 3 };
  const sortedChecks = result
    ? [...result.checks]
        .sort((a, b) => (severityOrder[a.status] ?? 9) - (severityOrder[b.status] ?? 9))
        .filter((c) => (!showOnlyIssues ? true : c.status !== "PASS"))
    : [];

  const failCount = result ? result.checks.filter((c) => c.status === "FAIL").length : 0;
  const warnCount = result ? result.checks.filter((c) => c.status === "WARN").length : 0;
  const passCount = result ? result.checks.filter((c) => c.status === "PASS").length : 0;

  const cleanZhihu = result ? result.zhihuEvidence.filter((z) => !z.isAgencySoftAd) : [];
  const agencyZhihu = result ? result.zhihuEvidence.filter((z) => z.isAgencySoftAd) : [];
  const activePatch = result?.patches[activePatchIdx];
  const activePatchIsHtml = activePatch
    ? activePatch.format === "html" || activePatch.filename.endsWith(".html")
    : false;

  return (
    <div className="space-y-6">
      <section className="audit-sheet rounded-lg p-5 sm:p-6 space-y-5 no-print">
        <div className="space-y-1">
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            海外支付送审前体检与合规补丁生成
          </h1>
          <p className="text-sm text-slate-600 max-w-3xl">
            输入产品官网，实时抓取首页、定价、退款、条款与隐私页，并行评估 Paddle / Stripe / Lemon Squeezy / Creem
            四条通道适配度，自动对撞知乎实测与海外官方条款，输出全套可落盘补丁包与 PDF 审计报告。
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <label htmlFor="audit-url-input" className="sr-only">
              产品官网 URL
            </label>
            <div className="relative flex-1">
              <Globe className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="audit-url-input"
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="输入待送审的产品官网，如 https://your-saas.com"
                disabled={loading}
                className="w-full pl-10 pr-3.5 py-2.5 text-sm font-mono-num bg-white border border-slate-300 rounded text-slate-900 placeholder:text-slate-400 focus:border-[#1d4ed8]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1d4ed8] hover:bg-[#1e40af] disabled:opacity-60 rounded transition-colors shrink-0 cursor-pointer"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              {loading ? "正在实抓体检" : "运行官网送审体检"}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-1">
            <div>
              <label htmlFor="profile-residency" className="block text-xs font-medium text-slate-600 mb-1">
                创始人常驻身份
              </label>
              <select
                id="profile-residency"
                value={profile.residency}
                onChange={(e) =>
                  setProfile((p) => ({
                    ...p,
                    residency: e.target.value === "hk_overseas" ? "hk_overseas" : "mainland_cn",
                  }))
                }
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded text-slate-900"
              >
                <option value="mainland_cn">中国大陆居民</option>
                <option value="hk_overseas">香港或海外居民</option>
              </select>
            </div>

            <div>
              <label htmlFor="profile-ssn" className="block text-xs font-medium text-slate-600 mb-1">
                美国 SSN / ITIN
              </label>
              <select
                id="profile-ssn"
                value={profile.hasSsn ? "yes" : "no"}
                onChange={(e) => setProfile((p) => ({ ...p, hasSsn: e.target.value === "yes" }))}
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded text-slate-900"
              >
                <option value="no">无美国 SSN</option>
                <option value="yes">有美国 SSN / 美籍合伙人</option>
              </select>
            </div>

            <div>
              <label htmlFor="profile-category" className="block text-xs font-medium text-slate-600 mb-1">
                产品类目
              </label>
              <select
                id="profile-category"
                value={profile.category}
                onChange={(e) => setProfile((p) => ({ ...p, category: e.target.value as ProductCategory }))}
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded text-slate-900"
              >
                <option value="ai_saas">AI SaaS 订阅工具</option>
                <option value="dev_tool">开发者工具 / API</option>
                <option value="digital_goods">数字商品 / 模板</option>
                <option value="ai_media">AI 图像/音视频生成</option>
              </select>
            </div>

            <div>
              <label htmlFor="profile-mrr" className="block text-xs font-medium text-slate-600 mb-1">
                当前月流水（美元）
              </label>
              <input
                id="profile-mrr"
                type="number"
                min={0}
                max={1000000}
                step={100}
                value={profile.monthlyRevenueUsd}
                onChange={(e) =>
                  setProfile((p) => ({ ...p, monthlyRevenueUsd: Math.max(0, Number(e.target.value) || 0) }))
                }
                className="w-full px-2.5 py-2 text-xs font-mono-num bg-white border border-slate-300 rounded text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="profile-processor" className="block text-xs font-medium text-slate-600 mb-1">
                拟提交收款通道
              </label>
              <select
                id="profile-processor"
                value={profile.targetProcessor}
                onChange={(e) =>
                  setProfile((p) => ({ ...p, targetProcessor: e.target.value as TargetProcessor }))
                }
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded text-slate-900"
              >
                <option value="paddle">Paddle（MoR）</option>
                <option value="stripe">Stripe（需美/港主体）</option>
                <option value="lemonsqueezy">Lemon Squeezy（MoR）</option>
                <option value="creem">Creem（轻量 MoR）</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
            <span className="text-xs text-slate-500">一键实测样例：</span>
            {SITE_AUDIT_PRESETS.map((preset, idx) => (
              <button
                key={preset.id}
                type="button"
                disabled={loading}
                onClick={() => handlePreset(idx)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded transition-colors cursor-pointer disabled:opacity-50"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </form>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 text-sm bg-red-50 border border-red-200 rounded text-red-900"
          >
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {loading && (
          <div className="border border-slate-200 rounded p-4 bg-slate-50 space-y-2.5">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
              <Loader2 className="w-4 h-4 animate-spin text-[#1d4ed8]" />
              <span>{LOADING_STEPS[loadingStep]}</span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {LOADING_STEPS.map((_, idx) => (
                <div
                  key={idx}
                  className={`h-1 rounded-full transition-colors ${
                    idx <= loadingStep ? "bg-[#1d4ed8]" : "bg-slate-200"
                  }`}
                />
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Persistent History Ledger (up to 12 local records) */}
      <AuditHistoryBar
        entries={history}
        activeOrigin={result?.normalizedOrigin}
        activeAuditedAt={result?.auditedAt}
        loading={loading}
        onSelectEntry={handleSelectHistoryEntry}
        onReauditEntry={handleReauditHistoryEntry}
        onRemoveEntry={handleRemoveHistoryEntry}
        onClearAll={handleClearHistory}
      />

      {!result && !loading && (
        <section className="audit-sheet rounded-lg divide-y divide-slate-200">
          <div className="p-5 sm:p-6">
            <h2 className="text-sm font-bold text-slate-900">体检覆盖的 10 项海外支付审核硬指标</h2>
            <p className="text-xs text-slate-600 mt-1">
              所有检查均基于目标官网实抓 HTML + 创始人身份约束，绝不绕过 Cloudflare/防爬挑战；遇到拦截自动诚实降级为手动粘贴文案复检。
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 text-xs">
            <div className="p-4 space-y-1.5">
              <div className="font-semibold text-slate-900">法律与消费者保护页</div>
              <p className="text-slate-600">
                检测退款政策（Paddle 强制 14 天兜底口径）、服务条款（ToS）、隐私政策（GDPR/CCPA）是否可公网直达且非占位空页。
              </p>
            </div>
            <div className="p-4 space-y-1.5">
              <div className="font-semibold text-slate-900">定价透明与主体核验</div>
              <p className="text-slate-600">
                校验公网定价页金额、订阅计费周期说明、独立域名客服邮箱（拒绝纯 Gmail/QQ 邮箱）及页脚法律主体披露。
              </p>
            </div>
            <div className="p-4 space-y-1.5">
              <div className="font-semibold text-slate-900">身份错配与 AI 类目红线</div>
              <p className="text-slate-600">
                结合你的常驻身份、SSN 与月流水，核查是否踩中「0 流水盲目注册美国 LLC 冲 Stripe」或 AI 音视频高危 AUP 限制。
              </p>
            </div>
          </div>
        </section>
      )}

      {result && (
        <div className="space-y-6">
          {/* Verdict Summary Ledger */}
          <section className="audit-sheet rounded-lg overflow-hidden">
            {/* Export / Share Action Bar */}
            <div className="px-5 sm:px-6 py-3 bg-slate-50/80 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 no-print">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span className="font-semibold text-slate-900">体检报告操作</span>
                <span className="font-mono-num text-slate-500">{result.normalizedOrigin}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportPdfReport}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:border-[#1d4ed8] hover:text-[#1d4ed8] rounded transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>导出 PDF 审计报告</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCompliancePack}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1d4ed8] hover:bg-[#1e40af] rounded transition-colors cursor-pointer"
                >
                  {downloadedPack ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>已下载补丁包</span>
                    </>
                  ) : (
                    <>
                      <Package className="w-3.5 h-3.5" />
                      <span>打包下载全套补丁</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleCopyShareLink}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:border-[#1d4ed8] hover:text-[#1d4ed8] rounded transition-colors cursor-pointer"
                >
                  {copiedShareLink ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      <span>已复制直达链接</span>
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3.5 h-3.5" />
                      <span>复制体检直达链接</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {actionNotice && (
              <div
                role="status"
                className="px-5 sm:px-6 py-2.5 bg-blue-50/60 border-b border-blue-200 text-xs text-slate-800 break-all no-print"
              >
                {actionNotice}
              </div>
            )}

            <div className="p-5 sm:p-6 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 text-xs font-semibold border rounded ${
                      OVERALL_VERDICT_MAP[result.overallVerdict].cls
                    }`}
                  >
                    {OVERALL_VERDICT_MAP[result.overallVerdict].label}
                  </span>
                  <span className="text-xs font-mono-num text-slate-500">{result.normalizedOrigin}</span>
                  {result.usedManualFallback && (
                    <span className="text-xs px-2 py-0.5 rounded bg-blue-50 text-[#1d4ed8] border border-blue-200">
                      已合并手动粘贴文案
                    </span>
                  )}
                </div>
                <p className="text-sm text-slate-800 leading-relaxed max-w-3xl">{result.reasoningSummary}</p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                  <span>研判引擎：{ENGINE_LABELS[result.reasoningEngine] || result.reasoningEngine}</span>
                  <span className="font-mono-num">
                    必改阻断 {failCount} · 建议补齐 {warnCount} · 通过 {passCount}
                  </span>
                </div>
              </div>

              <div className="shrink-0 flex md:flex-col items-baseline md:items-end gap-2 md:gap-0 border-t md:border-t-0 pt-3 md:pt-0 border-slate-200">
                <div
                  className={`text-3xl font-bold font-mono-num ${
                    OVERALL_VERDICT_MAP[result.overallVerdict].scoreColor
                  }`}
                >
                  {result.readinessScore}
                  <span className="text-sm font-normal text-slate-500"> / 100</span>
                </div>
                <div className="text-xs text-slate-500">送审就绪分</div>
              </div>
            </div>

            {/* Same-Domain Before/After Diff Banner */}
            <AuditDiffBanner diff={auditDiff} />

            {/* Benchmark Positioning Strip */}
            {result.benchmarkComparison && (
              <div className="px-5 sm:px-6 py-3 bg-slate-50/60 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-slate-700">
                  <BarChart3 className="w-3.5 h-3.5 text-[#1d4ed8] shrink-0" />
                  <span className="font-semibold text-slate-900">实测基准定位：</span>
                  <span>{result.benchmarkComparison.rankLabel}</span>
                  <span className="font-mono-num text-slate-500">
                    （{result.benchmarkComparison.sampleSize}/{result.benchmarkComparison.totalBenchmarkedSites} 站实测均值{" "}
                    {result.benchmarkComparison.averageScore} / 中位 {result.benchmarkComparison.medianScore} 分）
                  </span>
                </div>
                {onOpenBenchmark && (
                  <button
                    type="button"
                    onClick={onOpenBenchmark}
                    className="text-[#1d4ed8] font-medium hover:underline shrink-0 self-start sm:self-auto cursor-pointer no-print"
                  >
                    在基准分布图中查看位置
                  </button>
                )}
              </div>
            )}

            {/* Tailored AI Underwriter Brief */}
            {result.aiUnderwriterBrief && (
              <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 border-t border-slate-200 bg-white text-xs">
                <div className="p-4 sm:px-6 space-y-1">
                  <div className="font-semibold text-slate-700">识别产品业务形态</div>
                  <p className="text-slate-900 leading-relaxed">
                    {result.aiUnderwriterBrief.siteBusinessModel}
                  </p>
                </div>
                <div className="p-4 sm:px-6 space-y-1">
                  <div className="font-semibold text-slate-700">定制优先整改项</div>
                  {result.aiUnderwriterBrief.priorityFixes.length > 0 ? (
                    <ul className="list-disc pl-4 text-slate-800 space-y-0.5">
                      {result.aiUnderwriterBrief.priorityFixes.map((fix, idx) => (
                        <li key={idx}>{fix}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-slate-600">当前无高危优先整改项。</p>
                  )}
                </div>
                <div className="p-4 sm:px-6 space-y-1">
                  <div className="font-semibold text-[#1d4ed8]">条款定制建议要点</div>
                  {result.aiUnderwriterBrief.customClauseFocus.length > 0 ? (
                    <ul className="list-disc pl-4 text-slate-800 space-y-0.5">
                      {result.aiUnderwriterBrief.customClauseFocus.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-slate-600">沿用标准 SaaS 合规条款模板即可。</p>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 border-t border-slate-200 text-sm">
              <div className="p-4 sm:px-6 bg-emerald-50/40 space-y-1">
                <div className="text-xs font-semibold text-emerald-900">当前阶段推荐收款路线</div>
                <div className="font-bold text-emerald-950">{result.recommendedPath.primary}</div>
                <p className="text-xs text-emerald-900/80 leading-relaxed">{result.recommendedPath.reason}</p>
              </div>
              <div className="p-4 sm:px-6 bg-red-50/35 space-y-1">
                <div className="text-xs font-semibold text-red-900">建议立即避开的坑</div>
                <div className="font-bold text-red-950">{result.recommendedPath.avoid}</div>
                <p className="text-xs text-red-900/80 leading-relaxed">{result.crawlSummary}</p>
              </div>
            </div>

            {/* Crawled Pages Strip + Deep Page Signals */}
            <div className="px-5 sm:px-6 py-3.5 bg-slate-50 border-t border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">公网多页实抓明细与页面信号</span>
                <button
                  type="button"
                  onClick={() => setShowManualBox((v) => !v)}
                  className="text-xs text-[#1d4ed8] hover:underline cursor-pointer no-print"
                >
                  {showManualBox ? "收起手动补录文本框" : "站点有防爬或 SPA 渲染？粘贴文本补充复检"}
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                {result.pages.map((pg) => (
                  <a
                    key={pg.role}
                    href={pg.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded border text-xs transition-colors ${
                      pg.ok
                        ? "bg-white border-slate-200 text-slate-800 hover:border-[#1d4ed8]"
                        : "bg-slate-100/80 border-slate-200 text-slate-500 hover:border-slate-400"
                    }`}
                    title={pg.blockedReason || pg.url}
                  >
                    <span className="truncate font-medium">{PAGE_ROLE_LABELS[pg.role] || pg.role}</span>
                    <span
                      className={`font-mono-num shrink-0 ${
                        pg.ok ? "text-emerald-700" : pg.status === 403 ? "text-amber-700" : "text-slate-500"
                      }`}
                    >
                      {pg.ok ? pg.status : pg.status ? `${pg.status}` : "未通"}
                    </span>
                  </a>
                ))}
              </div>

              {result.pageSignals && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-slate-200 text-xs">
                  <div className="text-slate-700">
                    <span className="text-slate-500">页脚空链/死链：</span>
                    <span
                      className={`font-mono-num font-semibold ${
                        result.pageSignals.footerDeadLinkCount > 0 ? "text-amber-800" : "text-emerald-800"
                      }`}
                    >
                      {result.pageSignals.footerDeadLinkCount} 处
                    </span>
                  </div>
                  <div className="text-slate-700">
                    <span className="text-slate-500">明文 HTTP 链接：</span>
                    <span
                      className={`font-mono-num font-semibold ${
                        result.pageSignals.insecureHttpLinkCount > 0 ? "text-amber-800" : "text-emerald-800"
                      }`}
                    >
                      {result.pageSignals.insecureHttpLinkCount} 处
                    </span>
                  </div>
                  <div className="text-slate-700">
                    <span className="text-slate-500">定价登录墙：</span>
                    <span
                      className={`font-semibold ${
                        result.pageSignals.pricingBehindLoginWall ? "text-red-800" : "text-emerald-800"
                      }`}
                    >
                      {result.pageSignals.pricingBehindLoginWall ? "疑似遮挡" : "公网可见"}
                    </span>
                  </div>
                  <div className="text-slate-700">
                    <span className="text-slate-500">取消订阅说明：</span>
                    <span
                      className={`font-semibold ${
                        result.pageSignals.hasExplicitCancelDetails ? "text-emerald-800" : "text-amber-800"
                      }`}
                    >
                      {result.pageSignals.hasExplicitCancelDetails ? "已写明路径" : "未明确细节"}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Honest Manual Fallback */}
            {showManualBox && (
              <div className="p-5 sm:p-6 border-t border-amber-200 bg-amber-50/40 space-y-3 no-print">
                <div className="flex items-start gap-2 text-xs text-amber-950">
                  <ShieldAlert className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
                  <div>
                    <strong className="font-semibold">诚实降级通道（不绕过防爬验证）：</strong>
                    {result.crawlBlocked
                      ? "目标站开启了防爬挑战或纯前端渲染导致正文不足，系统拒绝绕过限制。请直接复制该站首页、定价页或条款页文字贴在下方，立即按同一套风控规则复检。"
                      : "如果目标站部分条款页采用客户端动态渲染或位于二级路由，可把文字贴在下方补充核验。"}
                  </div>
                </div>
                <textarea
                  rows={4}
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                  placeholder="粘贴官网首页文案、定价说明、退款政策或页脚联系邮箱/公司名称……"
                  className="w-full p-3 text-xs bg-white border border-amber-300 rounded text-slate-900 placeholder:text-slate-400"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={loading || manualText.trim().length < 20}
                    onClick={() => runAudit(url || result.targetUrl, profile, manualText)}
                    className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded cursor-pointer"
                  >
                    合并粘贴文本重新体检
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* 4-Processor Parallel Underwriting Matrix */}
          <MultiProcessorMatrix
            matrix={result.processorMatrix}
            activeProcessor={profile.targetProcessor}
            loading={loading}
            onSwitchProcessor={handleSwitchProcessorFromMatrix}
          />

          {/* 10-Item Underwriter Checklist */}
          <section className="audit-sheet rounded-lg overflow-hidden">
            <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">支付通道风控逐项核验清单</h2>
                <p className="text-xs text-slate-500">默认按「必改阻断 → 建议补齐 → 未核验 → 通过」排序</p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none no-print">
                <input
                  type="checkbox"
                  checked={showOnlyIssues}
                  onChange={(e) => setShowOnlyIssues(e.target.checked)}
                  className="rounded border-slate-300"
                />
                仅看未通过项（{failCount + warnCount}）
              </label>
            </div>

            <div className="divide-y divide-slate-200">
              {sortedChecks.map((item) => (
                <div key={item.id} className="p-4 sm:px-6 space-y-2 print-avoid-break">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <CheckStamp status={item.status} />
                      <h3 className="text-sm font-semibold text-slate-900">{item.label}</h3>
                      <span className="text-xs text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                        {CATEGORY_LABELS[item.category] || item.category}
                      </span>
                    </div>
                    {item.evidenceUrl && (
                      <a
                        href={item.evidenceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-mono-num text-[#1d4ed8] hover:underline"
                      >
                        查看核验页
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                  <p className="text-sm text-slate-700">{item.finding}</p>
                  {item.status !== "PASS" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
                      <div className="text-slate-600">
                        <span className="font-semibold text-slate-800">拒审影响：</span>
                        {item.impact}
                      </div>
                      <div className="text-slate-700">
                        <span className="font-semibold text-[#1d4ed8]">整改动作：</span>
                        {item.fixAction}
                      </div>
                    </div>
                  )}
                </div>
              ))}
              {sortedChecks.length === 0 && (
                <div className="p-6 text-sm text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>当前筛选下无未通过项，全部核验通过。</span>
                </div>
              )}
            </div>
          </section>

          {/* Auto-Generated Compliance Patches */}
          {result.patches.length > 0 && (
            <section className="audit-sheet rounded-lg overflow-hidden">
              <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <FileCode2 className="w-4 h-4 text-[#1d4ed8]" />
                    <span>自动生成的合规条款与页脚代码补丁（{result.patches.length} 份）</span>
                  </h2>
                  <p className="text-xs text-slate-500">
                    覆盖缺失法律条款 Markdown 与页脚导航 HTML 片段，上线前替换方括号占位符即可；也支持右上角一键打包全套下载。
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5 no-print">
                  {result.patches.map((patch, idx) => (
                    <button
                      key={patch.id}
                      type="button"
                      onClick={() => setActivePatchIdx(idx)}
                      className={`px-2.5 py-1 text-xs font-mono-num rounded border transition-colors cursor-pointer ${
                        idx === activePatchIdx
                          ? "bg-slate-900 text-white border-slate-900"
                          : "bg-white text-slate-700 border-slate-300 hover:border-slate-500"
                      }`}
                    >
                      {patch.filename}
                    </button>
                  ))}
                </div>
              </div>

              {activePatch && (
                <div className="p-5 sm:p-6 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="text-xs text-slate-600">
                      <span className="font-semibold text-slate-900">{activePatch.title}：</span>
                      {activePatch.reason}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0 no-print">
                      <button
                        type="button"
                        onClick={() => handleCopyPatch(activePatch.id, activePatch.markdown)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:border-slate-500 rounded cursor-pointer"
                      >
                        {copiedPatchId === activePatch.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                            <span>已复制</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>{activePatchIsHtml ? "复制 HTML" : "复制 Markdown"}</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleDownloadPatch(
                            activePatch.filename,
                            activePatch.markdown,
                            activePatch.format
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1d4ed8] hover:bg-[#1e40af] rounded cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>下载 {activePatch.filename}</span>
                      </button>
                    </div>
                  </div>

                  <pre className="p-4 text-xs font-mono-num bg-slate-50 border border-slate-200 rounded overflow-x-auto text-slate-800 leading-relaxed max-h-80 overflow-y-auto whitespace-pre-wrap">
                    {activePatch.markdown}
                  </pre>
                </div>
              )}
            </section>
          )}

          {/* Dual-Source Evidence Cross-Check */}
          <section className="audit-sheet rounded-lg overflow-hidden">
            <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">实时双源证据对账（知乎社区 × 海外官方）</h2>
              {result.agencyFilteredCount > 0 && (
                <span className="text-xs px-2.5 py-0.5 rounded border bg-purple-50 text-purple-800 border-purple-200 font-medium">
                  已识别并降权 {result.agencyFilteredCount} 条疑似离岸代办软文
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
              <div className="p-5 sm:p-6 space-y-4">
                <div className="text-xs font-semibold text-slate-700">
                  知乎开发者实测（已滤除代办广告，共 {cleanZhihu.length} 条）
                </div>
                {cleanZhihu.length === 0 ? (
                  <p className="text-xs text-slate-500">本次定向检索暂未命中高相关纯净知乎帖。</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {cleanZhihu.map((item, idx) => (
                      <li key={idx} className="py-3 first:pt-0 last:pb-0 space-y-1">
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm font-semibold text-slate-900 hover:text-[#1d4ed8] inline-flex items-start gap-1"
                        >
                          <span>{item.title}</span>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0 mt-1 text-slate-400" />
                        </a>
                        <div className="text-xs text-slate-500 font-mono-num">
                          {item.author} · {item.editDate || "日期未知"} · {item.voteUpCount} 赞
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">{item.snippet}</p>
                      </li>
                    ))}
                  </ul>
                )}

                {agencyZhihu.length > 0 && (
                  <div className="pt-2 border-t border-slate-200 no-print">
                    <button
                      type="button"
                      onClick={() => setShowAgencyAds((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-purple-800 hover:underline cursor-pointer"
                    >
                      {showAgencyAds ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      <span>
                        {showAgencyAds ? "收起" : "查看"}已自动隔离的 {agencyZhihu.length} 条疑似代办软文
                      </span>
                    </button>
                    {showAgencyAds && (
                      <ul className="mt-3 space-y-2.5">
                        {agencyZhihu.map((ad, idx) => (
                          <li
                            key={idx}
                            className="p-3 rounded bg-purple-50/40 border border-purple-200/80 space-y-1 text-xs"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <AgencyAdStamp signals={ad.agencySignals} />
                              <a
                                href={ad.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-medium text-slate-800 hover:text-[#1d4ed8]"
                              >
                                {ad.title}
                              </a>
                            </div>
                            <p className="text-slate-600 line-clamp-2">{ad.snippet}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              <div className="p-5 sm:p-6 space-y-4 bg-blue-50/15">
                <div className="text-xs font-semibold text-[#1d4ed8]">
                  海外官方条款与一手文档（共 {result.globalEvidence.length} 条）
                </div>
                {result.globalEvidence.length === 0 ? (
                  <p className="text-xs text-slate-500">本次检索暂未返回海外官方文档。</p>
                ) : (
                  <ul className="divide-y divide-slate-200/70">
                    {result.globalEvidence.map((item, idx) => (
                      <li key={idx} className="py-3 first:pt-0 last:pb-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.isOfficialPrimary && (
                            <span className="px-1.5 py-0.5 text-[11px] font-semibold rounded bg-blue-50 text-[#1d4ed8] border border-blue-200">
                              官方一手源
                            </span>
                          )}
                          <span className="text-xs font-mono-num text-slate-500">{item.host}</span>
                        </div>
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm font-semibold text-slate-900 hover:text-[#1d4ed8] inline-flex items-start gap-1"
                        >
                          <span>{item.title}</span>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0 mt-1 text-slate-400" />
                        </a>
                        <div className="text-xs text-slate-500 font-mono-num">
                          {item.editDate || "日期未知"} · 权威度 {item.authorityLevel}
                        </div>
                        <p className="text-xs text-slate-700 leading-relaxed line-clamp-3">{item.snippet}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {result.honestLimitations.length > 0 && (
              <div className="px-5 sm:px-6 py-3.5 bg-slate-50 border-t border-slate-200 text-xs text-slate-600 space-y-1">
                <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                  <XCircle className="w-3.5 h-3.5 text-slate-500" />
                  <span>核验边界与诚实说明</span>
                </div>
                <ul className="list-disc pl-5 space-y-0.5">
                  {result.honestLimitations.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
