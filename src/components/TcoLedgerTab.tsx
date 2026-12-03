"use client";

import { useMemo, useState } from "react";
import { Calendar, Download, ChevronDown, ChevronUp, AlertTriangle } from "lucide-react";
import { calculateTcoRoutes } from "@/lib/tco-calculator";
import type { TcoRouteResult } from "@/lib/types";

const FIT_BADGE: Record<TcoRouteResult["fitVerdict"], { label: string; cls: string }> = {
  BEST_FIT: { label: "推荐首选", cls: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  VIABLE: { label: "可行备选", cls: "bg-blue-50 text-[#1d4ed8] border-blue-200" },
  OVERKILL: { label: "早期过重", cls: "bg-amber-50 text-amber-900 border-amber-200" },
  HIGH_RISK: { label: "高风控警示", cls: "bg-red-50 text-red-800 border-red-200" },
};

const QUICK_MRR_STAGES = [
  { label: "冷启动 $0", mrr: 0 },
  { label: "首笔验证 $1,000", mrr: 1000 },
  { label: "稳定起量 $5,000", mrr: 5000 },
  { label: "规模化 $15,000", mrr: 15000 },
];

type EntityOption = "wyoming_llc" | "delaware_llc" | "hk_ltd" | "individual_mor";

const CALENDAR_PREVIEWS: Record<EntityOption, string[]> = {
  wyoming_llc: [
    "2月15日：检查怀俄明州 LLC 年报（Annual Report）与注册代理续费",
    "3月15日：提前 30 天准备 IRS Form 5472 + Pro Forma 1120 关联交易明细",
    "4月15日：[硬截止] IRS Form 5472 联邦申报截止（防 $25,000 起步罚单）",
    "5月15日：中国居民境外所得个税汇算清缴窗口提醒（6月30日截止）",
  ],
  delaware_llc: [
    "3月15日：提前 30 天准备 IRS Form 5472 + Pro Forma 1120 关联交易明细",
    "4月15日：[硬截止] IRS Form 5472 联邦申报截止（防 $25,000 起步罚单）",
    "5月15日：特拉华州 LLC $300 特许经营税截止前提醒（6月1日到期）",
    "5月15日：中国居民境外所得个税汇算清缴窗口提醒（6月30日截止）",
  ],
  hk_ltd: [
    "3月01日：香港公司周年申报（NAR1）与核数师审计凭证整理",
    "5月15日：中国居民境外所得个税汇算清缴窗口提醒（6月30日截止）",
  ],
  individual_mor: [
    "5月15日：中国居民境外所得个税汇算清缴窗口提醒（6月30日截止，整理 MoR 提现账单）",
  ],
};

function fmtUsd(amount: number): string {
  return `$${amount.toLocaleString("en-US")}`;
}

export function TcoLedgerTab() {
  const [monthlyRevenueUsd, setMonthlyRevenueUsd] = useState(1000);
  const [avgOrderUsd, setAvgOrderUsd] = useState(19);
  const [isAiCategory, setIsAiCategory] = useState(true);
  const [hasUsBankOrPartner, setHasUsBankOrPartner] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>("us_wyoming_llc_stripe");

  const [entity, setEntity] = useState<EntityOption>("wyoming_llc");
  const [projectName, setProjectName] = useState("MyIndieSaaS");
  const [taxYear, setTaxYear] = useState(2027);

  const routes = useMemo(
    () =>
      calculateTcoRoutes({
        monthlyRevenueUsd,
        avgOrderUsd,
        isAiCategory,
        hasUsBankOrPartner,
      }),
    [monthlyRevenueUsd, avgOrderUsd, isAiCategory, hasUsBankOrPartner]
  );

  const icsHref = `/api/calendar-ics?entity=${encodeURIComponent(entity)}&project=${encodeURIComponent(
    projectName.trim() || "MyIndieSaaS"
  )}&year=${taxYear}`;

  return (
    <div className="space-y-6">
      {/* Parameter Controls */}
      <section className="audit-sheet rounded-lg p-5 sm:p-6 space-y-5">
        <div className="space-y-1">
          <h2 className="text-xl font-bold text-slate-900">3 年收款与主体总拥有成本（TCO）对账表</h2>
          <p className="text-sm text-slate-600 max-w-3xl">
            纯确定性财务模型（零大模型编数）。把代办广告故意隐瞒的「注册代理续费 + 每年 Form 5472 报税 + 香港核数师审计 +
            跨币种汇损」全部摊进 3 年账本，帮你在不同流水阶段看清该不该注册离岸公司。
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 pt-2 border-t border-slate-200 items-end">
          <div className="md:col-span-5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="mrr-slider" className="font-semibold text-slate-700">
                预估月流水 MRR（美元）
              </label>
              <span className="font-mono-num font-bold text-sm text-[#1d4ed8]">{fmtUsd(monthlyRevenueUsd)} / 月</span>
            </div>
            <input
              id="mrr-slider"
              type="range"
              min={0}
              max={30000}
              step={250}
              value={Math.min(30000, monthlyRevenueUsd)}
              onChange={(e) => setMonthlyRevenueUsd(Number(e.target.value))}
              className="w-full accent-[#1d4ed8] cursor-pointer"
            />
            <div className="flex flex-wrap gap-1.5">
              {QUICK_MRR_STAGES.map((stage) => (
                <button
                  key={stage.mrr}
                  type="button"
                  onClick={() => setMonthlyRevenueUsd(stage.mrr)}
                  className={`px-2 py-1 text-xs rounded border cursor-pointer transition-colors ${
                    monthlyRevenueUsd === stage.mrr
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-400"
                  }`}
                >
                  {stage.label}
                </button>
              ))}
            </div>
          </div>

          <div className="md:col-span-2 space-y-1.5">
            <label htmlFor="mrr-exact" className="block text-xs font-semibold text-slate-700">
              精确月流水（USD）
            </label>
            <input
              id="mrr-exact"
              type="number"
              min={0}
              max={200000}
              step={100}
              value={monthlyRevenueUsd}
              onChange={(e) => setMonthlyRevenueUsd(Math.max(0, Number(e.target.value) || 0))}
              className="w-full px-3 py-2 text-sm font-mono-num bg-white border border-slate-300 rounded text-slate-900"
            />
          </div>

          <div className="md:col-span-2 space-y-1.5">
            <label htmlFor="aov-input" className="block text-xs font-semibold text-slate-700">
              平均客单价（USD）
            </label>
            <input
              id="aov-input"
              type="number"
              min={1}
              max={2000}
              step={1}
              value={avgOrderUsd}
              onChange={(e) => setAvgOrderUsd(Math.max(1, Number(e.target.value) || 19))}
              className="w-full px-3 py-2 text-sm font-mono-num bg-white border border-slate-300 rounded text-slate-900"
            />
          </div>

          <div className="md:col-span-3 space-y-2 text-xs text-slate-700">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isAiCategory}
                onChange={(e) => setIsAiCategory(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>产品含 AI 生成或订阅功能</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={hasUsBankOrPartner}
                onChange={(e) => setHasUsBankOrPartner(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>已有美国银行账户或美籍合伙人</span>
            </label>
          </div>
        </div>
      </section>

      {/* Comparison Ledger */}
      <section className="audit-sheet rounded-lg overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900">4 条主流出海收款路线 3 年账本对比</h3>
          <span className="text-xs font-mono-num text-slate-500">
            3 年累计预估流水：{fmtUsd(monthlyRevenueUsd * 36)}
          </span>
        </div>

        <div className="divide-y divide-slate-200">
          {routes.map((route) => {
            const expanded = expandedId === route.id;
            const badge = FIT_BADGE[route.fitVerdict];
            return (
              <div key={route.id} className="transition-colors">
                <div className="p-5 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 text-xs font-semibold border rounded ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                      <h4 className="text-base font-bold text-slate-900">{route.name}</h4>
                      <span className="text-xs text-slate-500 bg-slate-100 px-2 py-0.5 rounded">{route.tag}</span>
                    </div>
                    <p className="text-sm text-slate-600">{route.summary}</p>
                    <div className="flex items-start gap-1.5 text-xs text-amber-900 pt-0.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                      <span>{route.hiddenRiskLabel}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-4 sm:gap-6 shrink-0 border-t lg:border-t-0 pt-3 lg:pt-0 border-slate-200">
                    <div className="min-w-[84px]">
                      <div className="text-xs text-slate-500">首年成本</div>
                      <div className="text-base font-bold font-mono-num text-slate-900">
                        {fmtUsd(route.year1CostUsd)}
                      </div>
                    </div>
                    <div className="min-w-[96px]">
                      <div className="text-xs text-slate-500">3 年总成本</div>
                      <div className="text-lg font-bold font-mono-num text-[#1d4ed8]">
                        {fmtUsd(route.year3TotalCostUsd)}
                      </div>
                    </div>
                    <div className="min-w-[78px]">
                      <div className="text-xs text-slate-500">综合费率</div>
                      <div className="text-sm font-semibold font-mono-num text-slate-800">
                        {monthlyRevenueUsd > 0 ? `${route.effectiveFeeRatePct}%` : "固定年费"}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : route.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:border-slate-500 rounded cursor-pointer"
                    >
                      <span>明细</span>
                      {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="px-5 sm:px-6 pb-5 pt-3 bg-slate-50/70 border-t border-slate-200">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 mb-3">
                      <span>预计跑通周期：{route.setupDays}</span>
                      <span>
                        是否需要注册离岸实体：{route.needsEntity ? "是（伴随刚性年审报税）" : "否（个人可开）"}
                      </span>
                    </div>
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded bg-white">
                      {route.breakdown.map((row, idx) => (
                        <div
                          key={idx}
                          className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                        >
                          <div>
                            <span className="font-medium text-slate-900">{row.label}</span>
                            <span className="text-slate-500 ml-2">{row.note}</span>
                          </div>
                          <span className="font-mono-num font-semibold text-slate-900 shrink-0">
                            {fmtUsd(row.amountUsd)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="px-5 sm:px-6 py-3 bg-slate-50 border-t border-slate-200 text-xs text-slate-500">
          计算透明口径：Creem/Polar 按 4% + $0.40/笔；Paddle 按 5% + $0.50/笔；美国怀俄明 LLC 按首年 $250 + 次年起 $160/年州年审代理 +
          $450/年 Form 5472 报税 + Stripe 国际卡 3.9% + $0.30/笔；香港公司按首年 $1,050 + 次年起 $1,100/年核数师审计 +
          约 4.9% 含换汇点差。均不含所得税，仅供参考，决策前请核对最新官方费率。
        </div>
      </section>

      {/* One-Click .ics Compliance Calendar Exporter */}
      <section className="audit-sheet rounded-lg p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#1d4ed8]" />
              <span>一键导出防罚单合规日历（标准 RFC 5545 .ics）</span>
            </h3>
            <p className="text-xs text-slate-600">
              导入 Apple Calendar / Google Calendar / 飞书日历，内置提前 7 天弹窗提醒，重点锁死 IRS Form 5472 4月15日截止日（防
              $25,000 漏报罚单）。
            </p>
          </div>
          <a
            href={icsHref}
            download={`launchaudit-${entity}-${taxYear}.ics`}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#1d4ed8] hover:bg-[#1e40af] rounded transition-colors shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>导出 {taxYear} 报税提醒 .ics</span>
          </a>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="ics-entity" className="block text-xs font-medium text-slate-600 mb-1">
              主体类型
            </label>
            <select
              id="ics-entity"
              value={entity}
              onChange={(e) => setEntity(e.target.value as EntityOption)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded text-slate-900"
            >
              <option value="wyoming_llc">美国怀俄明 LLC（含 Form 5472）</option>
              <option value="delaware_llc">美国特拉华 LLC（含 Form 5472 + 特许税）</option>
              <option value="hk_ltd">香港有限公司（含 NAR1 与审计）</option>
              <option value="individual_mor">个人 MoR 无离岸主体（仅中国个税窗口）</option>
            </select>
          </div>

          <div>
            <label htmlFor="ics-project" className="block text-xs font-medium text-slate-600 mb-1">
              产品或公司简称（写入日历标题）
            </label>
            <input
              id="ics-project"
              type="text"
              maxLength={40}
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="ics-year" className="block text-xs font-medium text-slate-600 mb-1">
              申报年度
            </label>
            <select
              id="ics-year"
              value={taxYear}
              onChange={(e) => setTaxYear(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs font-mono-num bg-white border border-slate-300 rounded text-slate-900"
            >
              <option value={2026}>2026 年度</option>
              <option value={2027}>2027 年度</option>
              <option value={2028}>2028 年度</option>
            </select>
          </div>
        </div>

        <div className="border border-slate-200 rounded bg-slate-50 p-4 space-y-1.5">
          <div className="text-xs font-semibold text-slate-700">本次将写入日历的关键节点（共 {CALENDAR_PREVIEWS[entity].length} 条）：</div>
          <ul className="list-disc pl-5 text-xs text-slate-700 space-y-1">
            {CALENDAR_PREVIEWS[entity].map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
