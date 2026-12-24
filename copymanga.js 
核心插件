const API = 'https://api.mangacopy.com/api/v3';
const HOME = 'https://www.mangacopy.com';

const HEADERS = {
  'Accept': 'application/json',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
  'Platform': '2',
  'Version': '3.0.6',
  'Webp': '1',
  'Referer': HOME + '/'
};

function getResults(data) {
  if (!data || !data.results) {
    throw Park.error('PARSE', '拷贝漫画返回的数据格式异常');
  }
  return data.results;
}

function getList(data) {
  const results = getResults(data);
  return Array.isArray(results.list) ? results.list : [];
}

function makeWork(comic) {
  if (!comic) return null;

  const id = comic.path_word || comic.uuid;
  if (!id) return null;

  return {
    id: String(id),
    title: comic.name || '未知标题',
    cover: comic.cover || '',
    url: HOME + '/comic/' + id,
    subtitle: comic.author
      ? (Array.isArray(comic.author)
          ? comic.author.map(x => x.name || x).join(', ')
          : String(comic.author))
      : '',
    description: comic.brief || ''
  };
}

function getHasNext(list, pageSize) {
  return list.length >= pageSize;
}

Park.register({
  key: 'copymanga',
  name: '拷贝漫画',
  version: '0.1.0',
  minAppVersion: '0.9.2',
  type: 'comic',
  category: 'doujin',
  description: '拷贝漫画官方 API 阅读源',
  homepage: HOME,
  domains: [
    'mangacopy.com',
    '*.mangacopy.com'
  ],
  imageHeaders: {
    'Referer': HOME + '/'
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
    const limit = 20;
    const offset = (page - 1) * limit;

    let data;

    if (key === 'recommend') {
      data = await this.http.json(API + '/recs', {
        params: {
          format: 'json',
          limit,
          offset,
          pos: 3200102
        },
        headers: HEADERS
      });

      const results = getResults(data);
      const list = (results.list || [])
        .map(item => makeWork(item.comic))
        .filter(Boolean);

      return {
        items: list,
        hasNext: getHasNext(list, limit)
      };
    }

    data = await this.http.json(API + '/comics', {
      params: {
        format: 'json',
        _update: 'true',
        free_type: 1,
        limit,
        offset,
        ordering: key === 'latest' ? '-datetime_updated' : 'popular'
      },
      headers: HEADERS
    });

    const list = getList(data)
      .map(makeWork)
      .filter(Boolean);

    return {
      items: list,
      hasNext: getHasNext(list, limit)
    };
  },

  async search({ keyword, page = 1 }) {
    const limit = 20;

    const data = await this.http.json(API + '/search/comic', {
      params: {
        limit,
        offset: (page - 1) * limit,
        platform: 2,
        q: keyword,
        q_type: ''
      },
      headers: HEADERS
    });

    const list = getList(data)
      .map(makeWork)
      .filter(Boolean);

    return {
      items: list,
      hasNext: getHasNext(list, limit)
    };
  },

  async detail(id) {
    const comicId = String(id).replace(/[^a-zA-Z0-9_-]/g, '');

    if (!comicId) {
      throw Park.error('NOT_FOUND', '漫画编号无效');
    }

    const [detailData, chapterData] = await Promise.all([
      this.http.json(API + '/comic2/' + comicId, {
        params: {
          format: 'json'
        },
        headers: HEADERS
      }),

      this.http.json(
        API + '/comic/' + comicId + '/group/default/chapters',
        {
          params: {
            format: 'json',
            _update: 'true',
            limit: 500,
            offset: 0
          },
          headers: HEADERS
        }
      )
    ]);

    const comic = getResults(detailData).comic;

    if (!comic) {
      throw Park.error('NOT_FOUND', '没有找到这部漫画');
    }

    const chapterList = getList(chapterData);

    return {
      id: comicId,
      title: comic.name || '未知标题',
      cover: comic.cover || '',
      url: HOME + '/comic/' + comicId,
      description: comic.brief || '',
      authors: comic.author
        ? (Array.isArray(comic.author)
            ? comic.author.map(x => ({
                name: x.name || String(x)
              }))
            : [{ name: String(comic.author) }])
        : [],
      chapters: chapterList.map(chapter => ({
        id: String(chapter.uuid),
        title: chapter.name || '未命名章节'
      })).filter(chapter => chapter.id)
    };
  },

  async chapter(id, chapterId) {
    const comicId = String(id).replace(/[^a-zA-Z0-9_-]/g, '');
    const uuid = String(chapterId).replace(/[^a-zA-Z0-9_-]/g, '');

    if (!comicId || !uuid) {
      throw Park.error('NOT_FOUND', '章节编号无效');
    }

    const data = await this.http.json(
      API + '/comic/' + comicId + '/chapter/' + uuid,
      {
        params: {
          format: 'json'
        },
        headers: HEADERS
      }
    );

    const chapter = getResults(data).chapter;

    if (!chapter || !Array.isArray(chapter.contents)) {
      throw Park.error('PARSE', '无法读取漫画章节');
    }

    const pages = chapter.contents
      .map(item => {
        if (!item || !item.url) return null;

        return {
          url: item.url,
          width: Number(item.width) || undefined,
          height: Number(item.height) || undefined
        };
      })
      .filter(Boolean);

    if (!pages.length) {
      throw Park.error('EMPTY_RESULT', '本章节没有可读取的图片');
    }

    return { pages };
  }
});