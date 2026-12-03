"use client";

import { ArrowRightLeft, CheckCircle2, AlertTriangle, XCircle, Building2, UserCheck } from "lucide-react";
import type { ProcessorFitAssessment, ProcessorFitStatus, TargetProcessor } from "@/lib/types";

interface MultiProcessorMatrixProps {
  matrix: ProcessorFitAssessment[];
  activeProcessor: TargetProcessor;
  loading: boolean;
  onSwitchProcessor: (processor: TargetProcessor) => void;
}

const STATUS_META: Record<
  ProcessorFitStatus,
  { label: string; cls: string; barCls: string; scoreCls: string; icon: typeof CheckCircle2 }
> = {
  READY: {
    label: "可直接送审",
    cls: "bg-emerald-50 text-emerald-800 border-emerald-200",
    barCls: "bg-emerald-600",
    scoreCls: "text-emerald-800",
    icon: CheckCircle2,
  },
  FIX_NEEDED: {
    label: "补齐后送审",
    cls: "bg-amber-50 text-amber-900 border-amber-200",
    barCls: "bg-amber-500",
    scoreCls: "text-amber-800",
    icon: AlertTriangle,
  },
  BLOCKED: {
    label: "高危阻断",
    cls: "bg-red-50 text-red-800 border-red-200",
    barCls: "bg-red-600",
    scoreCls: "text-red-800",
    icon: XCircle,
  },
};

export function MultiProcessorMatrix({
  matrix,
  activeProcessor,
  loading,
  onSwitchProcessor,
}: MultiProcessorMatrixProps) {
  if (!matrix || matrix.length === 0) return null;

  return (
    <section
      aria-label="四通道并行过审适配矩阵"
      className="audit-sheet rounded-lg overflow-hidden"
    >
      <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h2 className="text-base font-bold text-slate-900">
            四通道并行过审适配矩阵（Paddle / Stripe / Lemon Squeezy / Creem）
          </h2>
          <p className="text-xs text-slate-500">
            基于同一份官网实抓证据与创始人画像并行评估 4 条主流收款通道；点击任意通道可切换为主目标并重算推荐。
          </p>
        </div>
        <span className="text-xs font-mono-num text-slate-500 shrink-0">
          {loading ? "正在按新通道重算……" : "一次实抓 · 四路对照"}
        </span>
      </div>

      {/* Desktop Ledger Table */}
      <div className="hidden md:block">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
              <th className="py-2.5 pl-6 pr-3 font-semibold w-[19%]">支付通道</th>
              <th className="py-2.5 px-3 font-semibold w-[15%]">模式与主体</th>
              <th className="py-2.5 px-3 font-semibold w-[13%]">通道适配分</th>
              <th className="py-2.5 px-3 font-semibold w-[12%]">审核状态</th>
              <th className="py-2.5 px-3 font-semibold">头号卡点 / 关键提示</th>
              <th className="py-2.5 px-3 font-semibold w-[12%]">预计审核周期</th>
              <th className="py-2.5 pl-3 pr-6 font-semibold text-right w-[11%] no-print">切换评估</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {matrix.map((item) => {
              const meta = STATUS_META[item.status] || STATUS_META.FIX_NEEDED;
              const StatusIcon = meta.icon;
              const isActive = item.processor === activeProcessor;
              const clampedScore = Math.max(0, Math.min(100, item.fitScore));

              return (
                <tr
                  key={item.processor}
                  className={`transition-colors ${
                    isActive ? "bg-blue-50/45" : "bg-white hover:bg-slate-50/70"
                  }`}
                >
                  <td className="py-3.5 pl-6 pr-3 align-top">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-sm text-slate-900">{item.name}</span>
                      {item.recommended && (
                        <span className="px-1.5 py-0.5 text-[11px] font-semibold rounded bg-blue-50 text-[#1d4ed8] border border-blue-200">
                          推荐
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono-num text-slate-500 mt-0.5">
                      {item.feeSummary}
                    </div>
                  </td>

                  <td className="py-3.5 px-3 align-top text-slate-700">
                    <div className="font-mono-num font-semibold text-slate-900">{item.modelType}</div>
                    <div className="inline-flex items-center gap-1 text-[11px] text-slate-600 mt-0.5">
                      {item.needsEntity ? (
                        <>
                          <Building2 className="w-3 h-3 text-slate-500 shrink-0" />
                          <span>需离岸主体</span>
                        </>
                      ) : (
                        <>
                          <UserCheck className="w-3 h-3 text-emerald-700 shrink-0" />
                          <span>个人免主体</span>
                        </>
                      )}
                    </div>
                  </td>

                  <td className="py-3.5 px-3 align-top">
                    <div className={`font-mono-num font-bold text-sm ${meta.scoreCls}`}>
                      {item.fitScore}
                      <span className="text-[11px] font-normal text-slate-500"> / 100</span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full max-w-[96px] bg-slate-100 rounded-sm overflow-hidden">
                      <div
                        className={`h-full ${meta.barCls}`}
                        style={{ width: `${clampedScore}%` }}
                      />
                    </div>
                  </td>

                  <td className="py-3.5 px-3 align-top">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 font-semibold border rounded whitespace-nowrap ${meta.cls}`}
                    >
                      <StatusIcon className="w-3 h-3 shrink-0" />
                      <span>{meta.label}</span>
                    </span>
                    {item.blockerCount > 0 && (
                      <div className="text-[11px] font-mono-num text-slate-500 mt-1">
                        {item.blockerCount} 项关键阻断
                      </div>
                    )}
                  </td>

                  <td className="py-3.5 px-3 align-top text-slate-700 leading-relaxed">
                    {item.topBlocker}
                  </td>

                  <td className="py-3.5 px-3 align-top font-mono-num text-slate-700 whitespace-nowrap">
                    {item.estimatedReviewDays}
                  </td>

                  <td className="py-3.5 pl-3 pr-6 align-top text-right no-print">
                    {isActive ? (
                      <span className="inline-flex items-center px-2 py-1 text-[11px] font-semibold text-[#1d4ed8] bg-blue-50 border border-blue-200 rounded whitespace-nowrap">
                        当前目标
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => onSwitchProcessor(item.processor)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-800 bg-white border border-slate-300 hover:border-[#1d4ed8] hover:text-[#1d4ed8] rounded transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <ArrowRightLeft className="w-3 h-3" />
                        <span>切换重算</span>
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Hairline List */}
      <div className="md:hidden divide-y divide-slate-200">
        {matrix.map((item) => {
          const meta = STATUS_META[item.status] || STATUS_META.FIX_NEEDED;
          const StatusIcon = meta.icon;
          const isActive = item.processor === activeProcessor;
          const clampedScore = Math.max(0, Math.min(100, item.fitScore));

          return (
            <div
              key={item.processor}
              className={`p-4 space-y-2.5 text-xs ${isActive ? "bg-blue-50/45" : "bg-white"}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-sm text-slate-900">{item.name}</span>
                    {item.recommended && (
                      <span className="px-1.5 py-0.5 text-[11px] font-semibold rounded bg-blue-50 text-[#1d4ed8] border border-blue-200">
                        推荐
                      </span>
                    )}
                    {isActive && (
                      <span className="px-1.5 py-0.5 text-[11px] font-semibold rounded bg-slate-900 text-white">
                        当前目标
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 font-mono-num">
                    <span>{item.modelType}</span>
                    <span>·</span>
                    <span>{item.needsEntity ? "需离岸主体" : "个人免主体"}</span>
                    <span>·</span>
                    <span>{item.feeSummary}</span>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className={`font-mono-num font-bold text-base leading-none ${meta.scoreCls}`}>
                    {item.fitScore}
                    <span className="text-[11px] font-normal text-slate-500">/100</span>
                  </div>
                  <span
                    className={`mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-semibold border rounded ${meta.cls}`}
                  >
                    <StatusIcon className="w-3 h-3 shrink-0" />
                    <span>{meta.label}</span>
                  </span>
                </div>
              </div>

              <div className="h-1.5 w-full bg-slate-100 rounded-sm overflow-hidden">
                <div className={`h-full ${meta.barCls}`} style={{ width: `${clampedScore}%` }} />
              </div>

              <p className="text-slate-700 leading-relaxed">
                <span className="font-semibold text-slate-900">头号卡点：</span>
                {item.topBlocker}
              </p>

              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="font-mono-num text-[11px] text-slate-500">
                  预计审核：{item.estimatedReviewDays}
                  {item.blockerCount > 0 ? ` · ${item.blockerCount} 项阻断` : ""}
                </span>
                {!isActive && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => onSwitchProcessor(item.processor)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#1d4ed8] bg-white border border-slate-300 hover:border-[#1d4ed8] rounded cursor-pointer disabled:opacity-50 no-print"
                  >
                    <ArrowRightLeft className="w-3 h-3" />
                    <span>切为 {item.name} 重算</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
