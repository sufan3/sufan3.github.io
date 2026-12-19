#!/usr/bin/env node
/**
 * 扫描 resources/blogs/articles 下的全部 .md 文件（支持任意层级嵌套），
 * 生成文章索引 resources/blogs/articles.json 供前端读取。
 *
 * 用法： node tools/build-index.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* ------------------------------------------------------------------ */
/* 配置                                                                */
/* ------------------------------------------------------------------ */

function loadConfig() {
  const fallback = {
    title: '我的博客',
    subtitle: '',
    description: '',
    author: '',
    avatar: '',
    url: '',
    since: '',
    links: [],
    articlesDir: 'resources/blogs/articles',
    indexFile: 'resources/blogs/articles.json',
    searchFile: 'resources/blogs/search.json',
    pageSize: 10
  };
  const file = path.join(ROOT, 'site.config.json');
  if (!fs.existsSync(file)) return fallback;
  try {
    return { ...fallback, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (err) {
    console.warn(`[build] site.config.json 解析失败，使用默认配置：${err.message}`);
    return fallback;
  }
}

const config = loadConfig();
const ARTICLES_DIR = path.resolve(ROOT, config.articlesDir);
const INDEX_FILE = path.resolve(ROOT, config.indexFile);
const SEARCH_FILE = path.resolve(ROOT, config.searchFile || 'resources/blogs/search.json');

/* ------------------------------------------------------------------ */
/* 小工具                                                              */
/* ------------------------------------------------------------------ */

const isHidden = (name) => name.startsWith('.') || name.startsWith('_') || name.startsWith('~');

function toPosix(p) {
  return p.split(path.sep).join('/');
}

function stripQuotes(s) {
  if (s.length >= 2) {
    const q = s[0];
    if ((q === '"' || q === "'") && s[s.length - 1] === q) return s.slice(1, -1);
  }
  return s;
}

/** 极简 YAML front-matter 解析：支持 key: value、key: [a, b]、引号、多行 | 与 > */
function parseFrontMatter(src) {
  const normalized = src.replace(/^\uFEFF/, '');
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(normalized);
  if (!m) return { data: {}, body: normalized };

  const data = {};
  const lines = m[1].split(/\r?\n/);
  let pendingKey = null;
  let pendingMode = null;

  const commit = (raw) => {
    if (!pendingKey) return;
    let text = raw
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s{2,}/, ''))
      .join(pendingMode === '>' ? ' ' : '\n')
      .trim();
    data[pendingKey] = text;
    pendingKey = null;
    pendingMode = null;
  };

  for (const line of lines) {
    if (!line.trim() || /^\s*#/.test(line)) continue;

    if (pendingKey) {
      data[pendingKey] = (data[pendingKey] || '');
      data[pendingKey] = data[pendingKey];
    }

    const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (kv) {
      if (pendingKey) commit('');
      const key = kv[1];
      let val = kv[2].trim();

      if (val === '|' || val === '>') {
        pendingKey = key;
        pendingMode = val;
        data[key] = '';
        continue;
      }
      if (val === '' ) {
        data[key] = '';
        continue;
      }
      if (/^\[.*\]$/.test(val)) {
        data[key] = val
          .slice(1, -1)
          .split(',')
          .map((s) => stripQuotes(s.trim()))
          .filter(Boolean);
        continue;
      }
      data[key] = stripQuotes(val);
      continue;
    }

    // 续行（多行块）
    if (pendingKey) {
      data[pendingKey] = (data[pendingKey] ? data[pendingKey] + '\n' : '') + line.trim();
    }
  }
  if (pendingKey) commit(data[pendingKey] || '');

  return { data, body: normalized.slice(m[0].length) };
}

/** 从正文里抽第一个 H1 作为标题兜底 */
function guessTitle(body) {
  const lines = body.split(/\r?\n/);
  let inFence = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (inFence) continue;
    const m = /^#[ \t]+(.+?)\s*#*\s*$/.exec(line);
    if (m) return m[1].replace(/[*_`~$]/g, '').trim();
  }
  return '';
}

/** 粗略去 Markdown 标记，用于摘要与字数统计 */
function toPlainText(body) {
  return body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/:::{3,}[^\n]*/g, ' ')
    .replace(/:{3,}[a-zA-Z]*(\[[^\]\n]*\])?(\{[^}\n]*\})?/g, ' ')
    .replace(/::cute-table\S*/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s{0,3}([-*+]|\d+\.)\s+/gm, '')
    .replace(/(\*\*|__|~~|\*|_|`)/g, '')
    .replace(/\$\$?([^$]*)\$\$?/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, ' ')
    .trim();
}

function countStats(text) {
  const chinese = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
  const latin = (text.match(/[A-Za-z0-9_]+/g) || []).length;
  const words = chinese + latin;
  return { words, minutes: Math.max(1, Math.round(words / 350)) };
}

function normalizeDate(value, fallbackMs) {
  if (!value) {
    if (!fallbackMs) return null;
    return new Date(fallbackMs).toISOString();
  }
  const s = String(value).trim();
  // 支持 2026-12-19 / 2026-12-19 20:30 / 2026/12/19
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (!m) {
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  const [, y, mo, d, h = '0', mi = '0', se = '0'] = m;
  // 统一按东八区解释，避免不同机器时区导致排序漂移
  const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}T` +
    `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}:${String(se).padStart(2, '0')}+08:00`;
  const date = new Date(iso);
  return isNaN(date.getTime()) ? null : date.toISOString();
}

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  // 用 UTC+8 展示
  const t = new Date(d.getTime() + 8 * 3600 * 1000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (isHidden(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (entry.isFile() && /\.md$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* 主流程                                                              */
/* ------------------------------------------------------------------ */

function build() {
  if (!fs.existsSync(ARTICLES_DIR)) {
    fs.mkdirSync(ARTICLES_DIR, { recursive: true });
    console.log(`[build] 已创建文章目录：${toPosix(path.relative(ROOT, ARTICLES_DIR))}`);
  }

  const files = walk(ARTICLES_DIR).sort();
  const articles = [];
  const searchDocs = [];
  const seenSlugs = new Map();
  let skippedDraft = 0;

  for (const file of files) {
    const stat = fs.statSync(file);
    const raw = fs.readFileSync(file, 'utf8');
    const { data, body } = parseFrontMatter(raw);

    if (String(data.draft).toLowerCase() === 'true') {
      skippedDraft++;
      continue;
    }
    if (!body.trim()) {
      skippedDraft++;
      continue;
    }

    const relFromArticles = toPosix(path.relative(ARTICLES_DIR, file));
    const slug = relFromArticles.replace(/\.md$/i, '');
    const segs = slug.split('/');
    const fileName = segs[segs.length - 1];

    const title = String(data.title || '').trim() || guessTitle(body) || fileName;

    const plain = toPlainText(body);
    const stats = countStats(plain);

    let summary = String(data.summary || data.description || data.excerpt || '').trim();
    if (!summary) summary = plain.slice(0, 140) + (plain.length > 140 ? '…' : '');

    let tags = data.tags || data.tag || data.categories || [];
    if (typeof tags === 'string') {
      tags = tags.split(/[,，\s]+/).filter(Boolean);
    }
    tags = tags.map((t) => String(t).trim()).filter(Boolean);

    const date = normalizeDate(data.date || data.created || data.time, stat.mtimeMs);
    const updated = normalizeDate(data.updated, null);

    articles.push({
      slug,
      path: toPosix(path.relative(ROOT, file)),
      file: relFromArticles,
      dir: segs.slice(0, -1).join('/'),
      title,
      date,
      dateText: formatDate(date),
      updated: updated || null,
      updatedText: updated ? formatDate(updated) : '',
      year: date ? new Date(date).getUTCFullYear() : null,
      tags,
      summary,
      cover: String(data.cover || data.image || '').trim(),
      author: String(data.author || '').trim(),
      words: stats.words,
      minutes: stats.minutes,
      pinned: String(data.pinned).toLowerCase() === 'true'
    });

    if (seenSlugs.has(slug)) {
      console.warn(`[build] 警告：slug 重复 "${slug}"（${seenSlugs.get(slug)} 与 ${relFromArticles}）`);
    }
    seenSlugs.set(slug, relFromArticles);

    // 全文搜索用的纯文本（前端按需懒加载）
    searchDocs.push({ slug, title, text: plain });
  }

  articles.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    const ta = a.date ? Date.parse(a.date) : 0;
    const tb = b.date ? Date.parse(b.date) : 0;
    if (ta !== tb) return tb - ta;
    return a.title.localeCompare(b.title, 'zh-Hans-CN');
  });

  const tagMap = new Map();
  for (const a of articles) {
    for (const t of a.tags) tagMap.set(t, (tagMap.get(t) || 0) + 1);
  }
  const tags = [...tagMap.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hans-CN'));

  const index = {
    generatedAt: new Date().toISOString(),
    site: {
      title: config.title,
      subtitle: config.subtitle,
      description: config.description,
      author: config.author,
      avatar: config.avatar,
      url: config.url,
      since: config.since,
      links: config.links,
      pageSize: config.pageSize
    },
    stats: {
      total: articles.length,
      tags: tags.length,
      words: articles.reduce((s, a) => s + a.words, 0)
    },
    tags,
    articles
  };

  fs.mkdirSync(path.dirname(INDEX_FILE), { recursive: true });
  fs.writeFileSync(INDEX_FILE, JSON.stringify(index, null, 2), 'utf8');

  fs.mkdirSync(path.dirname(SEARCH_FILE), { recursive: true });
  fs.writeFileSync(
    SEARCH_FILE,
    JSON.stringify({ generatedAt: index.generatedAt, docs: searchDocs }),
    'utf8'
  );

  console.log(
    `[build] 扫描 ${files.length} 个 .md，生成 ${articles.length} 篇文章索引` +
    (skippedDraft ? `（跳过 ${skippedDraft} 个草稿/空文件）` : '') +
    `\n[build] 输出：${toPosix(path.relative(ROOT, INDEX_FILE))}` +
    `\n[build] 全文搜索：${toPosix(path.relative(ROOT, SEARCH_FILE))}`
  );
  for (const a of articles) {
    console.log(`  · ${a.dateText || '----------'}  ${a.slug}`);
  }
}

build();
