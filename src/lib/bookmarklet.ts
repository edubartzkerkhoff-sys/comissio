/**
 * Código do marcador (bookmarklet) de captura. Roda só quando o usuário CLICA nele em uma página de produto:
 * lê título, preço e imagem da página aberta e abre o Comissio com os dados preenchidos para conferência.
 * Não faz requisições, não percorre páginas e não envia nada sozinho.
 */
export function buildBookmarklet(appOrigin: string): string {
  const origin = JSON.stringify(appOrigin.replace(/\/$/, ""));
  const code = `(()=>{try{const q=s=>document.querySelector(s);const m=s=>{const e=q(s);return e&&e.content?e.content:''};
const t=m('meta[property="og:title"]')||(q('h1')?q('h1').innerText:'')||document.title;
let p=m('meta[itemprop="price"]');
if(!p){const f=q('.andes-money-amount__fraction');const c=q('.andes-money-amount__cents');if(f){p=f.innerText.replace(/\\./g,'')+(c?','+c.innerText:'')}}
const u=new URL(${origin}+'/captura');
u.searchParams.set('t',t.trim().slice(0,300));u.searchParams.set('p',p||'');
u.searchParams.set('l',location.href.split('#')[0]);u.searchParams.set('i',m('meta[property="og:image"]'));
window.open(u.toString(),'_blank');}catch(e){alert('Comissio: não consegui ler esta página.');}})();`;
  return "javascript:" + code.replace(/\n/g, "");
}

export interface CaptureParams {
  title: string;
  price: string;
  link: string;
  image: string;
}

/** Lê e limpa os parâmetros da URL de captura (texto cru; a validação final acontece no formulário). */
export function readCaptureParams(search: Record<string, unknown>): CaptureParams {
  const s = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  const link = s(search.l, 1000);
  return {
    title: s(search.t, 300),
    price: s(search.p, 30),
    link: /^https:\/\//i.test(link) ? link : "",
    image: /^https:\/\//i.test(s(search.i, 1000)) ? s(search.i, 1000) : "",
  };
}
