const HOME = 'https://h-comic.com';
const IMAGE_API = 'https://h-comic.link/api';
const PAGE_SIZE = 24;

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  'Referer': HOME + '/'
};

function fail(message) {
  throw Park.error('PARSE', message);
}

function extractObject(html) {
  const marker = /data:\s*\[\s*null\s*,\s*/g;
  marker.exec(String(html || ''));
  if (!marker.lastIndex) return null;

  const text = String(html);
  let start = marker.lastIndex;
  while (start < text.length && /\s/.test(text[start])) start++;
  if (text[start] !== '{') return null;

  let depth = 0;
  let quote = '';
  let escaped = false;
  let end = -1;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '{') depth++;
    if (ch === '}') {
      depth--;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }

  if (end < 0) return null;

  let raw = text.slice(start, end);
  raw = raw.replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":');
  raw = raw.replace(/,\s*([}\]])/g, '$1');
  raw = raw.replace(/\bundefined\b/g, 'null');

  try {
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

async function getPage(url) {
  const response = await this.http.text(url, { headers: HEADERS });
  return String(response || '');
}

function comicTitle(comic) {
  const title = comic && comic.title || {};
  return String(title.display || title.pretty || title.japanese || title.english || '未命名漫画');
}

function makeWork(comic) {
  if (!comic || !comic.id) return null;
  const title = comicTitle(comic);
  const tags = Array.isArray(comic.tags)
    ? comic.tags.map(tag => tag && (tag.name_zh || tag.name)).filter(Boolean)
    : [];

  return {
    id: String(comic.id) + '|' + title,
    title,
    cover: String(comic.thumbnail || ''),
    url: HOME + '/comics/view?id=' + encodeURIComponent(String(comic.id)),
    subtitle: String(comic.title && comic.title.english || ''),
    description: tags.join(' · ')
  };
}

function getData(html) {
  const root = extractObject(html);
  return root && root.data && typeof root.data === 'object' ? root.data : null;
}

function parseComicId(id) {
  const value = String(id || '');
  const split = value.indexOf('|');
  return split < 0
    ? { id: value, slug: 'view' }
    : { id: value.slice(0, split), slug: value.slice(split + 1) || 'view' };
}

function safeImageUrl(value) {
  const url = String(value || '');
  return /^https:\/\/[a-z0-9.-]+(?:\/|$)/i.test(url) ? url : '';
}

Park.register({
  key: 'hcomic',
  name: 'H-Comic',
  version: '0.1.0',
  minAppVersion: '0.9.2',
  type: 'comic',
  category: 'doujin',
  description: 'H-Comic 漫画源，支持首页、随机、搜索、详情和章节阅读',
  homepage: HOME,
  domains: ['h-comic.com', '*.h-comic.com', 'h-comic.link', '*.h-comic.link'],
  imageHeaders: { Referer: HOME + '/' },
  network: { mode: 'auto', vpnHint: true },
  defaultFeed: 'latest',
  feeds: [
    { key: 'latest', label: '最新' },
    { key: 'random', label: '随机' }
  ],
  searchHint: '输入漫画名称搜索',

  async feed(key, { page = 1 } = {}) {
    const currentPage = Math.max(1, Number(page) || 1);
    const path = key === 'random' ? '/random' : '/';
    const url = HOME + path + '?page=' + currentPage + '&q=&tag=';
    const html = await getPage.call(this, url);
    const data = getData(html);

    if (!data || !Array.isArray(data.comics)) {
      fail('H-Comic 首页数据解析失败，可能是站点页面结构已变化或网络无法访问');
    }

    const items = data.comics.map(makeWork).filter(Boolean);
    return { items, page: currentPage, hasNext: items.length >= PAGE_SIZE };
  },

  async search({ keyword, page = 1 } = {}) {
    const currentPage = Math.max(1, Number(page) || 1);
    const query = encodeURIComponent(String(keyword || '').trim());
    const url = HOME + '/?q=' + query + '&tag=&page=' + currentPage;
    const html = await getPage.call(this, url);
    const data = getData(html);

    if (!data || !Array.isArray(data.comics)) {
      fail('H-Comic 搜索结果解析失败');
    }

    const items = data.comics.map(makeWork).filter(Boolean);
    return { items, page: currentPage, hasNext: items.length >= PAGE_SIZE };
  },

  async detail(id) {
    const parsed = parseComicId(id);
    if (!/^\d+$/.test(parsed.id)) {
      throw Park.error('NOT_FOUND', 'H-Comic 漫画编号无效');
    }

    const url = HOME + '/comics/' + encodeURIComponent(parsed.slug) +
      '/1?id=' + encodeURIComponent(parsed.id);
    const html = await getPage.call(this, url);
    const data = getData(html);
    const comic = data && data.comic;

    if (!comic) {
      throw Park.error('NOT_FOUND','H-Comic 没有返回漫画详情');
    }

    const title = comicTitle(comic);
    const tags = Array.isArray(comic.tags)
      ? comic.tags.map(tag => tag && (tag.name_zh || tag.name)).filter(Boolean)
      : [];
    const authors = Array.isArray(comic.artists)
      ? comic.artists.map(item => item && (item.name || item.artist)).filter(Boolean)
      : [];
    const date = comic.upload_date
      ? new Date(Number(comic.upload_date) * 1000).toISOString().slice(0, 10)
      : '';
    const imageSource = String(comic.comic_source || '');
    const mediaId = String(comic.media_id || '');
    const pageCount = Math.max(0, Number(comic.num_pages) || 0);

    if (!imageSource || !mediaId || !pageCount) {
      throw Park.error('PARSE', 'H-Comic 详情缺少章节图片信息');
    }

    const chapterId = [imageSource, mediaId, pageCount].join('|');
    return {
      id: parsed.id + '|' + parsed.slug,
      title,
      cover: safeImageUrl(comic.thumbnail),
      url,
      description: String(comic.title && comic.title.japanese || ''),
      authors: authors.map(name => ({ name: String(name) })),
      tags,
      chapters: [{ id: chapterId, title: '全一话（' + pageCount + '页）' }],
      updateTime: date
    };
  },

  async chapter(id, chapterId) {
    const parsed = parseComicId(id);
    const parts = String(chapterId || '').split('|');
    const imageSource = parts[0] || '';
    const mediaId = parts[1] || '';
    const pageCount = Number(parts[2]) || 0;

    if (!/^\d+$/.test(parsed.id) ||
        !/^[a-zA-Z0-9_-]+$/.test(imageSource) ||
        !/^[a-zA-Z0-9_-]+$/.test(mediaId) ||
        pageCount < 1 || pageCount > 500) {
      throw Park.error('NOT_FOUND', 'H-Comic 章节编号无效');
    }

    const pages = [];
    for (let page = 1; page <= pageCount; page++) {
      pages.push({
        url: IMAGE_API + '/' + encodeURIComponent(imageSource) + '/' +
          encodeURIComponent(mediaId) + '/pages/' + page
      });
    }
    return { pages };
  }
});
