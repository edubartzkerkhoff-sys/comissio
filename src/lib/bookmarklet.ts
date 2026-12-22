/**
 * Código do marcador (bookmarklet) de captura. Roda só quando o usuário CLICA nele em uma página de produto:
 * lê título, preço, preço “de”, nota, avaliações, vendas e imagem da página aberta e abre o Comissio com os dados preenchidos para conferência.
 * Não faz requisições, não percorre páginas e não envia nada sozinho.
 */
export function buildBookmarklet(appOrigin: string): string {
  const origin = JSON.stringify(appOrigin.replace(/\/$/, ""));
  const code = `(()=>{try{const q=s=>document.querySelector(s);const m=s=>{const e=q(s);return e&&e.content?e.content:''};
const items=[];const walk=x=>{if(Array.isArray(x))x.forEach(walk);else if(x&&typeof x==='object'){items.push(x);if(x['@graph'])walk(x['@graph'])}};
document.querySelectorAll('script[type="application/ld+json"]').forEach(s=>{try{walk(JSON.parse(s.textContent))}catch(e){}});
const prod=items.find(x=>/Product/.test(String(x['@type'])))||{};
const off=Array.isArray(prod.offers)?(prod.offers[0]||{}):(prod.offers||{});
const ag=prod.aggregateRating||{};
const money=el=>{if(!el)return '';const f=el.querySelector('.andes-money-amount__fraction');const c=el.querySelector('.andes-money-amount__cents');return f?f.innerText.replace(/\\./g,'')+(c?','+c.innerText:''):''};
const comma=v=>{v=String(v==null?'':v).trim();return /^\\d+(\\.\\d+)?$/.test(v)?v.replace('.',','):v};
const t=prod.name||m('meta[property="og:title"]')||(q('h1')?q('h1').innerText:'')||document.title;
const p=comma(off.price!=null?off.price:(off.lowPrice!=null?off.lowPrice:(m('meta[itemprop="price"]')||m('meta[property="product:price:amount"]')||m('meta[property="og:price:amount"]')||money(q('.ui-pdp-price__second-line .andes-money-amount'))||money(q('.andes-money-amount')))));
const o=money(q('.andes-money-amount--previous'));
const r=comma(ag.ratingValue!=null?ag.ratingValue:(q('.ui-pdp-review__rating')?q('.ui-pdp-review__rating').innerText:''));
let nr=String(ag.reviewCount||ag.ratingCount||(q('.ui-pdp-review__amount')?q('.ui-pdp-review__amount').innerText:'')).replace(/\\D/g,'');
if(!nr){const e=Array.from(document.querySelectorAll('span,a')).map(x=>(x.innerText||'').trim()).find(x=>/^\\(\\d[\\d.]*\\)$/.test(x));if(e)nr=e.replace(/\\D/g,'')}
const body=document.body.innerText.slice(0,8000);
const sre=/\\+?\\s*(\\d[\\d.]*)\\s*(mil)?\\s*vendidos?/i;
const sm=sre.exec(q('.ui-pdp-subtitle')?q('.ui-pdp-subtitle').innerText:'')||sre.exec(body);
const sold=sm?String(parseInt(sm[1].replace(/\\./g,''),10)*(sm[2]?1000:1)):'';
const im=Array.isArray(prod.image)?prod.image[0]:prod.image;
const img=(typeof im==='string'?im:'')||m('meta[property="og:image"]');
const av=/OutOfStock|SoldOut/i.test(String(off.availability||''))?'0':'1';
const u=new URL(${origin}+'/captura');
const set=(k,v)=>{if(v)u.searchParams.set(k,String(v))};
set('t',t.trim().slice(0,300));set('p',p);set('o',o);set('r',r);set('n',nr);set('s',sold);set('a',av);
set('l',location.href.split('#')[0]);set('i',img);
window.open(u.toString(),'_blank');}catch(e){alert('Comissio: não consegui ler esta página.');}})();`;
  return "javascript:" + code.replace(/\n/g, "");
}

export interface CaptureParams {
  title: string;
  price: string;
  /** preço “de” (riscado) mostrado no anúncio, se houver */
  listedPrice: string;
  rating: string;
  reviews: string;
  sold: string;
  available: boolean;
  link: string;
  image: string;
}

/** Tira sobras que o anúncio põe no nome, como “ - todas as opções de Cor e não inclui variantes duplicadas”. */
export function cleanTitle(t: string): string {
  return t
    .replace(/\s+-\s+todas as op[cç][oõ]es.*$/i, "")
    .replace(/\s+(?:-\s+)?(?:com|e n[aã]o inclui|sem) variantes? (?:de |duplicadas).*$/i, "")
    .trim();
}

/** Lê e limpa os parâmetros da URL de captura (texto cru; a validação final acontece no formulário). */
export function readCaptureParams(search: Record<string, unknown>): CaptureParams {
  const s = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  const link = s(search.l, 1000);
  return {
    title: cleanTitle(s(search.t, 300)),
    price: s(search.p, 30),
    listedPrice: s(search.o, 30),
    rating: s(search.r, 6),
    reviews: s(search.n, 12),
    sold: s(search.s, 12),
    available: s(search.a, 2) !== "0",
    link: /^https:\/\//i.test(link) ? link : "",
    image: /^https:\/\//i.test(s(search.i, 1000)) ? s(search.i, 1000) : "",
  };
}
