const HOME = 'https://www.mangacopy.com';
const BOOTSTRAP_API =
  'https://api.copy-manga.com/api/v3/system/network2?platform=3';

const FALLBACK_API = 'https://api.mangacopy.com/api/v3';

const PLATFORM = 3;
const PAGE_SIZE = 20;
const CHAPTER_PAGE_SIZE = 100;

let API_BASE = FALLBACK_API;
let API_READY = false;
let API_LOADING = null;

const HEADERS = {
  Accept: 'application/json',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  'User-Agent':
    'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36',
  platform: String(PLATFORM),
  Version: '3.1.2',
  Webp: '1',
  Referer: HOME + '/'
};

function requestOptions(params) {
  return {
    params: Object.assign({
      platform: PLATFORM,
      _update: 'true'
    }, params || {}),
    headers: HEADERS
  };
}

function log(stage, message) {
  console.log(
    '[CopyManga][' + stage + '] ' + String(message)
  );
}

function getErrorText(error) {
  if (error === null || error === undefined) {
    return '未知错误';
  }

  if (typeof error === 'string') {
    return error.slice(0, 500);
  }

  const parts = [];

  for (const key of [
    'message',
    'status',
    'statusCode',
    'code',
    'response'
  ]) {
    if (error[key] !== undefined) {
      let value = error[key];

      if (typeof value === 'object') {
        try {
          value = JSON.stringify(value);
        } catch (_) {
          value = '[对象]';
        }
      }

      parts.push(
        key + '=' + String(value).slice(0, 300)
      );
    }
  }

  if (parts.length) {
    return parts.join('；');
  }

  try {
    return JSON.stringify(error).slice(0, 500);
  } catch (_) {
    return String(error).slice(0, 500);
  }
}

function extractApiHost(data) {
  const api = data &&
    data.results &&
    data.results.api;

  if (!Array.isArray(api)) {
    return '';
  }

  for (const item of api) {
    let candidates = [];

    if (typeof item === 'string') {
      candidates = [item];
    } else if (Array.isArray(item)) {
      candidates = item;
    }

    for (const candidate of candidates) {
      if (typeof candidate !== 'string') {
        continue;
      }

      let host = candidate.trim();

      host = host
        .replace(/^https?:\/\//i, '')
        .replace(/\/.*$/, '')
        .replace(/:\d+$/, '');

      if (
        /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(host)
      ) {
        return host;
      }
    }
  }

  return '';
}

async function resolveApi(source, forceRefresh = false) {
  if (API_READY && !forceRefresh) {
    return API_BASE;
  }

  if (API_LOADING && !forceRefresh) {
    return await API_LOADING;
  }

  API_LOADING = (async () => {
    try {
      log('动态API', '正在获取官方网络配置');

      const data = await source.http.json(
        BOOTSTRAP_API,
        {
          headers: HEADERS
        }
      );

      const host = extractApiHost(data);

      if (host) {
        API_BASE = 'https://' + host + '/api/v3';
        API_READY = true;

        log('动态API', '获取成功：' + API_BASE);

        return API_BASE;
      }

      log(
        '动态API',
        '配置中没有找到有效域名，使用备用地址'
      );
    } catch (error) {
      log(
        '动态API',
        '获取失败：' + getErrorText(error)
      );
    }

    API_BASE = FALLBACK_API;
    API_READY = true;

    log('动态API', '当前使用备用地址：' + API_BASE);

    return API_BASE;
  })();

  try {
    return await API_LOADING;
  } finally {
    API_LOADING = null;
  }
}

async function diagnosticJson(
  source,
  stage,
  url,
  options
) {
  log(stage, '请求：' + url);

  try {
    const data = await source.http.json(url, options);

    log(
      stage,
      '返回 code=' +
      String(data && data.code) +
      ' message=' +
      String(data && data.message || '')
    );

    return data;
  } catch (error) {
    const detail = getErrorText(error);

    log(stage, '请求失败：' + detail);

    throw Park.error(
      'HTTP',
      '拷贝漫画' + stage + '失败：' + detail
    );
  }
}

function getResults(data) {
  if (!data || typeof data !== 'object') {
    throw Park.error(
      'PARSE',
      '拷贝漫画返回的数据格式异常'
    );
  }

  if (
    data.code !== undefined &&
    Number(data.code) !== 200
  ) {
    throw Park.error(
      'HTTP',
      '拷贝漫画接口错误：' +
      String(data.message || data.code)
    );
  }

  if (
    !data.results ||
    typeof data.results !== 'object'
  ) {
    throw Park.error(
      'PARSE',
      '拷贝漫画没有返回 results 数据'
    );
  }

  return data.results;
}

function getList(data) {
  const results = getResults(data);

  if (!Array.isArray(results.list)) {
    throw Park.error(
      'PARSE',
      '拷贝漫画没有返回有效列表'
    );
  }

  return results.list;
}

function cleanId(value) {
  return String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9_:-]/g, '');
}
function makeWork(comic) {
  if (!comic || typeof comic !== 'object') {
    return null;
  }

  const id = comic.path_word || comic.uuid;

  if (!id) {
    return null;
  }

  const authors = Array.isArray(comic.author)
    ? comic.author
        .map(x => x && (x.name || x))
        .filter(Boolean)
        .join(', ')
    : (
        comic.author &&
        (comic.author.name || comic.author)
      ) || '';

  return {
    id: String(id),

    title: String(
      comic.name || '未知标题'
    ),

    cover: typeof comic.cover === 'string'
      ? comic.cover
      : (comic.cover && comic.cover.url) || '',

    url: HOME + '/comic/' +
      encodeURIComponent(String(id)),

    subtitle: String(authors),

    description: String(comic.brief || '')
  };
}

function getGroups(comic) {
  const raw = comic && comic.groups;
  const groups = [];
  const seen = new Set();

  function addGroup(item, fallbackId) {
    if (!item || typeof item !== 'object') {
      return;
    }

    const id =
      item.path_word ||
      item.uuid ||
      item.id ||
      fallbackId;

    if (!id) {
      return;
    }

    const key = String(id);

    if (seen.has(key)) {
      return;
    }

    seen.add(key);

    groups.push({
      id: key,
      name: String(item.name || '默认'),
      count: Number(item.count) || 0
    });
  }

  if (Array.isArray(raw)) {
    for (const item of raw) {
      addGroup(item, '');
    }
  } else if (raw && typeof raw === 'object') {
    for (const key of Object.keys(raw)) {
      addGroup(raw[key], key);
    }
  }

  return groups;
}

async function getAllChapters(
  source,
  apiBase,
  comicId,
  groups
) {
  const all = [];
  const seen = new Set();

  if (!Array.isArray(groups) || !groups.length) {
    throw Park.error(
      'PARSE',
      '漫画详情没有返回有效章节分组，无法获取章节列表'
    );
  }

  for (const group of groups) {
    let offset = 0;
    let pageCount = 0;

    while (pageCount < 50) {
      const url =
        apiBase +
        '/comic/' +
        encodeURIComponent(comicId) +
        '/group/' +
        encodeURIComponent(group.id) +
        '/chapters';

      const data = await diagnosticJson(
        source,
        '章节列表',
        url,
        requestOptions({
          limit: CHAPTER_PAGE_SIZE,
          offset
        })
      );

      const list = getList(data);

      log(
        '章节列表',
        '分组 ' + group.name +
        '，本次返回 ' + list.length + ' 条'
      );

      for (const chapter of list) {
        if (!chapter || !chapter.uuid) {
          continue;
        }

        const id = String(chapter.uuid);

        if (seen.has(id)) {
          continue;
        }

        seen.add(id);

        all.push({
          id,
          title: String(
            chapter.name || '未命名章节'
          )
        });
      }

      if (list.length < CHAPTER_PAGE_SIZE) {
        break;
      }

      offset += list.length;
      pageCount++;
    }
  }

  return all;
}

function getAuthors(comic) {
  if (Array.isArray(comic.author)) {
    return comic.author
      .map(item => ({
        name: String(
          item && (item.name || item) || ''
        )
      }))
      .filter(item => item.name);
  }

  if (comic.author) {
    return [{
      name: String(
        comic.author.name || comic.author
      )
    }];
  }

  return [];
}

function getCover(comic) {
  if (typeof comic.cover === 'string') {
    return comic.cover;
  }

  if (comic.cover && comic.cover.url) {
    return comic.cover.url;
  }

  return '';
}

Park.register({
  key: 'copymanga',
  name: '拷贝漫画',
  version: '0.1.5',
  minAppVersion: '0.9.2',
  type: 'comic',
  category: 'doujin',

  description:
    '拷贝漫画动态API版，支持搜索、详情和章节阅读',

  homepage: HOME,

  domains: [
    'mangacopy.com',
    '*.mangacopy.com',
    'copy-manga.com',
    '*.copy-manga.com',
    'copy2000.online',
    '*.copy2000.online'
  ],

  imageHeaders: {
    Referer: HOME + '/'
  },

  network: {
    mode: 'auto',
    vpnHint: true
  },

  defaultFeed: 'popular',

  feeds: [
    {
      key: 'recommend',
      label: '推荐'
    },
    {
      key: 'popular',
      label: '热门'
    },
    {
      key: 'latest',
      label: '最新'
    }
  ],

  searchHint: '输入漫画名称搜索',
  async feed(key, { page = 1 }) {
    const apiBase = await resolveApi(this);

    const currentPage = Math.max(
      1,
      Number(page) || 1
    );

    const offset =
      (currentPage - 1) * PAGE_SIZE;

    let data;

    if (key === 'recommend') {
      data = await diagnosticJson(
        this,
        '推荐列表',
        apiBase + '/recs',
        requestOptions({
          limit: PAGE_SIZE,
          offset,
          pos: 3200102
        })
      );

      const results = getResults(data);

      const rows = Array.isArray(results.list)
        ? results.list
        : [];

      const items = rows
        .map(row => makeWork(
          row && (row.comic || row)
        ))
        .filter(Boolean);

      return {
        items,
        page: currentPage,
        hasNext: items.length >= PAGE_SIZE
      };
    }

    data = await diagnosticJson(
      this,
      '漫画列表',
      apiBase + '/comics',
      requestOptions({
        free_type: 1,
        limit: PAGE_SIZE,
        offset,

        ordering: key === 'latest'
          ? '-datetime_updated'
          : '-popular'
      })
    );

    const items = getList(data)
      .map(makeWork)
      .filter(Boolean);

    return {
      items,
      page: currentPage,
      hasNext: items.length >= PAGE_SIZE
    };
  },

  async search({ keyword, page = 1 }) {
    const apiBase = await resolveApi(this);

    const currentPage = Math.max(
      1,
      Number(page) || 1
    );

    const offset =
      (currentPage - 1) * PAGE_SIZE;

    const data = await diagnosticJson(
      this,
      '搜索',
      apiBase + '/search/comic',
      requestOptions({
        limit: PAGE_SIZE,
        offset,
        q: String(keyword || '').trim(),
        q_type: ''
      })
    );

    const items = getList(data)
      .map(makeWork)
      .filter(Boolean);

    return {
      items,
      page: currentPage,
      hasNext: items.length >= PAGE_SIZE
    };
  },

  async detail(id) {
    const apiBase = await resolveApi(this);
    const comicId = cleanId(id);

    if (!comicId) {
      throw Park.error(
        'NOT_FOUND',
        '漫画编号无效'
      );
    }

    log('详情', '漫画ID：' + comicId);
    log('详情', '使用API：' + apiBase);

    const detailUrl =
      apiBase +
      '/comic2/' +
      encodeURIComponent(comicId);

    const detailData = await diagnosticJson(
      this,
      '漫画详情',
      detailUrl,
      requestOptions({})
    );

    const results = getResults(detailData);
    const comic = results.comic;

    if (!comic || typeof comic !== 'object') {
      throw Park.error(
        'NOT_FOUND',
        '没有找到这部漫画'
      );
    }

    const groups = getGroups(comic);

    log(
      '详情',
      '漫画信息读取成功，分组数量：' +
      groups.length
    );

    if (!groups.length) {
      log(
        '详情',
        '原始 groups 数据：' +
        JSON.stringify(comic.groups || null)
      );
    }

    const chapters = await getAllChapters(
      this,
      apiBase,
      comicId,
      groups
    );

    log(
      '详情',
      '章节读取完成，总数：' +
      chapters.length
    );

    return {
      id: comicId,

      title: String(
        comic.name || '未知标题'
      ),

      cover: getCover(comic),

      url: HOME + '/comic/' +
        encodeURIComponent(comicId),

      description: String(
        comic.brief || ''
      ),

      authors: getAuthors(comic),

      chapters
    };
  },

  async chapter(id, chapterId) {
    const apiBase = await resolveApi(this);

    const comicId = cleanId(id);
    const uuid = cleanId(chapterId);

    if (!comicId || !uuid) {
      throw Park.error(
        'NOT_FOUND',
        '章节编号无效'
      );
    }

    const url =
      apiBase +
      '/comic/' +
      encodeURIComponent(comicId) +
      '/chapter2/' +
      encodeURIComponent(uuid);

    const data = await diagnosticJson(
      this,
      '章节图片',
      url,
      requestOptions({})
    );

    const results = getResults(data);
    const chapter = results.chapter;

    if (
      !chapter ||
      !Array.isArray(chapter.contents)
    ) {
      throw Park.error(
        'PARSE',
        '拷贝漫画没有返回有效章节图片数据'
      );
    }

    const contents = chapter.contents;

    const words = Array.isArray(chapter.words)
      ? chapter.words
      : [];

    log(
      '章节图片',
      '图片数量：' + contents.length +
      '，排序数据数量：' + words.length
    );

    if (!contents.length) {
      throw Park.error(
        'EMPTY_RESULT',
        '本章节没有图片'
      );
    }

    const rawPages = [];

    for (let i = 0; i < contents.length; i++) {
      const item = contents[i];

      if (
        !item ||
        typeof item.url !== 'string' ||
        !/^https?:\/\//i.test(item.url)
      ) {
        continue;
      }

      rawPages.push({
        originalIndex: i,
        wordIndex: Number(words[i]),
        url: item.url,

        width: Number(item.width) > 0
          ? Number(item.width)
          : undefined,

        height: Number(item.height) > 0
          ? Number(item.height)
          : undefined
      });
    }
   if (!rawPages.length) {
      throw Park.error(
        'EMPTY_RESULT',
        '没有找到有效的章节图片'
      );
    }

    let useWords =
      words.length === contents.length;

    const wordSeen = new Set();

    if (useWords) {
      for (let i = 0; i < contents.length; i++) {
        const n = Number(words[i]);

        if (
          !Number.isInteger(n) ||
          n < 0 ||
          n >= contents.length ||
          wordSeen.has(n)
        ) {
          useWords = false;
          break;
        }

        wordSeen.add(n);
      }
    }

    if (useWords) {
      rawPages.sort(
        (a, b) => a.wordIndex - b.wordIndex
      );
    } else {
      rawPages.sort(
        (a, b) => a.originalIndex - b.originalIndex
      );
    }

    const pages = rawPages.map(item => ({
      url: item.url,
      width: item.width,
      height: item.height
    }));

    log(
      '章节图片',
      '最终有效图片数量：' + pages.length
    );

    return { pages };
  }
});