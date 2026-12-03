import type {
  AuditCheckItem,
  FounderProfile,
  ProcessorFitStatus,
  SiteAuditResponse,
} from "./types";

function escapeHtml(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHref(url: string): string {
  const trimmed = (url || "").trim();
  if (/^https?:\/\//i.test(trimmed)) return escapeHtml(trimmed);
  return "#";
}

const VERDICT_LABELS: Record<SiteAuditResponse["overallVerdict"], string> = {
  READY: "结构齐备 · 可准备提交审核",
  FIX_BEFORE_SUBMIT: "存在缺口 · 建议补齐必改项再送审",
  HIGH_RISK_REJECT: "高拒审风险 · 存在阻断红线",
  INCOMPLETE_CRAWL: "公网抓取受限 · 需手动补录正文复检",
};

const CHECK_STATUS_LABELS: Record<AuditCheckItem["status"], { label: string; badgeClass: string }> = {
  PASS: { label: "通过", badgeClass: "badge-pass" },
  WARN: { label: "建议补齐", badgeClass: "badge-warn" },
  FAIL: { label: "必改阻断", badgeClass: "badge-fail" },
  UNVERIFIED: { label: "未核验", badgeClass: "badge-muted" },
};

const FIT_STATUS_LABELS: Record<ProcessorFitStatus, { label: string; badgeClass: string }> = {
  READY: { label: "可直接送审", badgeClass: "badge-pass" },
  FIX_NEEDED: { label: "补齐后送审", badgeClass: "badge-warn" },
  BLOCKED: { label: "高危阻断", badgeClass: "badge-fail" },
};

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

const PRODUCT_CATEGORY_LABELS: Record<FounderProfile["category"], string> = {
  ai_saas: "AI SaaS 订阅工具",
  dev_tool: "开发者工具 / API",
  digital_goods: "数字商品 / 模板",
  ai_media: "AI 图像/音视频生成",
};

const ENGINE_LABELS: Record<SiteAuditResponse["reasoningEngine"], string> = {
  deepseek_flash: "DeepSeek Flash 结构化深度研判",
  deepseek_v4_pro: "DeepSeek V4 Pro 深度研判",
  zhida: "知乎直答 zhida-fast-1p5 研判",
  deepseek_fallback: "DeepSeek 降级兜底研判",
  deterministic_only: "确定性风控规则引擎",
};

function formatDateTime(iso: string): string {
  if (!iso) return "";
  return iso.replace("T", " ").replace(/\.\d+Z$/, " UTC");
}

/**
 * Generates a standalone, print-ready HTML compliance audit report suitable for
 * opening in a new tab and saving as PDF via browser print dialog.
 */
export function buildPrintableReportHtml(
  result: SiteAuditResponse,
  profile?: FounderProfile
): string {
  const severityOrder: Record<AuditCheckItem["status"], number> = {
    FAIL: 0,
    WARN: 1,
    UNVERIFIED: 2,
    PASS: 3,
  };
  const sortedChecks = [...result.checks].sort(
    (a, b) => (severityOrder[a.status] ?? 9) - (severityOrder[b.status] ?? 9)
  );
  const failCount = result.checks.filter((c) => c.status === "FAIL").length;
  const warnCount = result.checks.filter((c) => c.status === "WARN").length;
  const passCount = result.checks.filter((c) => c.status === "PASS").length;
  const cleanZhihu = result.zhihuEvidence.filter((z) => !z.isAgencySoftAd);

  const profileLine = profile
    ? `${profile.residency === "mainland_cn" ? "中国大陆居民" : "香港或海外居民"} · ${
        profile.hasSsn ? "有美国 SSN/ITIN" : "无美国 SSN"
      } · ${PRODUCT_CATEGORY_LABELS[profile.category] || profile.category} · 月流水 $${profile.monthlyRevenueUsd} · 首选评估通道 ${profile.targetProcessor.toUpperCase()}`
    : "";

  const matrixRows = (result.processorMatrix || [])
    .map((m) => {
      const st = FIT_STATUS_LABELS[m.status] || FIT_STATUS_LABELS.FIX_NEEDED;
      return `<tr>
        <td><strong>${escapeHtml(m.name)}</strong>${m.recommended ? ' <span class="badge badge-blue">推荐</span>' : ""}</td>
        <td>${escapeHtml(m.modelType)}${m.needsEntity ? " · 需离岸主体" : " · 个人免主体"}</td>
        <td class="mono num">${m.fitScore} / 100</td>
        <td><span class="badge ${st.badgeClass}">${st.label}</span></td>
        <td>${escapeHtml(m.topBlocker)}</td>
        <td class="mono">${escapeHtml(m.estimatedReviewDays)}</td>
      </tr>`;
    })
    .join("\n");

  const pageRows = result.pages
    .map(
      (pg) => `<tr>
        <td>${escapeHtml(PAGE_ROLE_LABELS[pg.role] || pg.role)}</td>
        <td class="mono break-all">${escapeHtml(pg.url)}</td>
        <td class="mono">${pg.ok ? `HTTP ${pg.status}` : escapeHtml(pg.blockedReason || (pg.status ? `HTTP ${pg.status}` : "未通"))}</td>
        <td class="mono num">${pg.textLength}</td>
      </tr>`
    )
    .join("\n");

  const checkRows = sortedChecks
    .map((c) => {
      const st = CHECK_STATUS_LABELS[c.status] || CHECK_STATUS_LABELS.UNVERIFIED;
      return `<tr>
        <td><span class="badge ${st.badgeClass}">${st.label}</span></td>
        <td><strong>${escapeHtml(c.label)}</strong><div class="sub">${escapeHtml(CATEGORY_LABELS[c.category] || c.category)}</div></td>
        <td>${escapeHtml(c.finding)}</td>
        <td>${c.status === "PASS" ? "符合当前审核基线" : escapeHtml(c.fixAction)}</td>
      </tr>`;
    })
    .join("\n");

  const zhihuRows =
    cleanZhihu.length > 0
      ? cleanZhihu
          .slice(0, 5)
          .map(
            (z) => `<li>
          <a href="${safeHref(z.url)}">${escapeHtml(z.title)}</a>
          <span class="meta">（${escapeHtml(z.author)} · ${escapeHtml(z.editDate || "日期未知")} · ${z.voteUpCount} 赞）</span>
          <div class="snippet">${escapeHtml(z.snippet)}</div>
        </li>`
          )
          .join("\n")
      : `<li class="meta">本次定向检索未命中非推广知乎实测帖。</li>`;

  const globalRows =
    result.globalEvidence.length > 0
      ? result.globalEvidence
          .slice(0, 5)
          .map(
            (g) => `<li>
          ${g.isOfficialPrimary ? '<span class="badge badge-blue">官方一手</span> ' : ""}
          <a href="${safeHref(g.url)}">${escapeHtml(g.title)}</a>
          <span class="meta">（${escapeHtml(g.host)} · ${escapeHtml(g.editDate || "日期未知")}）</span>
          <div class="snippet">${escapeHtml(g.snippet)}</div>
        </li>`
          )
          .join("\n")
      : `<li class="meta">本次检索暂未返回海外官方文档。</li>`;

  const signals = result.pageSignals;
  const signalItems = signals
    ? [
        `页脚空链/死链数：${signals.footerDeadLinkCount} 处${
          signals.footerDeadLinkSamples.length > 0
            ? `（示例：${signals.footerDeadLinkSamples.slice(0, 3).join("、")}）`
            : ""
        }`,
        `非 HTTPS 明文外链：${signals.insecureHttpLinkCount} 处`,
        `定价页登录墙检测：${signals.pricingBehindLoginWall ? "疑似要求登录后查看定价" : "未发现登录墙遮挡"}`,
        `订阅取消细节说明：${signals.hasExplicitCancelDetails ? "已提及取消方式/周期说明" : "未明确写出自助取消路径"}`,
      ]
    : [];

  const patchesList =
    result.patches.length > 0
      ? result.patches
          .map(
            (p) =>
              `<li><code class="mono">${escapeHtml(p.filename)}</code> — ${escapeHtml(p.title)}（${escapeHtml(p.reason)}）</li>`
          )
          .join("\n")
      : "<li>当前无需额外生成补丁文件。</li>";

  const limitationsList = result.honestLimitations
    .map((line) => `<li>${escapeHtml(line)}</li>`)
    .join("\n");

  const bench = result.benchmarkComparison;

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>LaunchAudit 合规体检报告 - ${escapeHtml(result.normalizedOrigin)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      background: #f7f8fa;
      color: #0f172a;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Helvetica Neue", Arial, sans-serif;
      font-size: 13px;
      line-height: 1.55;
    }
    .toolbar {
      max-width: 960px;
      margin: 0 auto 16px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px 14px;
      background: #0f172a;
      color: #ffffff;
      border-radius: 6px;
    }
    .toolbar button {
      background: #1d4ed8;
      color: #ffffff;
      border: 0;
      padding: 7px 14px;
      border-radius: 4px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .sheet {
      max-width: 960px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 28px 32px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 20px;
      border-bottom: 1px solid #cbd5e1;
      padding-bottom: 16px;
      margin-bottom: 20px;
    }
    h1 { margin: 0 0 6px; font-size: 20px; color: #0f172a; }
    h2 {
      margin: 22px 0 10px;
      font-size: 14px;
      color: #0f172a;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 6px;
      page-break-after: avoid;
    }
    .score-box {
      text-align: right;
      min-width: 130px;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 10px 14px;
      background: #f8fafc;
    }
    .score-num { font-size: 28px; font-weight: 700; color: #1d4ed8; line-height: 1.1; }
    .score-label { font-size: 11px; color: #475569; margin-top: 4px; }
    .meta { color: #475569; font-size: 12px; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-variant-numeric: tabular-nums; }
    .num { white-space: nowrap; }
    .break-all { word-break: break-all; }
    .summary-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin: 14px 0;
    }
    .panel {
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 12px 14px;
      background: #f8fafc;
      break-inside: avoid;
    }
    .panel-title { font-size: 11px; font-weight: 700; color: #334155; margin-bottom: 4px; }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      margin-top: 8px;
    }
    th, td {
      border: 1px solid #e2e8f0;
      padding: 7px 9px;
      text-align: left;
      vertical-align: top;
    }
    th { background: #f8fafc; color: #334155; font-weight: 600; }
    tr { break-inside: avoid; }
    .sub { font-size: 11px; color: #64748b; margin-top: 2px; }
    .badge {
      display: inline-block;
      padding: 2px 6px;
      font-size: 11px;
      font-weight: 600;
      border-radius: 3px;
      border: 1px solid transparent;
      white-space: nowrap;
    }
    .badge-pass { background: #ecfdf5; color: #065f46; border-color: #a7f3d0; }
    .badge-warn { background: #fffbeb; color: #92400e; border-color: #fde68a; }
    .badge-fail { background: #fef2f2; color: #991b1b; border-color: #fecaca; }
    .badge-muted { background: #f1f5f9; color: #475569; border-color: #cbd5e1; }
    .badge-blue { background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; }
    ul { margin: 6px 0; padding-left: 18px; }
    li { margin-bottom: 6px; break-inside: avoid; }
    .snippet { color: #475569; font-size: 11.5px; margin-top: 2px; }
    a { color: #1d4ed8; text-decoration: none; }
    .footer-note {
      margin-top: 22px;
      padding-top: 12px;
      border-top: 1px solid #cbd5e1;
      font-size: 11.5px;
      color: #475569;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .toolbar { display: none; }
      .sheet { border: 0; border-radius: 0; padding: 0; max-width: none; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span>出海对账台 · LaunchAudit 正式送审合规体检报告</span>
    <button type="button" onclick="window.print()">打印 / 另存为 PDF</button>
  </div>

  <main class="sheet">
    <header class="header">
      <div>
        <h1>出海支付送审前合规体检报告</h1>
        <div class="meta">目标站点：<span class="mono">${escapeHtml(result.targetUrl)}</span></div>
        <div class="meta">体检时间：<span class="mono">${escapeHtml(formatDateTime(result.auditedAt))}</span> · 引擎：${escapeHtml(ENGINE_LABELS[result.reasoningEngine])}</div>
        ${profileLine ? `<div class="meta">创始人画像：${escapeHtml(profileLine)}</div>` : ""}
        <div class="meta">核验统计：必改阻断 ${failCount} 项 · 建议补齐 ${warnCount} 项 · 通过 ${passCount} 项</div>
      </div>
      <div class="score-box">
        <div class="score-num mono">${result.readinessScore}<span style="font-size:13px;color:#64748b;"> / 100</span></div>
        <div class="score-label">${escapeHtml(VERDICT_LABELS[result.overallVerdict])}</div>
      </div>
    </header>

    <section class="panel">
      <div class="panel-title">综合裁决摘要</div>
      <div>${escapeHtml(result.reasoningSummary)}</div>
      ${
        result.aiUnderwriterBrief
          ? `<div style="margin-top:10px;padding-top:8px;border-top:1px solid #e2e8f0;">
              <div class="meta"><strong>业务形态识别：</strong>${escapeHtml(result.aiUnderwriterBrief.siteBusinessModel)}</div>
              ${
                result.aiUnderwriterBrief.priorityFixes.length > 0
                  ? `<div class="meta" style="margin-top:4px;"><strong>定制优先整改项：</strong>${escapeHtml(result.aiUnderwriterBrief.priorityFixes.join("；"))}</div>`
                  : ""
              }
              ${
                result.aiUnderwriterBrief.customClauseFocus.length > 0
                  ? `<div class="meta" style="margin-top:4px;"><strong>条款定制要点：</strong>${escapeHtml(result.aiUnderwriterBrief.customClauseFocus.join("；"))}</div>`
                  : ""
              }
            </div>`
          : ""
      }
      ${
        bench
          ? `<div class="meta" style="margin-top:8px;">基准定位（${escapeHtml(bench.scannedAt)} 实测 ${bench.sampleSize}/${bench.totalBenchmarkedSites} 个公网 SaaS 站，均值 ${bench.averageScore} 分 / 中位数 ${bench.medianScore} 分）：${escapeHtml(bench.rankLabel)}</div>`
          : ""
      }
    </section>

    <section class="summary-grid">
      <div class="panel">
        <div class="panel-title">当前阶段推荐收款路线</div>
        <div><strong>${escapeHtml(result.recommendedPath.primary)}</strong></div>
        <div class="meta" style="margin-top:4px;">${escapeHtml(result.recommendedPath.reason)}</div>
      </div>
      <div class="panel">
        <div class="panel-title">建议立即避开的坑</div>
        <div><strong>${escapeHtml(result.recommendedPath.avoid)}</strong></div>
        <div class="meta" style="margin-top:4px;">${escapeHtml(result.crawlSummary)}</div>
      </div>
    </section>

    <h2>一、四通道并行过审适配矩阵（Paddle / Stripe / Lemon Squeezy / Creem）</h2>
    <table>
      <thead>
        <tr>
          <th style="width:18%;">支付通道</th>
          <th style="width:18%;">模式与主体</th>
          <th style="width:11%;">适配分</th>
          <th style="width:13%;">当前状态</th>
          <th>头号阻断或提醒</th>
          <th style="width:14%;">预估审核周期</th>
        </tr>
      </thead>
      <tbody>
        ${matrixRows}
      </tbody>
    </table>

    <h2>二、10 项支付风控硬指标逐项核验清单</h2>
    <table>
      <thead>
        <tr>
          <th style="width:11%;">状态</th>
          <th style="width:24%;">检查项</th>
          <th style="width:33%;">实抓发现</th>
          <th>建议整改动作</th>
        </tr>
      </thead>
      <tbody>
        ${checkRows}
      </tbody>
    </table>

    <h2>三、公网多页实抓明细与深度合规信号</h2>
    <table>
      <thead>
        <tr>
          <th style="width:14%;">页面角色</th>
          <th>抓取地址</th>
          <th style="width:24%;">状态</th>
          <th style="width:12%;">正文字符</th>
        </tr>
      </thead>
      <tbody>
        ${pageRows}
      </tbody>
    </table>
    ${
      signalItems.length > 0
        ? `<ul>${signalItems.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
        : ""
    }

    <h2>四、知乎社区实测 × 海外官方双源证据对账</h2>
    <div class="meta">已自动识别并隔离 ${result.agencyFilteredCount} 条疑似离岸代办软文，以下仅列纯净实测与海外一手文档：</div>
    <div class="summary-grid">
      <div class="panel">
        <div class="panel-title">知乎社区开发者实测</div>
        <ul>${zhihuRows}</ul>
      </div>
      <div class="panel">
        <div class="panel-title">海外官方与权威一手源</div>
        <ul>${globalRows}</ul>
      </div>
    </div>

    <h2>五、配套合规补丁清单</h2>
    <ul>${patchesList}</ul>

    <footer class="footer-note">
      <strong>诚实边界声明：</strong>
      <ul>${limitationsList}</ul>
    </footer>
  </main>
</body>
</html>`;
}

/**
 * Bundles all generated compliance patches plus a step-by-step deployment checklist
 * into a single downloadable Markdown pack (`launchaudit-compliance-pack.md`).
 */
export function buildCombinedPatchesMarkdown(
  result: SiteAuditResponse,
  profile?: FounderProfile
): string {
  const domain = result.normalizedOrigin.replace(/^https?:\/\//, "");
  const unresolved = result.checks.filter((c) => c.status === "FAIL" || c.status === "WARN");
  const lines: string[] = [
    `# LaunchAudit 合规补丁部署包（${domain}）`,
    "",
    `- 目标站点：${result.targetUrl}`,
    `- 体检时间：${formatDateTime(result.auditedAt)}`,
    `- 送审就绪分：${result.readinessScore} / 100（${VERDICT_LABELS[result.overallVerdict]}）`,
    profile
      ? `- 创始人画像：${profile.residency === "mainland_cn" ? "中国大陆居民" : "香港或海外居民"} / ${
          profile.hasSsn ? "有 SSN" : "无 SSN"
        } / 月流水 $${profile.monthlyRevenueUsd} / 目标通道 ${profile.targetProcessor.toUpperCase()}`
      : `- 推荐主路线：${result.recommendedPath.primary}`,
    "",
    "## 上线前 5 步部署清单",
    "",
    `1. 将下方生成的 \`refund-policy.md\`、\`terms-of-service.md\`、\`privacy-policy.md\` 分别部署到 \`${result.normalizedOrigin}/refund\`、\`${result.normalizedOrigin}/terms\`、\`${result.normalizedOrigin}/privacy\`，确保无需登录且服务端直出正文（SSR/SSG）。`,
    `2. 批量替换文中的占位符：\`[REPLACE_WITH_LEGAL_ENTITY_OR_OPERATOR_NAME]\`（真实主体/个人运营名）与 \`[REPLACE_WITH_SUPPORT_EMAIL@${domain}]\`（配置好可收信的同域名邮箱）。`,
    "3. 将 `footer-legal-snippet.html` 中的页脚导航结构放入全局 Layout，清理首页页脚里的 `#` 占位空链或 404 死链。",
    `4. 确认 \`${result.normalizedOrigin}/pricing\` 无需登录即可直接看到完整币种、月付/年付价格与取消订阅说明。`,
    "5. 上线后回到 LaunchAudit 重新输入官网地址复检，核对就绪分与四通道矩阵状态全部转绿后再提交审核。",
    "",
  ];

  if (result.aiUnderwriterBrief) {
    lines.push(
      "## 针对本产品的定制风控与条款要点",
      "",
      `- 识别业务形态：${result.aiUnderwriterBrief.siteBusinessModel}`,
      ...result.aiUnderwriterBrief.priorityFixes.map((f) => `- 优先整改：${f}`),
      ...result.aiUnderwriterBrief.customClauseFocus.map((c) => `- 条款建议突出：${c}`),
      ""
    );
  }

  if (unresolved.length > 0) {
    lines.push("## 待整改项摘要", "");
    for (const item of unresolved) {
      lines.push(
        `- **[${item.status === "FAIL" ? "必改阻断" : "建议补齐"}] ${item.label}**：${item.finding} -> 动作：${item.fixAction}`
      );
    }
    lines.push("");
  }

  if (result.patches.length === 0) {
    lines.push("## 合规补丁文件", "", "本次体检未检测到缺失的必备法律条款页，当前无需新增补丁文件。", "");
  } else {
    lines.push(`## 全套生成补丁文件（共 ${result.patches.length} 份）`, "");
    for (const patch of result.patches) {
      const fenceLang = patch.format === "html" || patch.filename.endsWith(".html") ? "html" : "markdown";
      lines.push(
        `---`,
        "",
        `### 文件：\`${patch.filename}\``,
        "",
        `- 用途：${patch.title}`,
        `- 触发原因：${patch.reason}`,
        "",
        `\`\`\`\`${fenceLang}`,
        patch.markdown.trimEnd(),
        `\`\`\`\``,
        ""
      );
    }
  }

  lines.push("## 诚实边界说明", "");
  for (const note of result.honestLimitations) {
    lines.push(`- ${note}`);
  }
  lines.push("");

  return lines.join("\n");
}
