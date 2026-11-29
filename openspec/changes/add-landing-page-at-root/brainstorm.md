# Brainstorm: the landing page at govitally.org's root (#218)

The brainstorm was held with Hailey in another session (CLAUDE.md step 2), and
she agreed to the design there on Nov 28. All five promotion criteria held.
This file records that design as she wrote it down (the Chinese sections below
are hers, kept word for word). The last section lists what the propose session
found in the code and the small calls it made; none of them changes a decision.

## Background

Draft PR #310 (branch `add-landing-page`, 4 commits plus a merge of main) built
a landing page under `about/`: its content checked against the app, its 简体 in
the app's terms, its 繁體 generated with `npm run build:landing-text`, and
`tests/landing-page.test.mjs`. All of that is kept. This change moves the page
to the site root, moves the app to `/app/`, and adds `/signin/` as the address
people are sent to. When this change's PR is open, #310 is closed.

## 起点

- git fetch origin，然后从 origin/add-landing-page（draft PR #310，4 个 commit）拉一个新分支 add-landing-page-at-root，再把最新的 origin/main 合并进来。#310 已经把介绍页做好放在 about/ 下：内容按 app 核对过，简体用的是 app 的术语，繁體用 npm run build:landing-text 生成，还有 tests/landing-page.test.mjs。这些都要保留。
- 这个 change 的 PR 开出来以后，关掉 #310。

## 决定（Hailey，Nov 28）

1. govitally.org 根目录放介绍页。理由：介绍页就是给在网上搜到或直接输入 govitally.org 的人看的，放在 /about/ 没人会看到。参考 workitjobs.ai：根目录是介绍页，/login、/signup 在同一个域名下。
2. app 整体挪到 govitally.org/app/。app 是单页应用，登录页、工作看板、案件页都在这个地址。
3. govitally.org/signin/ 只负责跳转：用 location.replace 跳到 /app/，带上原来的 query 和 hash，并留一个普通链接作后备。对外链接和邀请邮件都用 /signin/。以后如果开放注册，/signup/ 也照这个做。没选"整个 app 放在 /signin/"，因为那样登录后所有页面的地址都还是 /signin/。
4. 已登录的人打开根目录，照常看介绍页。介绍页不读 Supabase 的登录信息；点 Sign in 经 /signin/ 进 /app/，就能看到自己的页面。没选的两种：把按钮换成 "Open ViTally"（要读 localStorage 里的登录信息），以及自动跳转（会把想看介绍的人带走）。
5. 繁體跟 app 的用词一致：从简体用 OpenCC cn→tw 生成，加上 tools/hant-overrides.mjs（#310 已经做好）。
6. GitHub Pages 的设置不用改：它从 main 的根目录发布（有 CNAME 和 .nojekyll，没有部署 Pages 的 workflow），文件夹会直接变成路径。

## 范围（一句话）

govitally.org 打开介绍页，app 挪到 /app/，/signin/ 跳转到 app。不做：公开注册；app 打开以后的任何行为变化；"Open ViTally" 按钮；Google Search Console；在 app 登录页加回介绍页的链接。

## 文件布局

- 根目录 index.html：介绍页。它的文件放在 landing/ 下（landing.css、landing.mjs、text.mjs、img/），从 #310 的 about/ 搬过来。about/ 删掉，不保留跳转（从来没上线过）。
- app/index.html：app。./src/… 改成 ../src/…。src/app.mjs 里的 fetch("./public-config.json") 要改成在 /app/ 下也能找到的路径。
- signin/index.html：跳转页。
- 介绍页的三个 Sign in 都指向 /signin/。landing.mjs 引用的 ../src/language.mjs 要随新位置调整路径。
- tools/build-landing-text.mjs、tests/landing-page.test.mjs、package.json 里的 build:landing-text 跟着新路径改。

## 依赖

- GitHub Pages：已就绪，不用改。
- Supabase → Authentication → URL Configuration：Site URL 改成 https://govitally.org/app/，Redirect URLs 跟着改。已就绪，Hailey 在合并当天手动改。
- Edge Function 的密钥 VITALLY_SITE_URL 改成 https://govitally.org/signin/：已就绪，手动改。邀请邮件直接用它当链接（会去掉末尾的斜杠），函数代码不用改。
- PCDC 确认 FAQ 里"联邦 + PA/NJ/DE 州税 + 仅限费城的市税"那条：尚未确认，负责人 Hailey。只影响这一条，确认不了就删掉。

## 会改到的地方（main 1e74a68 上找到的）

- server.mjs 的白名单：PAGE = "/index.html"，而且 "/" 现在指向 app。改成只提供介绍页的文件、/app/、/signin/、src/ 下的资源和 public-config.json，别的一律不提供。保持现在"按原始路径匹配"的安全写法，并更新 tests/server.test.mjs。
- tests/shell.test.mjs 读的是 ../index.html（app 的标题和 lang），改成 app/index.html。
- 浏览器测试打开的是 appOrigin：tests/support/browser-fixture.mjs 里 1 处 page.goto，tests/browser.mjs 里 4 处，tests/auth-browser.mjs 里 2 处。都改成 /app/。
- docs/ 里有 11 处提到 govitally.org，还有 README（#310 链的是 /about/，改成根目录）、docs/setup.md 里 VITALLY_SITE_URL 和 Supabase URL 的部署说明。
- 已经发出去的邀请邮件和 govitally.org 的书签会先到介绍页，多点一次 Sign in。在文档里写明。

## 验收

- / 显示介绍页（英文 / 简体 / 繁體），Sign in 到 /signin/。
- /signin/ 跳到 /app/，query 和 hash 保留。
- /app/ 显示 app：能读到配置，登录和所有页面都正常。
- server.mjs 只提供上面列的路径（有 server 测试覆盖）。
- 浏览器测试和登录测试都从 /app/ 开始。
- tasks 里要有合并当天的部署步骤：改 Supabase URL 和 VITALLY_SITE_URL，然后在 govitally.org 上点一遍 /、/signin/、/app/ 和登录。
- 要跑的检查：npm test（包括 landing 和 server 测试）、npm run build:hant -- --check、npx openspec validate --all，以及浏览器和登录测试。浏览器和登录测试可以用 PR 的 CI（story 和 sign-in 两个 job）顶替，但要附上链接。

## 其他

- delta specs 只写这次碰到的 capability：sign-in 里关于入口地址的部分；介绍页如果需要单独的 capability，就新建一个（比如 landing-page）。
- 介绍页上 "The current test environment uses fictional data" 这句话，等试点开始时再改，不在这个 change 里。

## Approaches (from the conversation)

- **Chosen: landing page at `/`, app at `/app/`, `/signin/` a redirect page.**
  The root is what people find; the app's address is stable once signed in;
  `/signin/` is the one address handed out, and `/signup/` can follow the same
  pattern later.
- **Landing page at `/about/`, app stays at `/`** (#310 as it stands): no move,
  but nobody who searches for or types govitally.org sees the page.
- **Whole app at `/signin/`:** one move fewer, but every signed-in page keeps
  the address `/signin/`.

For signed-in visitors at `/`: the landing page as usual (chosen), against an
"Open ViTally" button that reads the session from localStorage, or an
automatic redirect that takes away people who wanted the introduction.

## Found while writing this up (propose session, Nov 28)

Checked on the branch after merging origin/main (already at 1e74a68):

- **`landing.mjs`'s import stays `../src/language.mjs`.** `landing/` sits at the
  same depth as `about/`, so the path resolves to `/src/language.mjs` from the
  new place unchanged. What moves are the page's own references: in the root
  `index.html`, `./landing.css` → `./landing/landing.css`, `./landing.mjs` →
  `./landing/landing.mjs`, `img/…` → `landing/img/…`.
- **The three Sign in links are `href="/"` today** (`about/index.html` lines 19,
  27, 71); all three become `/signin/`.
- **Not in the handoff list: the form PDFs also resolve against the page.**
  `FORM_FILES` (`src/draft-form.mjs`), `FORM_14446_FILES`
  (`src/draft-virtual-consent.mjs`) and `EXIT_FORM_FILE` (`src/exit-form.mjs`)
  are `"src/forms/…"`, and `fetchBytes` in `src/app.mjs` fetches them as given,
  so from `/app/` they would ask for `/app/src/forms/…` and the 13614-C, 14446
  and Exit Form downloads would fail. Unit tests read the same constants as
  repo-root paths, so the constants stay as they are.
- **Config and forms — my call: one helper that resolves a site file against
  the site root, the folder above `src/`** (`new URL(path, new URL("../",
  import.meta.url))` in a small new `src/site-root.mjs`). `src/app.mjs` uses it
  for `public-config.json` and in `fetchBytes` (absolute font URLs pass through
  unchanged). From `/app/` that is `/public-config.json`, the path the
  demo-tools spec and `server.mjs` already use; and it does not depend on where
  the page is, so a copy hosted under a sub-path still works (setup.md §7 relies
  on the config being fetched relatively). A bare `"../public-config.json"`
  would fix the config but not the forms.
- **Local server, slashless paths — my call:** `/app` and `/signin` answer with
  a redirect to `/app/` and `/signin/` (as GitHub Pages does), keeping the query.
  Without it, `/app` would load the page with `../src/…` resolving outside the
  site, and the invitation link (`VITALLY_SITE_URL` with its trailing slash
  removed, so `…/signin`) would 404 on a local stack set that way. Every other
  path is still matched raw against the allowlist and refused otherwise.
- **The landing page's images are `.webp`**: the allowlist gets a rule for
  `/landing/img/<name>.webp` and the server a `.webp` content type.
- **Local and CI stacks keep `VITALLY_SITE_URL = http://127.0.0.1:4173`** (the
  test-stack example config). The invitation there links to the local landing
  page; `tests/auth-browser.mjs` asserts the email contains that value, which
  does not change. Only the hosted secret moves to `/signin/`.
- **Specs:** `sign-in` (who an account acts as) gets an ADDED requirement for
  the entry addresses (`/signin/` → `/app/`, the app at `/app/`). A new
  `landing-page` capability holds the root page and the site's served paths.
  `sign-in-accounts`' invitation requirement ("the link is `VITALLY_SITE_URL`")
  holds as written; only the hosted value changes, so it gets no delta.
- **Pages publishes the whole repository** (setup.md §7); that does not change
  here, and `about/` simply disappears from it.

## Review round (Hailey, Nov 28)

Hailey agreed to all six calls above and added these (her words):

1. 漏了 PCDC logo：src/views.mjs:107 和 :371 是 <img src="src/pcdc-logo.png">，相对页面，从 /app/ 会 404。也用 site-root.mjs 取。不要用 <base href="../">，因为 views.mjs:186 的跳过链接 href="#main" 会跳回介绍页。我核对过 src/ 下按页面相对路径取文件的只有 config、三种表格 PDF 和这个 logo，styles.css 里没有 url(。
2. 加一个防护测试：浏览器测试在 /app/ 上操作时，任何 4xx/5xx 响应都判失败（至少要检查 logo 加载成功）。
3. app/index.html 和 signin/index.html 加 <meta name="robots" content="noindex">，让搜索结果显示介绍页。
4. /signin/ 的后备链接文字用三种语言："Continue to sign in · 继续登录 · 繼續登錄"。
5. 第 6 条保持现状，但在 design.md 里写明：本地和 CI 的邀请链接不经过 /signin/，这条路径只能在合并当天去 govitally.org 上验证。

Calls made while folding these in:
- **"Any 4xx/5xx" means responses from the site's own origin** (the local
  server). Supabase (another port) answers 4xx on purpose in several tests
  (a wrong code, a refused write), and the CDN fonts are another origin too.
  The one test that fakes a 500 for a form PDF (`tests/browser.mjs`, the
  download-failure check) declares that URL as expected.
- **The logo URL comes from `siteUrl("src/pcdc-logo.png")`** once, in
  `src/views.mjs`. In node's unit tests that is a `file:` URL, so the two shell
  assertions on the logo match its ending, not the exact string. No golden
  fixture contains the logo.
