# PaperViz Frontend Design & Build Rules

> 本文档为 PaperViz 前端「设计系统 + 构建方式」审计的产物,面向人类开发者与 AI Coding Agent,是后续前端开发的长期约束规则。
> 生成方式:**只读审计**设计文档与源码,未修改任何现有源码、依赖、配置、资源、路由或业务逻辑。本文件是本次审计唯一新增/修改的文件。

---

## 0. 文档目的与适用范围

- **目的**:把 PaperViz 前端的"设计意图"与"当前实现事实"固化为可执行规则,让任何新开发者/AI Agent 在不阅读历史聊天的情况下,也能按统一设计语言与工程约定继续开发。
- **适用范围**:PaperViz 前端单页应用(项目根目录的 Vite + React 应用)。**不含** `backend/`(Next.js API)、`python_service/`、`translation_service/`、`pdf_service/`(这些是后端/服务侧,仅在前端调用边界处提及)。
- **基线版本**:
  - 设计文档:`/Users/Zhuanz/Desktop/PaperViz_产品总体规划_v2.5.md`(476 行,2026-02-08 编制)
  - 源码:`/Applications/paperviz`(git `origin/main` @ `cef2503`,2026-02 起迭代)

---

## 1. 证据来源与规则等级

本文把信息分为三个层次,绝不混为一谈:

| 层次 | 含义 | 证据标注 |
|---|---|---|
| **设计意图** | 产品设计文档的明确要求 | `Design: PaperViz_产品总体规划_v2.5.md -> §章节` |
| **实现事实** | 源码中真实存在的页面/组件/样式/Token/配置 | `Code: \`文件路径\` -> 变量/组件/类名` |
| **归纳规则** | 综合两者后、供后续遵守的约束 | 以 `### 规则名` + Level 呈现 |

**规则等级**(每条规则首行用 `- Level:` 标注):

- `MUST` — 设计文档明确要求 **且/或** 当前代码已形成稳定约定,必须遵守。
- `SHOULD` — 强烈推荐,与现有设计系统一致,除非有明确理由否则应遵守。
- `MAY` — 允许的实现选择,不强制。
- `TODO-CONFIRM` — 设计文档与代码无法共同确定,或存在明显冲突,需人工拍板后才可定为规则。

> **冲突处理原则**:设计文档与源码冲突时——①技术构建方式以**源码事实**为准;②产品视觉方向以**设计文档意图**为基线;③冲突项不静默选边,一律列入 `§16 设计偏差与待确认项`;④仅当证据充分时才把结论提升为 `MUST`。

---

## 2. 当前前端技术栈与启动方式

### 技术栈
| 类别 | 实现 | 证据 |
|---|---|---|
| 框架/语言 | React 18.3.1 + TypeScript ~5.8.2 | `package.json:31-32,47` |
| 构建 | Vite ^5.4.21 + @vitejs/plugin-react + vite-plugin-static-copy | `package.json:46-49`、`vite.config.ts` |
| 样式 | **Tailwind CSS(CDN 运行时 JIT,非 npm 依赖、无 tailwind.config 文件、无 PostCSS)** | `index.html:13` |
| 动画 | framer-motion 11.0.8 | `package.json:26` |
| 图标 | Material Symbols Outlined(字体 CDN) | `index.html:10` |
| 路由 | react-router-dom 6.22.3(`HashRouter`) | `App.tsx` |
| 富文本/公式 | Tiptap 3.19、react-markdown + remark-gfm/math + rehype-katex/raw、katex | `package.json` |
| PDF | react-pdf、pdf-lib、jspdf、html-to-image | `package.json` |
| 状态管理 | 仅 React Context(`QuotaModalContext`),无 redux/zustand | `contexts/QuotaModalContext.tsx` |
| 请求 | @supabase/supabase-js + 原生 fetch | `lib/api.ts`、`lib/supabase.ts` |
| CDN 运行时 | index.html 还带 importmap(esm.sh 的 react/react-dom/react-router-dom/framer-motion) | `index.html:125-137` |

### 启动与构建命令(仅记录真实存在的)
| 命令 | 行为 | 证据 |
|---|---|---|
| `npm run dev` | `dev:check && vite`(启动 Vite,端口 3000) | `package.json:7-8` |
| `npm run dev:check` | 环境检查脚本 | `package.json:6` |
| `npm run build` | `vite build` | `package.json:9` |
| `npm run preview` | 构建产物预览 | `package.json:10` |
| `npm run dev:translate` | 启动翻译服务(后端,非前端) | `package.json:11` |

> **无** `install/test/lint/typecheck` 脚本。安装依赖为常规 `npm install`。

---

## 3. 项目目录与构建架构

### 目录职责
| 目录 | 职责 |
|---|---|
| `pages/` | 路由页面(Landing/Login/Register/ResetPassword/Dashboard/Reader + `auth/UpdatePassword`) |
| `components/` | 公共组件 + `reader/`、`subscription/` 子域组件 |
| `contexts/` | React Context(`QuotaModalContext`) |
| `lib/` | api/env/supabase/cache/quotaError/pdfUtils |
| `types/` | TS 类型(根 `types.ts` + `types/quota.ts`) |
| `public/` | 静态资源(仅 `papers/PaperViz 使用指南.pdf`,**无图片/SVG/纹理**) |
| `dist/` | Vite 构建产物(gitignore) |

### 应用入口与路由
- 入口 `index.tsx`:先做 Supabase 回调 URL→Hash 转换,再 `createRoot(#root).render(<StrictMode><App/></StrictMode>)`。
- 路由(`App.tsx:31-38`,`HashRouter` + `ScrollToTop`):
  - `/` → Landing、`/login` → Login、`/register` → Register、`/reset-password` → ResetPassword、`/auth/update-password` → UpdatePassword、`/dashboard` → Dashboard、`/reader`、`/reader/:paperId` → Reader。

### 全局 Layout 与页面 Layout
- **没有共享 Header/Footer 布局组件**。唯一"全局层"是 `App.tsx:29` 的包裹 div:`font-display text-ink bg-background-light min-h-screen selection:bg-primary/20`;各页面自渲染自身布局。

### 样式注入顺序与主题机制
- Tailwind 由 CDN 运行时解析,配置为 `index.html` 内联 `tailwind.config`(见 §5)。
- 自有 CSS 仅 `index.css`;其 `@tailwind base/components/utilities` 指令在 CDN 方案下**无效(死代码)**,实际生效的只有 `.font-handwriting` 与图片响应式规则。
- `darkMode: 'class'` 已配置,但 `<html class="light">` 硬编码、**无任何切换逻辑**,暗色模式尚未实现(见 §6、§16)。

### 环境变量约定(仅名称与用途,不记录值)
| 变量名 | 用途 | 位置 |
|---|---|---|
| `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY` | Supabase 连接(必填) | `lib/env.ts` |
| `VITE_API_BASE_URL` | 后端 API 基址(默认 `localhost:3001`) | `lib/env.ts`、`lib/api.ts:11` |
| `VITE_PYTHON_SERVICE_URL` | Python 服务地址(默认 `localhost:8000`) | `lib/env.ts` |
| `VITE_APP_URL` | 应用自身 URL | `lib/env.ts` |
| `NEXT_PUBLIC_APP_ENV` | 环境标识(默认 `development`) | `lib/env.ts` |
| `VITE_PYTHON_API_SECRET` | 前端直连 Python 服务的内部密钥 | `lib/api.ts:723,747` |

> ⚠️ 密钥一律不得写入源码/本文档,仅通过 `.env` 注入。

### 数据/状态/请求边界
- 统一请求:`lib/api.ts` 的 `apiRequest`(fetch + JWT Bearer,统一返回 `{code,data,status}`);loading/error/empty 由各页面组件内部 `useState` 处理,**无全局请求层**。
- `lib/cache.ts`:内存 Map + localStorage(`pviz_cache_` 前缀)stale-while-revalidate。
- `lib/quotaError.ts`:错误码→配额类型映射,`isQuotaError(code.startsWith('OVER_QUOTA'))`。
- `contexts/QuotaModalContext.tsx`:全局配额弹窗开关状态。

---

## 4. PaperViz 核心设计语言

### 规则:品牌语言基调
- Level: MUST
- Rule: 整体风格必须维持"触感智能 = 学术禅意 + 现代手作 + 物理触感";关键词"宁静、流动、景深、手作感";通过光影、材质、层级传递"信息的重量感"。
- Why: 这是产品视觉设计的最高纲领。
- Evidence:
  - Design: `PaperViz_产品总体规划_v2.5.md -> §5.1、文档头部`

### 规则:浅色 = 经典学术(实体书房)
- Level: MUST
- Rule: 浅色模式营造"经典书房"的温暖人文感,像翻阅精装书/触摸高级信纸;暖米宣纸底、焦糖赭石主色、朱砂印泥强调色、深墨文字。
- Evidence:
  - Design: `-> §5.2.A`;Code: `index.html -> colors.background-light #f5f0e6 / primary #a0522d / accent #BC4749`

### 规则:深色 = 数字暗房(陶瓷美学)
- Level: MUST(视觉方向);TODO-CONFIRM(实现)
- Rule: 深色应为"数字暗房",极致黑背景 + 温润亮色(羊脂白 #fffaf0 主色),而非简单反色;避免刺眼冷白。
- Implementation: 当前仅 `darkMode:'class'` 配置占位,`html class="light"` 硬编码且无切换逻辑,深色体系**尚未落地**;实现前需先确定(见 §16)。
- Evidence:
  - Design: `-> §5.2.B`;Code: `index.html:2,16`(`class="light"`、`darkMode:'class'`)

### 规则:禁止的视觉语言
- Level: MUST
- Rule: 禁止——①扁平化(拒绝"扁平化的枯燥");②旧拟物化的繁琐;③传统 SaaS 卡片(用实体材质卡片替代);④进度条(用书签绳/激光线表达进度);⑤原文阅读区弹窗(无任何弹窗干扰);⑥生硬黑边框;⑦刺眼冷白;⑧空白态纯空白(须有光斑/液态球+引导文案);⑨显示"登录"字样(用欢迎语替代)。
- Why: 避免回归普通 SaaS 工具观感。
- Evidence:
  - Design: `-> §2.3/2.4/2.5.2/3.1/5.1/5.2.B`

---

## 5. Design Tokens

> **Token 的单一事实来源 = `index.html` 内联 `tailwind.config.theme.extend`(第 19–56 行)。** 项目没有 CSS 变量、没有独立 tailwind.config 文件。下面以真实 token 名记录。

### 5.1 Colors

**已 token 化的颜色(`index.html` tailwind.config)**:
| Token 名 | 值 | 用途 |
|---|---|---|
| `primary` | `#a0522d` | 焦糖赭石:主按钮、选中态、侧边栏、强调文本 |
| `primary-dark` | `#7a3e22` | 主色深档(hover/pressed 兜底) |
| `accent` | `#BC4749` | 朱砂印泥红:AI 高亮、重要通知红点、印章/书签绳/呼吸点 |
| `background-light` | `#f5f0e6` | 浅色画布(暖米宣纸) |
| `background-dark` | `#1f1713` | 深色画布(当前 token,深棕) |
| `paper` | `#fdfbf7` | 纸张底 |
| `ink` | `#171412` | 主墨色(文字/图标) |
| `text-main` | `#2C2C2E` | 主文字 |
| `amber-seal` | `#F59E0B` | 琥珀/印章辅助 |

**设计文档色值(浅色)** 与上面一致:画布 `#f5f0e6` + 2% 噪点;主色 `#a0522d`;强调 `#BC4749`;主文字 `#2C2C2E`;辅文字 `#a0522d`;卡片 `#FAF8F5`。

**设计文档色值(深色)**:背景 `#000000`(纯黑 + 0% 噪点)、主色 `#fffaf0`(羊脂白)、强调 `#BC4749`、主文字 `#fffaf0`、辅文字 `#999999`。⚠️ 此深色体系与代码 token 的 `background-dark #1f1713` 不一致,见 §16。

**未 token 化的散落硬编码(≥10 处,应统一但本次不改)**:`#a0522d`(Dashboard.tsx:357、PricingCard.tsx:62/66/143、PDFViewer.tsx:747/775、PdfQuoteBlock.tsx:23、NoteEditorToolbar.tsx:130、FeedbackSettings.tsx:389、BillingSettings.tsx:209)、`#fdfbf7`(Dashboard.tsx:1731/1821、Landing.tsx:546)、`#f5f0e6`(PDFViewer.tsx:620、ReaderPanels.tsx:1321)、`#fffff0`(Dashboard.tsx:357/1353/1573)、`#C19A6B`/`#d4a76a`/`#f0e6dd`(Dashboard.tsx:1440/1447/1501/1483,皮革/标签/金条)、`#e6e2df`(Reader.tsx:554、ReaderPanels.tsx:732)、`#171412`(Dashboard.tsx:302/321)、`#8B3A3C`(Dashboard.tsx:1976)、`#FAF8F5`/`#f4efeb`/`#eaddd7`(ReaderPanels.tsx:929-930)、`#5c4033`(PDFViewer.tsx:781)、`#fffdf5`(Landing.tsx:208)。

### 规则:颜色一律优先复用 token
- Level: MUST
- Rule: 新增 UI 需用 `primary/accent/background-light/paper/ink/text-main` 等 token 类名,禁止再硬编码十六进制色值;确需新色先登记进 `index.html` tailwind.config。
- Why: 当前大量颜色硬编码散落,是主要维护风险。
- Evidence:
  - Code: `index.html -> tailwind.config.theme.extend.colors`;`Dashboard.tsx:357`(getPaperStyle 硬编码 `#fffff0`/`#a0522d`)

### 5.2 Typography

**字体族 token(`index.html` tailwind.config.fontFamily)**:
| Token | 栈 | 角色 |
|---|---|---|
| `display` | `"Noto Serif SC","Newsreader",serif` | 大标题、论文正文、Slogan(衬线主角) |
| `sans` | `"Noto Sans SC","Inter",sans-serif` | UI/按钮/菜单/侧边栏/图表/代码(无衬线骨架) |
| `mono` | `"Courier Prime",monospace` | 表单输入、打字机/等宽场景 |
| `serif-bold` | `"Noto Serif SC","Source Serif 4",serif` | 粗衬线别名 |
| `wenkai` | `"LXGW WenKai",serif` | 手写笔记、引语、登录签名、欢迎语 |

**字体来源**(`index.html:9-12`):Google Fonts(Noto Serif SC / Noto Sans SC / Newsreader / Source Serif 4 / Inter / Courier Prime)、Material Symbols Outlined、LXGW WenKai(jsdelivr)、KaTeX CSS。均为**远程加载**;fallback 到系统 `serif/sans-serif/monospace`。

**字号体系(设计文档 §2.x)**:
| 场景 | 字号 |
|---|---|
| Hero 主标题 | 48px |
| Hero 副标题 | 24px |
| 按钮 | 18px |
| 卡片标题/正文 | 18px / 14px |
| 登录欢迎语 | 20px |
| 背景碎片 | 20px–200px |

**字重**:思源宋体 Bold/SemiBold/Regular;思源黑体 Medium;设计文档另提"方正清刻本悦宋" Light/Regular 用于 Slogan/欢迎语/空状态(源码未引入,见 §16)。

### 规则:字体角色分工
- Level: MUST
- Rule: 标题/正文用 `font-display`;UI/按钮/菜单/图表用 `font-sans`;表单输入与打字机文案用 `font-mono`;手写/引语/欢迎语用 `font-wenkai`(或 `.font-handwriting` 楷体栈);漂浮装饰符号用 `font-serif-bold`。
- Why: 设计文档"字体使用说明"的三类角色分工。
- Evidence:
  - Design: `-> §5 末"字体使用说明"`;Code: `App.tsx:29`(font-display)、`Login.tsx:119,165`(font-mono)、`Landing.tsx:335/491/574`(wenkai)、`Landing.tsx:266`(font-serif-bold)

### 规则:`font-serif` 勿当衬线正文使用
- Level: TODO-CONFIRM(偏差)
- Rule: 源码多处用 `font-serif`,它走的是 **Tailwind 默认衬线栈**,并非 Noto Serif SC(config 未定义 `serif` 键)。衬线正文应改用 `font-display`。
- Why: 当前 `font-serif` 与品牌衬线不一致。
- Evidence:
  - Code: `Login.tsx:100`、`Register.tsx:197`、`ResetPassword.tsx:109`、`UpdatePassword.tsx:138`、`Landing.tsx:449`、`PdfQuoteBlock.tsx:30`、`BillingSettings.tsx:211/216`

### 5.3 Spacing & Sizing
- Level: SHOULD
- Rule: 沿用 Tailwind 默认 spacing 缩放(`0.25rem` 步进);设计文档未定义独立 spacing 体系。
- 关键尺寸:登录/注册/重置卡片 `max-w-[480px]`(Login.tsx:88);Landing 各 section `max-w-[1200px]`、about `max-w-[1000px]/[800px]`(Landing.tsx:285/310/345/488/544/546);Dashboard 页面边距 `px-6 md:px-12 2xl:px-24`。
- Evidence: Code 如上;Design `-> §2.2/2.4`(未定义 spacing 数值,列 TODO-CONFIRM)

### 5.4 Radius / Border / Shadow / Material

**token 化**:`boxShadow.tactile`(0 4px 6px…+ inset 白色高光)、`backgroundImage.paper-noise`(SVG feTurbulence data-URI)、`backgroundImage.wood-grain`(linear-gradient)。

**未 token 化但已成约定(规则来源)**:
- 卡片:1px `#a0522d`(10% 透明)边框、投影 `0 4px 20px rgba(74,59,50,0.05)`(Design §2.3)。
- 输入框:底部 1.5px 实线,无圆角(`Login.tsx:119` `border-b-[1.5px] border-primary rounded-none`)。
- 纸张卡片:`rounded-r-lg rounded-l-[2px] border-l-[6px]`(书脊感,`Dashboard.tsx:357/1374/1595`)。
- 琥珀树脂按钮 `.amber-resin-btn`(135deg 渐变 + inset 白色高光 + hover translateY);白玉/磨砂 `.frosted-caramel-btn`;毛玻璃导航 `.glass-nav`(backdrop-blur 12px);标牌投影 `.plaque-shadow`(均定义于 `index.html:65-110`)。
- 皮革活页夹:文件夹卡书脊 `borderLeftWidth:12px`、皮标签 `bg-[#f0e6dd] rotate-1`、金条 `bg-[#d4a76a]`(Dashboard.tsx:1442/1477/1483/1501)。
- 印章/花边:四角 `border-t-[3px] border-l-[3px] border-primary/30` + 内虚线边框(Landing.tsx:550-559)。

### 规则:材质组合方式
- Level: SHOULD
- Rule: 质感通过"噪点(2%)+ 边缘高光(inset 白)+ 内阴影 + 环境反光 + 顶部透光边"叠加实现;噪点用 `bg-paper-noise` + `opacity-* mix-blend-multiply/overlay` 叠层;玻璃拟态只用于深色登录卡/档案册等明确场景,不滥用。
- Evidence:
  - Design: `-> §5.3`;Code: `Dashboard.tsx:1147/1397/1618/1694`、`Landing.tsx:247/281`

### 5.5 Z-index & Overlay
- Level: TODO-CONFIRM
- Rule: 设计文档未定义数值层级表(仅"背景碎片在 Z 轴最底层");源码实际用 `fixed`(Dashboard header `top-0 h-20`)、`sticky`(各面板顶栏 `top-0 h-[72px]`)、`absolute inset-0`(PDF 区)。后续需整理统一 z-index 约定,当前沿用 Tailwind 默认 `z-*` 且勿随意堆叠。
- Evidence:
  - Design: `-> §2.1`;Code: `Dashboard.tsx:1150,1251,1512`、`ReaderPanels.tsx:1321/1528`、`InspirationNotesPanel.tsx:654`

### 5.6 Motion
- Level: SHOULD(时长/easing);TODO-CONFIRM(参数未定义部分)
- Rule: 已实现的动效参数以源码为准——Landing 轮播 spring `stiffness:300, damping:30, duration:0.75`、opacity `duration:0.5`(Landing.tsx:411-459);自定义关键帧 `fadeInUp`(index.html:52-55)、`float`(index.html:100-104)、`float-watermark`(Landing.tsx:232-244)、`skeleton-pulse/inertiaLag/subtleBreathing`(Dashboard.tsx:1121-1144)。
- 设计文档动效:漂浮 20s/周期 ±10px;呼吸 5%→10%→5%;点击下沉缩放至 95%;Spring 物理动画;**未给 easing 曲线/spring 参数/时长数值**。
- Evidence: Code 如上;Design `-> §5.4`

### 5.7 Breakpoints
- Level: SHOULD
- Rule: 沿用 Tailwind 默认断点 `sm/md/lg/xl/2xl`(源码共 88 处使用);设计文档未定义自定义断点。Reader 在 `<md` 显示 "Desktop View Required" 遮罩(`Reader.tsx:688-692`,`md:hidden`)。
- Evidence: Code `Reader.tsx:688-692`、`Dashboard.tsx:1348/1570`

---

## 6. Light / Dark Theme 规则

- Level: TODO-CONFIRM(核心缺口)
- Rule: 设计文档要求深色是**独立的"数字暗房"材质系统**(纯黑 #000000 底 + 羊脂白 #fffaf0 主色 + 朱砂红强调 + 暖灰辅文),而非简单反色。但源码现状:①`darkMode:'class'` 已配置;②`<html class="light">` 硬编码;③全项目**无 classList/theme 切换逻辑**;④唯一 `dark:` 用法(Landing.tsx:231 `dark:bg-background-dark`)是死代码;⑤代码 token 的 `background-dark` 是 `#1f1713`(深棕),与文档 `#000000` 不一致。
- Implementation: 实现深色前须先定:①深色画布用 `#000000` 还是 `#1f1713`;②是否引入"羊脂白"主色 token(当前无);③切换触发点(当前无用户偏好/系统偏好逻辑)。
- Evidence:
  - Design: `-> §5.2.B`;Code: `index.html:2,16`、`Landing.tsx:231`

---

## 7. 布局规则

### 规则:首页 Hero
- Level: SHOULD
- Rule: Hero 为第一视觉落点(`min-h-[85vh]`,Landing.tsx:310),浅色用"琥珀"、深色用"白玉"质感;主标题 48px 衬线、副标题 24px。
- Evidence:
  - Design: `-> §2.2`;Code: `Landing.tsx:310`

### 规则:功能卡片区
- Level: MUST
- Rule: 功能卡片用"实体材质卡片"(博物馆标牌/索引卡风格),不用传统 SaaS 卡片;特性区 `md:grid-cols-3`、轮播 `md:w-[55%]`+`md:w-[45%]`、定价 `md:grid-cols-3`。
- Evidence:
  - Design: `-> §2.3`;Code: `Landing.tsx:442/448`

### 规则:登录/注册/重置页
- Level: SHOULD
- Rule: 中心化悬浮卡片(`max-w-[480px]`),背景复用漂浮碎片;输入框为下划线式(`border-b-[1.5px] border-primary rounded-none`);"Since 2026"与签名用 `font-mono`/楷体情绪字;不显示"登录"字样,用欢迎语替代。
- Evidence:
  - Design: `-> §2.4`;Code: `Login.tsx:88,119,165`

### 规则:全景书桌 / 文献导航(Dashboard)
- Level: SHOULD
- Rule: 水平分割模拟桌面纵深——上层"课题档案册"(皮革活页夹材质)、下层"文献展架"(Grid View);设计文档比例上层 40% / 下层 60%。源码 Dashboard 为 `fixed top-0 h-20` 头 + `main pt-20 overflow-y-auto`,论文网格 `grid-cols-1 sm:2 md:3 lg:4 xl:5 2xl:6 gap-8 lg:gap-10`,论文卡 `aspect-[3/4]`、项目/文件夹卡 `aspect-[3/2]`。
- Evidence:
  - Design: `-> §2.5`;Code: `Dashboard.tsx:1150,1251,1348/1570`

### 规则:阅读器三栏布局(重点)
- Level: MUST(以源码事实为准);TODO-CONFIRM(与文档的偏差)
- Rule: 阅读器为三栏——**左=原文沉浸区、中=交互工作台、右=功能坞**。源码实际默认比例为 **左 50% / 中 45%(flex-1 填剩余)/ 右 5%**(`ResizableSplitter.tsx:19,110-158`;`Reader.tsx:608-611` 传 `defaultLeftWidth=50, minLeftWidth=30, maxLeftWidth=70, sidebarWidth=5`)。设计文档写的是"左固定 45% / 中灵活 50% / 右 5%→展开 10%"(§3.1-3.3)——**比例方向相反,且展开到 10% 未实现**(源码右栏固定 5%,无展开逻辑)。
- 交互细节:左栏可拖拽(分割条 `w-3`,rAF 节流,`currentMaxLeft = min(maxLeftWidth, 100-sidebarWidth-5)`,拖拽时 body `cursor:col-resize`);最小化态左栏 = `100-sidebarWidth`% 且右面板 `opacity-0 pointer-events-none`;全屏态左栏 0% 收起、中间 `flex-1` 占满。
- 滚动容器:Reader 根 `h-screen overflow-hidden`;PDF 区 `absolute inset-0 overflow-auto bg-gray-100 p-4`;各面板内容 `flex-1 overflow-y-auto`;面板顶栏 `sticky top-0 h-[72px]`。
- Evidence:
  - Design: `-> §3.1/3.2/3.3`;Code: `ResizableSplitter.tsx:110-158`、`Reader.tsx:552,608-611`、`PDFViewer.tsx:651`、`ReaderPanels.tsx:1321/1528`

---

## 8. 公共组件与视觉 Primitive

### 可复用公共组件(优先复用,勿重造)
| 组件 | 位置 | 用途 |
|---|---|---|
| `Icon` | `components/Icon.tsx` | 统一图标(Material Symbols) |
| `Logo` | `components/Logo.tsx` | 品牌 Logo |
| `MarkdownRenderer` | `components/MarkdownRenderer.tsx` | Markdown 渲染 |
| `Skeleton` | `components/Skeleton.tsx` | 骨架屏(4 种导出) |
| `QuotaGauge` / `UsageGauge` | `components/QuotaGauge.tsx`、`subscription/UsageGauge.tsx` | 配额用量 |
| `QuotaExhaustedModal` / `GlobalQuotaModal` | `components/` | 配额弹窗 |
| `PricingCard` | `subscription/PricingCard.tsx` | 定价卡 |
| `PDFViewer` / `ResizableSplitter` / `ReaderPanels` | `components/reader/` | 阅读器核心 |

### 视觉 Primitive(自定义类,定义于 index.html)
| 类 | 视觉 | 适用 |
|---|---|---|
| `.amber-resin-btn` | 琥珀树脂按钮(135deg 渐变 + 顶部白色内阴影 + hover 上浮) | 主 CTA(浅色) |
| `.frosted-caramel-btn` | 白玉/磨砂按钮(釉面光泽 + 底部反光) | 深色 CTA |
| `.glass-nav` | 毛玻璃导航(backdrop-blur 12px) | 导航/悬浮工具条 |
| `.plaque-shadow` | 标牌投影 | 博物馆标牌/索引卡 |
| `.font-handwriting` | 楷体手写栈 | 手写/引语 |
| `.hand-drawn-icon` | 手绘线稿图标(FILL 0 / wght 200 / GRAD 0 / opsz 48) | 手绘插图感图标 |

### 规则:复用 getPaperStyle,勿重复定义
- Level: SHOULD
- Rule: 纸张卡样式(`bg-[#fffff0] border-[#a0522d] rounded-r-lg rounded-l-[2px] border-l-[6px]`)当前在 Dashboard.tsx:356-358 与 :1587 重复定义,Reader.tsx:189 亦复制;应抽为单一来源。
- Evidence: Code `Dashboard.tsx:356-358,1587`、`Reader.tsx:189`

---

## 9. 页面级设计规则

### 9.1 Home / Hero
- Hero `min-h-[85vh]`,琥珀/白玉主 CTA(`.amber-resin-btn`/`.frosted-caramel-btn`),漂浮碎片(内联 SVG + 字符,`Landing.tsx:118-138`)作背景,`font-serif-bold` 装饰符号,wenkai 情绪文案。

### 9.2 Login
- 中心化悬浮卡 `max-w-[480px]`;下划线式输入 `border-b-[1.5px] border-primary rounded-none`(font-mono);欢迎语 20px wenkai/楷体;"Since 2026" `font-mono`;登录确认用"盖章"交互(见 §10)。

### 9.3 Library / 全景书桌(Dashboard)
- `fixed top-0 h-20` 头 + `main pt-20 overflow-y-auto`;文献网格 1→6 列自适应;论文卡 `aspect-[3/4]` 纸张材质,项目/文件夹卡 `aspect-[3/2]` 皮革活页夹(书脊 borderLeftWidth:12px + 皮标签 + 金条);section 头 `sticky top-0`;页面边距 `px-6 md:px-12 2xl:px-24`。

### 9.4 Reader
- 根 `h-screen overflow-hidden`;三栏比例以源码为准(§7);PDF 区 `absolute inset-0 overflow-auto bg-gray-100 p-4`;中间工作台含翻译/笔记/灵感面板(`ReaderPanels` 5 面板),面板顶栏 `sticky top-0 h-[72px]`、内容 `flex-1 overflow-y-auto`;右侧功能坞固定 5% 图标态(展开到 10% 未实现);新建创作台"固定在右下角"(Design §1/§3)。

---

## 10. 交互、状态与动效规则

### 规则:状态覆盖基线
- Level: MUST(已实现部分)/ TODO-CONFIRM(缺口部分)
- Rule(已实现):hover 上浮/磁吸缩放、active 下沉 `scale-95`+`translate-y-px`、disabled `opacity-50 cursor-not-allowed`、loading 骨架屏 + `animate-spin`、empty 光斑/引导文案、error `red-50` 横幅、selected `ring-2 ring-primary bg-primary/5`(卡片)或 `bg-primary text-white`(侧栏按钮)。
- 缺口:无 `focus-visible`;`shadow-tactile-pressed` 被 4 个 auth 页引用但 config 未定义(no-op,按压态无效果);`prose/prose-*` 与 `animate-in/fade-in/slide-in-from-bottom-2` 引用了**未加载**的 typography/tailwindcss-animate 插件,均无效。
- Evidence:
  - Code: `Login.tsx:151`、`Register.tsx:303`、`ResetPassword.tsx:153`、`UpdatePassword.tsx:207`(tactile-pressed)、`UsageGauge.tsx:88`(animate-in)、`ReaderPanels.tsx:929-930`(AI 气泡)

### 规则:动效"什么能动、动多少"
- Level: SHOULD
- Rule: 允许动效的场景——主 CTA 的 hover 上浮/按压下沉、卡片展开切换(Spring)、图标磁吸微缩放、登录"盖章"墨迹扩散、拖文件入浏览器的下沉回弹、书签绳摆动惯性、滚动同步(左译中跟随)+ 联动高亮。**不该动**——左侧原文区"永远不动"、阅读区无弹窗、背景碎片"绝不干扰文字阅读"、避免满屏漂浮/发光。
- Why: 保持"物理重量感"又不喧宾夺主。
- Evidence:
  - Design: `-> §3.3/4.1/5.4、§1、§2.1`

### 规则:prefers-reduced-motion
- Level: TODO-CONFIRM(建议项,非现状)
- Rule: 当前**未实现** `prefers-reduced-motion`。作为建议:应在全局为持续动画(漂浮/呼吸/轮播/波形/流光)与大幅位移提供降级。此项为"建议补齐",不能冒充现有规则。

---

## 11. 图标、SVG、纹理与资源规范

- 图标库:**Material Symbols Outlined 字体**(`Icon.tsx` 仅 `<span class="material-symbols-outlined {filled}">`);无内联 SVG 图标组件。尺寸靠 className `text-[16/20/24/28px]`。
- 手绘线稿:`.hand-drawn-icon`(FILL 0 / wght 200 / GRAD 0 / opsz 48);默认 `FILL 0 wght 400 opsz 24`,填充态 `.filled FILL 1`。
- Logo:`Logo.tsx` = `bg-primary` 圆角块 + `auto_stories` 图标 + 右侧纸边装饰线,md 下 `rotate-3`,文字 `font-display text-primary`。
- 纹理/背景:仅 `paper-noise`(SVG feTurbulence data-URI)与 `wood-grain`(linear-gradient);`public/` **无图片/SVG/纹理文件**;Landing 漂浮碎片为内联 SVG(苯环/曲线)+ 字符(∫∑∂∞αΩπ𝄞)。
- 设计文档要求:浅色插图为 1.5px `#a0522d` 手绘钢笔线稿(带笔触粗细变化),深色为极简几何/光纤/全息;背景碎片分理科(∫∂∑、苯环、费曼图)/文科(达芬奇手稿、希腊字母、乐谱)。当前源码仅实现理科碎片,文科/手绘插图体系未系统落地(见 §16)。

---

## 12. 响应式与可访问性

### 响应式
- 断点:沿用 Tailwind 默认 `sm/md/lg/xl/2xl`(88 处);Dashboard 网格 1→6 列;Landing 特性/定价 `md:grid-cols-3`;Reader 在 `<md` 显示"Desktop View Required"(桌面优先产品)。

### 可访问性(现状 vs 建议)
- Level: TODO-CONFIRM(缺口)
- 现状缺口:**无 focus-visible、无 aria-*/role、alt 仅 8 处**(多用 `title=` 代替)。建议(非现状):补 focus-visible 焦点环、语义化 `role`/`aria-*`、为图标/图片补 `alt`/`aria-label`、检查文本对比度。
- 性能风险:全屏 SVG feTurbulence 噪点 + 74 处 `backdrop-blur` + `blur-3xl` 光斑 + 无限循环动画(Landing 漂浮水印、轮播 4s 自动播放、多处 `animate-pulse/spin/bounce`),且无 reduced-motion 降级——大 blur 与持续动画需评估。

---

## 13. 前端代码组织与复用规则

- 目录职责见 §3;组件命名 PascalCase、页面在 `pages/`、跨页复用放 `components/`、领域组件放 `components/reader|subscription/`。
- 状态管理仅 React Context;请求统一走 `lib/api.ts` 的 `apiRequest`;缓存走 `lib/cache.ts`;配额错误走 `lib/quotaError.ts`。
- **复用问题(应修,本次不改)**:`getPaperStyle` 重复定义(Dashboard.tsx:356-358 与 :1587);Reader.tsx:189 注释自认"Duplicated from Dashboard",profile/通知/密码 modal 逻辑在 Dashboard 与 Reader 各复制一份;4 个 auth 页复制相同弹窗/页脚/下划线输入样式。
- **硬编码视觉参数**散落多处(见 §5.1),应统一到 token,本次审计只登记不修改。

---

## 14. 新页面 / 新组件标准实现流程

### 新增页面
1. 在 `pages/` 新建页面组件。
2. 在 `App.tsx` 的 `Routes` 注册路由(注意沿用 `HashRouter`)。
3. 页面根元素继承全局视觉:包一层 `font-display text-ink bg-background-light`(或复用现有页面相同结构)。
4. 使用 token 类名(`primary/accent/paper/ink/…`)与公共组件(`Icon/Logo/MarkdownRenderer/Skeleton` 等),不硬编码色值/字体。
5. loading/empty/error 由页面内部 `useState` 自理,请求走 `lib/api.ts`。

### 新增组件
1. 放 `components/`(跨页)或对应子目录(`reader/`、`subscription/`)。
2. 优先复用既有 Primitive(`.amber-resin-btn`、`.glass-nav`、`.plaque-shadow`、`Icon`、`Skeleton`、`QuotaGauge`)。
3. 新视觉材质如无 token,先登记进 `index.html` tailwind.config,不内联十六进制。
4. 动效:优先 framer-motion(spring 参数参考 Landing 轮播)或已有关键帧;避免新增无降级的无限动画。

### 新增 token
- 颜色/字体/阴影/动画一律登记在 `index.html` 内联 `tailwind.config.theme.extend`(这是**单一事实来源**),不要另建 tailwind.config 文件或 CSS 变量(除非统一改造方案已批准)。

---

## 15. Do / Don't(禁止事项)

**Do(MUST/SHOULD)**:
- 复用 token 类名与公共组件;材质用噪点+高光+内阴影+反光组合;衬线正文用 `font-display`;浅色主按钮用 `.amber-resin-btn`;纸张卡用统一的 `getPaperStyle`;动效遵循 §10 的"能动能动多少"边界;新增视觉参数登记进 index.html 的 tailwind.config。

**Don't(MUST 禁止)**:
- 扁平化、旧拟物化繁琐、传统 SaaS 卡片;进度条(改用书签绳/激光线);原文区弹窗;生硬黑边框;刺眼冷白;纯空白空态;显示"登录"字样;再硬编码十六进制色值/字号/阴影;滥用玻璃拟态与满屏漂浮/发光;无 reduced-motion 降级的新增无限动画。

**朱砂红(`accent #BC4749`)使用约束**:
- Level: MUST(克制使用)
- 可用:AI 洞察高亮、重要通知小红点、印章"已阅"印记、书签绳、呼吸点、激光线、档案册呼吸光。
- 禁止/避免:大面积填充、正文/标题文字、普通按钮主色(主按钮应为主色 `primary`,而非朱砂红)。设计文档仅规定"克制使用"(§5.2.A),无更细"何时禁止"条款,此处为结合源码用途归纳。

---

## 16. 当前设计偏差与待确认项

### 16.1 设计文档 vs 源码偏差(冲突项,不静默选边)
| # | 设计文档要求 | 当前源码实现 | 涉及文件 | 影响 | 建议 |
|---|---|---|---|---|---|
| 1 | 阅读器左 45% / 中 50% / 右 5%→展开 10% | 左 50% / 中 45%(flex-1)/ 右 5%,无展开 | `ResizableSplitter.tsx:19,110-158`、`Reader.tsx:608-611` | 栏宽比例方向相反、功能坞无法展开 | 拍板采用哪个比例;若按文档需实现右栏展开到 10% |
| 2 | 深色:纯黑 #000000 + 羊脂白 #fffaf0 | 深色未实现;token `background-dark=#1f1713` | `index.html:2,16`、`Landing.tsx:231` | 深色系统整体缺失 | 定深色画布与主色 token,再实现切换 |
| 3 | 楷体角色含"方正清刻本悦宋"(Slogan/欢迎语/空状态) | 未引入该字体;用 LXGW WenKai + `.font-handwriting` | `index.html:9-12`、`index.css:12-14` | 情绪字与文档不一致 | 确认是否补引清刻本悦宋 |
| 4 | `shadow-tactile-pressed` 按压态 | 引用 4 处但 config 未定义(no-op) | `Login.tsx:151` 等 4 处 | 按压反馈缺失 | 补 token 定义或改为 `active:scale-95` |
| 5 | typography 排版(弹窗 markdown/编辑器) | `prose/prose-*` 引用了未加载插件 | 协议弹窗、tiptap 编辑器 | 排版样式失效 | 引入插件或改用 MarkdownRenderer |
| 6 | tailwindcss-animate 入场动画 | `animate-in fade-in slide-in-from-bottom-2` 无效 | `UsageGauge.tsx:88` | 动画失效 | 引入插件或改 framer-motion |
| 7 | `font-serif` 当衬线正文 | 走 Tailwind 默认衬线栈,非 Noto Serif SC | `Login.tsx:100` 等 | 字体与品牌不一致 | 改为 `font-display` |
| 8 | 深色登录卡磨砂玻璃/黑晶 | 仅死代码 `dark:bg-background-dark` | `Landing.tsx:231` | 深色材质缺失 | 随深色系统一并落地 |

### 16.2 文档本身未定义(待补充,不能自行补全为强制规则)
- spacing 数值体系、breakpoint、容器最大宽度、页面边距、z-index 数值层级、动效 easing/spring/时长参数、字体 fallback 链、图标库/Logo/SVG 线宽尺寸规范、纹理资产存放路径、`prefers-reduced-motion`、组件 disabled/loading/error/focus 状态全集、朱砂红"具体禁止场景"。
- 文档第 1 行称存在"两段开发讨论/指令附录",但 Markdown 正文止于"字体使用说明"、未见附录章节(需核实是否缺失)。

### 16.3 需人工拍板的 TODO-CONFIRM 清单
1. 阅读器栏宽比例与右栏展开行为(偏差 #1)。
2. 深色系统画布/主色 token 取值与切换触发点(偏差 #2)。
3. 是否引入"方正清刻本悦宋"(偏差 #3)。
4. 是否修复 `shadow-tactile-pressed`/`prose`/`animate-in` 三处失效样式(偏差 #4/5/6)。
5. 是否统一 `font-serif`→`font-display`(偏差 #7)。
6. 是否补 `prefers-reduced-motion`、focus-visible、aria(§12)。
7. 是否把散落硬编码色值/重复组件(`getPaperStyle`、auth 页、Dashboard/Reader 重复逻辑)纳入后续统一改造(本次不改)。

---

## 17. 前端验收 Checklist

新前端改动合入前,逐项自检:
- [ ] 复用 token 类名,无新增十六进制硬编码(或已登记进 tailwind.config)。
- [ ] 衬线正文用 `font-display`(而非 `font-serif` 默认栈);UI 用 `font-sans`;表单/打字机用 `font-mono`;情绪文案用 `font-wenkai`/`.font-handwriting`。
- [ ] 主 CTA 用 `.amber-resin-btn`/`.frosted-caramel-btn`;卡片遵循 §5.4 材质组合;未用传统 SaaS 卡片。
- [ ] 浅色遵循"经典学术"、深色遵循"数字暗房"意图(深色尚未实现则至少不新增与文档相悖的深色样式)。
- [ ] 未出现进度条、原文区弹窗、"登录"字样、生硬黑边框、刺眼冷白、纯空白空态。
- [ ] 朱砂红 `accent` 仅用于 AI 高亮/红点/印章/书签绳/呼吸点等克制场景。
- [ ] 动效遵循 §10;新增持续动画考虑 reduced-motion(至少记录)。
- [ ] 交互状态补齐 hover/active/disabled/loading/empty/error/selected(需要时含 focus)。
- [ ] 新页面已注册进 `App.tsx` 路由并继承全局视觉包裹层;新组件已复用公共组件。
- [ ] 响应式符合 Tailwind 断点约定;Reader `<md` 保留桌面提示。
- [ ] 无 API Key/Token/密码写入源码;环境变量仅用名称。
- [ ] 未修改本次审计范围之外的既有实现(除非任务明确允许)。

---

## 18. 证据索引

**设计文档**
- `/Users/Zhuanz/Desktop/PaperViz_产品总体规划_v2.5.md`(476 行)——§1 用户画像、§2.1 碎片背景、§2.2 Hero、§2.3 功能卡片/材质、§2.4 登录、§2.5 全景书桌、§3.1-3.3 阅读器三栏、§4 图标、§5.1 设计语言、§5.2.A/B 浅深色、§5.3 材质、§5.4 动效、§6 后端接口约定、"字体使用说明"。

**源码(前端)**
- `index.html`(内联 tailwind.config、字体/图标/KaTeX CDN、自定义 CSS 类、importmap)
- `index.css`(.font-handwriting、图片响应式规则)
- `index.tsx`、`App.tsx`(入口、HashRouter、全局包裹层、路由表)
- `vite.config.ts`、`tsconfig.json`、`package.json`、`types.ts`、`vercel.json`
- `pages/Landing.tsx`、`Login.tsx`、`Register.tsx`、`ResetPassword.tsx`、`Dashboard.tsx`、`Reader.tsx`、`pages/auth/UpdatePassword.tsx`
- `components/Icon.tsx`、`Logo.tsx`、`MarkdownRenderer.tsx`、`Skeleton.tsx`、`QuotaGauge.tsx`、`QuotaExhaustedModal.tsx`、`GlobalQuotaModal.tsx`、`FeedbackSettings.tsx`
- `components/reader/PDFViewer.tsx`、`ReaderPanels.tsx`、`ResizableSplitter.tsx`、`NoteEditorToolbar.tsx`、`InspirationNotesPanel.tsx`、`extensions/FontSize.ts`、`extensions/PdfQuoteBlock.tsx`
- `components/subscription/BillingSettings.tsx`、`PricingCard.tsx`、`UsageGauge.tsx`
- `contexts/QuotaModalContext.tsx`、`lib/api.ts`、`lib/env.ts`、`lib/supabase.ts`、`lib/cache.ts`、`lib/quotaError.ts`、`lib/pdfUtils.ts`

---

## 19. 关键约束速答(面向 AI Agent 的"该怎么做")

1. **新建按钮** → 主按钮用 `.amber-resin-btn`(浅)/`.frosted-caramel-btn`(深),色值走 `primary`,勿手写十六进制;禁用态 `opacity-50 cursor-not-allowed`,按压 `active:scale-95`。
2. **新建卡片** → 浅色:纸张 `getPaperStyle` 或标牌 `.plaque-shadow` + `bg-[#FAF8F5]` + `border-primary/10`;深色(待实现):黑晶磨砂面板 + 羊脂白结构。禁传统 SaaS 白卡阴影。
3. **字体角色** → 标题/正文 `font-display`(Noto Serif SC);UI/按钮/图表 `font-sans`(Noto Sans SC);表单/打字机 `font-mono`(Courier Prime);欢迎语/引语/手写 `font-wenkai` 或 `.font-handwriting`。
4. **朱砂红** → 仅 AI 高亮、重要通知红点、印章、书签绳、呼吸点、激光线、档案呼吸光;禁用大面填充/正文/普通按钮主色。
5. **阴影/材质程度** → 卡片 `0 4px 20px rgba(74,59,50,0.05)` + 1px `#a0522d`(10%)边框 + inset 白高光 + 噪点(2%);出现"纯白大圆角卡片 + 大范围蓝渐变 + 无意义磨砂玻璃"即算"太 SaaS/太玻璃拟态",禁止。
6. **hover/press/transition** → hover 上浮/磁吸微缩放 + 阴影加深;press 下沉 `scale-95` + 轻微位移;transition 用 spring(参考 `stiffness:300 damping:30`)或短时长 0.2–0.3s;避免所有元素都漂。
7. **物理重量感但不满屏动画** → 只给 CTA/卡片/可交互对象动效;背景碎片漂浮幅度 ≤10px、周期 ~20s、绝不遮挡文字;左侧原文区不动;无 reduced-motion 降级前不新增无限循环。
8. **阅读器三栏** → 源码事实:左 50%(可拖 30–70%)/ 中 flex-1(≈45%)/ 右 5% 图标态;右栏展开到 10% 尚未实现。若按文档改,需先拍板比例。
9. **Dark Mode** → 设计上是独立"数字暗房"材质系统(纯黑 + 羊脂白 + 朱砂红 + 暖灰),不是简单反色;当前未实现,落地前先定 token。
10. **新页面复用** → 见 §14 五步;新组件优先复用 §8 Primitive;样式/token 唯一事实来源是 `index.html` 的 tailwind.config。
11. **单一事实来源文件** → `index.html`(tailwind.config tokens + 自定义 CSS 类)、`index.css`(仅 .font-handwriting 等极少量全局类)、`components/Icon.tsx`、`components/Logo.tsx`。
12. **散落硬编码(应统一,本次不改)** → 见 §5.1 清单(`#a0522d`/`#fdfbf7`/`#f5f0e6`/`#fffff0`/`#C19A6B`/`#d4a76a`/`#f0e6dd`/`#e6e2df`/`#171412`/`#8B3A3C`/`#FAF8F5` 等)。

---

*本文档由只读审计生成,未改动任何源码;若后续设计文档或源码更新,应重新审计并同步本规则。*
