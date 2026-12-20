/*!
 * luogu-markdown.js — 以洛谷主站为准的 Markdown 渲染器
 *
 * 依据《洛谷 Markdown 格式手册》(help.luogu.com.cn/rules/academic/handbook/markdown)
 * 与《LaTeX 格式手册》实现，包含仅洛谷主站支持的扩展语法：
 *
 *   1.  CommonMark 行内解析 + GFM（表格 / 删除线 / 任务列表 / 自动链接）
 *   2.  原始 HTML 不解析（与原站一致，按纯文本转义）
 *   3.  LaTeX 公式（KaTeX）：$...$ / $$...$$，支持全文 \newcommand 宏
 *   4.  代码块参数：```cpp line-numbers / lines=5-8；未写语言时回退 C++（与原站一致）
 *   5.  表格合并：^ 向上合并、< 向左合并
 *   6.  ::cute-table{tuack}  像 Tuack 的表格
 *   7.  :::align{center} / :::align{right}  居中 / 居右排版
 *   8.  :::epigraph[——作者]  引言
 *   9.  :::info / :::success / :::warning / :::error[标题]{open}  折叠框（可多层嵌套）
 *  10.  图片语法插入 Bilibili 视频
 *
 * 用法：
 *   const { html, toc } = window.LuoguMarkdown.render(markdownText);
 */
(function (global) {
  'use strict';

  /* ================================================================== */
  /* 基础工具                                                            */
  /* ================================================================== */

  var HTML_ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function escapeHtml(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, function (c) {
      return HTML_ESCAPE[c];
    });
  }

  function escapeAttr(str) {
    return escapeHtml(str).replace(/`/g, '&#96;');
  }

  /** 读取从 i 开始的 {...} 块内容，返回 [content, nextIndex]；失败返回 [null, i] */
  function readBraced(src, i) {
    if (src[i] !== '{') return [null, i];
    var depth = 0;
    for (var j = i; j < src.length; j++) {
      var c = src[j];
      if (c === '\\') { j++; continue; }
      if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) return [src.slice(i + 1, j), j + 1];
      }
    }
    return [null, i];
  }

  /* ================================================================== */
  /* KaTeX：全文 \newcommand 宏收集                                       */
  /* ================================================================== */

  function collectMathMacros(src) {
    // 必须是带原型的普通对象：KaTeX 内部会调用 macros.hasOwnProperty
    var macros = {};
    if (!src || src.indexOf('\\newcommand') < 0 &&
        src.indexOf('\\renewcommand') < 0 &&
        src.indexOf('\\providecommand') < 0 &&
        src.indexOf('\\def') < 0) {
      return macros;
    }

    var re = /\\(?:newcommand|renewcommand|providecommand)\s*\{?\s*\\([A-Za-z@]+)\s*\}?\s*(?:\[(\d)\])?\s*\{/g;
    var m;
    while ((m = re.exec(src))) {
      var name = '\\' + m[1];
      var argc = m[2] ? parseInt(m[2], 10) : 0;
      var res = readBraced(src, re.lastIndex - 1);
      if (res[0] == null) continue;
      macros[name] = argc > 0 ? res[0] : res[0];
      re.lastIndex = res[1];
    }

    // \def\foo{...}
    var reDef = /\\def\s*\\([A-Za-z@]+)\s*\{/g;
    while ((m = reDef.exec(src))) {
      var nm = '\\' + m[1];
      var r2 = readBraced(src, reDef.lastIndex - 1);
      if (r2[0] == null) continue;
      if (!(nm in macros)) macros[nm] = r2[0];
      reDef.lastIndex = r2[1];
    }

    return macros;
  }

  /* ================================================================== */
  /* 代码高亮                                                            */
  /* ================================================================== */

  var LANG_ALIAS = {
    'c++': 'cpp', cplusplus: 'cpp', cc: 'cpp', cxx: 'cpp', 'cpp11': 'cpp',
    c: 'c', 'py': 'python', python3: 'python', py3: 'python',
    js: 'javascript', node: 'javascript', ts: 'typescript',
    pas: 'pascal', 'p': 'pascal', delphi: 'pascal', fpc: 'pascal',
    'c#': 'csharp', cs: 'csharp',
    sh: 'bash', shell: 'bash', zsh: 'bash', console: 'bash',
    text: 'plaintext', txt: 'plaintext', plain: 'plaintext', none: 'plaintext', output: 'plaintext',
    tex: 'latex', md: 'markdown',
    rs: 'rust', kt: 'kotlin', yml: 'yaml', golang: 'go', vb: 'vbnet'
  };

  var LANG_LABEL = {
    cpp: 'C++', c: 'C', java: 'Java', python: 'Python', pascal: 'Pascal',
    javascript: 'JavaScript', typescript: 'TypeScript', csharp: 'C#',
    bash: 'Bash', plaintext: 'Plain', latex: 'LaTeX', markdown: 'Markdown',
    go: 'Go', rust: 'Rust', kotlin: 'Kotlin', php: 'PHP', ruby: 'Ruby',
    swift: 'Swift', sql: 'SQL', json: 'JSON', yaml: 'YAML', xml: 'XML',
    html: 'HTML', css: 'CSS', lua: 'Lua', r: 'R', scala: 'Scala',
    haskell: 'Haskell', vbnet: 'VB.NET', perl: 'Perl', dart: 'Dart'
  };

  function resolveLang(raw) {
    var lang = String(raw || '').trim().toLowerCase();
    if (!lang) return 'cpp'; // 洛谷：未指定语言时按 C++ 处理
    if (LANG_ALIAS[lang]) return LANG_ALIAS[lang];
    return lang;
  }

  function hljsHas(lang) {
    return !!(global.hljs && typeof global.hljs.getLanguage === 'function' && global.hljs.getLanguage(lang));
  }

  /**
   * 把 hljs 输出的单段 HTML 按行切开，并修复跨行 span：
   * 每一行都是自闭合的合法片段，便于加行号与行高亮。
   */
  function splitHighlightedLines(html) {
    var lines = [];
    var open = [];
    var buf = '';
    var i = 0;

    while (i < html.length) {
      var c = html[i];
      if (c === '<') {
        var tagMatch = /^<(\/?)([A-Za-z][A-Za-z0-9-]*)([^>]*)>/.exec(html.slice(i));
        if (tagMatch) {
          var tag = tagMatch[0];
          if (tagMatch[2].toLowerCase() === 'span') {
            if (tagMatch[1] === '/') open.pop();
            else open.push(tagMatch[3]);
          }
          buf += tag;
          i += tag.length;
          continue;
        }
      }
      if (c === '\n') {
        buf += open.map(function () { return '</span>'; }).reverse().join('');
        lines.push(buf);
        buf = open.map(function (attrs) { return '<span' + attrs + '>'; }).join('');
        i++;
        continue;
      }
      buf += c;
      i++;
    }
    buf += open.map(function () { return '</span>'; }).reverse().join('');
    lines.push(buf);
    return lines;
  }

  /* ================================================================== */
  /* 渲染器状态                                                          */
  /* ================================================================== */

  var state = null;   // { toc, usedIds, headingIndex, baseUrl }
  var macros = null;  // 当前文档的 LaTeX 宏

  function resetState() {
    state = { toc: [], usedIds: Object.create(null), headingIndex: 0, baseUrl: '' };
  }

  /**
   * 把 Markdown 里的相对路径按「文章自身位置」解析成绝对 URL。
   * md 文件里写 ./img/a.png 或 ../assets/a.png，都应相对这篇 md 所在目录。
   */
  function resolveAssetUrl(href, base) {
    var url = String(href || '');
    if (!base || !url) return url;
    // 已是绝对地址 / 协议相对 / data: 之类，原样返回
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#)/i.test(url)) return url;
    try {
      return new URL(url, base).href;
    } catch (err) {
      return url;
    }
  }

  /* ---------------- 标题：生成锚点 + 收集目录 ---------------- */

  function slugify(text) {
    return String(text)
      .replace(/<[^>]*>/g, '')
      .trim()
      .toLowerCase()
      .replace(/[\s\u3000]+/g, '-')
      .replace(/[!-/:-@\[-`{-~]/g, '')
      .replace(/[。，、；：？！“”‘’（）《》〈〉【】「」『』…—·～,.;:!?"'()\[\]{}]/g, '')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
  }

  function uniqueId(base) {
    var st = state;
    var id = base || ('section-' + (++st.headingIndex));
    if (!st.usedIds[id]) {
      st.usedIds[id] = 1;
      return id;
    }
    var n = st.usedIds[id] + 1;
    while (st.usedIds[id + '-' + n]) n++;
    st.usedIds[id] = n;
    st.usedIds[id + '-' + n] = 1;
    return id + '-' + n;
  }

  /* ---------------- 数学公式 ---------------- */

  function katexRender(tex, displayMode) {
    // 宏已在全文范围内收集进 macros；公式内的 \newcommand 改成 \providecommand，
    // 避免「已经定义过」的重复定义报错（这正是洛谷主站的表现）。
    var safeTex = String(tex).replace(/\\newcommand(?![A-Za-z])/g, '\\providecommand');
    var opts = {
      displayMode: !!displayMode,
      throwOnError: false,
      errorColor: '#e5484d',
      strict: false,
      trust: false,
      macros: macros || {},
      output: 'htmlAndMathml'
    };
    if (global.katex && typeof global.katex.renderToString === 'function') {
      try {
        return global.katex.renderToString(safeTex, opts);
      } catch (err) {
        return '<code class="md-math-error" title="' + escapeAttr(err.message || 'KaTeX error') + '">' +
          escapeHtml(tex) + '</code>';
      }
    }
    // 未加载 KaTeX 时保留原样，避免内容丢失
    return '<code class="md-math-raw">' + escapeHtml(displayMode ? '$$' + tex + '$$' : '$' + tex + '$') + '</code>';
  }

  /* ---------------- Bilibili 视频 ---------------- */

  function bilibiliSrc(href) {
    if (!href) return null;
    var url = String(href).trim();
    if (/^\/\//.test(url)) url = 'https:' + url;

    if (/player\.bilibili\.com\/player\.html/i.test(url)) return url;

    var m = /bilibili\.com\/video\/(BV[0-9A-Za-z]+)/i.exec(url);
    if (m) return 'https://player.bilibili.com/player.html?bvid=' + m[1] + '&high_quality=1&autoplay=0&danmaku=0';

    m = /bilibili\.com\/video\/av(\d+)/i.exec(url);
    if (m) return 'https://player.bilibili.com/player.html?aid=' + m[1] + '&high_quality=1&autoplay=0&danmaku=0';

    return null;
  }

  /* ================================================================== */
  /* 表格合并（^ 向上 / < 向左）                                          */
  /* ================================================================== */

  function buildTable(token, parser, extraClass) {
    var header = token.header || [];
    var rows = token.rows || [];
    var align = token.align || [];
    var all = [header].concat(rows);
    var nRows = all.length;
    var nCols = header.length;

    // grid[r][c] = { cell, rowspan, colspan, skip }
    var grid = [];
    for (var r = 0; r < nRows; r++) {
      var row = [];
      var srcRow = all[r] || [];
      for (var c = 0; c < nCols; c++) {
        var cell = srcRow[c] || { text: '', tokens: [] };
        row.push({
          cell: cell,
          text: String(cell.text == null ? '' : cell.text).trim(),
          rowspan: 1,
          colspan: 1,
          skip: false
        });
      }
      grid.push(row);
    }

    // pass 1：< 向左合并
    for (var r1 = 0; r1 < nRows; r1++) {
      for (var c1 = 1; c1 < nCols; c1++) {
        var g = grid[r1][c1];
        if (g.skip || g.text !== '<') continue;
        var anchorC = c1 - 1;
        while (anchorC >= 0 && grid[r1][anchorC].skip) anchorC--;
        if (anchorC >= 0) {
          grid[r1][anchorC].colspan += 1;
          g.skip = true;
        }
      }
    }

    // pass 2：^ 向上合并
    for (var r2 = 1; r2 < nRows; r2++) {
      for (var c2 = 0; c2 < nCols; c2++) {
        var gg = grid[r2][c2];
        if (gg.skip || gg.text !== '^') continue;
        var anchorR = r2 - 1;
        while (anchorR >= 0 && grid[anchorR][c2].skip) anchorR--;
        if (anchorR >= 0) {
          grid[anchorR][c2].rowspan += 1;
          gg.skip = true;
        }
      }
    }

    function alignStyle(c) {
      var a = align[c];
      if (a === 'center') return ' style="text-align:center"';
      if (a === 'right') return ' style="text-align:right"';
      if (a === 'left') return ' style="text-align:left"';
      return '';
    }

    function renderCell(cell, r, c, tag) {
      var inner = cell.tokens && cell.tokens.length
        ? parser.parseInline(cell.tokens)
        : escapeHtml(cell.text);
      var attrs = '';
      if (grid[r][c].rowspan > 1) attrs += ' rowspan="' + grid[r][c].rowspan + '"';
      if (grid[r][c].colspan > 1) attrs += ' colspan="' + grid[r][c].colspan + '"';
      return '<' + tag + attrs + alignStyle(c) + '>' + inner + '</' + tag + '>';
    }

    var html = '<div class="md-table-wrap"><table class="md-table' + (extraClass ? ' ' + extraClass : '') + '">';

    // 表头
    html += '<thead><tr>';
    for (var hc = 0; hc < nCols; hc++) {
      if (grid[0][hc].skip) continue;
      html += renderCell(grid[0][hc].cell, 0, hc, 'th');
    }
    html += '</tr></thead>';

    html += '<tbody>';
    for (var tr = 1; tr < nRows; tr++) {
      html += '<tr>';
      for (var tc = 0; tc < nCols; tc++) {
        if (grid[tr][tc].skip) continue;
        html += renderCell(grid[tr][tc].cell, tr, tc, 'td');
      }
      html += '</tr>';
    }
    html += '</tbody></table></div>';

    return html;
  }

  /* ================================================================== */
  /* ::: 容器扩展（折叠框 / 对齐 / 引言 / Tuack 表格）                     */
  /* ================================================================== */

  var FOLD_DEFAULT_TITLE = { info: '提示', success: '成功', warning: '警告', error: '错误', fold: '' };

  var CONTAINER_NAMES = {
    info: 'fold', success: 'fold', warning: 'fold', error: 'fold', fold: 'fold',
    align: 'align', epigraph: 'epigraph', 'cute-table': 'cute-table', 'cutetable': 'cute-table'
  };

  /* ---------------- 折叠框自定义外观（本站扩展） ---------------- */

  // 只给书写方便，值本身仍是普通 CSS 颜色
  var FOLD_COLOR_PRESETS = {
    blue: '#0e90d2', green: '#3fa34d', orange: '#e8a33d', red: '#e5484d',
    purple: '#8b5cf6', pink: '#ec4899', cyan: '#06b6d4', teal: '#14b8a6',
    indigo: '#6366f1', gray: '#7b8794', grey: '#7b8794', brown: '#a16207'
  };

  // #hex / rgb() / hsl() / 纯字母色名，其余一律拒绝，避免往 style 里塞东西
  var RE_SAFE_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$|^(?:rgb|rgba|hsl|hsla)\(\s*[0-9.,%\s/+deg-]+\)$|^[a-z]{3,20}$/i;

  // 看起来像图片地址：外链 / 协议相对 / 站内绝对 / 相对路径 / 带图片扩展名
  var RE_IMAGE_ICON = /^(?:https?:\/\/|\/\/|\/|\.{1,2}\/)|\.(?:png|jpe?g|gif|svg|webp|avif|ico)(?:[?#].*)?$/i;

  function sanitizeColor(value, fallback) {
    var v = String(value || '').trim();
    if (!v) return fallback || '';
    var lower = v.toLowerCase();
    if (FOLD_COLOR_PRESETS[lower]) return FOLD_COLOR_PRESETS[lower];
    return RE_SAFE_COLOR.test(v) ? v : (fallback || '');
  }

  /**
   * 解析折叠框的 {…} 选项：
   *   open | color=<颜色> | bg=<颜色> | icon=<字符|emoji|none|[图片地址]>
   * 值可以用 [] 或 "" 包裹，这样地址/文字里带空格也不会被切开。
   */
  function parseFoldOptions(raw) {
    var out = { open: false, color: '', bg: '', iconKind: 'default', iconText: '', iconSrc: '' };
    var s = String(raw || '').trim();
    if (!s) return out;

    var i = 0;
    while (i < s.length) {
      while (i < s.length && /[\s,，]/.test(s[i])) i++;
      if (i >= s.length) break;

      var keyMatch = /^([A-Za-z][\w-]*)\s*=\s*/.exec(s.slice(i));
      if (!keyMatch) {
        // 裸词：目前只有 open
        var word = /^[^\s,，]+/.exec(s.slice(i))[0];
        i += word.length;
        if (word.toLowerCase() === 'open') out.open = true;
        continue;
      }

      var key = keyMatch[1].toLowerCase();
      i += keyMatch[0].length;

      var value = '';
      if (s[i] === '[') {
        var closeBr = s.indexOf(']', i + 1);
        if (closeBr < 0) { value = s.slice(i + 1); i = s.length; }
        else { value = s.slice(i + 1, closeBr); i = closeBr + 1; }
      } else if (s[i] === '"' || s[i] === "'") {
        var quote = s[i];
        var closeQ = s.indexOf(quote, i + 1);
        if (closeQ < 0) { value = s.slice(i + 1); i = s.length; }
        else { value = s.slice(i + 1, closeQ); i = closeQ + 1; }
      } else {
        var bare = /^[^\s,，]+/.exec(s.slice(i));
        value = bare ? bare[0] : '';
        i += value.length;
      }
      value = value.trim();

      if (key === 'color') {
        out.color = sanitizeColor(value, '');
      } else if (key === 'bg') {
        out.bg = sanitizeColor(value, '');
      } else if (key === 'icon') {
        if (!value) continue;
        if (value.toLowerCase() === 'none') {
          out.iconKind = 'none';
        } else if (RE_IMAGE_ICON.test(value)) {
          out.iconKind = 'image';
          out.iconSrc = value;
        } else if (Array.from(value).length <= 4) {
          out.iconKind = 'char';
          out.iconText = value;
        }
        // 过长又不像地址的值忽略，回落默认图标
      }
    }
    return out;
  }

  var RE_CONTAINER_OPEN = /^(:{2,})\s*([A-Za-z][\w-]*)\s*(?:\[([^\]]*)\])?\s*(?:\{([^}]*)\})?\s*$/;
  var RE_CONTAINER_CLOSE = /^(:{3,})\s*$/;

  var containerExtension = {
    name: 'lgContainer',
    level: 'block',
    start: function (src) {
      // marked 传进来的 src 已经掐掉了第一个字符，段落会按这里返回的位置被截断。
      // 因此只能从「换行之后的 ::」判定容器起点，避免把行内代码里的 :: 当成容器，
      // 也避免把正文切成碎片。
      var m = /\n(:{2,})\s*[A-Za-z]/.exec(src);
      return m ? m.index : undefined;
    },
    tokenizer: function (src) {
      var lines = src.split('\n');
      var open = RE_CONTAINER_OPEN.exec(lines[0]);
      if (!open) return undefined;

      var name = open[2].toLowerCase();
      var kind = CONTAINER_NAMES[name];
      if (!kind) return undefined;

      var fence = open[1].length;
      var title = open[3] != null ? open[3] : '';
      var opts = (open[4] || '').trim();

      var closeAt = -1;
      // ::cute-table 不是容器，不参与闭合扫描（否则会被后文的 ::: 误判）
      if (kind !== 'cute-table') {
        for (var i = 1; i < lines.length; i++) {
          var cl = RE_CONTAINER_CLOSE.exec(lines[i]);
          if (cl && cl[1].length >= fence) { closeAt = i; break; }
        }
      }

      var content;
      var rawLines;

      if (closeAt >= 0) {
        // 折叠框 / 对齐 / 引言：必须有成对的 :::{3,}
        if (fence < 3) return undefined;
        content = lines.slice(1, closeAt).join('\n');
        rawLines = lines.slice(0, closeAt + 1).join('\n');
      } else if (kind === 'cute-table') {
        // ::cute-table{tuack} 后面直接跟表格，不需要闭合标记
        var startT = 1;
        while (startT < lines.length && !lines[startT].trim()) startT++;
        if (startT >= lines.length) return undefined;
        if (lines[startT].trim().charAt(0) !== '|') return undefined;
        var endT = startT;
        while (endT < lines.length && lines[endT].trim() && lines[endT].trim().charAt(0) === '|') endT++;
        content = lines.slice(startT, endT).join('\n');
        rawLines = lines.slice(0, endT).join('\n');
      } else {
        return undefined; // 未闭合：交回默认解析
      }

      var raw = src.length > rawLines.length ? rawLines + '\n' : rawLines;

      var lexer = this.lexer || this;
      var token = {
        type: 'lgContainer',
        raw: raw,
        kind: kind,
        name: name,
        title: title,
        opts: opts,
        foldOptions: kind === 'fold' ? parseFoldOptions(opts) : null,
        tokens: lexer.blockTokens(content, [])
      };

      if (kind === 'fold' || kind === 'epigraph') {
        token.titleTokens = title ? lexer.inlineTokens(title, []) : [];
      }
      return token;
    },
    renderer: function (token) {
      var body = this.parser.parse(token.tokens);

      if (token.kind === 'fold') {
        var fo = token.foldOptions || parseFoldOptions(token.opts);
        var styleDecls = [];
        if (fo.color) styleDecls.push('--fold-color-custom:' + fo.color);
        if (fo.bg) styleDecls.push('--fold-bg-custom:' + fo.bg);
        var styleAttr = styleDecls.length ? ' style="' + escapeAttr(styleDecls.join(';')) + '"' : '';
        // 自定义颜色/背景单独打标记：深色模式下要按比例提亮或压暗，不能直接用原值
        var themeAttrs = (fo.color ? ' data-color=""' : '') + (fo.bg ? ' data-bg=""' : '');

        var titleHtml = token.titleTokens && token.titleTokens.length
          ? this.parser.parseInline(token.titleTokens)
          : escapeHtml(FOLD_DEFAULT_TITLE[token.name] || '');

        var iconHtml;
        if (fo.iconKind === 'image') {
          // 图片图标的相对路径同样按文章自身位置解析
          var iconSrc = resolveAssetUrl(fo.iconSrc, state && state.baseUrl);
          iconHtml = '<span class="lg-fold-icon is-image" aria-hidden="true">' +
            '<img src="' + escapeAttr(iconSrc) + '" alt="" loading="lazy" decoding="async">' +
          '</span>';
        } else if (fo.iconKind === 'char') {
          iconHtml = '<span class="lg-fold-icon is-char" aria-hidden="true">' +
            escapeHtml(fo.iconText) + '</span>';
        } else if (fo.iconKind === 'none') {
          iconHtml = '';
        } else {
          iconHtml = '<span class="lg-fold-icon" aria-hidden="true"></span>';
        }

        return '<details class="lg-fold lg-fold-' + token.name + '"' + themeAttrs + styleAttr + (fo.open ? ' open' : '') + '>' +
          '<summary class="lg-fold-head">' +
            iconHtml +
            '<span class="lg-fold-title">' + titleHtml + '</span>' +
          '</summary>' +
          '<div class="lg-fold-body">' + body + '</div>' +
        '</details>';
      }

      if (token.kind === 'align') {
        var dir = /right/.test(token.opts) ? 'right' : 'center';
        return '<div class="lg-align lg-align-' + dir + '">' + body + '</div>';
      }

      if (token.kind === 'epigraph') {
        var cap = token.titleTokens && token.titleTokens.length
          ? this.parser.parseInline(token.titleTokens)
          : '';
        return '<figure class="lg-epigraph">' +
          '<div class="lg-epigraph-body">' + body + '</div>' +
          (cap ? '<figcaption class="lg-epigraph-caption">' + cap + '</figcaption>' : '') +
        '</figure>';
      }

      // cute-table：给紧随其后的表格加 Tuack 样式
      var html = this.parser.parse(token.tokens);
      html = html.replace(/<table\b([^>]*)>/i, function (all, attrs) {
        if (/class\s*=\s*"/i.test(attrs)) {
          return '<table' + attrs.replace(/class\s*=\s*"([^"]*)"/i, 'class="$1 lg-tuack"') + '>';
        }
        return '<table class="lg-tuack"' + attrs + '>';
      });
      return '<div class="lg-cute-table">' + html + '</div>';
    }
  };

  /* ================================================================== */
  /* 行内数学 / 块级数学 扩展                                             */
  /* ================================================================== */

  var inlineMathExtension = {
    // marked 用扩展的 name 作为 token 渲染器的索引键，必须与 token.type 一致
    name: 'lgMath',
    level: 'inline',
    start: function (src) {
      var i = src.indexOf('$');
      return i < 0 ? undefined : i;
    },
    tokenizer: function (src) {
      // $$...$$ 出现在同一行内 → 行间公式
      if (src.slice(0, 2) === '$$') {
        var bm = /^\$\$([\s\S]+?)\$\$(?!\d)/.exec(src);
        if (bm && bm[1].indexOf('\n\n') < 0) {
          return { type: 'lgMath', raw: bm[0], text: bm[1], displayMode: true };
        }
        return undefined;
      }
      // $...$ 行内公式：两侧不能是空白，结尾后不能紧跟数字（KaTeX 默认规则）
      var m = /^\$(?![\s$])((?:\\[\s\S]|[^\\$])+?)(?<![\s\\])\$(?!\d)/.exec(src);
      if (!m) return undefined;
      return { type: 'lgMath', raw: m[0], text: m[1], displayMode: false };
    },
    renderer: function (token) {
      if (token.displayMode) {
        return '<span class="md-math-display-inline">' + katexRender(token.text, true) + '</span>';
      }
      return katexRender(token.text, false);
    }
  };

  var blockMathExtension = {
    name: 'lgBlockMath',
    level: 'block',
    start: function (src) {
      var m = /^\$\$/m.exec(src);
      return m ? m.index : undefined;
    },
    tokenizer: function (src) {
      var m = /^\$\$([\s\S]+?)\$\$[ \t]*(?:\n+|$)/.exec(src);
      if (!m) return undefined;
      return { type: 'lgBlockMath', raw: m[0], text: m[1], displayMode: true };
    },
    renderer: function (token) {
      return '<div class="md-math-display">' + katexRender(token.text, true) + '</div>';
    }
  };

  /* ================================================================== */
  /* 代码块渲染：行号 / 指定行高亮 / 复制按钮                              */
  /* ================================================================== */

  function renderCode(token) {
    var text = token.text || '';
    var info = String(token.lang || '').trim();
    var parts = info.split(/\s+/).filter(Boolean);
    var rawLang = parts.shift() || '';
    var flags = parts;

    var showLineNumbers = flags.some(function (f) {
      return f === 'line-numbers' || f === 'linenums' || f === 'linenumber' || f === 'number-lines';
    });

    var hlFrom = 0;
    var hlTo = -1;
    flags.forEach(function (f) {
      var m = /^lines=(\d+)(?:-(\d+))?$/i.exec(f);
      if (m) {
        hlFrom = parseInt(m[1], 10);
        hlTo = m[2] ? parseInt(m[2], 10) : hlFrom;
      }
    });

    // resolveLang('') 已把「未写语言」解析为 cpp，与洛谷行为一致
    var lang = resolveLang(rawLang);
    var usedLang;
    var highlighted;

    if (lang !== 'plaintext' && hljsHas(lang)) {
      usedLang = lang;
      try {
        highlighted = global.hljs.highlight(text, { language: lang, ignoreIllegals: true }).value;
      } catch (err) {
        usedLang = 'plaintext';
        highlighted = escapeHtml(text);
      }
    } else {
      // plaintext 或 hljs 不认识的语言：按纯文本展示，绝不影响页面
      usedLang = 'plaintext';
      highlighted = escapeHtml(text);
    }

    var lines = splitHighlightedLines(highlighted);
    // 去掉末尾因换行产生的空行
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();

    var body = lines.map(function (line, idx) {
      var num = idx + 1;
      var cls = 'code-line';
      if (hlTo >= hlFrom && num >= hlFrom && num <= hlTo) cls += ' is-highlighted';
      return '<span class="' + cls + '" data-line="' + num + '">' + (line || '\u200b') + '</span>';
    }).join('');

    var label = LANG_LABEL[usedLang] || (rawLang ? rawLang : 'C++');

    return '<figure class="md-codeblock' + (showLineNumbers ? ' has-line-numbers' : '') + '">' +
      '<figcaption class="md-codeblock-bar">' +
        '<span class="md-codeblock-lang">' + escapeHtml(label) + '</span>' +
        '<button class="md-codeblock-copy" type="button" aria-label="复制代码">复制</button>' +
      '</figcaption>' +
      '<pre class="md-pre"><code class="hljs language-' + escapeAttr(usedLang) + '">' + body + '</code></pre>' +
    '</figure>';
  }

  /* ================================================================== */
  /* marked 实例                                                         */
  /* ================================================================== */

  var markedInstance = null;

  function getMarked() {
    if (markedInstance) return markedInstance;

    var umd = global.marked || {};
    var MarkedCtor = umd.Marked || (typeof global.Marked === 'function' ? global.Marked : null);
    if (!MarkedCtor) throw new Error('marked 未加载');

    var instance = new MarkedCtor();

    instance.use({
      gfm: true,
      breaks: false,      // 洛谷：段落内换行需行尾两个空格或反斜线
      pedantic: false,
      async: false,
      silent: true,

      renderer: {
        heading: function (token) {
          var inlineHtml = this.parser.parseInline(token.tokens);
          var plain = String(token.text || '').replace(/<[^>]*>/g, '');
          var id = uniqueId(slugify(plain));
          if (state) {
            state.toc.push({ id: id, text: plain.trim(), depth: token.depth });
          }
          return '<h' + token.depth + ' id="' + escapeAttr(id) + '">' + inlineHtml +
            '<a class="md-anchor" href="#' + escapeAttr(id) + '"' +
            ' title="复制本节链接" aria-label="复制本节链接">#</a>' +
            '</h' + token.depth + '>';
        },

        code: function (token) {
          return renderCode(token);
        },

        table: function (token) {
          return buildTable(token, this.parser, '');
        },

        image: function (token) {
          var href = resolveAssetUrl(token.href || '', state && state.baseUrl);
          var alt = token.text || '';
          var title = token.title || '';
          var embed = bilibiliSrc(href);
          if (embed) {
            return '<span class="md-video"><iframe src="' + escapeAttr(embed) +
              '" scrolling="no" frameborder="0" framespacing="0" allowfullscreen="true" loading="lazy"></iframe></span>';
          }
          var attrs = ' src="' + escapeAttr(href) + '" alt="' + escapeAttr(alt) + '" loading="lazy" decoding="async"';
          if (title) attrs += ' title="' + escapeAttr(title) + '"';
          return '<img class="md-img"' + attrs + '>';
        },

        link: function (token) {
          var inner = this.parser.parseInline(token.tokens);
          var href = token.href || '';
          var title = token.title || '';
          var isExternal = /^(https?:)?\/\//i.test(href) &&
            !(global.location && href.indexOf(global.location.host) >= 0);
          var attrs = ' href="' + escapeAttr(href) + '"';
          if (title) attrs += ' title="' + escapeAttr(title) + '"';
          if (isExternal) attrs += ' target="_blank" rel="noopener noreferrer"';
          return '<a' + attrs + '>' + inner + '</a>';
        },

        // 洛谷不解析原始 HTML：一律按文本输出
        html: function (token) {
          return escapeHtml(token.text);
        }
      },

      extensions: [
        containerExtension,
        blockMathExtension,
        inlineMathExtension
      ]
    });

    markedInstance = instance;
    return instance;
  }

  /* ================================================================== */
  /* 对外接口                                                            */
  /* ================================================================== */

  function normalizeSource(src) {
    return String(src == null ? '' : src)
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .replace(/\t/g, '    ');
  }

  /**
   * @param {string} markdown  Markdown 源码
   * @param {object} [options] { stripFrontMatter: true }
   * @returns {{html: string, toc: Array, macros: object}}
   */
  function render(markdown, options) {
    var opts = options || {};
    var src = normalizeSource(markdown);

    if (opts.stripFrontMatter !== false) {
      src = src.replace(/^---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)/, '');
    }

    resetState();
    state.baseUrl = opts.baseUrl || '';
    macros = collectMathMacros(src);

    var instance = getMarked();
    var html = instance.parse(src);

    return {
      html: html,
      toc: state.toc.filter(function (item) { return item.depth >= 1 && item.depth <= 4; }),
      macros: macros
    };
  }

  global.LuoguMarkdown = {
    render: render,
    escapeHtml: escapeHtml,
    version: '1.0.0'
  };
})(window);
