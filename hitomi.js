
const HOME='https://hitomi.la', DATA='https://ltn.gold-usergeneratedcontent.net', IMG='gold-usergeneratedcontent.net', SIZE=25;
const H={Referer:HOME+'/', 'User-Agent':'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36',Accept:'*/*'};

function err(c,m){throw Park.error(c,m);}

function b64(s){
  const a='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',o=[];
  let n=0,b=0;
  for(const c of String(s||'')){
    if(c==='=')break;
    const v=a.indexOf(c);
    if(v<0)continue;
    n=(n<<6)|v;b+=6;
    if(b>=8){b-=8;o.push((n>>b)&255);}
  }
  return o;
}

async function text(s,u){
  return String(await s.http.text(u,{headers:H,timeout:25000})||'');
}

async function bytes(s,u,h){
  const r=await s.http.request({
    url:u,method:'GET',
    headers:Object.assign({},H,h||{}),
    timeout:25000,responseType:'base64'
  });
  if(!r||!r.ok)err('HTTP','Hitomi 请求失败：HTTP '+String(r&&r.status||0));
  return b64(r.body);
}

function galleryFrom(t){
  const raw=String(t||'')
    .replace(/^\s*var\s+galleryinfo\s*=\s*/,'')
    .replace(/;\s*$/,'').trim();
  let g;
  try{g=JSON.parse(raw);}
  catch(_){err('PARSE','无法解析 Hitomi 漫画详情');}
  if(!g||!g.id||!Array.isArray(g.files))
    err('PARSE','Hitomi 漫画详情格式异常');
  return g;
}

async function gallery(s,id){
  if(!/^\d{1,12}$/.test(String(id||'')))
    err('NOT_FOUND','Hitomi 漫画编号无效');
  const g=galleryFrom(await text(
    s,DATA+'/galleries/'+encodeURIComponent(String(id))+'.js'
  ));
  if(String(g.id)!==String(id))
    err('PARSE','Hitomi 返回的漫画编号不匹配');
  return g;
}

function title(g){
  return String(g.title||g.japanese_title||g.id||'未命名漫画');
}

function thumb(h){
  h=String(h||'').toLowerCase();
  if(!/^[0-9a-f]{32,64}$/.test(h))return '';
  return 'https://tn.'+IMG+'/webpbigtn/'+
    h.slice(-1)+'/'+h.slice(-3,-1)+'/'+h+'.webp';
}

function item(g){
  const f=g.files||[];
  const tags=(g.tags||[]).map(x=>x&&x.tag).filter(Boolean);
  const artists=(g.artists||[]).map(x=>x&&x.artist).filter(Boolean);
  return {
    id:String(g.id),
    title:title(g),
    subtitle:[
      artists.join(', '),
      g.language_localname||g.language||''
    ].filter(Boolean).join(' · '),
    cover:thumb(f[0]&&f[0].hash),
    url:HOME+'/galleries/'+g.id+'.html',
    description:tags.slice(0,12).join(' · ')
  };
}

function ggParse(t){
  const b=/\bb\s*:\s*["']([^"']+)["']/.exec(t);
  if(!b)err('PARSE','Hitomi 图片配置缺少目录前缀');
  const map={};
  let m,re=/case\s+(\d+)\s*:\s*(?:o\s*=\s*(\d+))?/g;
  while((m=re.exec(t)))
    map[+m[1]]=m[2]===undefined?0:+m[2];
  re=/if\s*\(\s*g\s*===?\s*(\d+)\s*\)\s*o\s*=\s*(\d+)/g;
  while((m=re.exec(t)))map[+m[1]]=+m[2];
  const d=/default\s*:\s*o\s*=\s*(\d+)/.exec(t);
  if(!Object.keys(map).length)
    err('PARSE','Hitomi 图片服务器规则已变化');
  return {
    prefix:b[1].replace(/^\/+|\/+$/g,'')+'/',
    map,def:d?+d[1]:0
  };
}

function image(h,g){
  h=String(h||'').toLowerCase();
  if(!/^[0-9a-f]{32,64}$/.test(h))return '';
  const n=parseInt(h.slice(-1)+h.slice(-3,-1),16);
  const sub=(g.map[n]===undefined?g.def:g.map[n])+1;
  return 'https://w'+sub+'.'+IMG+'/'+g.prefix+n+'/'+h+'.webp';
}

function query(k){
  k=String(k||'').trim();
  if(!k)return {ns:'',tag:'',lang:'all'};
  const m=/^([a-z]+)\s*:\s*(.+)$/i.exec(k);
  const ns=m?m[1].toLowerCase():'tag';
  const tag=(m?m[2]:k).trim().replace(/^["']|["']$/g,'');
  const ok=['tag','artist','group','series','character','female','male','language','type'];
  if(!ok.includes(ns)||!tag)
    err('UNSUPPORTED','支持标签搜索及 artist:作者、female:标签 等格式');
  if(ns==='language'&&['chinese','japanese','english'].includes(tag.toLowerCase()))
    return {ns:'',tag:'',lang:tag.toLowerCase()};
  return {ns,tag,lang:'all'};
}

function nozomi(feed,q){
  if(feed)return DATA+'/index-'+feed+'.nozomi';
  if(!q.ns)return DATA+'/index-'+q.lang+'.nozomi';
  return DATA+'/tag/'+q.ns+':'+encodeURIComponent(q.tag)+'-'+q.lang+'.nozomi';
}

async function ids(s,u,p){
  p=Math.max(1,Math.floor(+p||1));
  const start=(p-1)*SIZE*4;
  const buf=await bytes(s,u,{
    Range:'bytes='+start+'-'+(start+SIZE*4-1)
  });
  const out=[];
  for(let i=0;i+3<buf.length;i+=4){
    const n=((buf[i]<<24)|(buf[i+1]<<16)|
      (buf[i+2]<<8)|buf[i+3])>>>0;
    if(n)out.push(String(n));
  }
  return {ids:out,page:p,hasNext:out.length>=SIZE};
}

async function works(s,arr){
  const out=new Array(arr.length);
  let i=0;
  async function w(){
    while(i<arr.length){
      const n=i++;
      try{out[n]=item(await gallery(s,arr[n]));}
      catch(_){out[n]=null;}
    }
  }
  await Promise.all(
    Array.from({length:Math.min(5,arr.length)},w)
  );
  return out.filter(Boolean);
}

Park.register({
  key:'hitomi',
  name:'Hitomi',
  version:'0.1.0',
  minAppVersion:'0.9.2',
  type:'comic',
  category:'doujin',
  description:'Hitomi 漫画源，支持最新、中文、日文、英文、标签搜索和章节阅读',
  homepage:HOME,

  domains:[
    'hitomi.la',
    'gold-usergeneratedcontent.net'
  ],

  linkPatterns:[
    'hitomi\\.la/galleries/(\\d+)(?:\\.html)?'
  ],

  idPattern:'^(\\d{1,12})$',
  idExample:'1000000',

  imageHeaders:{Referer:HOME+'/'},

  network:{
    mode:'auto',
    vpnHint:true
  },

  defaultFeed:'latest',

  feeds:[
    {key:'latest',label:'最新'},
    {key:'chinese',label:'中文'},
    {key:'japanese',label:'日文'},
    {key:'english',label:'英文'}
  ],

  searchHint:'支持标签搜索，也可用 artist:作者、group:社团、female:标签、language:chinese',

  async feed(key,{page=1}={}){
    const lang=[
      'chinese','japanese','english'
    ].includes(key)?key:'all';

    const r=await ids(this,nozomi(lang,null),page);

    return {
      items:await works(this,r.ids),
      page:r.page,
      hasNext:r.hasNext
    };
  },

  async search({keyword,page=1}={}){
    const q=query(keyword);
    const r=await ids(this,nozomi('',q),page);

    return {
      items:await works(this,r.ids),
      page:r.page,
      hasNext:r.hasNext
    };
  },

  async detail(id){
    const g=await gallery(this,id);
    const f=g.files||[];

    if(!f.length)
      err('EMPTY_RESULT','Hitomi 这部漫画没有图片');

    const authors=[].concat(
      (g.artists||[]).map(x=>x&&x.artist),
      (g.groups||[]).map(x=>x&&x.group)
    ).filter(Boolean);

    return {
      id:String(g.id),
      title:title(g),
      cover:thumb(f[0].hash),
      url:HOME+'/galleries/'+g.id+'.html',

      description:[
        g.japanese_title||'',
        g.language_localname||g.language||'',
        g.type||''
      ].filter(Boolean).join('\n'),

      authors:authors.map(name=>({name:String(name)})),

      tags:(g.tags||[])
        .map(x=>x&&x.tag)
        .filter(Boolean),

      chapters:[
        {
          id:'_',
          title:'全一话（'+f.length+'页）'
        }
      ],

      updateTime:String(g.date||g.datepublished||'')
    };
  },

  async chapter(id,chapterId){
    if(chapterId&&chapterId!=='_')
      err('NOT_FOUND','Hitomi 章节编号无效');

    const g=await gallery(this,id);
    const f=g.files||[];

    if(!f.length)
      err('EMPTY_RESULT','Hitomi 这部漫画没有图片');

    const cfg=ggParse(
      await text(this,DATA+'/gg.js')
    );

    const pages=f.map(x=>({
      url:image(x&&x.hash,cfg),
      width:+x.width||undefined,
      height:+x.height||undefined
    })).filter(x=>x.url);

    if(!pages.length)
      err('EMPTY_RESULT','Hitomi 没有可读取的图片地址');

    return {pages};
  }
});
