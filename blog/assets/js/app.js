/*!
 * app.js — 博客站点逻辑
 * 数据来源：resources/blogs/articles.json（由 tools/build-index.mjs 生成）
 */
(function () {
  'use strict';

  var INDEX_URL = 'resources/blogs/articles.json';
  var SEARCH_URL = 'resources/blogs/search.json';
  var THEME_KEY = 'sufan-blog-theme';
  var HLJS_THEME = {
    light: 'assets/vendor/highlight/github.min.css',
    dark: 'assets/vendor/highlight/github-dark.min.css'
  };

  var store = {
    index: null,
    listLimit: 0,
    searchText: null,     // { slug: 正文纯文本 }
    searchPromise: null,
    toastTimer: null
  };

  /* ------------------------------------------------------------------ */
  /* 工具                                                                */
  /* ------------------------------------------------------------------ */

  function esc(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function encodePath(p) {
    return String(p).split('/').map(encodeURIComponent).join('/');
  }

  function qs(name) {
    var m = new RegExp('[?&]' + name + '=([^&#]*)').exec(window.location.search);
    if (!m) return '';
    try { return decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (e) { return m[1]; }
  }

  function postUrl(slug) {
    return 'post.html?p=' + encodeURIComponent(slug);
  }

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /* 右下角轻提示 */
  function toast(message) {
    var el = document.getElementById('site-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'site-toast';
      el.className = 'site-toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add('is-visible');
    clearTimeout(store.toastTimer);
    store.toastTimer = setTimeout(function () { el.classList.remove('is-visible'); }, 1800);
  }

  /* 复制文本，返回 Promise<boolean> */
  function copyText(text) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (err) {}
      document.body.removeChild(ta);
      return ok;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(
        function () { return true; },
        function () { return fallback(); }
      );
    }
    return Promise.resolve(fallback());
  }

  /* ------------------------------------------------------------------ */
  /* 主题                                                                */
  /* ------------------------------------------------------------------ */

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    var link = document.getElementById('hljs-theme');
    if (link) link.setAttribute('href', HLJS_THEME[theme] || HLJS_THEME.light);
    var btn = $('#theme-toggle');
    if (btn) {
      btn.setAttribute('aria-label', theme === 'dark' ? '切换到浅色模式' : '切换到深色模式');
      btn.textContent = theme === 'dark' ? '☀' : '☾';
    }
  }

  function initTheme() {
    var saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch (e) {}
    var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(saved || (prefersDark ? 'dark' : 'light'));

    var btn = $('#theme-toggle');
    if (btn) {
      btn.addEventListener('click', function () {
        var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* 数据加载                                                            */
  /* ------------------------------------------------------------------ */

  function loadIndex() {
    return fetch(INDEX_URL, { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        store.index = data;
        return data;
      });
  }

  /* 全文搜索索引：只在用户真的输入时才下载 */
  function loadSearch() {
    if (store.searchText) return Promise.resolve(store.searchText);
    if (store.searchPromise) return store.searchPromise;
    store.searchPromise = fetch(SEARCH_URL, { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        var map = Object.create(null);
        (data.docs || []).forEach(function (doc) {
          if (doc && doc.slug) map[doc.slug] = String(doc.text || '');
        });
        store.searchText = map;
        return map;
      })
      .catch(function () {
        store.searchText = Object.create(null);
        return store.searchText;
      });
    return store.searchPromise;
  }

  /** 在正文里找关键词，返回带上下文的片段；没命中返回 null */
  function bodySnippet(a, q) {
    if (!q || !store.searchText) return null;
    var text = store.searchText[a.slug];
    if (!text) return null;
    var i = text.toLowerCase().indexOf(q);
    if (i < 0) return null;
    var start = Math.max(0, i - 28);
    var end = Math.min(text.length, i + q.length + 56);
    return {
      before: (start > 0 ? '…' : '') + text.slice(start, i),
      hit: text.slice(i, i + q.length),
      after: text.slice(i + q.length, end) + (end < text.length ? '…' : '')
    };
  }

  function renderFatal(target, message, detail) {
    target.innerHTML =
      '<div class="empty-state">' +
        '<h2>' + esc(message) + '</h2>' +
        (detail ? '<p>' + esc(detail) + '</p>' : '') +
        '<p class="empty-state-hint">在站点根目录运行 <code>node tools/build-index.mjs</code> 生成索引后再刷新。</p>' +
      '</div>';
  }

  function applySiteMeta(site) {
    if (!site) return;
    $$('[data-site-title]').forEach(function (el) { el.textContent = site.title || '我的博客'; });
    $$('[data-site-subtitle]').forEach(function (el) { el.textContent = site.subtitle || ''; });
    document.title = document.title.replace('%SITE%', site.title || '我的博客');
    var year = $('#footer-year');
    if (year) year.textContent = String(new Date().getFullYear());
    var since = $('#footer-since');
    if (since && site.since) since.textContent = site.since;
    var linksBox = $('#footer-links');
    if (linksBox && Array.isArray(site.links)) {
      linksBox.innerHTML = site.links.map(function (l) {
        return '<a href="' + esc(l.href) + '" target="_blank" rel="noopener noreferrer">' + esc(l.label) + '</a>';
      }).join('');
    }
  }

  /* ------------------------------------------------------------------ */
  /* 首页                                                                */
  /* ------------------------------------------------------------------ */

  function tagChips(tags, active) {
    var html = '<button class="chip' + (!active ? ' is-active' : '') + '" data-tag="">全部</button>';
    html += tags.map(function (t) {
      var on = t.name === active ? ' is-active' : '';
      return '<button class="chip' + on + '" data-tag="' + esc(t.name) + '">' +
        esc(t.name) + '<span class="chip-count">' + t.count + '</span></button>';
    }).join('');
    return html;
  }

  function postCard(a, featured, snippet) {
    var tags = a.tags.map(function (t) {
      return '<span class="tag">' + esc(t) + '</span>';
    }).join('');
    var hitHtml = snippet
      ? '<p class="post-card-hit"><span class="post-card-hit-label">正文命中</span>' +
        esc(snippet.before) + '<mark>' + esc(snippet.hit) + '</mark>' + esc(snippet.after) + '</p>'
      : '';
    return '<a class="post-card' + (featured ? ' is-featured' : '') + '" href="' + esc(postUrl(a.slug)) + '">' +
      '<div class="post-card-top">' +
        '<time class="post-card-date">' + esc(a.dateText || '未标注日期') + '</time>' +
        '<span class="dot">·</span>' +
        '<span class="post-card-read">' + a.minutes + ' 分钟</span>' +
        (a.pinned ? '<span class="pin">置顶</span>' : '') +
      '</div>' +
      '<h2 class="post-card-title">' + esc(a.title) + '</h2>' +
      '<p class="post-card-summary">' + esc(a.summary) + '</p>' +
      hitHtml +
      (tags ? '<div class="post-card-tags">' + tags + '</div>' : '') +
      (a.dir ? '<div class="post-card-path">' + esc(a.dir) + '</div>' : '') +
    '</a>';
  }

  function renderHome(root) {
    var data = store.index;
    var site = data.site || {};
    var filters = { tag: qs('tag'), q: qs('q') };

    var heroHtml =
      '<section class="hero">' +
        (site.avatar ? '<img class="hero-avatar" src="' + esc(site.avatar) + '" alt="' + esc(site.author || '') + '">' : '') +
        '<h1 class="hero-title">' + esc(site.title || '我的博客') + '</h1>' +
        (site.subtitle ? '<p class="hero-subtitle">' + esc(site.subtitle) + '</p>' : '') +
        (site.description ? '<p class="hero-desc">' + esc(site.description) + '</p>' : '') +
        '<div class="hero-stats">' +
          '<span><b>' + data.stats.total + '</b> 篇文章</span>' +
          '<span><b>' + data.stats.tags + '</b> 个标签</span>' +
          '<span><b>' + data.stats.words.toLocaleString('en-US') + '</b> 字</span>' +
        '</div>' +
      '</section>' +
      '<section class="toolbar">' +
        '<div class="search-box">' +
          '<input id="search-input" type="search" placeholder="搜索标题、正文或标签…" autocomplete="off">' +
        '</div>' +
        '<div class="chips" id="tag-chips">' + tagChips(data.tags, filters.tag) + '</div>' +
      '</section>';

    root.innerHTML = heroHtml +
      '<section class="post-list" id="post-list" aria-live="polite"></section>' +
      '<div class="list-more"><button class="btn-more" id="load-more" type="button">加载更多</button></div>';

    var listEl = $('#post-list', root);
    var moreBtn = $('#load-more', root);
    var searchInput = $('#search-input', root);
    var pageSize = site.pageSize || 10;

    function currentList() {
      var list = data.articles.slice();
      if (filters.tag) {
        list = list.filter(function (a) { return a.tags.indexOf(filters.tag) >= 0; });
      }
      var q = filters.q.toLowerCase();
      if (q) {
        list = list.filter(function (a) {
          var meta = (a.title + ' ' + a.summary + ' ' + a.tags.join(' ') + ' ' + a.slug).toLowerCase();
          if (meta.indexOf(q) >= 0) return true;
          return bodySnippet(a, q) !== null;
        });
      }
      return list;
    }

    function paint(reset) {
      // 正文索引还没下载时，先按标题/摘要出结果，下完再补上正文命中
      if (filters.q && !store.searchText) {
        loadSearch().then(function () { paint(false); });
      }

      var list = currentList();
      if (reset) store.listLimit = pageSize;
      if (!list.length) {
        listEl.innerHTML = '<div class="empty-state"><h2>没有匹配的文章</h2><p>换个关键词或标签试试。</p></div>';
        moreBtn.style.display = 'none';
        return;
      }
      var q = filters.q.toLowerCase();
      var show = list.slice(0, store.listLimit);
      listEl.innerHTML = show.map(function (a) {
        return postCard(a, !!a.pinned, q ? bodySnippet(a, q) : null);
      }).join('');
      moreBtn.style.display = list.length > show.length ? '' : 'none';
      moreBtn.textContent = '加载更多（还有 ' + (list.length - show.length) + ' 篇）';
    }

    store.listLimit = pageSize;
    if (filters.q) searchInput.value = filters.q;
    paint(true);

    moreBtn.addEventListener('click', function () {
      store.listLimit += pageSize;
      paint(false);
    });

    var timer = null;
    searchInput.addEventListener('input', function (e) {
      var val = e.target.value.trim();
      clearTimeout(timer);
      timer = setTimeout(function () {
        filters.q = val;
        paint(true);
      }, 120);
    });

    $('#tag-chips', root).addEventListener('click', function (e) {
      var btn = e.target.closest('.chip');
      if (!btn) return;
      filters.tag = btn.getAttribute('data-tag') || '';
      $$('.chip', $('#tag-chips', root)).forEach(function (c) {
        c.classList.toggle('is-active', c === btn);
      });
      paint(true);
      var url = new URL(window.location.href);
      if (filters.tag) url.searchParams.set('tag', filters.tag);
      else url.searchParams.delete('tag');
      window.history.replaceState(null, '', url.toString());
    });
  }

  /* ------------------------------------------------------------------ */
  /* 归档页                                                              */
  /* ------------------------------------------------------------------ */

  function renderArchive(root) {
    var data = store.index;
    var groups = new Map();
    data.articles.forEach(function (a) {
      var key = a.year || '未知';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(a);
    });

    var html = '<section class="page-head"><h1>归档</h1>' +
      '<p class="page-head-desc">共 ' + data.stats.total + ' 篇文章，' + data.stats.tags + ' 个标签。</p></section>';

    html += '<div class="archive-tags"><h2 class="side-title">标签</h2><div class="chips">' +
      data.tags.map(function (t) {
        return '<a class="chip" href="index.html?tag=' + encodeURIComponent(t.name) + '">' +
          esc(t.name) + '<span class="chip-count">' + t.count + '</span></a>';
      }).join('') + '</div></div>';

    Array.from(groups.keys()).sort(function (a, b) {
      if (a === '未知') return 1;
      if (b === '未知') return -1;
      return b - a;
    }).forEach(function (year) {
      var items = groups.get(year);
      html += '<section class="archive-group"><h2 class="archive-year">' + esc(year) +
        '<span class="archive-count">' + items.length + '</span></h2><ul class="archive-list">';
      items.forEach(function (a) {
        html += '<li class="archive-item">' +
          '<a class="archive-link" href="' + esc(postUrl(a.slug)) + '">' + esc(a.title) + '</a>' +
          '<span class="archive-meta">' + esc(a.dateText) +
          (a.tags.length ? ' · ' + esc(a.tags.join(' / ')) : '') + '</span>' +
        '</li>';
      });
      html += '</ul></section>';
    });

    root.innerHTML = html;
  }

  /* ------------------------------------------------------------------ */
  /* 文章页                                                              */
  /* ------------------------------------------------------------------ */

  function renderToc(toc) {
    var box = $('#toc');
    if (!box) return;
    if (!toc.length) {
      box.innerHTML = '<p class="toc-empty">本文没有小节标题</p>';
      return;
    }
    var html = '<h2 class="side-title">目录</h2><ul class="toc-list">';
    toc.forEach(function (item) {
      html += '<li class="toc-item toc-depth-' + item.depth + '">' +
        '<a href="#' + esc(item.id) + '">' + esc(item.text) + '</a></li>';
    });
    html += '</ul>';
    box.innerHTML = html;

    var links = $$('.toc-list a', box);
    var headings = toc.map(function (t) { return document.getElementById(t.id); }).filter(Boolean);

    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var id = entry.target.id;
        links.forEach(function (l) {
          l.classList.toggle('is-active', l.getAttribute('href') === '#' + id);
        });
      });
    }, { rootMargin: '-80px 0px -70% 0px', threshold: 0 });

    headings.forEach(function (h) { observer.observe(h); });
  }

  function setupProgress() {
    var bar = $('#read-progress');
    if (!bar) return;
    function update() {
      var doc = document.documentElement;
      var max = doc.scrollHeight - doc.clientHeight;
      var ratio = max > 0 ? Math.min(1, doc.scrollTop / max) : 0;
      bar.style.transform = 'scaleX(' + ratio + ')';
    }
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();
  }

  function renderPost(root) {
    var slug = qs('p');
    var data = store.index;
    var idx = -1;

    if (slug) {
      idx = data.articles.findIndex(function (a) { return a.slug === slug; });
    }

    if (idx < 0) {
      root.innerHTML = '<div class="empty-state"><h2>文章不存在</h2>' +
        '<p>链接可能是旧的，或者文章已被移动。</p>' +
        '<p><a class="btn" href="index.html">返回首页</a></p></div>';
      return;
    }

    var article = data.articles[idx];
    var prev = data.articles[idx + 1] || null; // 列表中越靠后越早
    var next = data.articles[idx - 1] || null;

    document.title = article.title + ' · ' + (data.site.title || '博客');

    var tags = article.tags.map(function (t) {
      return '<a class="tag" href="index.html?tag=' + encodeURIComponent(t) + '">' + esc(t) + '</a>';
    }).join('');

    root.innerHTML =
      '<article class="article">' +
        '<header class="article-head">' +
          '<div class="article-crumb"><a href="index.html">首页</a>' +
            (article.dir ? ' <span>/</span> ' + esc(article.dir) : '') + '</div>' +
          '<h1 class="article-title">' + esc(article.title) + '</h1>' +
          '<div class="article-meta">' +
            '<time>' + esc(article.dateText || '未标注日期') + '</time>' +
            '<span class="dot">·</span><span>' + article.minutes + ' 分钟阅读</span>' +
            '<span class="dot">·</span><span>' + article.words.toLocaleString('en-US') + ' 字</span>' +
            (article.updatedText ? '<span class="dot">·</span><span>更新于 ' + esc(article.updatedText) + '</span>' : '') +
          '</div>' +
          (tags ? '<div class="article-tags">' + tags + '</div>' : '') +
        '</header>' +
        '<div class="markdown-body" id="markdown-body"><div class="loading">正在加载文章…</div></div>' +
        '<footer class="article-foot">' +
          '<div class="article-nav">' +
            (prev ? '<a class="article-nav-item" href="' + esc(postUrl(prev.slug)) + '">' +
              '<span class="article-nav-label">← 上一篇</span>' +
              '<span class="article-nav-title">' + esc(prev.title) + '</span></a>' : '<span></span>') +
            (next ? '<a class="article-nav-item is-next" href="' + esc(postUrl(next.slug)) + '">' +
              '<span class="article-nav-label">下一篇 →</span>' +
              '<span class="article-nav-title">' + esc(next.title) + '</span></a>' : '<span></span>') +
          '</div>' +
        '</footer>' +
      '</article>';

    var body = $('#markdown-body');

    fetch(encodePath(article.path), { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text();
      })
      .then(function (md) {
        // 以 md 文件自身的地址作为基准，图片里的相对路径就按文章所在目录解析
        var mdHref = new URL(encodePath(article.path), window.location.href).href;
        var result = window.LuoguMarkdown.render(md, { stripFrontMatter: true, baseUrl: mdHref });
        body.innerHTML = result.html;
        renderToc(result.toc);
      })
      .catch(function (err) {
        body.innerHTML = '<div class="empty-state"><h2>文章内容加载失败</h2>' +
          '<p>' + esc(err.message) + '</p>' +
          '<p class="empty-state-hint">请确认文件存在于 <code>' + esc(article.path) + '</code>，' +
          '并通过 HTTP 服务访问本站（不是直接双击 HTML）。</p></div>';
      });
  }

  /* ------------------------------------------------------------------ */
  /* 标题锚点：点击 # 复制这一节的链接                                    */
  /* ------------------------------------------------------------------ */

  function setupHeadingAnchors() {
    document.addEventListener('click', function (e) {
      var anchor = e.target.closest('.md-anchor');
      if (!anchor) return;
      var hash = anchor.getAttribute('href') || '';
      if (!hash) return;
      // 不禁用默认跳转（地址栏 hash 会跟着变），只额外复制完整链接
      var url = window.location.origin + window.location.pathname + window.location.search + hash;
      copyText(url).then(function (ok) {
        toast(ok ? '本节链接已复制' : '复制失败，请手动复制地址栏');
      });
    });
  }

  /* ------------------------------------------------------------------ */
  /* 折叠框图片图标：加载失败时退回默认徽章                              */
  /* ------------------------------------------------------------------ */

  function setupFoldIcons() {
    // img 的 error 不冒泡，必须用捕获阶段
    document.addEventListener('error', function (e) {
      var img = e.target;
      if (!img || img.tagName !== 'IMG' || !img.closest) return;
      var icon = img.closest('.lg-fold-icon');
      if (!icon) return;
      icon.classList.add('is-broken');
    }, true);
  }

  /* ------------------------------------------------------------------ */
  /* 代码复制                                                            */
  /* ------------------------------------------------------------------ */

  function setupCodeCopy() {
    document.addEventListener('click', function (e) {
      var btn = e.target.closest('.md-codeblock-copy');
      if (!btn) return;
      var figure = btn.closest('.md-codeblock');
      var code = figure && figure.querySelector('code');
      if (!code) return;
      var text = code.textContent.replace(/\u200b/g, '');

      function done(ok) {
        btn.textContent = ok ? '已复制' : '复制失败';
        btn.classList.add('is-done');
        setTimeout(function () {
          btn.textContent = '复制';
          btn.classList.remove('is-done');
        }, 1600);
      }

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(false); });
      } else {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = false;
        try { ok = document.execCommand('copy'); } catch (err) {}
        document.body.removeChild(ta);
        done(ok);
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* 图片点击放大                                                        */
  /* ------------------------------------------------------------------ */

  function setupLightbox() {
    document.addEventListener('click', function (e) {
      var img = e.target.closest('.markdown-body img.md-img');
      if (!img) return;
      e.preventDefault();

      var box = document.createElement('div');
      box.className = 'img-lightbox';
      var big = document.createElement('img');
      big.src = img.currentSrc || img.src;
      big.alt = img.alt || '';
      box.appendChild(big);
      document.body.appendChild(box);
      document.body.style.overflow = 'hidden';

      requestAnimationFrame(function () { box.classList.add('is-open'); });

      function close() {
        box.classList.remove('is-open');
        document.body.style.overflow = '';
        setTimeout(function () {
          if (box.parentNode) box.parentNode.removeChild(box);
        }, 200);
        document.removeEventListener('keydown', onKey);
      }
      function onKey(ev) { if (ev.key === 'Escape') close(); }

      box.addEventListener('click', close);
      document.addEventListener('keydown', onKey);
    });
  }

  /* ------------------------------------------------------------------ */
  /* 左侧文章树（按文件夹组织）                                          */
  /* ------------------------------------------------------------------ */

  function buildDocTree(articles) {
    var root = { name: '', path: '', dirs: [], items: [], index: {} };
    (articles || []).forEach(function (a) {
      var parts = String(a.dir || '').split('/').filter(Boolean);
      var node = root;
      parts.forEach(function (p) {
        if (!node.index[p]) {
          var child = {
            name: p,
            path: node.path ? node.path + '/' + p : p,
            dirs: [],
            items: [],
            index: {}
          };
          node.index[p] = child;
          node.dirs.push(child);
        }
        node = node.index[p];
      });
      node.items.push(a);
    });
    return root;
  }

  function countDocs(node) {
    var n = node.items.length;
    node.dirs.forEach(function (child) { n += countDocs(child); });
    return n;
  }

  function docTreeHtml(node, currentSlug) {
    var html = '';

    node.dirs.forEach(function (child) {
      html +=
        '<div class="doc-group" data-dir="' + esc(child.path) + '">' +
          '<button class="doc-group-head" type="button" aria-expanded="true">' +
            '<span class="doc-caret" aria-hidden="true"></span>' +
            '<span class="doc-group-name">' + esc(child.name) + '</span>' +
            '<span class="doc-sidebar-count">' + countDocs(child) + '</span>' +
          '</button>' +
          '<div class="doc-group-body">' + docTreeHtml(child, currentSlug) + '</div>' +
        '</div>';
    });

    node.items.forEach(function (a) {
      var current = currentSlug && a.slug === currentSlug;
      html +=
        '<a class="doc-link' + (current ? ' is-current' : '') + '"' +
          (current ? ' aria-current="page"' : '') +
          ' href="' + esc(postUrl(a.slug)) + '" title="' + esc(a.title) + '">' +
          esc(a.title) +
        '</a>';
    });

    return html;
  }

  function renderSidebar(data, currentSlug, isHomePage) {
    var box = $('#doc-sidebar');
    if (!box) return;

    var articles = data.articles || [];
    var tree = buildDocTree(articles);
    var homeCurrent = isHomePage && !currentSlug;

    box.innerHTML =
      '<div class="doc-sidebar-head"><span>全部文章</span>' +
        '<span class="doc-sidebar-count">' + articles.length + '</span></div>' +
      '<nav class="doc-tree" aria-label="文章列表">' +
        '<a class="doc-link is-home' + (homeCurrent ? ' is-current' : '') + '"' +
          (homeCurrent ? ' aria-current="page"' : '') +
          ' href="index.html">首页 · 最新文章</a>' +
        docTreeHtml(tree, currentSlug) +
      '</nav>';

    Array.prototype.forEach.call(box.querySelectorAll('.doc-group-head'), function (btn) {
      btn.addEventListener('click', function () {
        var group = btn.parentNode;
        var collapsed = group.classList.toggle('is-collapsed');
        btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      });
    });

    // 当前文章滚进可视区，避免长目录里找不到自己在哪
    var cur = box.querySelector('.doc-link.is-current');
    if (cur && box.scrollHeight > box.clientHeight) {
      box.scrollTop = Math.max(0, cur.offsetTop - box.clientHeight / 2);
    }
  }

  function setupSidebar() {
    var toggle = $('#sidebar-toggle');
    var mask = $('#sidebar-mask');
    var side = $('#doc-sidebar');

    function setOpen(open) {
      document.body.classList.toggle('sidebar-open', open);
      if (toggle) toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    if (toggle) {
      toggle.addEventListener('click', function () {
        setOpen(!document.body.classList.contains('sidebar-open'));
      });
    }
    if (mask) mask.addEventListener('click', function () { setOpen(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') setOpen(false);
    });
    if (side) {
      side.addEventListener('click', function (e) {
        if (e.target.closest('a')) setOpen(false);
      });
    }
    window.addEventListener('resize', function () {
      if (window.innerWidth > 980) setOpen(false);
    });
  }

  /* ------------------------------------------------------------------ */
  /* 启动                                                                */
  /* ------------------------------------------------------------------ */

  function boot() {
    initTheme();
    setupHeadingAnchors();
    setupFoldIcons();
    setupCodeCopy();
    setupLightbox();
    setupSidebar();

    var page = document.body.getAttribute('data-page') || 'home';
    var root = $('#app');
    if (!root) return;

    if (page === 'post') setupProgress();

    loadIndex()
      .then(function (data) {
        applySiteMeta(data.site);
        renderSidebar(data, page === 'post' ? qs('p') : '', page === 'home');
        if (page === 'home') renderHome(root);
        else if (page === 'archive') renderArchive(root);
        else if (page === 'post') renderPost(root);
      })
      .catch(function (err) {
        renderFatal(root, '无法读取文章索引', err.message + '（' + INDEX_URL + '）');
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
