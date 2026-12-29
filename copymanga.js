const API = 'https://api.mangacopy.com/api/v3';
const HOME = 'https://www.mangacopy.com';
const PLATFORM = 3;
const PAGE_SIZE = 20;
const CHAPTER_PAGE_SIZE = 100;

const HEADERS = {
  Accept: 'application/json',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36',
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

  if (!parts.length) {
    try {
      return JSON.stringify(error).slice(0, 500);
    } catch (_) {
      return String(error).slice(0, 500);
    }
  }

  return parts.join('；');
}

async function diagnosticJson(
  source,
  stage,
  url,
  options
) {
  console.log(
    '[CopyManga诊断][' + stage + '] 请求开始：' + url
  );

  try {
    const data = await source.http.json(url, options);

    console.log(
      '[CopyManga诊断][' + stage + '] 请求完成：',
      'code=', data && data.code,
      'message=', data && data.message,
      'results=', !!(data && data.results)
    );

    return data;
  } catch (error) {
    const detail = getErrorText(error);

    console.log(
      '[CopyManga诊断][' + stage + '] 请求失败：' + detail
    );

    throw Park.error(
      'HTTP',
      '拷贝漫画' + stage + '请求失败：' + detail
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
      '拷贝漫画接口返回错误：' +
      String(data.message || data.code)
    );
  }

  if (
    !data.results ||
    typeof data.results !== 'object'
  ) {
    throw Park.error(
      'PARSE',
      '拷贝漫画返回的数据格式异常'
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
    ? comic.author.map(x => x && (x.name || x))
        .filter(Boolean).join(', ')
    : (comic.author &&
        (comic.author.name || comic.author)) || '';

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

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== 'object') {
        continue;
      }

      const key =
        item.path_word ||
        item.uuid ||
        item.id;

      if (!key) {
        continue;
      }

      groups.push({
        id: String(key),
        name: String(item.name || '默认'),
        count: Number(item.count) || 0
      });
    }
  } else if (raw && typeof raw === 'object') {
    for (const key of Object.keys(raw)) {
      const item = raw[key];

      if (!item || typeof item !== 'object') {
        continue;
      }

      groups.push({
        id: String(item.path_word || key),
        name: String(item.name || key),
        count: Number(item.count) || 0
      });
    }
  }

  return groups.length
    ? groups
    : [{
        id: 'default',
        name: '默认',
        count: 0
      }];
}

async function getAllChapters(
  source,
  comicId,
  groups
) {
  const all = [];
  const seen = new Set();

  for (const group of groups) {
    let offset = 0;
    let pageCount = 0;

    while (pageCount < 20) {
      const chapterListUrl =
        API + '/comic/' +
        encodeURIComponent(comicId) +
        '/group/' +
        encodeURIComponent(group.id) +
        '/chapters';

      const data = await diagnosticJson(
        source,
        '章节列表',
        chapterListUrl,
        requestOptions({
          limit: CHAPTER_PAGE_SIZE,
          offset
        })
      );

      const list = getList(data);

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
Park.register({
  key: 'copymanga',
  name: '拷贝漫画',
  version: '0.1.5',
  minAppVersion: '0.9.2',
  type: 'comic',
  category: 'doujin',

  description:
    '拷贝漫画诊断版，记录详情与章节列表接口错误',

  homepage: HOME,

  domains: [
    'mangacopy.com',
    '*.mangacopy.com'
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
    const offset =
      (Math.max(1, Number(page) || 1) - 1) *
      PAGE_SIZE;

    let data;

    if (key === 'recommend') {
      data = await this.http.json(
        API + '/recs',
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
        page,
        hasNext: items.length >= PAGE_SIZE
      };
    }

    data = await this.http.json(
      API + '/comics',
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
      page,
      hasNext: items.length >= PAGE_SIZE
    };
  },

  async search({ keyword, page = 1 }) {
    const offset =
      (Math.max(1, Number(page) || 1) - 1) *
      PAGE_SIZE;

    const data = await this.http.json(
      API + '/search/comic',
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
      page,
      hasNext: items.length >= PAGE_SIZE
    };
  },
  async detail(id) {
    const comicId = cleanId(id);

    if (!comicId) {
      throw Park.error(
        'NOT_FOUND',
        '漫画编号无效'
      );
    }

    console.log(
      '[CopyManga诊断][详情] 漫画ID：' +
      comicId
    );

    const detailUrl =
      API + '/comic2/' +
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

    console.log(
      '[CopyManga诊断][详情] 漫画信息读取成功；分组数量：' +
      groups.length
    );

    const chapters = await getAllChapters(
      this,
      comicId,
      groups
    );

    console.log(
      '[CopyManga诊断][章节列表] 最终章节数量：' +
      chapters.length
    );

    const authors = Array.isArray(comic.author)
      ? comic.author.map(x => ({
          name: String(x && (x.name || x) || '')
        })).filter(x => x.name)
      : (
          comic.author
            ? [{
                name: String(
                  comic.author.name || comic.author
                )
              }]
            : []
        );

    return {
      id: comicId,

      title: String(
        comic.name || '未知标题'
      ),

      cover: typeof comic.cover === 'string'
        ? comic.cover
        : (comic.cover && comic.cover.url) || '',

      url: HOME + '/comic/' +
        encodeURIComponent(comicId),

      description: String(comic.brief || ''),

      authors,
      chapters
    };
  },

  async chapter(id, chapterId) {
    const comicId = cleanId(id);
    const uuid = cleanId(chapterId);

    if (!comicId || !uuid) {
      throw Park.error(
        'NOT_FOUND',
        '章节编号无效'
      );
    }

    const data = await this.http.json(
      API + '/comic/' +
      encodeURIComponent(comicId) +
      '/chapter2/' +
      encodeURIComponent(uuid),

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

    console.log(
      '[CopyManga诊断]',
      'contents:',
      contents.length,
      'words:',
      words.length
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

    return { pages };
  }
});