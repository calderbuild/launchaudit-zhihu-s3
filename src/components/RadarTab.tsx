"use client";

import { useState } from "react";
import { ExternalLink, RefreshCw, AlertTriangle } from "lucide-react";
import { RADAR_VERIFIED_ENTRIES, RADAR_VERIFIED_META } from "@/data/radar-verified";
import type { RadarEntry } from "@/lib/types";
import { AgencyAdStamp, VerdictStamp } from "./VerdictBadge";

interface RadarTabProps {
  onLiveVerifyClaim: (claim: string) => void;
}

const CATEGORIES: { id: "all" | RadarEntry["category"]; label: string }[] = [
  { id: "all", label: "全部 8 项实测" },
  { id: "payment", label: "支付过审与风控" },
  { id: "tax_entity", label: "美港主体与报税" },
  { id: "fx_compliance", label: "结汇与境外个税" },
  { id: "growth", label: "海外冷启动渠道" },
];

export function RadarTab({ onLiveVerifyClaim }: RadarTabProps) {
  const [cat, setCat] = useState<"all" | RadarEntry["category"]>("all");

  const filtered = cat === "all" ? RADAR_VERIFIED_ENTRIES : RADAR_VERIFIED_ENTRIES.filter((e) => e.category === cat);

  return (
    <div className="space-y-6">
      <div className="audit-sheet rounded-lg p-5 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
          <div className="space-y-1.5 max-w-2xl">
            <h2 className="text-xl font-bold text-slate-900">2026 中国独立开发者出海攻略失效雷达</h2>
            <p className="text-sm text-slate-600">
              基于知乎开放平台 <code className="font-mono-num text-xs bg-slate-100 px-1.5 py-0.5 rounded">zhihu_search</code> 与海外官方权威域{" "}
              <code className="font-mono-num text-xs bg-slate-100 px-1.5 py-0.5 rounded">global_search</code>{" "}
              实测对撞（核验日期 {RADAR_VERIFIED_META.auditedDate}）。每条均附真实可点击原帖与监管机构原文，不编造案例。
            </p>
          </div>
          <div className="grid grid-cols-3 gap-3 shrink-0 text-center">
            <div className="border border-slate-200 rounded px-3 py-2 bg-slate-50">
              <div className="text-lg font-bold font-mono-num text-slate-900">{RADAR_VERIFIED_META.totalZhihuScanned}</div>
              <div className="text-xs text-slate-500">实扫知乎原帖</div>
            </div>
            <div className="border border-red-200 rounded px-3 py-2 bg-red-50/70">
              <div className="text-lg font-bold font-mono-num text-red-800">{RADAR_VERIFIED_META.outdatedOrCaveatCount}</div>
              <div className="text-xs text-red-700">过时或高危坑</div>
            </div>
            <div className="border border-purple-200 rounded px-3 py-2 bg-purple-50/70">
              <div className="text-lg font-bold font-mono-num text-purple-800">{RADAR_VERIFIED_META.agencySoftAdsDetected}</div>
              <div className="text-xs text-purple-700">揪出中介软文</div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-4">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCat(c.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors cursor-pointer ${
                cat === c.id
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-700 border-slate-200 hover:border-slate-400"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-4">
        {filtered.map((item) => (
          <article key={item.id} className="audit-sheet rounded-lg overflow-hidden">
            <div className="p-5 border-b border-slate-200 bg-slate-50/60 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <VerdictStamp status={item.verdict} />
                  <h3 className="text-base font-bold text-slate-900">{item.topic}</h3>
                </div>
                <p className="text-sm text-slate-700 font-medium">{item.commonClaim}</p>
              </div>
              <button
                type="button"
                onClick={() => onLiveVerifyClaim(item.commonClaim.replace(/[「」]/g, ""))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1d4ed8] bg-white border border-slate-300 rounded hover:border-[#1d4ed8] shrink-0 self-start cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                实时重跑双源对撞
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
              <div className="p-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="font-semibold text-slate-800">知乎社区实测 / 常见说法</span>
                  <span className="font-mono-num">
                    {item.zhihuSource.date} · {item.zhihuSource.votes} 赞
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={item.zhihuSource.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm font-semibold text-slate-900 hover:text-[#1d4ed8] inline-flex items-center gap-1"
                  >
                    <span>{item.zhihuSource.title}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                  </a>
                  {item.zhihuSource.isAgencySoftAd && <AgencyAdStamp signals={["推广代办"]} />}
                </div>
                <p className="text-xs text-slate-500">作者：{item.zhihuSource.author}</p>
                <p className="text-sm text-slate-600 leading-relaxed">{item.zhihuSource.excerpt}</p>
              </div>

              <div className="p-5 space-y-2.5 bg-blue-50/20">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="font-semibold text-[#1d4ed8]">海外 / 监管官方一手条款</span>
                  <span className="font-mono-num">
                    {item.officialSource.host} · {item.officialSource.date}
                  </span>
                </div>
                <a
                  href={item.officialSource.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm font-semibold text-slate-900 hover:text-[#1d4ed8] inline-flex items-center gap-1"
                >
                  <span>{item.officialSource.title}</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                </a>
                <p className="text-xs text-slate-500 font-mono-num">权威等级 {item.officialSource.authorityLevel} / 4</p>
                <p className="text-sm text-slate-700 leading-relaxed">{item.officialSource.excerpt}</p>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-white border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-start gap-2 text-slate-700">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-900">踩坑代价：</strong>
                  {item.costOfMistake}
                </span>
              </div>
              <div className="text-slate-900 font-medium sm:text-right">
                可执行原则：{item.actionableRule}
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
