
const HOME = 'https://manwa.me';
const PAGE_SIZE = 24;

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  'Referer': HOME + '/'
};

function fail(message) {
  throw Park.error('PARSE', message);
}

function decodeHtml(value) {
  return String(value || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) =>
      String.fromCharCode(parseInt(n, 16))
    );
}

function cleanText(value) {
  return decodeHtml(String(value || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim());
}

function attr(html, name) {
  const re = new RegExp(
    '\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\\x27([^\\x27]*)\\x27|([^\\s>]+))',
    'i'
  );
  const m = re.exec(String(html || ''));
  return m ? decodeHtml(m[1] || m[2] || m[3] || '') : '';
}

function absolute(url) {
  const value = String(url || '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('//')) return 'https:' + value;
  return HOME + (value.startsWith('/') ? '' : '/') + value;
}

async function getPage(url) {
  const html = await this.http.text(url, {
    headers: HEADERS,
    timeout: 25000
  });
  return String(html || '');
}

function getClassBlock(html, className) {
  const re = new RegExp(
    '<([a-z0-9]+)\\b[^>]*class=["\\x27][^"\\x27]*\\b' +
    className +
    '\\b[^"\\x27]*["\\x27][^>]*>',
    'i'
  );
  const m = re.exec(String(html || ''));
  if (!m) return '';

  const tag = m[1];
  const start = m.index;
  const openEnd = html.indexOf('>', start) + 1;
  const closeRe = new RegExp('</' + tag + '\\s*>', 'ig');
  closeRe.lastIndex = openEnd;

  let depth = 1;
  let match;
  while ((match = closeRe.exec(html))) {
    depth--;
    if (depth === 0) return html.slice(start, closeRe.lastIndex);
  }
  return html.slice(start);
}

function getAllBlocks(html, tag) {
  const re = new RegExp(
    '<' + tag + '\\b[^>]*>[\\s\\S]*?<\\/' + tag + '\\s*>',
    'gi'
  );
  return String(html || '').match(re) || [];
}

function comicIdFromUrl(url) {
  const m = /\/book\/(\d+)/i.exec(String(url || ''));
  return m ? m[1] : '';
}

function parseComicBlock(block) {
  const linkMatch = /<a\b[^>]*href\s*=\s*(?:"([^"]*\/book\/\d+[^"]*)"|'([^']*\/book\/\d+[^']*)')[^>]*>/i.exec(block);
  const url = linkMatch ? (linkMatch[1] || linkMatch[2]) : '';
  const id = comicIdFromUrl(url);
  if (!id) return null;

  const imgMatch = /<img\b[^>]*>/i.exec(block);
  const img = imgMatch ? imgMatch[0] : '';
  const cover = absolute(
    attr(img, 'data-original') ||
    attr(img, 'data-src') ||
    attr(img, 'src')
  );

  const title =
    attr(linkMatch[0], 'title') ||
    attr(img, 'alt') ||
    cleanText(
      (/<p\b[^>]*class=["'][^"']*(?:book-list-info-title|manga-list-2-title)[^"']*["'][^>]*>([\s\S]*?)<\/p>/i.exec(block) || [])[1]
    );

  const subtitle = cleanText(
    (/<p\b[^>]*class=["'][^"']*(?:book-list-info-author|manga-list-2-author)[^"']*["'][^>]*>([\s\S]*?)<\/p>/i.exec(block) || [])[1]
  );

  const description = cleanText(
    (/<p\b[^>]*class=["'][^"']*(?:book-list-info-desc|manga-list-2-desc)[^"']*["'][^>]*>([\s\S]*?)<\/p>/i.exec(block) || [])[1]
  );

  return {
    id,
    title: title || '漫蛙漫画 ' + id,
    cover,
    url: HOME + '/book/' + id,
    subtitle,
    description
  };
}

function parseComics(html) {
  const result = [];
  const seen = {};

  const blocks = getAllBlocks(html, 'li')
    .concat(getAllBlocks(html, 'div'));

  for (const block of blocks) {
    if (!/\/book\/\d+/i.test(block)) continue;
    const comic = parseComicBlock(block);
    if (!comic || seen[comic.id]) continue;
    seen[comic.id] = true;
    result.push(comic);
  }

  if (!result.length) {
    const re = /<a\b[^>]*href\s*=\s*(?:"([^"]*\/book\/\d+[^"]*)"|'([^']*\/book\/\d+[^']*)')[^>]*>[\s\S]*?<\/a>/gi;
    let m;
    while ((m = re.exec(html))) {
      const comic = parseComicBlock(m[0]);
      if (comic && !seen[comic.id]) {
        seen[comic.id] = true;
        result.push(comic);
      }
    }
  }

  return result;
}

function hasNextPage(html) {
  return /下一页/.test(
    cleanText(
      (/<ul\b[^>]*class=["'][^"']*pagination2[^"']*["'][^>]*>([\s\S]*?)<\/ul>/i.exec(html) || [])[1]
    )
  );
}

function getTextByClass(html, className) {
  const block = getClassBlock(html, className);
  return cleanText(block);
}

function parseChapterId(url) {
  const m = /\/chapter\/(\d+)/i.exec(String(url || ''));
  return m ? m[1] : '';
}

function safeImage(url) {
  const value =  absolute(url);
  return /^https:\/\/[a-z0-9.-]+(?:\/|$)/i.test(value) ? value : '';
}

function parseAuthors(html) {
  const blocks = getAllBlocks(html, 'p');
  const result = [];
  for (const block of blocks) {
    if (!/detail-main-info-author/.test(block)) continue;
    const links = block.match(/<a\b[^>]*>[\s\S]*?<\/a>/gi) || [];
    for (const link of links) {
      const name = cleanText(link);
      if (name && !result.includes(name)) result.push(name);
    }
  }
  return result;
}

function parseTags(html) {
  const block = getClassBlock(html, 'detail-main-info-class');
  const links = block.match(/<a\b[^>]*class=["'][^"']*info-tag[^"']*["'][^>]*>[\s\S]*?<\/a>/gi) || [];
  return links.map(cleanText).filter(Boolean);
}

Park.register({
  key: 'manwa',
  name: '漫蛙',
  version: '0.1.1',
  minAppVersion: '0.9.2',
  type: 'comic',
  category: 'doujin',
  description: '漫蛙漫画，支持分类、搜索、详情和章节阅读',
  homepage: HOME,

  domains: [
    'manwa.me',
    '*.manwa.me'
  ],

  imageHeaders: {
    Referer: HOME + '/',
    'User-Agent': HEADERS['User-Agent']
  },

  network: {
    mode: 'auto',
    vpnHint: true
  },

  defaultFeed: 'latest',

  feeds: [
    { key: 'latest', label: '最新更新' },
    { key: 'rank', label: '排行榜' },
    { key: 'all', label: '全部漫画' },
    { key: 'general', label: '一般向' },
    { key: 'bl', label: 'BL向' },
    { key: 'tl', label: 'TL向' },
    { key: 'gl', label: 'GL向' },
    { key: 'forbidden', label: '禁漫' }
  ],

  searchHint: '输入漫画名称或作者名称搜索',

  async feed(key, { page = 1 } = {}) {
    const currentPage = Math.max(1, Number(page) || 1);
    let url = HOME + '/';

    if (key === 'rank') {
      url = HOME + '/rank';
    } else if (key === 'latest') {
      // 修正：第一页请求 /update，不附加 ?page=1
      url = HOME + '/update' +
        (currentPage > 1 ? '?page=' + currentPage : '');
    } else {
      const gender = {
        all: '',
        general: '2',
        bl: '0',
        forbidden: '1',
        tl: '3',
        gl: '4'
      }[key];

      url = HOME + '/booklist?page=' + currentPage;
      if (gender !== undefined && gender !== '') {
        url += '&gender=' + encodeURIComponent(gender);
      }
    }

    const html = await getPage.call(this, url);
    const items = parseComics(html);

    if (!items.length) {
      fail('漫蛙列表没有解析到漫画，请检查网站是否能正常访问，或页面结构是否变化');
    }

    return {
      items,
      page: currentPage,
      hasNext: key === 'rank' ? false : hasNextPage(html)
    };
  },

  async search({ keyword, page = 1 } = {}) {
    const q = String(keyword || '').trim();
    if (!q) {
      return { items: [], page: 1, hasNext: false };
    }

    const currentPage = Math.max(1, Number(page) || 1);
    const url = HOME + '/search?keyword=' +
      encodeURIComponent(q) + '&page=' + currentPage;

    const html = await getPage.call(this, url);
    const items = parseComics(html);

    return {
      items,
      page: currentPage,
      hasNext: hasNextPage(html)
    };
  },

  async detail(id) {
    const comicId = String(id || '').match(/\d+/);
    if (!comicId) {
      throw Park.error('NOT_FOUND', '漫蛙漫画编号无效');
    }

    const url = HOME + '/book/' + comicId[0];
    const html = await getPage.call(this, url);

    const title = getTextByClass(html, 'detail-main-info-title');
    const coverBlock = getClassBlock(html, 'detail-main-cover');
    const coverTag = /<img\b[^>]*>/i.exec(coverBlock);
    const cover = coverTag
      ? safeImage(
          attr(coverTag[0], 'data-original') ||
          attr(coverTag[0], 'data-src') ||
          attr(coverTag[0], 'src')
        )
      : '';

    if (!title) {
      throw Park.error('NOT_FOUND', '漫蛙没有返回漫画详情');
    }

    const authorList = parseAuthors(html);
    const tags = parseTags(html);

    const infoBlocks = getAllBlocks(html, 'p').filter(
      x => /detail-main-info-author/.test(x)
    );

    const infoValues = [];
    for (const block of infoBlocks) {
      const spans = getAllBlocks(block, 'span');
      for (const span of spans) {
        if (/detail-main-info-value/.test(span)) {
          infoValues.push(cleanText(span));
        }
      }
    }

    const subtitle = infoValues[3] || '';
    const status = infoValues[2] || '未知';

    const description = cleanText(
      (/<p\b[^>]*id=["']detail-desc["'][^>]*>([\s\S]*?)<\/p>/i.exec(html) || [])[1] ||
      getClassBlock(html, 'detail-desc')
    );

    const chapterLinks = html.match(
      /<a\b[^>]*href\s*=\s*(?:"[^"]*\/chapter\/\d+[^"]*"|'[^']*\/chapter\/\d+[^']*')[^>]*>[\s\S]*?<\/a>/gi
    ) || [];

    const chapters = [];
    const seen = {};

    for (const link of chapterLinks) {
      const href = attr(link, 'href');
      const chapterId = parseChapterId(href);
      if (!chapterId || seen[chapterId]) continue;

      seen[chapterId] = true;
      chapters.push({
        id: chapterId,
        title: cleanText(link) || '第 ' + (chapters.length + 1) + ' 话'
      });
    }

    if (!chapters.length) {
      throw Park.error('PARSE', '漫蛙漫画详情已读取，但没有找到章节列表');
    }

    const updateText = getTextByClass(html, 'detail-list-title-3')
      .replace('更新', '')
      .trim();

    return {
      id: comicId[0],
      title,
      cover,
      url,
      subtitle: subtitle ? '最新章节：' + subtitle : '',
      description,
      authors: authorList.map(name => ({ name })),
      tags: tags.concat(status ? ['状态：' + status] : []),
      chapters,
      updateTime: updateText
    };
  },

  async chapter(id, chapterId) {
    const cid = String(chapterId || '').match(/\d+/);
    if (!cid) {
      throw Park.error('NOT_FOUND', '漫蛙章节编号无效');
    }

    const url = HOME + '/chapter/' + cid[0];
    const html = await getPage.call(this, url);

    const imageTags = html.match(/<img\b[^>]*>/gi) || [];
    const pages = [];
    const seen = {};

    for (const tag of imageTags) {
      const raw =
        attr(tag, 'data-r-src') ||
        attr(tag, 'data-original') ||
        attr(tag, 'data-src');

      const imageUrl = safeImage(raw);
      if (!imageUrl || seen[imageUrl]) continue;

      if (
        !/\/cp_img|\/chapter|\/uploads|\/comic|\/image/i.test(imageUrl) &&
        !/data-r-src/i.test(tag)
      ) continue;

      seen[imageUrl] = true;
      pages.push({ url: imageUrl });
    }

    if (!pages.length) {
      throw Park.error(
        'EMPTY_RESULT',
        '没有找到章节图片。可能是漫蛙页面结构变化、网络限制或图片需要特殊解密'
      );
    }

    return { pages };
  }
});
