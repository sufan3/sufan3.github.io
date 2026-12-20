# sufan2的wiki站

**注：** 内容和仓库文件均为AI生成。

一个纯静态的个人博客：文章就是 `resources/blogs/articles/` 下的 Markdown 文件，扔进去就出现在列表里。
Markdown 渲染以**洛谷主站**为准，洛谷那套扩展语法（折叠框、表格合并、Tuack 三线表、代码行号与指定行高亮、KaTeX 宏等）全部实现。

没有数据库、没有后端、没有构建服务，只有一份 `articles.json` 索引 + 浏览器端的渲染脚本，可以直接丢到 GitHub Pages / Cloudflare Pages / 任意静态托管上。

站点整体在 **`blog/` 子目录**里，仓库根只放 `.github/`、`README.md` 这类与站点无关的东西。所以访问地址带一层 `blog/`，比如 `https://sufan2.com/blog/`；所有引用都是相对路径，放在哪一层都不用改代码。

## 目录结构

```
.
├── index.html                 站点入口：两张卡片，分别指向 wiki 站和小游戏站
├── 404.html                   自定义 404（GitHub Pages 全站生效）
├── .github/workflows/
│   └── build-articles.yml      推送后自动重建索引（必须在仓库根，paths 已带 blog/ 前缀）
├── .nojekyll                   防止 Jekyll 忽略 assets/vendor
├── games/
│   ├── index.html              小游戏站首页（游戏列表）
│   └── games/
│       └── 2048.html           2048，单文件，无依赖
└── blog/                       ← wiki 站本体就是这个目录
    ├── index.html              首页（文章列表 / 搜索 / 标签筛选）
    ├── post.html               文章页（正文 + 右侧标题目录 + 阅读进度）
    ├── archive.html            归档页（按年份分组 + 标签云）
    ├── site.config.json        站点标题、作者、链接等
    ├── package.json            只有几个脚本，没有运行时依赖
    ├── tools/
    │   ├── build-index.mjs     递归扫描 md，生成 resources/blogs/articles.json
    │   └── serve.mjs           本地预览服务器（默认 5173）
    ├── assets/
    │   ├── css/blog.css        全站样式（浅色 / 深色两套变量）
    │   ├── js/app.js           页面逻辑：列表、归档、文章、主题、代码复制、灯箱
    │   ├── js/luogu-markdown.js 洛谷口径的 Markdown 渲染器（核心）
    │   └── vendor/             marked / katex / highlight.js（自托管，不依赖 CDN）
    └── resources/blogs/
        ├── articles.json       构建产物：文章索引（要提交）
        ├── search.json         构建产物：正文纯文本，供全文搜索懒加载（要提交）
        └── articles/           你的文章，支持任意层级子目录
            ├── hello-world.md
            ├── luogu-markdown.md
            ├── algo/sqrt-decomposition.md
            └── test/tt/cdfsecs.md
```

## 根入口与小游戏站

仓库根的 `index.html` 只是一张门户页，两个卡片分别跳到 `blog/` 和 `games/`，样式与博客同一套配色，跟随 `localStorage['sufan-blog-theme']` 的主题。

wiki 站每个页面的左上角都有一个 `← sufan2` 按钮（极窄屏只留箭头），点了直接回到这张门户页；`games/` 里的返回按钮是同一套样式。

小游戏站在 `games/`：`games/index.html` 是游戏列表，具体游戏放在 `games/games/` 下（目前只有 `2048.html`）。加新游戏就在列表里补一个 `<a class="item">`，指向 `games/xxx.html` 就行。

2048 是单文件实现：键盘方向键 / WASD、移动端滑动、撤销一步、最高分存 `localStorage['sufan-2048-best']`、达成 2048 后可以选择继续。整个文件不依赖任何外部资源。

## 站点导航

页面上有两套目录，各管一件事：

**左侧：文章树**，三个页面共用，按文件夹自动组织和重建。

- 分组标题就是文件夹名，嵌套多深就缩进多少层（`test/tt/cdfsecs.md` 会显示成 `test › tt › 嵌套目录测试`），每个分组后面跟着该组的文章数。
- 排序是「子文件夹在前、本层文章在后」，组内保持首页的排序（置顶优先、日期倒序）。
- 分组标题可以点，点一下收起/展开；打开某篇文章时，那条会高亮并自动滚到可视区中间。
- 想改分组名不用改代码，改文件夹名就行（比如把 `algo` 改成 `算法`）。

**右侧：文章目录**，只在文章页出现，由 Markdown 里的 `#` / `##` / `###` / `####` 标题生成，滚动时自动高亮当前小节。

窄屏下的处理：窗口小于 1100px 先收掉右侧目录，小于 980px 左侧文章树变成抽屉——点左上角 ☰ 滑出，点遮罩、按 Esc 或点任意链接都会收起。

## 搜索与锚点

- 首页搜索框除了标题、摘要、标签，还能搜**正文**：正文里命中时，卡片下面会多一行「正文命中」并高亮关键词。正文索引是 `resources/blogs/search.json`，只在开始输入时才下载，不拖慢首屏。
- 搜索结果可以直接分享：`index.html?q=关键词`。
- 文章里鼠标移到标题上会浮出一个 `#`，点它就把这一节的链接（带 `#锚点`）复制到剪贴板，方便引用到某个小节。

## 写文章

在 `blog/resources/blogs/articles/` 下新建 `.md` 文件即可，子目录可以套任意层，比如 `test/tt/cdfsecs.md`。

文件开头可以写 front-matter（全部可选）：

```markdown
---
title: 你好，世界
date: 2026-12-19 21:40
updated: 2026-12-20
tags: [随笔, 建站]
summary: 一句话说明这篇文章在讲什么。
cover: assets/covers/hello.png
author: 苏凡
pinned: true
---

正文从这里开始。
```

- `title` 没写就从正文第一个一级标题取，再没有就用文件名。
- `summary` 没写就截取正文前 140 个字。
- `date` 没写会排到最后，页面上显示「未标注日期」；只写日期不写时间默认按当天 00:00（+08:00）。
- `pinned: true` 置顶。

**图片请写相对文章自己位置的路径**：`![](img/a.png)` 就是这篇 md 同目录下的 `img/a.png`，`![](../assets/b.png)` 是上一级；`/blog/x.png` 这类以 `/` 开头和 `https://…` 外链原样使用。所以文章的配图可以直接和 md 放在一起，挪动文章时连图片目录一起挪就行。

**只改正文不用重新构建**——正文是浏览器端实时渲染的，刷新就能看到。
**新增 / 删除 / 重命名文件**时，需要重新生成一次索引：

```powershell
node blog/tools/build-index.mjs     # 在仓库根执行
# 或者 cd blog 之后：node tools/build-index.mjs
```

脚本会自己按自身位置找站点根，所以在哪个目录执行都行。

不想手动跑也行，仓库里带了 `.github/workflows/build-articles.yml`，推到 main 后会自动重跑并回提 `articles.json` 与 `search.json`。

## 本地预览

```powershell
cd blog
npm run dev          # 起静态服务器，打开 http://localhost:5173
npm start            # 先重建索引再起服务器
```

也可以直接双击 `index.html`——只有一点限制：`file://` 下浏览器不允许 `fetch` 本地 md，文章会加载不出来，所以还是走 `npm run dev`。

## 部署

推到 GitHub，仓库 Settings → Pages 选 `main` 分支根目录即可。三个入口：

- `https://<用户名>.github.io/` —— 门户页，两个卡片
- `https://<用户名>.github.io/blog/` —— wiki 站
- `https://<用户名>.github.io/games/` —— 小游戏站

两个 `.nojekyll`（仓库根一个、`blog/` 里一个）都已就位，避免 Jekyll 忽略 `assets/vendor` 里的文件。

如果你的仓库就是 `sufan3.github.io` 这种「一仓库一站」的形态、想让 wiki 站直接在域名根访问，把 `blog/` 里的东西挪回根目录就行，代码一行都不用改（根 `index.html` 会与它冲突，二选一即可）。

绑自定义域名就把 `CNAME` 文件放到**仓库根**，并把 `site.config.json` 里的 `url` 改掉。

根目录的 `404.html` 会被 GitHub Pages 当作全站 404 页，访问任何不存在的地址都显示它。

## 支持的 Markdown 语法（与洛谷一致）

基础语法按 **CommonMark + GFM**：标题、列表、任务列表、表格、`~~删除线~~`、自动链接、引用、围栏代码块。

洛谷特有的部分：

| 写法 | 效果 |
| --- | --- |
| `:::info` / `:::success` / `:::warning` / `:::error[标题]{open}` | 折叠框，标题支持 LaTeX；嵌套时最深层写 3 个冒号，每往外一层加一个 |
| `::cute-table{tuack}` | 让它后面的表格变成三线表（不写闭合） |
| `:::align{center}` / `:::align{right}` | 整块居中 / 居右，不写参数默认居中 |
| `:::epigraph[——某某]` | 引言（右下署名） |
| 表格里的 `^` / `<` | 向上合并 / 向左合并单元格 |
| ```` ```cpp line-numbers lines=6-8 ```` | 显示行号、高亮指定行，可叠加；不写语言默认按 C++ 高亮 |
| `$...$`、`$$...$$`、`\newcommand` | KaTeX 公式，宏定义全文生效 |
| `@[bilibili](BV1xx411c7mD)` 或直接贴播放器链接 | 嵌入 B 站视频 |

折叠框外观可以自己配，这部分是**本站扩展**（洛谷主站没有，写了只在本地生效）：

| 写法 | 效果 |
| --- | --- |
| `:::info[标题]{color=purple}` | 改左边框和标题颜色，背景自动配一个同色淡底。支持 `#hex`、`rgb()`/`hsl()`、CSS 颜色名，以及 `blue/green/orange/red/purple/pink/cyan/teal/indigo/gray/brown` 这组预设名 |
| `{bg=#eef7ff}` | 直接指定背景色，深色模式下会按比例压暗 |
| `{icon=🔥}`、`{icon=★}` | 用单字符或 emoji 代替默认图标（最长 4 个字符） |
| `{icon=[https://…/i.png]}`、`{icon=[./img/i.svg]}` | 图片图标，相对路径按这篇文章所在目录解析；图片加载失败会自动退回成 `?` 徽章 |
| `{icon=none}` | 不要图标 |
| `:::fold[标题]` | 纯自定义框，默认中性灰、没有默认标题和图标 |

`{…}` 里多个选项用空格或逗号分隔，`open` 依然表示默认展开；地址带空格就用方括号包起来。原来的四种类型、`{open}` 写法和嵌套规则完全不变，老文章不用改。

和洛谷保持一致的几处「不做」：

- **不解析原始 HTML**，尖括号内容按纯文本转义（和主站行为一致）。
- 段落内换行需要行末**两个空格**或**一个反斜线**，段落之间必须空一行。
- **不支持** `==高亮==`、题号自动链接（`P1001`）、`@用户名` 提及——这些在主站上要么没有，要么靠第三方脚本。

## 换主题色 / 改字体

样式变量都在 `assets/css/blog.css` 顶部：`--brand` 是主色，`--accent` 是强调色，深色模式在 `[data-theme="dark"]` 里覆盖一遍即可。主题选择记在 `localStorage['sufan-blog-theme']`。

## 许可

代码 MIT；文章内容版权归作者所有。
