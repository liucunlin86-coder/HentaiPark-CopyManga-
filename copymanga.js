/* CopyManga source for HentaiPark 1.9.x
 * API/data model reference: fumiama/copymanga and LittleSurvival/copymanga-copy20.
 * HentaiPark adapter: SOURCE_API v2.
 */
(function () {
  'use strict';

  const API_PATH = '/api/v3';
  const API_PLATFORM = 3;
  const PAGE_SIZE = 21;
  const CHAPTER_LIMIT = 100;
  const DEFAULT_API = 'api.copy5000.com';
  const API_HOSTS = [
    'api.mangacopy.com',
    'mapi.copy20.com',
    'mapi.copy2000.site',
    'api.2026copy.com',
    'api.copy3000.com',
    'api.copy4000.com',
    'api.copy5000.com'
  ];
  const API_HEADERS = {
    Accept: 'application/json',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    Origin: 'https://2025copy.com',
    Version: '2026.08.21',
    Region: '0',
    Webp: '0'
  };
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0';

  const fail = (code, message, extra) => { throw Park.error(code, message, extra || {}); };
  const asText = (v) => v == null ? '' : String(v).trim();
  const safeInt = (v, fallback) => {
    const n = Number(v);
    return Number.isSafeInteger(n) && n >= 0 ? n : fallback;
  };
  const pageOf = (v) => Math.max(1, Math.min(100000, safeInt(v, 1)));
  const validId = (v) => {
    const s = asText(v);
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(s)) fail('NOT_FOUND', '漫画编号无效或内容不存在');
    return s;
  };
  const unwrap = (obj) => {
    let v = obj;
    for (let i = 0; i < 4 && v && typeof v === 'object'; i++) {
      if (v.results !== undefined) v = v.results;
      else if (v.data !== undefined) v = v.data;
      else break;
    }
    return v;
  };
  const getList = (obj) => {
    const v = unwrap(obj);
    if (Array.isArray(v)) return v;
    if (v && Array.isArray(v.list)) return v.list;
    if (v && Array.isArray(v.comics)) return v.comics;
    if (v && Array.isArray(v.items)) return v.items;
    return [];
  };
  const totalOf = (obj) => {
    const v = unwrap(obj) || {};
    const total = Number(v.total);
    return Number.isFinite(total) && total >= 0 ? total : null;
  };
  const hasNextOf = (obj, list, page, total) => {
    const v = unwrap(obj) || {};
    if (typeof v.hasNext === 'boolean') return v.hasNext;
    if (typeof v.has_next === 'boolean') return v.has_next;
    return total === null ? list.length >= PAGE_SIZE : (list.length >= PAGE_SIZE && page * PAGE_SIZE < total);
  };
  const apiHost = function () {
    const selected = asText(this.config && this.config.apiDomain);
    const host = selected && selected !== 'default' ? selected : DEFAULT_API;
    if (!API_HOSTS.includes(host)) fail('CONFIG', 'API 域名设置无效，请重新选择线路');
    return host;
  };
  const apiUrl = function (path, params) {
    let url = 'https://' + apiHost.call(this) + API_PATH + path;
    if (params && typeof params === 'object') {
      const pairs = [];
      Object.keys(params).forEach((key) => {
        const value = params[key];
        if (value !== undefined && value !== null && value !== '') pairs.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(value)));
      });
      if (pairs.length) url += (url.indexOf('?') >= 0 ? '&' : '?') + pairs.join('&');
    }
    return url;
  };
  const request = async function (path, params) {
    const url = apiUrl.call(this, path, Object.assign({ platform: API_PLATFORM }, params || {}));
    try {
      const data = await this.http.json(url, { headers: Object.assign({ 'User-Agent': UA }, API_HEADERS), timeout: 20000 });
      if (data && typeof data === 'object' && data.code !== undefined && ![0, 200, '0', '200'].includes(data.code)) {
        const msg = asText(data.message || data.msg);
        if (/封禁|blocked|forbidden|banned|频繁|限制/i.test(msg)) fail('BLOCKED', '拷贝漫画限制了当前网络访问');
        if (/登录|login|token/i.test(msg)) fail('LOGIN_REQUIRED', '拷贝漫画要求登录后才能读取此内容');
        if (Number(data.code) === 404) fail('NOT_FOUND', '漫画或章节不存在');
        fail('HTTP', msg || '拷贝漫画 API 返回错误');
      }
      return data;
    } catch (e) {
      if (e && e.code) throw e;
      const msg = asText(e && (e.message || e));
      if (/404|not found/i.test(msg)) fail('NOT_FOUND', '漫画或章节不存在');
      if (/401|403|封禁|forbidden|blocked|banned/i.test(msg)) fail('BLOCKED', '拷贝漫画限制了当前网络访问');
      if (/timeout|timed out|network|socket|连接|网络/i.test(msg)) fail('NETWORK', '拷贝漫画连接失败，请检查网络或切换 API 线路');
      fail('HTTP', '拷贝漫画请求失败：' + msg.slice(0, 160));
    }
  };
  const imageUrl = (value, resolution) => {
    let url = asText(value);
    if (!url) return '';
    if (url.startsWith('//')) url = 'https:' + url;
    if (!/^https:\/\//i.test(url)) return '';
    if (resolution) url = url.replace(/\d+(?=x\.(?:jpg|jpeg|webp)(?:\?|$))/i, String(resolution));
    return url;
  };
  const imageOf = (item) => imageUrl(item && (item.cover || item.cover_url || item.image || item.url), 1500);
  const comicIdOf = (item) => asText(item && (item.path_word || item.uuid || item.id));
  const toItem = (comic) => {
    const id = comicIdOf(comic);
    const title = asText(comic && comic.name);
    const cover = imageOf(comic);
    if (!id || !title) return null;
    return {
      id,
      title,
      subtitle: asText(comic.alias || comic.author_name),
      cover,
      authors: Array.isArray(comic.author) ? comic.author.map((a) => asText(a && a.name)).filter(Boolean) : [],
      uploaded: asText(comic.datetime_updated || comic.datetime_created),
      likes: safeInt(comic.popular, 0),
      mediaKind: 'comic'
    };
  };
  const chapterGroups = (comic) => {
    const source = comic && comic.groups;
    const entries = Array.isArray(source)
      ? source.map((group, index) => [String(index), group])
      : source && typeof source === 'object'
        ? Object.keys(source).map((key) => [key, source[key]])
        : [];
    return entries.map(([key, group]) => ({
      path: asText(group && (group.path_word || group.path)) || key,
      name: asText(group && group.name) || '',
      count: safeInt(group && group.count, 0)
    })).filter((group) => group.path);
  };
  const fetchAllChapters = async function (comicPath, group) {
    const all = [];
    let offset = 0;
    let expected = null;
    for (let guard = 0; guard < 100; guard++) {
      const raw = await request.call(this, '/comic/' + encodeURIComponent(comicPath) + '/group/' + encodeURIComponent(group.path) + '/chapters', {
        limit: CHAPTER_LIMIT, offset, _update: 'true'
      });
      const data = unwrap(raw) || {};
      const batch = getList(raw);
      const total = Number(data.total);
      if (Number.isFinite(total)) expected = total;
      if (!batch.length) {
        if (expected !== null && all.length < expected) fail('PARSE', '章节分页不完整，已停止加载以避免漏章');
        break;
      }
      all.push.apply(all, batch);
      offset += batch.length;
      if (expected !== null && all.length >= expected) break;
      if (batch.length < CHAPTER_LIMIT) break;
    }
    return all;
  };
  const chapterRef = (comicPath, uuid) => comicPath + '::' + uuid;
  const parseChapterRef = (value) => {
    const s = asText(value);
    const i = s.indexOf('::');
    if (i <= 0) fail('NOT_FOUND', '章节编号无效');
    return { comicPath: s.slice(0, i), uuid: s.slice(i + 2) };
  };

  Park.register({
    key: 'copymanga',
    name: '拷贝漫画',
    version: '1.0.1',
    minAppVersion: '0.9.2',
    apiVersion: 2,
    type: 'comic',
    category: 'doujin',
    color: '#E84A5F',
    description: '拷贝漫画 API 源，支持搜索、漫画详情、章节分页和图片阅读',
    homepage: 'https://www.copy5000.com',
    domains: [
      'copy5000.com', 'copy4000.com', 'copy3000.com', '2026copy.com', 'copy2000.site', 'copy20.com', 'mangacopy.com',
      'mangafun.xyz', 'mangafuna.xyz', 'mangafunb.xyz', 'mangafunc.xyz', 'mangafun.fun', 'mangafuna.fun',
      'mangafunb.fun', 'mangafunc.fun'
    ],
    linkPatterns: [
      '(?:www\\.)?(?:copy5000\\.com|copy4000\\.com|copy3000\\.com|2026copy\\.com|copy2000\\.site|copy20\\.com|mangacopy\\.com)/comic/(?:comic2?/)?([A-Za-z0-9_-]+)'
    ],
    idPattern: '^[A-Za-z0-9_-]{1,100}$',
    imageHeaders: { Referer: 'https://www.copy5000.com/' },
    network: { mode: 'auto', vpnHint: true, headers: API_HEADERS },
    browseLayout: 'grid',
    defaultFeed: 'popular',
    feeds: [
      { key: 'popular', label: '推荐' },
      { key: 'latest', label: '近期更新' },
      { key: 'new', label: '最新上架' }
    ],
    settings: [
      { key: 'apiDomain', label: 'API 线路', type: 'select', default: DEFAULT_API, values: API_HOSTS.map((host) => ({ value: host, label: host })) },
      { key: 'imageResolution', label: '图片清晰度', type: 'select', default: '1500', values: [
        { value: '800', label: '800' }, { value: '1200', label: '1200' }, { value: '1500', label: '1500' }
      ] }
    ],
    searchHint: '输入漫画名称或作者名称搜索；支持直接输入漫画编号或作品链接。',

    async feed(key, req) {
      const page = pageOf(req && req.page);
      let raw;
      if (key === 'popular') {
        raw = await request.call(this, '/recs', { pos: 3200102, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
      } else if (key === 'latest') {
        raw = await request.call(this, '/comics', { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE, ordering: '-datetime_updated', _update: 'true' });
      } else if (key === 'new') {
        raw = await request.call(this, '/update/newest', { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
      } else {
        fail('CONFIG', '未知的拷贝漫画列表');
      }
      const list = getList(raw);
      const items = list.map((row) => toItem(row.comic || row)).filter(Boolean);
      const total = totalOf(raw);
      return { items, page, ...(total === null ? {} : { total }), hasNext: hasNextOf(raw, list, page, total) };
    },

    async search(req) {
      const keyword = asText(req && req.keyword);
      const page = pageOf(req && req.page);
      if (!keyword) return { items: [], page: 1, hasNext: false };
      const raw = await request.call(this, '/search/comic', {
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
        q: keyword,
        q_type: 'name',
        _update: 'true'
      });
      const list = getList(raw);
      const items = list.map((row) => toItem(row.comic || row)).filter(Boolean);
      const total = totalOf(raw);
      return { items, page, ...(total === null ? {} : { total }), hasNext: hasNextOf(raw, list, page, total) };
    },

    async detail(value) {
      const id = validId(value);
      const raw = await request.call(this, '/comic2/' + encodeURIComponent(id));
      const data = unwrap(raw) || {};
      const comic = data.comic || data;
      if (!comic || !asText(comic.path_word) || !asText(comic.name)) fail('PARSE', '拷贝漫画详情数据格式不正确');
      const item = toItem(comic);
      if (!item) fail('PARSE', '拷贝漫画详情缺少作品编号或标题');
      const groups = chapterGroups(comic).length ? chapterGroups(comic) : chapterGroups(data);
      const chapters = [];
      for (const group of groups) {
        const rows = await fetchAllChapters.call(this, comic.path_word, group);
        rows.sort((a, b) => Number(b.index || 0) - Number(a.index || 0));
        for (const ch of rows) {
          const uuid = asText(ch.uuid);
          if (!uuid) continue;
          const prefix = groups.length > 1 && group.name && group.path !== 'default' ? group.name + '：' : '';
          chapters.push({ id: chapterRef(comic.path_word, uuid), title: prefix + (asText(ch.name) || '未命名章节') });
        }
      }
      if (!chapters.length) fail('PARSE', '漫画详情已取得，但没有取得章节列表');
      const authors = Array.isArray(comic.author) ? comic.author.map((a) => asText(a && a.name)).filter(Boolean) : [];
      const themes = Array.isArray(comic.theme) ? comic.theme.map((t) => asText(t && t.name)).filter(Boolean) : [];
      const brief = asText(comic.brief);
      return Object.assign({}, item, {
        url: 'https://www.copy5000.com/comic/' + encodeURIComponent(comic.path_word),
        authors,
        description: [brief, themes.length ? '题材：' + themes.join('、') : '', asText(comic.status && comic.status.display) ? '状态：' + comic.status.display : ''].filter(Boolean).join('\n\n'),
        tags: themes.length ? [{ namespace: 'theme', label: '题材', tags: themes.map((name) => ({ name, keyword: name })) }] : [],
        chapters
      });
    },

    async chapter(value, chapterId) {
      const id = validId(value);
      const ref = parseChapterRef(chapterId);
      if (ref.comicPath !== id) fail('NOT_FOUND', '章节与漫画编号不匹配');
      const path = encodeURIComponent(ref.comicPath) + '/chapter2/' + encodeURIComponent(ref.uuid);
      const raw = await request.call(this, '/comic/' + path);
      const data = unwrap(raw) || {};
      const chapter = data.chapter || data;
      const contents = Array.isArray(chapter.contents) ? chapter.contents : [];
      if (!contents.length) fail('PARSE', '章节内容为空，可能需要登录或原站暂时不可用');
      let ordered = contents.slice();
      if (Array.isArray(chapter.words) && chapter.words.length === contents.length) {
        ordered = contents.map((item, index) => ({ item, order: Number(chapter.words[index]) || index }))
          .sort((a, b) => a.order - b.order).map((entry) => entry.item);
      }
      const selectedResolution = asText(this.config && this.config.imageResolution);
      const resolution = ['800', '1200', '1500'].includes(selectedResolution) ? selectedResolution : '1500';
      const pages = ordered.map((content) => {
        const url = imageUrl(content && content.url, resolution);
        if (!url) return null;
        return { url, headers: { Referer: 'https://www.copy5000.com/' } };
      }).filter(Boolean);
      if (!pages.length) fail('PARSE', '章节图片地址无效');
      return { pages };
    }
  });
})();
