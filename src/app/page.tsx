"use client";

import { useState, useEffect } from "react";
import { Header, type WorkbenchTab } from "@/components/Header";
import { SiteAuditTab } from "@/components/SiteAuditTab";
import { ClaimCheckTab } from "@/components/ClaimCheckTab";
import { RadarTab } from "@/components/RadarTab";
import { TcoLedgerTab } from "@/components/TcoLedgerTab";
import { RADAR_VERIFIED_META } from "@/data/radar-verified";

interface HealthResponse {
  ok: boolean;
  zhihuConfigured: boolean;
  deepseekFallbackReady: boolean;
  oauthEnabled: boolean;
  quotas?: { apiId: string; apiName: string; remainingQuota: number; totalQuota: number }[];
  quotaError?: string;
}

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<WorkbenchTab>("site-audit");
  const [zhihuOnline, setZhihuOnline] = useState<boolean | null>(null);
  const [quotaLabel, setQuotaLabel] = useState("连接检测中");
  const [oauthEnabled, setOauthEnabled] = useState(false);
  const [externalClaim, setExternalClaim] = useState<{ text: string; seq: number } | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/health")
      .then((r) => r.json())
      .then((data: HealthResponse) => {
        if (!active) return;
        setOauthEnabled(Boolean(data.oauthEnabled));
        if (data.zhihuConfigured && data.quotas && data.quotas.length > 0) {
          setZhihuOnline(true);
          const zh = data.quotas.find((q) => q.apiId === "zhihu_search");
          const gl = data.quotas.find((q) => q.apiId === "global_search");
          if (zh && gl) {
            setQuotaLabel(`在线 · 检索余量 ${zh.remainingQuota}/${gl.remainingQuota}`);
          } else {
            setQuotaLabel("实时在线");
          }
        } else if (data.zhihuConfigured) {
          setZhihuOnline(true);
          setQuotaLabel("实时在线");
        } else {
          setZhihuOnline(false);
          setQuotaLabel("规则降级模式");
        }
      })
      .catch(() => {
        if (!active) return;
        setZhihuOnline(false);
        setQuotaLabel("离线降级");
      });
    return () => {
      active = false;
    };
  }, []);

  function handleLiveVerifyFromRadar(claimText: string) {
    setExternalClaim({ text: claimText, seq: Date.now() });
    setActiveTab("claim-check");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Header
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        zhihuOnline={zhihuOnline}
        quotaLabel={quotaLabel}
      />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Compact Verified Context Ribbon */}
        <div className="audit-sheet rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs bg-white">
          <div className="text-slate-700">
            <span className="font-semibold text-slate-900">实测基线（{RADAR_VERIFIED_META.auditedDate}）：</span>
            <span>
              已对撞 {RADAR_VERIFIED_META.totalZhihuScanned} 篇知乎原帖与{" "}
              {RADAR_VERIFIED_META.totalOfficialCrossChecked} 份监管机构官方原文，锁定{" "}
              <strong className="font-mono-num text-red-800">{RADAR_VERIFIED_META.outdatedOrCaveatCount}</strong>{" "}
              项高危过时攻略，揪出{" "}
              <strong className="font-mono-num text-purple-800">{RADAR_VERIFIED_META.agencySoftAdsDetected}</strong>{" "}
              条离岸代办软文。免登录即用。
            </span>
          </div>
          {activeTab !== "radar" && (
            <button
              type="button"
              onClick={() => setActiveTab("radar")}
              className="text-[#1d4ed8] font-medium hover:underline shrink-0 self-start sm:self-auto cursor-pointer"
            >
              查看 8 项实测失效雷达
            </button>
          )}
        </div>

        <div className={activeTab === "site-audit" ? "block" : "hidden"}>
          <SiteAuditTab />
        </div>
        <div className={activeTab === "claim-check" ? "block" : "hidden"}>
          <ClaimCheckTab externalClaim={externalClaim} />
        </div>
        <div className={activeTab === "radar" ? "block" : "hidden"}>
          <RadarTab onLiveVerifyClaim={handleLiveVerifyFromRadar} />
        </div>
        <div className={activeTab === "tco-ledger" ? "block" : "hidden"}>
          <TcoLedgerTab />
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500">
          <div className="space-y-1">
            <p className="text-slate-700 font-medium">
              出海对账台 LaunchAudit · 知乎黑客松 S3（03 赛道 AI × 出海）开源作品（MIT）
            </p>
            <p>
              证据源：知乎开放平台（zhihu_search / global_search / zhida）与 FinCEN、IRS、Stripe、Paddle、香港税务局、国家税务总局公开原文。本工具提供送审排雷与合规信息对账，不构成正式法律或税务执业意见。
            </p>
          </div>
          <div className="shrink-0 font-mono-num text-slate-400">
            {oauthEnabled ? "知乎 OAuth 收藏夹体检：已启用" : "零登录模式 · 收藏夹 OAuth 按官方凭据灰度开关隔离"}
          </div>
        </div>
      </footer>
    </div>
  );
}
