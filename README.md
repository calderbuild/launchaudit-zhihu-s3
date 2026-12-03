# 出海对账台 · LaunchAudit

面向中国独立开发者与一人公司的出海支付送审体检与旧攻略对抗打假工作台（知乎黑客松 S3 · 03 赛道「AI × 出海」参赛开源作品，队伍：**破礁验真局**）。

- **在线体验（免登录即用）**：https://launchaudit-zhihu-s3.vercel.app
- **开源仓库（MIT）**：https://github.com/calderbuild/launchaudit-zhihu-s3

## 为什么做这个工具

大量中国独立开发者在出海首笔收款阶段都会反复踩中两类高代价陷阱：

1. **盲目送审被拒**：产品刚上线就向 Paddle / Stripe / Lemon Squeezy / Creem 提交收单审核，却忽略了独立 `/refund` 14 天退款条款、公开定价页、同域名客服邮箱、页脚合规导航死链或 AI 类目 AUP 声明，直接触发秒拒或冻结。
2. **被过时中文攻略与离岸代办软文误导**：中文搜索结果里充斥着「2026 年怀俄明 LLC 必须 30 天内报 BOI 否则日罚 $500」（FinCEN 已于 2026 年 8 月永久免除美国本土实体 BOI 申报）、「免税州 0 营收不用报税」（外资单人 LLC 漏报 IRS Form 5472 起步罚 $25,000）以及「花 $200 开 LLC 就能 98% 过 Stripe」的代办引流软文。

**出海对账台**把「公网官网实抓体检与四通道并行适配矩阵 + 知乎开发者真实经验与代办软文污染度隔离 + 海外官方监管一手条款对撞 + 16 站公网 SaaS 实测基准库 + 确定性 3 年 TCO 成本账本与报税日历」收口成一个免登录即可跑通的工作台。

## 核心功能

1. **官网送审体检与四通道适配矩阵（Site Audit & Multi-Processor Matrix）**
   - 实时并发抓取目标站首页、`/pricing`、`/terms`、`/privacy`、`/refund`、`/about`（内置 SSRF 内网地址防护，不绕过 Cloudflare/防爬挑战，被拦时诚实降级为手动粘贴文案复检）。
   - 执行 10 项海外支付风控确定性检查与深度页面信号检测（页脚死链/空链接、明文 HTTP 链接、定价页登录墙、订阅取消说明细节）。
   - **四通道并行过审适配矩阵**：一次实抓同时评估 Paddle / Stripe / Lemon Squeezy / Creem 四条通道各自的适配分（0–100）、状态（`READY` / `FIX_NEEDED` / `BLOCKED`）、头号阻断原因与预估审核周期，支持一键切换通道重算。
   - **正式交付与复检工作流**：自动生成缺失条款补丁（`refund-policy.md`、`terms-of-service.md`、`privacy-policy.md`）与可直接粘贴的页脚代码 `footer-legal-snippet.html`；支持一键导出可打印/存 PDF 的正式审计报告、一键打包下载全套补丁（`launchaudit-compliance-pack.md`）、生成体检直达深链接（`/?tab=site-audit&url=...&proc=...`），并通过本地 `localStorage` 留存最近 12 条体检记录、同域名复检自动展示「整改前后分差对比」。
2. **攻略对抗打假与软文污染度监测（Adversarial Claim Verifier）**
   - 粘贴任意出海教程、政策传言或代办话术，并行调用知乎开放平台 `zhihu_search` 与海外官方权威域 `global_search`（覆盖 `fincen.gov`、`irs.gov`、`stripe.com`、`paddle.com`、`ird.gov.hk`、`chinatax.gov.cn`、`support.reddithelp.com`）。
   - 自动识别并降权知乎检索中的离岸代办/加微引流软文，在结果顶部直观标出**代办软文污染率（`agencyRatioPct`）**与**海外官方一手源命中数（`officialPrimaryCount`）**，输出引用具体机构与日期的逐条反证。
   - 严格四态裁决（`VALID` / `OUTDATED` / `CAVEAT` / `UNVERIFIED`），检索无直接一手证据时诚实返回「证据不足」，不编造结论。
3. **2026 出海攻略失效雷达库（Verified Stale-Guide Radar）**
   - 预置 8 项基于实时双源抓取核验的典型失效/高危攻略对照表，每条均附真实可点击知乎原帖与监管机构原文，支持一键重新触发实时双源对撞。
4. **16 站公网 SaaS 实测基准库（Real-World 16-Site Benchmark，`GET /api/benchmark`）**
   - 2026-12-03 通过 `npx tsx scripts/benchmark-indie-sites.ts` 对 16 个真实公网 SaaS 与独立开发者产品站点执行确定性多页实抓（零 LLM 额度消耗，严守不绕过反爬原则）：**14 站抓取成功**、**2 站触发反爬/超时诚实计为受阻**（`posthog.com`、`plane.so`）。
   - 成功站实测**均值 83 分、中位数 88 分**（`90–100` 共 7 站，`75–89` 共 5 站，`60–74` 共 1 站，对照组 `example.com` 40 分）。
   - 实测最易缺失 Top 3 红线（缺口率 = FAIL + WARN）：
     1. 独立退款政策与取消订阅路径：缺口率 **100%**（12 站仅嵌在条款正文未设独立 `/refund` 页，2 站缺失），直观解释为何照抄欧美 Stripe 成熟站点模板仍易被 Paddle 退件；
     2. 真实可交付产品度（含 beta/coming soon 占位提示）：缺口率 **36%**；
     3. 明确运营主体与域名客服邮箱：缺口率 **29%**。
   - 用户每次完成官网体检后，页面自动计算并标出该站点在 16 站实测基准中的实时百分位定位。
5. **3 年收款成本账本与报税日历（Deterministic TCO + RFC 5545 `.ics`）**
   - 纯确定性公式对比 4 条主流出海收款路径（Creem/Polar、Paddle、美国怀俄明 LLC + Stripe、香港有限公司 + Stripe HK）的首年与 3 年总成本，透明列明注册代理、Form 5472 CPA 报税与香港核数师审计刚性费用。
   - 一键导出标准 RFC 5545 `.ics` 合规日历文件（内置提前 7 天提醒，重点锁死 4 月 15 日 IRS Form 5472 硬截止与 3–6 月中国居民境外所得个税窗口）。

## 系统架构

```mermaid
flowchart LR
  U["开发者浏览器（免登录工作台 + localStorage 历史账本）"] --> UI["Next.js 15 App Router"]
  UI --> SA["/api/audit-site\nSSRF 防护 + 6 路实抓 + 10 项规则 + 四通道矩阵"]
  UI --> CV["/api/verify-claim\n主题路由 + 代办软文污染度统计 + 四态裁决"]
  UI --> BM["/api/benchmark\n16 站公网实测基准数据与百分位"]
  UI --> ICS["/api/calendar-ics\n确定性 RFC 5545 日历生成"]
  UI --> HL["/api/health\n知乎开放平台实时配额探活"]

  SA --> ZH["知乎开放平台\nzhihu_search + global_search + 配额探活"]
  CV --> ZH
  HL --> ZH
  SA --> LLM["DeepSeek Flash 结构化推理\n异常降级 zhida-fast-1p5 -> 确定性规则"]
  CV --> LLM
  SA --> EXPORT["正式 PDF 审计报告 + 合规补丁包\nrefund / terms / privacy .md + footer-legal-snippet.html"]
```

## 本地运行

需要 Node.js 20+ 与知乎开放平台 Access Secret（可在 `https://developer.zhihu.com/profile` 创建）。

```bash
npm install
cp .env.example .env.local
# 在 .env.local 填入 ZHIHU_ACCESS_SECRET（可选填 DEEPSEEK_API_KEY 与 DEEPSEEK_BASE_URL）

npm run dev
# 访问 http://localhost:3103
```

### 自动化回归验证与基准复抓

```bash
npm run typecheck
npm run build
npm run start
# 另开终端执行 15 项端到端回归（含 SSRF 拦截、四通道矩阵、16 站基准库、BOI/5472/无据诚实分支、footer 补丁、深链接、.ics 导出）：
BASE_URL=http://127.0.0.1:3103 npm run eval:regression

# 如需重新执行 16 站公网确定性实测基准扫描（不消耗 LLM 额度）：
npx tsx scripts/benchmark-indie-sites.ts
```

## 诚实边界说明

- 本工具提供送审前公开页面排雷与公开官方条款对账，不构成正式法律、财税或持牌 CPA 执业意见。
- 支付通道内部风控评分包含非公开人工复核因素，通过全部 10 项公开检查仅表示消除高频硬伤，不保证 100% 过审。
- 遇到 Cloudflare 或反爬验证的目标站，本工具绝不绕过限制，而是诚实提示并切换到手动粘贴正文复检模式（16 站基准中 `posthog.com` 与 `plane.so` 均按实测受阻如实记录）。
- 知乎黑客松 OAuth 收藏夹体检能力按 `NEXT_PUBLIC_ENABLE_ZHIHU_OAUTH` 环境变量灰度隔离，在官方下发黑客松 OAuth 凭据前不影响任何零登录核心功能。

## License

MIT License. See [LICENSE](./LICENSE).
