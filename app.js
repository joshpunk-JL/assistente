'use strict';
/* ===== utilidades ===== */
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const pd=s=>{const[a,b,c]=s.split('-').map(Number);return new Date(a,b-1,c)};
const addD=(s,n)=>{const d=pd(s);d.setDate(d.getDate()+n);return ymd(d)};
const mk=s=>s.slice(0,7);
const addM=(k,n)=>{let[y,m]=k.split('-').map(Number);m+=n-1;y+=Math.floor(m/12);m=((m%12)+12)%12;return y+'-'+pad(m+1)};
const dim=(y,m)=>new Date(y,m,0).getDate();
const MES=['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
const MESL=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const DOW=['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
const today=()=>ymd(new Date());
const nowT=()=>Date.now();
const uid=()=>Math.random().toString(36).slice(2,9)+nowT().toString(36).slice(-3);
const brl=n=>(n||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const nf=n=>(n||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
const ml=k=>MES[+k.slice(5)-1].toLowerCase()+'/'+k.slice(2,4);
const dbr=s=>s.slice(8)+'/'+s.slice(5,7)+'/'+s.slice(0,4);
const mlab=k=>MES[+k.slice(5)-1]+'/'+k.slice(2,4);
function parseNum(s){s=String(s).trim().replace(/[R$\s]/g,'');if(!s)return null;
  if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');
  else if(/^-?\d{1,3}(\.\d{3})+$/.test(s))s=s.replace(/\./g,'');
  const v=parseFloat(s);return isNaN(v)?undefined:Math.round(v*100)/100}
const LS=localStorage;
const lg=(k,d)=>{try{const v=LS.getItem(k);return v==null?d:JSON.parse(v)}catch{return d}};
const ls=(k,v)=>{try{LS.setItem(k,JSON.stringify(v))}catch{}};
function b64e(str){const b=new TextEncoder().encode(str);let s='';for(let i=0;i<b.length;i+=0x8000)s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000));return btoa(s)}
function b64d(b){const s=atob(b.replace(/\s/g,''));const a=new Uint8Array(s.length);for(let i=0;i<s.length;i++)a[i]=s.charCodeAt(i);return new TextDecoder().decode(a)}
function canon(o){return JSON.stringify(o,(k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.keys(v).sort().reduce((r,x)=>(r[x]=v[x],r),{}):v)}

/* ===== dados ===== */
function newData(){
  const S=JSON.parse(JSON.stringify(window.SEED||{}));
  const seedC=(S.cards||[]).map(c=>({...c,u:1}));
  const contas=(S.contas||[]).map((c,i)=>({id:c.id||'s'+i,n:c.n,d:c.d||'',c:c.c||null,card:c.card||'',v:c.v||{},o:{},p:c.p||{},i,u:1}));
  const meses={};for(const k in (S.meses||{}))meses[k]={e:S.meses[k].e||0,a:S.meses[k].a??null,u:1};
  return {v:1,cards:seedC,meses,contas,eventos:[],tarefas:[],notas:[],meds:[]};
}
let CFG=lg('as_cfg',{});           // {token, repo}  (só neste aparelho)
let D=lg('as_data',null)||newData();
let SHA=lg('as_sha',null),ETAG=null;
const UI=lg('as_ui',{tone:6});
function ensureShape(){for(const k of['cards','contas','eventos','tarefas','notas','meds','hab','lanc'])if(!Array.isArray(D[k]))D[k]=[];if(!D.meses)D.meses={};if(!D.cac||typeof D.cac!=='object')D.cac={}}
ensureShape();
function mergeList(a=[],b=[]){const m=new Map();for(const it of a)m.set(it.id,it);
  for(const it of b){const o=m.get(it.id);if(!o||(it.u||0)>(o.u||0))m.set(it.id,it)}
  const cut=nowT()-30*864e5;return[...m.values()].filter(it=>!(it.x&&(it.u||0)<cut))}
function mergeObj(a={},b={}){const r={...a};for(const k in b)if(!r[k]||(b[k].u||0)>(r[k].u||0))r[k]=b[k];return r}
function mergeData(a,b){return{v:1,cards:mergeList(a.cards,b.cards),meses:mergeObj(a.meses,b.meses),contas:mergeList(a.contas,b.contas),eventos:mergeList(a.eventos,b.eventos),tarefas:mergeList(a.tarefas,b.tarefas),notas:mergeList(a.notas,b.notas),meds:mergeList(a.meds,b.meds),hab:mergeList(a.hab,b.hab),lanc:mergeList(a.lanc,b.lanc),cac:(((b.cac||{}).u||0)>((a.cac||{}).u||0)?b.cac:a.cac)||{}}}
function persist(){ls('as_data',D)}
function touch(it){it.u=nowT();dirty();return it}
function dirty(){persist();ls('as_dirty',1);if(CFG.token)clearTimeout(dirty.t),dirty.t=setTimeout(push,700);setSt()}

/* ===== sincronização com o GitHub ===== */
const API=()=>`https://api.github.com/repos/${CFG.repo}/contents/dados.json`;
const hdr=x=>({Authorization:'Bearer '+CFG.token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...x});
let ST='off',busy=false,again=false,lastErr='';
function setSt(s){if(s)ST=s;const b=$('#bd');if(!b)return;
  let st=ST;if(!CFG.token)st='local';else if(st==='ok'&&lg('as_dirty',0))st='pend';
  const map={ok:['circle-check','var(--text-success)','Salvo e sincronizado'],pend:['refresh','','Salvando…'],sync:['refresh','','Salvando…'],off:['cloud-off','','Sem conexão'],local:['cloud-off','','Só neste aparelho'],err:['cloud-off','var(--text-danger)','Erro de sincronização']};
  const m=map[st]||map.off;b.title=st==='err'?lastErr:m[2];b.innerHTML=ic(m[0],14,m[1])+'<span class="bdt"> '+m[2]+'</span>'}
async function pull(quiet){
  if(!CFG.token)return;
  try{
    const h=hdr();if(ETAG&&SHA)h['If-None-Match']=ETAG;
    const r=await fetch(API(),{headers:h,cache:'no-store'});
    if(r.status===304){setSt('ok');return 'same'}
    if(r.status===404){SHA=null;ls('as_sha',null);ls('as_dirty',1);return 'new'}
    if(r.status===401||r.status===403){lastErr=r.status===401?'token inválido ou expirado':'sem permissão';setSt('err');return 'auth'}
    if(!r.ok)throw new Error('HTTP '+r.status);
    const j=await r.json();SHA=j.sha;ls('as_sha',SHA);ETAG=r.headers.get('etag');
    const remote=JSON.parse(b64d(j.content));
    const before=canon(D);D=mergeData(D,remote);ensureShape();persist();
    if(canon(D)!==canon(remote))ls('as_dirty',1);else ls('as_dirty',0);
    setSt('ok');
    if(canon(D)!==before)softRender();
    return 'ok';
  }catch(e){lastErr=String(e.message||e);setSt(navigator.onLine?'err':'off');return 'fail'}
}
async function push(){
  if(!CFG.token)return;
  if(busy){again=true;return}
  busy=true;setSt('sync');
  try{
    const st=await pull();
    if(st==='auth'||st==='fail')return;
    if(!lg('as_dirty',0)){setSt('ok');return}
    for(let t=0;t<4;t++){
      const body={message:'sync '+new Date().toISOString(),content:b64e(JSON.stringify(D))};
      if(SHA)body.sha=SHA;
      const r=await fetch(API(),{method:'PUT',headers:hdr({'Content-Type':'application/json'}),body:JSON.stringify(body)});
      if(r.ok){const j=await r.json();SHA=j.content.sha;ls('as_sha',SHA);ETAG=null;ls('as_dirty',0);setSt('ok');return}
      if(r.status===409||r.status===422){ETAG=null;SHA=null;const s2=await pull();if(s2==='auth'||s2==='fail')return;continue}
      if(r.status===401||r.status===403){lastErr='sem permissão de escrita';setSt('err');return}
      throw new Error('HTTP '+r.status);
    }
    lastErr='conflito repetido';setSt('err');
  }catch(e){lastErr=String(e.message||e);setSt(navigator.onLine?'err':'off')}
  finally{busy=false;if(again){again=false;setTimeout(push,300)}}
}
async function testToken(repo,token){
  const r=await fetch(`https://api.github.com/repos/${repo}`,{headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json'}});
  if(r.status===404)throw new Error('Repositório não encontrado (confira o nome e as permissões do token).');
  if(r.status===401)throw new Error('Token inválido ou expirado.');
  if(!r.ok)throw new Error('Erro '+r.status+' ao falar com o GitHub.');
}

/* ===== regras de negócio ===== */
const r2=n=>Math.round(n*100)/100;
const live=a=>a.filter(x=>!x.x);
const CCOL={nu:'#7F77DD',cc:'#D85A30',xp:'#EF9F27',am:'#BA7517',ml:'#378ADD'};
const PAL=['#EF9F27','#7F77DD','#D85A30','#378ADD','#BA7517','#1D9E75','#D4537E','#888780'];
const ccol=c=>c.c||CCOL[c.id]||'#888780';
const cardOf=c=>c.card?D.cards.find(x=>x.id===c.card&&!x.x):null;
const rowCol=c=>c.c||(cardOf(c)?ccol(cardOf(c)):null);
function ensureM(k){let m=D.meses[k];if(!m||m.x){m=D.meses[k]={e:0,a:null,u:nowT()}}return m}
function rangeM(){const ks=new Set(Object.keys(D.meses).filter(k=>!D.meses[k].x));live(D.contas).forEach(c=>{for(const k in c.v)ks.add(k)});if(!ks.size)ks.add(mk(today()));const a=[...ks].sort();const r=[];let k=a[0];while(k<=a[a.length-1]){r.push(k);k=addM(k,1)}return r}
function calc(){const R={};let prev=0;for(const k of rangeM()){const m=D.meses[k]||{};const e=m.e||0;const ov=m.a!=null;const so=ov?m.a:prev;
  let d=0,pg=0,pf=0;for(const c of live(D.contas)){const v=c.v[k]||0;if(c.p[k]===2||(c.p[k]===1&&c.pm&&c.pm[k])){pf+=v;continue}d+=v;if(c.p[k])pg+=v}const sd=r2(so+e-d);R[k]={e,so,ov,d:r2(d),pg:r2(pg),pf:r2(pf),sd};prev=sd}return R}
function dueDay(c){const cd=cardOf(c);if(cd)return cd.due;const m=/dia\s*(\d{1,2})/i.exec(c.d||'')||/^\s*(\d{1,2})\s*$/.exec(c.d||'');return m?+m[1]:null}
function occurs(ev,d){
  if(ev.x||d<ev.s)return false;if(ev.e&&d>ev.e)return false;if((ev.ex||[]).includes(d))return false;
  const r=ev.r||'none';if(r==='none')return d===ev.s;
  const diff=Math.round((pd(d)-pd(ev.s))/864e5);
  if(r==='day')return true;if(r==='week')return diff%7===0;if(r==='biweek')return diff%14===0;
  if(r==='month'){const[y,m,dd]=d.split('-').map(Number);return dd===Math.min(+ev.s.slice(8),dim(y,m))}
  return false}
function items(d,hide){
  const out=[],[y,m,dd]=d.split('-').map(Number),k=y+'-'+pad(m);
  live(D.contas).forEach(c=>{const amt=c.v[k];if(!(amt>0))return;const day=dueDay(c);if(day==null||Math.min(day,dim(y,m))!==dd)return;const paid=!!c.p[k];if(hide&&paid)return;
    out.push({v:1,t:'',n:(c.card?'Fatura ':'')+c.n,dk:d,id:c.id,paid,st:c.p[k],amt})});
  live(D.eventos).filter(e=>occurs(e,d)).sort((a,b)=>(a.h||'')<(b.h||'')?-1:1).forEach(e=>out.push({v:0,t:e.h||'',n:e.t,dk:d,id:e.id,info:e.d||'',rec:e.r&&e.r!=='none'}));
  return out}
function faturaKeys(card,date,rule,n){
  const[y,m,dd]=date.split('-').map(Number);const closesNow=rule==='proxima'?dd<card.close:dd<=card.close;
  const cm=closesNow?y+'-'+pad(m):addM(y+'-'+pad(m),1);
  const due=addM(cm,card.due>card.close?0:1);return Array.from({length:n},(_,i)=>addM(due,i))}
function cardRow(card){let c=D.contas.find(x=>!x.x&&x.card===card.id);
  if(!c){c={id:uid(),n:card.n,d:'',c:null,card:card.id,v:{},o:{},p:{},i:Math.max(-1,...D.contas.map(x=>x.i||0))+1};D.contas.push(c)}return c}
function usedOf(card){const k0=mk(today());let s=0;for(const c of live(D.contas))if(c.card===card.id)for(const k in c.v)if(k>=k0)s+=c.v[k]||0;return r2(s)}
const isEd=(c,k)=>c.o&&c.o[k]!==undefined&&r2(c.o[k])!==r2(c.v[k]||0);

/* ===== estado de tela ===== */
const WS=['dom','seg','ter','qua','qui','sex','sáb'];
const WF=['domingo','segunda-feira','terça-feira','quarta-feira','quinta-feira','sexta-feira','sábado'];
const WH=['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'];
const MFl=MESL.map(x=>x.toLowerCase());
const TB=[['hoje','home','Hoje'],['comp','list-details','Compromissos'],['agenda','calendar','Agenda'],['tar','checkbox','Tarefas'],['med','pill','Medicações'],['cac','target','CAC'],['notas','note','Notas'],['fin','wallet','Finanças']];
const TG={'Trabalho':['var(--bg-accent)','var(--text-accent)'],'Casa':['var(--bg-success)','var(--text-success)'],'Finanças':['var(--bg-warning)','var(--text-warning)'],'Compras':['var(--bg-pro)','var(--text-pro)'],'Saúde':['var(--bg-danger)','var(--text-danger)'],'Geral':['var(--surface-1)','var(--text-secondary)']};
const TL=['Geral','Casa','Finanças','Compras','Saúde','Trabalho'];
const RED='var(--text-danger)',BLU='var(--text-accent)',YEL='var(--pay-out)',AMB='var(--text-warning)',GRN='var(--text-success)';
UI.tone=UI.tone??6;UI.w=UI.w||{};
const S={t:lg('as_tab','hoje'),hd:0,fm:'e',av:'mes',sel:today(),ref:today(),ne:0,nerr:'',ee:'',ed:'',nh:'',nm:'00',nn:'',nr:'none',nu:'',rd:'',rch:'one',dc:'',tl:'Todas',te:null,no:null,nd:0,q:'',gm:0,g:{k:'',v:'',par:0,n:12,mode:'tot',dia:0},gerr:'',ok:'',cr:'atual',fsub:'plan',dd:null,pk:null,err:'',set:0,fm2:mk(today()),fe:0,fc:1,o:'',md:null,pc:'',pkm:'',pks:'',lf:null,vp:null};
let LAN=[];
const isPh=()=>matchMedia('(max-width:760px)').matches;
const ic=(n,s=16,c)=>`<svg class="ic" width="${s}" height="${s}" style="${c?'color:'+c:''}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const bt=(a,i,label,cls,icon,extra)=>`<div class="bt${cls?' '+cls:''}" data-a="${a}"${i!=null?` data-i="${esc(i)}"`:''}${extra||''} role="button">${icon?ic(icon,15):''}${label||''}</div>`;
const ibt=(a,i,icon,label,cls,col)=>`<div class="bt ic${cls?' '+cls:''}" data-a="${a}"${i!=null?` data-i="${esc(i)}"`:''} role="button" aria-label="${label}">${ic(icon,16,col)}</div>`;
const tag=(l,a,i)=>{const c=TG[l]||TG.Geral;return `<span class="tg"${a?` data-a="${a}" data-i="${esc(i)}"`:''} style="background:${c[0]};color:${c[1]}">${esc(l)}</span>`};
const REC={day:'Todos os dias',week:'Toda semana',biweek:'A cada 15 dias',month:'Todo mês'};
const ws=d=>addD(d,-((pd(d).getDay()+6)%7));
function recOpts(d){const dt=pd(d),w=WF[dt.getDay()],fem=dt.getDay()>=1&&dt.getDay()<=5;return[['none','Não se repete'],['day','Todos os dias'],['week',(fem?'Toda ':'Todo ')+w],['biweek','A cada 15 dias'],['month','Todo mês, no dia '+dt.getDate()]]}
const linkify=t=>esc(t).replace(/(https?:\/\/[^\s<]+)/g,'<a href="$1" target="_blank" rel="noopener" style="color:var(--text-accent);word-break:break-all">$1</a>');
const nmx=x=>{const k=x.id+'|'+x.dk,op=!!(S.ei&&S.ei[k]);return esc(x.n)+(x.rec?` <span title="Compromisso recorrente">${ic('repeat',13,'var(--text-muted)')}</span>`:'')+(x.info?` <span data-a="einfo" data-i="${k}" role="button" title="Mais informações" style="display:inline-flex;align-items:center;gap:2px;cursor:pointer;font-size:11px;color:var(--text-accent);background:var(--bg-accent);border-radius:10px;padding:2px 8px;vertical-align:middle;margin-left:4px">${op?'menos':'mais info'}${ic(op?'chevron-up':'chevron-down',13)}</span>`:'')+(x.info&&op?`<div style="display:block;white-space:pre-wrap;font-size:12.5px;color:var(--text-secondary);margin-top:6px;padding:8px 10px;border:1px solid var(--box-soft);border-radius:8px;line-height:1.45">${linkify(x.info)}</div>`:'')};
const pn=s=>{const v=parseNum(s);return v==null||v===undefined?0:v};
const pv=s=>{const n=pn(s);return n>0?n:0};
const nkey=n=>n.i??(2e9-(n.u||0)/1e3);
const notesSorted=()=>live(D.notas).sort((a,b)=>(b.p||0)-(a.p||0)||nkey(a)-nkey(b));
const orderC=()=>{const l=live(D.contas).sort((a,b)=>(a.i||0)-(b.i||0));if(S.fs){const f=S.fs,d=f.d;l.sort(f.k==='n'?(a,b)=>d*String(a.n||'').localeCompare(String(b.n||''),'pt',{sensitivity:'base'}):(a,b)=>{const x=dueDay(a)||99,y=dueDay(b)||99;return d*(x-y)||String(a.n||'').localeCompare(String(b.n||''),'pt')})}return l};
const sarr=k=>{const a=S.fs&&S.fs.k===k;return `<span data-a="fsort" data-i="${k}" role="button" aria-label="${k==='n'?'Ordenar por nome':'Ordenar por vencimento'}" title="${k==='n'?'Ordem alfabética (A→Z / Z→A)':'Ordem de vencimento (crescente / decrescente)'}" style="display:inline-flex;vertical-align:middle;cursor:pointer;margin-left:4px;padding:2px;border-radius:4px;${a?'color:var(--text-accent);background:var(--bg-accent)':'color:var(--text-muted)'}">${ic(a&&S.fs.d<0?'chevron-down':'chevron-up',15)}</span>`};
const origBtn=()=>`<span data-a="fsort" data-i="orig" role="button" aria-label="Ordem original" title="Voltar à ordem original" style="display:inline-flex;align-items:center;gap:3px;cursor:pointer;font-size:11px;font-weight:500;padding:3px 6px;border-radius:6px;${S.fs?'color:var(--text-accent);background:var(--bg-accent)':'color:var(--text-muted)'}">${ic('refresh',13)}Original</span>`;
const colp=k=>!!(UI.col&&UI.col[k]);
const chev=k=>`<span data-a="tgc" data-i="${k}" role="button" aria-label="Recolher ou expandir" title="Recolher / expandir" style="display:inline-flex;align-items:center;justify-content:center;cursor:pointer;vertical-align:middle;color:var(--text-secondary);min-width:40px;min-height:36px;margin:-8px 0 0 -10px">${ic(colp(k)?'chevron-right':'chevron-down',24)}</span>`;
const openT=()=>live(D.tarefas).filter(t=>!t.d).sort((a,b)=>(b.s||0)-(a.s||0)||(a.i??1e9)-(b.i??1e9));
const pdate=()=>S.g.dia?addD(today(),-1):today();

const vin=x=>x.v?`<input class="f2 pv" type="text" inputmode="decimal" data-c="${x.id}|${mk(x.dk)}" value="${nf(x.amt)}" aria-label="Valor da conta" title="Alterar o valor muda também a planilha de Finanças">`:'';
const LEG='<p class="sm" style="font-size:11px;margin:10px 0 0">Contas com cartão ou débito automático recebem o azul sozinhas ao abrir o app a partir do vencimento. Check dos pagamentos: 1º clique <b style="font-weight:500;color:var(--text-accent)">azul</b> = pago desta conta (desconta do saldo; se a conta tem cartão, entra na fatura do mês seguinte); 2º clique <b style="font-weight:500;color:var(--pay-out)">amarelo</b> = pago por fora (não desconta); 3º clique volta para a pagar. O valor pode ser alterado aqui e muda também em Finanças.</p>';
const pst=x=>x.paid?'color:var(--text-secondary);text-decoration:line-through;':'';
function act(x){
  if(x.v){const key=x.dk+'|'+x.id;return `<span data-a="ppay" data-i="${key}" role="button" aria-label="Alternar: a pagar, pago desta conta, pago de outra conta" style="display:flex;cursor:pointer;padding:2px">${ic(x.paid?'circle-check':'circle',24,x.paid?(x.st===2?YEL:BLU):RED)}</span>`}
  const key=x.dk+'|'+x.id;
  const ed=ibt('eedit',key,'pencil','Editar compromisso','sm2');
  if(S.dc===key)return `<span style="display:inline-flex;gap:6px;align-items:center">${ed}${bt('edel',key,'Excluir?','dg sm3')}</span>`;
  return `<span style="display:inline-flex;gap:6px;align-items:center">${ed}${ibt('edel',key,'trash','Excluir compromisso','sm2',RED)}</span>`}
function modalRD(){
  if(!S.rd)return '';const[date,id]=S.rd.split('|'),e=D.eventos.find(x=>x.id===id);if(!e)return '';
  const O=[['one','Só este compromisso'],['next','Este e os próximos'],['all','Todos os compromissos da série']];
  let h=`<div class="ov"><div class="md"><p style="font-size:16px;font-weight:500;margin:0 0 4px">Excluir compromisso recorrente</p><p class="sm" style="margin:0 0 10px">${esc(e.t)}, ${(REC[e.r]||'').toLowerCase()}. Você abriu o dia ${dbr(date).slice(0,5)}.</p>`;
  O.forEach(o=>{h+=`<div class="op" data-a="rdsel" data-i="${o[0]}">${ic(S.rch===o[0]?'circle-dot':'circle',20,S.rch===o[0]?BLU:'var(--text-muted)')}<span>${o[1]}</span></div>`});
  return h+`<div class="sg" style="justify-content:flex-end;margin-top:12px">${bt('rdno',null,'Cancelar')}${bt('rdok',null,'Excluir','dg')}</div></div></div>`}
function modalMD(){
  if(!S.md)return '';const k=S.md;
  return `<div class="ov"><div class="md"><p style="font-size:16px;font-weight:500;margin:0 0 4px">Excluir ${mlab(k)}?</p><p class="sm" style="margin:0 0 12px">Os valores, a entrada e as marcações de pago deste mês serão apagados, em todos os aparelhos. O saldo dos meses seguintes é recalculado.</p><div class="sg" style="justify-content:flex-end">${bt('mdno',null,'Cancelar')}${bt('mdok',k,'Excluir','dg')}</div></div></div>`}
function modalSet(){
  if(!S.set)return '';
  return `<div class="ov"><div class="md"><p style="font-size:16px;font-weight:500;margin:0 0 4px">Ajustes <span class="sm">· versão 61</span></p><p class="sm" style="margin:0 0 12px">${!CFG.token?'Sem sincronização: os dados ficam só neste aparelho.':lg('as_dirty',0)?'Há alterações ainda não enviadas.':'Tudo sincronizado.'}${ST==='err'?' Erro: '+esc(lastErr):''}</p>
  <p class="sm" style="margin:0 0 6px">Aparência neste aparelho</p><div class="sg" style="margin-bottom:14px">${[['auto','Automático'],['light','Claro'],['dark','Escuro']].map(o=>bt('theme',o[0],o[1],lg('as_theme','auto')===o[0]?'sa':'')).join('')}</div><div class="sg" style="margin-bottom:14px">${bt('sync',null,'Sincronizar agora','','refresh')}${bt('backup',null,'Baixar backup','','download')}${DEF&&!standalone()?bt('install',null,'Instalar no computador','sa','download'):''}</div>${!standalone()&&!DEF?'<p class="sm" style="margin:-4px 0 12px;font-size:12px">Para instalar como app: no Chrome ou Edge, clique no ícone de instalar na barra de endereço (ou menu ⋮ → Salvar e compartilhar → Instalar página como app). No iPhone: Compartilhar → Adicionar à Tela de Início.</p>':''}
  <p class="sm" style="margin:0 0 6px">Notificações de medicação neste aparelho</p><div class="sg" style="margin-bottom:6px">${lg('as_ntf_on',0)===1&&typeof Notification!=='undefined'&&Notification.permission==='granted'?bt('ntfoff',null,'Ligadas (desligar)','sa'):bt('ntfon',null,'Ligar notificações')}</div><p class="sm" style="margin:0 0 14px;font-size:11px">Avisam no horário da dose enquanto o app estiver aberto ou em segundo plano. Com o app totalmente fechado o aviso aparece ao abrir.</p>
  <form data-form="token"><label class="fl"><small>Repositório de dados</small><input class="f2" type="text" name="repo" value="${esc(CFG.repo||'joshpunk-JL/assistente-dados')}"></label><label class="fl"><small>${CFG.token?'Trocar token (deixe vazio para manter)':'Token do GitHub'}</small><input class="f2" type="password" name="token" autocomplete="off" placeholder="github_pat_…"></label><p class="err" id="seterr"></p><div class="sg" style="justify-content:flex-end;margin-top:12px">${CFG.token?bt('logout',null,'Sair deste aparelho','dg','logout','style="margin-right:auto"'):''}${bt('setclose',null,'Fechar')}<button class="bt sa" type="submit">Salvar</button></div></form></div></div>`}

function gpHtml(){
  const g=S.g;if(!g.k)return '<span class="sm">Escolha o cartão para ver em qual fatura a compra cai.</span>';
  const card=D.cards.find(c=>c.id===g.k),n=g.par?g.n:1,ks=faturaKeys(card,pdate(),S.cr==='prox'?'proxima':'atual',n),amt=pv(g.v);
  let h=`Cai na fatura de <b style="font-weight:500">${ml(ks[0])}</b>, vence dia ${card.due}.`;
  if(g.par&&amt){const tt=g.mode==='par'?amt*n:amt,per=r2(tt/n);h+=` <span class="sm">${n} parcelas de ${rs(per)}, de ${ml(ks[0])} a ${ml(ks[n-1])}. Total ${rs(tt)}.</span>`}
  return h}
const rs=n=>(n<0?'−':'')+'R$ '+nf(Math.abs(n));
function gform(){
  const g=S.g,t=today(),y=addD(t,-1);
  let h=`<div class="cd2" style="margin-bottom:14px;border-color:var(--border-accent)"><div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px"><b style="font-weight:500;font-size:15px">Gasto no cartão</b>${ibt('gclose',null,'x','Fechar')}</div><p class="sm" style="margin:0 0 5px">Cartão</p><div class="sg" style="margin-bottom:12px">`;
  live(D.cards).forEach(c=>{h+=bt('gcard',c.id,`<span class="dot" style="background:${ccol(c)}"></span>${esc(c.n)}`,g.k===c.id?'sa':'')});
  h+=`</div><div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-end;margin-bottom:12px"><div style="width:150px"><p class="sm" style="margin:0 0 5px">Valor</p><input class="f2" id="gv" type="text" inputmode="decimal" placeholder="0,00" value="${esc(g.v)}"></div>`;
  h+=`<div><p class="sm" style="margin:0 0 5px">Pagamento</p><div class="sg">${bt('gpar',0,'À vista',!g.par?'sa':'')}${bt('gpar',1,'Parcelado',g.par?'sa':'')}</div></div>`;
  if(g.par){let o='';for(let i=2;i<=24;i++)o+=`<option value="${i}"${g.n===i?' selected':''}>${i}x</option>`;
    h+=`<div><p class="sm" style="margin:0 0 5px">Parcelas</p><div class="sg" style="flex-wrap:nowrap"><select class="f2" id="gn" style="width:80px">${o}</select>${bt('gmode','tot','Total',g.mode==='tot'?'sa':'')}${bt('gmode','par','Parcela',g.mode==='par'?'sa':'')}</div></div>`}
  h+=`<div><p class="sm" style="margin:0 0 5px">Data da compra</p><div class="sg">${bt('gdia',0,'Hoje, '+dbr(t).slice(0,5),!g.dia?'sa':'')}${bt('gdia',1,'Ontem, '+dbr(y).slice(0,5),g.dia?'sa':'')}</div></div></div>`;
  if(g.par)h+=`<p class="sm" style="margin:-4px 0 10px">${g.mode==='tot'?'O valor digitado é o total da compra.':'O valor digitado é o de cada parcela.'}</p>`;
  return h+`<div class="mini" id="gp" style="margin-bottom:8px">${gpHtml()}</div><p id="ge" style="font-size:12px;color:var(--text-danger);margin:0 0 8px">${S.gerr}</p><div class="sg">${bt('gclose',null,'Cancelar')}${bt('glan',null,'Lançar','sa')}</div></div>`}
function dayTitle(o,d){if(o===0)return 'Hoje';if(o===1)return 'Amanhã';if(o===2)return 'Depois de amanhã';if(o===-1)return 'Ontem';if(o===-2)return 'Anteontem';return dbr(d)}

/* ===== telas ===== */
function vHoje(){
  const d=addD(today(),S.hd),dt=pd(d),it=items(d,false);
  let h=`<div class="ctr"><div class="hgrid"><span class="sm">${WF[dt.getDay()]}, ${dt.getDate()} de ${MFl[dt.getMonth()]}</span><div style="display:flex;align-items:center;gap:12px">${ibt('hprev',null,'chevron-left','Dia anterior')}<span style="min-width:150px;text-align:center;font-size:22px;font-weight:500">${dayTitle(S.hd,d)}</span>${ibt('hnext',null,'chevron-right','Próximo dia')}</div><div style="text-align:right;display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap">${bt('gopen',null,'Gastos do dia','','credit-card')}${bt('lhopen',null,'Histórico','','history')}</div></div>`;
  if(S.gm)h+=gform();
  if(S.lh)h+=modalLH();
  if(S.ok)h+=`<div class="cd2" style="margin-bottom:14px;border-color:var(--border-success);display:flex;align-items:center;gap:10px;padding:10px 14px">${ic('circle-check',18,GRN)}<span style="flex:1;font-size:13px">${esc(S.ok)}</span>${LAN.length?bt('gundo',null,'Desfazer'):''}</div>`;
  h+=`<div class="col"><div class="cd2"><p style="font-size:14px;font-weight:500;margin:0 ${colp('hc')?0:8}px 0 0;margin-bottom:${colp('hc')?0:8}px">${chev('hc')}${ic('calendar',16)} Compromissos ${S.hd===0?'de hoje':'do dia'} (${it.length})</p>`;
  if(!colp('hc')&&!it.length)h+=`<p class="sm" style="margin:0">Nada marcado ${S.hd===0?'para hoje':'neste dia'}.</p>`;
  if(!colp('hc'))it.forEach(x=>{h+=`<div class="rw2" style="cursor:default"><span class="sm" style="width:48px">${x.v?'pagar':(x.t||'dia todo')}</span><span style="flex:1;min-width:0;font-size:13px;${pst(x)}">${nmx(x)}</span>${x.v?ic('wallet',16,RED):''}${vin(x)}${act(x)}</div>`});
  const o=openT(),top=o;
  h+='</div>'+medHoje()+`<div class="cd2"><div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px"><span style="font-size:14px;font-weight:500">${chev('ht')}${ic('checkbox',16)} Tarefas (${o.length})</span></div>`;
  if(!colp('ht')){h+='<div class="tlist">'}
  if(!colp('ht'))top.forEach(x=>{h+=`<div class="rw2" data-a="tdone" data-i="${x.id}">${ic('circle',20,'var(--text-muted)')}<span style="flex:1;min-width:0;font-size:13px">${esc(x.n)}</span>${tag(x.l)}${x.s?ic('star',15,AMB):''}</div>`});
  if(!colp('ht'))h+='</div>';
  if(!colp('ht')&&!top.length)h+='<p class="sm" style="margin:4px 0 0">Tudo feito por aqui.</p>';
  const hn=notesSorted().filter(n=>n.h);
  h+=`</div><div class="cd2"><p style="font-size:14px;font-weight:500;margin:0 0 ${colp('hn')?0:8}px">${chev('hn')}${ic('note',16)} Notas (${hn.length})</p>`;
  if(!colp('hn')){
    if(!hn.length)h+='<p class="sm" style="margin:0">Nenhuma nota na página principal. Abra uma nota e use o botão "Hoje".</p>';
    hn.forEach(n=>{h+=`<div style="border-top:1px solid var(--box-soft);padding:8px 0"><div style="display:flex;align-items:center;gap:8px"><span style="flex:1;font-size:14px;font-weight:500">${esc(n.t||'Sem título')}</span><span data-a="nhopen" data-i="${n.id}" role="button" aria-label="Abrir nota" title="Abrir e editar a nota" style="display:flex;cursor:pointer">${ic('pencil',15,'var(--text-secondary)')}</span></div>${n.c?`<div style="font-size:13px;color:var(--text-secondary);white-space:pre-wrap;margin-top:4px;max-height:220px;overflow:auto">${esc(n.c)}</div>`:''}</div>`})}
  return h+'</div></div>'+LEG+'</div>'}
function allDays(t0){let last=t0;
  live(D.contas).forEach(c=>Object.keys(c.v).forEach(k=>{if(c.v[k]>0){const e=k+'-'+pad(dim(+k.slice(0,4),+k.slice(5,7)));if(e>last)last=e}}));
  live(D.eventos).forEach(e=>{const x=(e.r&&e.r!=='none')?e.e:e.s;if(x&&x>last)last=x});
  const n=Math.round((pd(last)-pd(t0))/864e5)+1;return Math.max(30,Math.min(730,n))}
function vComp(){
  const F=[['e','Compromissos','var(--text-accent)'],['v','Pagamentos','var(--text-danger)'],['all','Todos','']],t0=today(),mkey=(FR==='mes'&&FMO)||t0.slice(0,7);
  let h=`<div class="ctr"><div style="display:flex;align-items:flex-end;gap:28px;margin-bottom:12px;flex-wrap:wrap"><div><p class="h1">Compromissos</p><p class="sm" style="margin:2px 0 0">${FR==='mes'?MFl[+mkey.slice(5)-1]+' de '+mkey.slice(0,4):FR==='all'?'Todos os próximos (até 2 anos)':'Próximos '+FR+' dias'}</p></div><div class="sg">`;
  F.forEach(f=>{h+=bt('flt',f[0],(f[2]?`<span class="dot" style="background:${f[2]};width:7px;height:7px"></span>`:'')+f[1],S.fm===f[0]?'sa':'')});
  h+='</div></div><div class="sg" style="margin:0 0 12px;flex-wrap:wrap">'+bt('fr','mes','Mês atual',FR==='mes'&&!FMO?'sa':'')+`<select class="f2" id="frm" aria-label="Escolher mês" style="width:auto;min-width:150px;${FR==='mes'&&FMO?'background:var(--bg-info,#dbe9fb);':''}"><option value=""${FR==='mes'&&FMO?'':' selected'}>Escolher mês…</option>${Array.from({length:37},(_,i)=>{const dd=new Date(2026,11+i,1),k=dd.getFullYear()+'-'+pad(dd.getMonth()+1);return `<option value="${k}"${FR==='mes'&&FMO===k?' selected':''}>${MFl[dd.getMonth()]} de ${dd.getFullYear()}</option>`}).join('')}</select>`+bt('fr','all','Todos',FR==='all'?'sa':'')+'</div>';
  const h0=h;h='';let n=0;
  const mi=FR==='mes',first=mi?mkey+'-01':t0,cnt=mi?dim(+mkey.slice(0,4),+mkey.slice(5)):FR==='all'?allDays(t0):+FR;
  for(let i=0;i<cnt;i++){const d=addD(first,i),dt=pd(d);items(d,false).forEach(x=>{
    if(S.fm==='e'&&x.v)return;if(S.fm==='v'&&!x.v)return;n++;
    if(isPh()){const key=d+'-'+n,op=S.o===key;h+=`<div class="rw2" data-a="open" data-i="${key}" style="align-items:flex-start;gap:8px">${x.v?ic('wallet',15,RED):ic('clock',15,BLU)}<div style="flex:1;min-width:0"><div class="ln${op?' op':''}" style="${pst(x)}"><span style="color:var(--text-secondary)">${WS[dt.getDay()]}, ${dbr(d).slice(0,5)} – ${x.v?'pagar':(x.t||'dia todo')} – </span>${nmx(x)}</div>${op?`<div style="margin-top:6px">${bt('goto',d,'Abrir na agenda','sm3')}</div>`:''}</div>${vin(x)}${act(x)}</div>`;return}
    h+=`<div class="lr${d===t0?' tdy':''}"><span style="color:var(--text-secondary)">${WS[dt.getDay()]}, ${dbr(d).slice(0,5)}</span><span>${x.v?'pagar':(x.t||'dia todo')}</span><span style="display:flex;align-items:center;gap:8px;min-width:0">${x.v?ic('wallet',16,RED):ic('clock',16,BLU)}<span style="min-width:0;${pst(x)}">${nmx(x)}</span></span><span style="display:flex;gap:6px;justify-content:flex-end;align-items:center">${bt('goto',d,'Agenda','sm3 gotob')}${vin(x)}${act(x)}</span></div>`})}
  if(!n)h+='<p class="sm" style="padding:12px 4px">Nada para mostrar neste filtro.</p>';
  h=h0+`<p style="font-size:14px;font-weight:500;margin:0 0 8px">${chev('cl')}Itens (${n})</p>`+(colp('cl')?'':'<div class="lh"><span>Data</span><span>Hora</span><span>Descrição</span><span></span></div>'+h);
  return h+'<p class="sm" style="margin:10px 0 0;font-size:11px">Os itens de hoje ficam em cinza mais claro. Lixeira apaga o compromisso, também na agenda.</p>'+LEG+'</div>'}
function chips(d){const it=items(d,false);let h='',dots='';
  it.slice(0,3).forEach(x=>{h+=`<div class="chip ${x.v?'cv':'ce'}" style="${x.paid?'opacity:.5;text-decoration:line-through':''}">${x.v?'pagar ':(x.t?x.t+' ':'')}${esc(x.n)}</div>`});
  if(it.length>3)h+=`<div class="sm" style="font-size:11px;margin-top:3px">+${it.length-3} mais</div>`;
  it.slice(0,5).forEach(x=>{dots+=`<i class="${x.v?'v':''}"></i>`});
  return h+`<div class="dots">${dots}</div>`}
const cellW=(d,out)=>`<div class="cc${[0,6].includes(pd(d).getDay())?' we':''}${out?' out':''}${d===S.sel?' sel':''}${d===today()?' tdy':''}" data-a="aday" data-i="${d}"><span class="dn">${+d.slice(8)}</span>${chips(d)}</div>`;
function vAgenda(){
  let title,grid=`<div class="cal${S.av==='sem'?' wk':''}">`;
  WH.forEach((w,i)=>{grid+=`<div class="ch${i>4?' we':''}">${w}</div>`});
  if(S.av==='mes'){const f=mk(S.ref)+'-01',st=ws(f),fd=pd(f),len=dim(fd.getFullYear(),fd.getMonth()+1),rows=Math.ceil(((fd.getDay()+6)%7+len)/7);
    title=MFl[fd.getMonth()]+' de '+fd.getFullYear();
    for(let i=0;i<rows*7;i++){const d=addD(st,i);grid+=cellW(d,mk(d)!==mk(f))}}
  else{const a=ws(S.ref),b=addD(a,6),pa=pd(a),pb=pd(b);
    title=(pa.getMonth()===pb.getMonth()?pa.getDate()+' a '+pb.getDate()+' de '+MFl[pa.getMonth()]:pa.getDate()+' de '+MFl[pa.getMonth()]+' a '+pb.getDate()+' de '+MFl[pb.getMonth()])+' de '+pb.getFullYear();
    for(let j=0;j<7;j++)grid+=cellW(addD(a,j),false)}
  grid+='</div>';
  const sd=pd(S.sel);
  let h=`<div class="pn2"><div class="col"><div style="display:flex;align-items:center;gap:8px"><p class="h1" style="flex:1">Agenda</p>${bt('atoday',null,'Hoje','sm3')}</div><div style="display:flex;align-items:center;gap:8px">${ibt('aprev',null,'chevron-left','Anterior')}<span style="flex:1;min-width:0;text-align:center;font-size:14px;font-weight:500">${title}</span>${ibt('anext',null,'chevron-right','Próximo')}</div><div class="sg">${bt('avw','mes','Mês',S.av==='mes'?'sa':'')}${bt('avw','sem','Semana',S.av==='sem'?'sa':'')}</div>`;
  const it=items(S.sel,false);
  h+=`<div class="cd2 dcard"><p style="font-size:14px;font-weight:500;margin:0 0 8px">${WF[sd.getDay()]}, ${sd.getDate()} de ${MFl[sd.getMonth()]}</p>`;
  if(!it.length)h+='<p class="sm" style="margin:0 0 8px">Nada marcado neste dia.</p>';
  it.forEach(x=>{h+=`<div class="rw2" style="cursor:default">${x.v?ic('wallet',16,x.paid?'var(--text-muted)':RED):ic('clock',16,BLU)}<div style="flex:1;min-width:0;font-size:13px;${x.paid?'color:var(--text-secondary);text-decoration:line-through':''}">${nmx(x)}<div class="sm" style="font-size:11px">${x.v?(x.paid?(x.st===2?'Pago de outra conta':'Pago desta conta'):'Pagar'):(x.t||'Dia todo')}</div></div>${vin(x)}${act(x)}</div>`});
  if(S.ne){let op='';const eev=S.ee&&D.eventos.find(x=>x.id===S.ee);recOpts(eev?eev.s:S.sel).forEach(o=>{op+=`<option value="${o[0]}"${S.nr===o[0]?' selected':''}>${o[1]}</option>`});
    h+=`<div style="margin-top:10px;border-top:1px solid var(--box-soft);padding-top:10px"><p style="font-size:13px;font-weight:500;margin:0 0 6px">${S.ee?'Editar compromisso':'Novo compromisso'}</p>${S.ee?`<label class="sm" style="display:block;margin:0 0 6px;font-size:12px">${S.nr!=='none'?'Início da série':'Data'}<input class="f2" id="nvd" type="date" value="${S.ed||(eev?eev.s:'')}" style="margin-top:3px"></label>`:''}<div style="display:flex;gap:6px;margin-bottom:6px"><div style="display:flex;gap:4px;flex:0 0 auto"><select class="f2" id="nvh" aria-label="Hora" style="width:96px"><option value="">Dia todo</option>${Array.from({length:24},(_,i)=>`<option value="${i}"${S.nh!==''&&+S.nh===i?' selected':''}>${pad(i)}h</option>`).join('')}</select><select class="f2" id="nvm" aria-label="Minutos" style="width:70px"${S.nh===''?' disabled':''}>${Array.from({length:12},(_,i)=>pad(i*5)).map(m=>`<option value="${m}"${S.nm===m?' selected':''}>${m}</option>`).join('')}</select></div></div><input class="f2" id="nvn" type="text" placeholder="Título do compromisso" value="${esc(S.nn)}" style="margin-bottom:6px!important"><textarea class="f2" id="nvi" rows="4" placeholder="Mais informações (opcional): endereço, protocolo, links, observações…" style="margin-bottom:6px;resize:vertical">${esc(S.ni||'')}</textarea><div style="display:flex;align-items:center;gap:6px;margin-bottom:6px">${ic('repeat',16,'var(--text-secondary)')}<select class="f2" id="nvr">${op}</select></div>`;
    if(S.nr!=='none')h+=`<input class="f2" id="nve" type="text" placeholder="Repetir até dd/mm/aaaa (opcional)" value="${esc(S.nu)}" style="margin-bottom:6px!important">`;
    h+=`<p style="font-size:12px;color:var(--text-danger);margin:0 0 6px">${S.nerr}</p><div class="sg">${bt('ecancel',null,'Cancelar')}${bt('esave',null,'Salvar','sa')}</div></div>`}
  else h+=`<div style="margin-top:10px">${bt('enew',null,'Novo compromisso','','plus')}</div>`;
  h+=`</div></div><div class="calc"><div class="tc" style="margin-top:0"><span>Tom de cinza do fim de semana</span><input type="range" min="0" max="24" step="1" value="${UI.tone}" data-t="1" aria-label="Tom de cinza"><span id="tv" style="min-width:30px">${UI.tone}%</span>${bt('trst',null,'Padrão','sm3')}</div>${grid}<p class="sm" style="font-size:11px;margin:8px 0 0"><span class="dot" style="background:var(--text-accent);width:7px;height:7px"></span> compromisso &nbsp; <span class="dot" style="background:var(--text-danger);width:7px;height:7px"></span> pagamento &nbsp; ${ic('repeat',12,'var(--text-muted)')} recorrente. Clique em um dia para ver e editar ao lado.</p>${LEG}</div></div>`;
  return h}
function vTar(){
  const L=['Todas',...TL];
  let h=`<div class="ctr"><p class="h1" style="margin-bottom:10px">Tarefas</p><div style="display:flex;gap:8px;margin-bottom:6px"><input class="f2" id="nt" type="text" placeholder="Nova tarefa">${ibt('tadd',null,'plus','Adicionar tarefa','')}</div><p style="font-size:12px;color:var(--text-danger);margin:0 0 6px">${S.err}</p><div class="sg" style="margin-bottom:12px">`;
  L.forEach(l=>{h+=bt('tl',l,l,S.tl===l?'sa':'')});
  h+='</div>';
  const o=openT().filter(t=>S.tl==='Todas'||t.l===S.tl),dn=live(D.tarefas).filter(t=>t.d&&(S.tl==='Todas'||t.l===S.tl));
  h+=`<p class="sm" style="font-weight:500;margin:0 0 2px">${chev('tf')}A fazer (${o.length})</p>`;
  if(!colp('tf'))o.forEach(t=>{h+=`<div data-tr="${t.id}" style="border-top:1px solid var(--box-soft)"><div class="rw2" style="border-top:0"><span class="tgrip" data-i="${t.id}" title="Segure e arraste para mudar a ordem" aria-label="Mover tarefa">${ic('grip',18)}</span><span data-a="tdone" data-i="${t.id}" style="display:flex;cursor:pointer">${ic('circle',22,'var(--text-muted)')}</span>${S.tx===t.id?`<input class="f2" id="tedt" type="text" value="${esc(t.n)}" style="flex:1;margin:0!important" aria-label="Editar tarefa">`:`<span data-a="tdone" data-i="${t.id}" style="flex:1;font-size:14px">${esc(t.n)}</span><span data-a="tedit" data-i="${t.id}" role="button" aria-label="Editar tarefa" title="Editar o texto" style="display:flex;cursor:pointer">${ic('pencil',17,'var(--text-muted)')}</span>`}${tag(t.l,'tagopen',t.id)}<span data-a="tstar" data-i="${t.id}" style="display:flex;cursor:pointer">${ic('star',19,t.s?AMB:'var(--text-muted)')}</span></div>`;
    if(S.te===t.id){h+='<div class="sg" style="padding:0 0 8px 32px">';TL.forEach(l=>{h+=`<span style="${t.l===l?'outline:1.5px solid var(--border-accent);border-radius:8px;':''}">${tag(l,'tagset',t.id+'|'+l)}</span>`});h+='</div>'}h+='</div>'});
  if(!colp('tf')&&!o.length)h+='<p class="sm" style="margin:6px 0">Nenhuma tarefa aberta aqui.</p>';
  if(dn.length){h+=`<p class="sm" style="font-weight:500;margin:14px 0 2px">${chev('tc')}Concluídas (${dn.length})</p>`;if(!colp('tc')){dn.forEach(t=>{h+=`<div class="rw2"><span data-a="tdone" data-i="${t.id}" style="display:flex;cursor:pointer">${ic('circle-check',22,GRN)}</span>${S.tx===t.id?`<input class="f2" id="tedt" type="text" value="${esc(t.n)}" style="flex:1;margin:0!important" aria-label="Editar tarefa">`:`<span data-a="tdone" data-i="${t.id}" style="flex:1;font-size:14px;color:var(--text-secondary);text-decoration:line-through;cursor:pointer">${esc(t.n)}</span><span data-a="tedit" data-i="${t.id}" role="button" aria-label="Editar tarefa" title="Editar o texto" style="display:flex;cursor:pointer">${ic('pencil',17,'var(--text-muted)')}</span>`}</div>`});h+=`<div style="margin-top:10px">${bt('clr',null,'Limpar concluídas')}</div>`}}
  return h+'<p class="sm" style="font-size:11px;margin:12px 0 0">Tarefa nova entra como Geral. Clique na etiqueta para trocar. A estrela põe a tarefa no topo.</p></div>'}
function nlist(){
  const q=S.q.toLowerCase(),r=notesSorted().filter(n=>!q||((n.t||'')+' '+(n.c||'')).toLowerCase().includes(q));
  let h='';r.forEach(n=>{h+=`<div class="rw2" data-tr="${n.id}" data-a="nopen" data-i="${n.id}" style="padding:10px 8px 10px 2px;border-radius:8px;${S.no===n.id?'background:var(--bg-accent)':''}"><span class="tgrip" data-k="n" data-i="${n.id}" title="Segure e arraste para mudar a ordem" aria-label="Mover nota">${ic('grip',18)}</span><span style="flex:1;min-width:0;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(n.t||'Sem título')}</span>${n.h?`<span title="Aparece na página principal" style="display:flex;padding:2px">${ic('home',16,'var(--text-accent)')}</span>`:''}<span data-a="npin" data-i="${n.id}" style="display:flex;padding:2px" aria-label="Fixar no topo">${ic('pin',18,n.p?BLU:'var(--text-muted)')}</span></div>`});
  return r.length?h:'<p class="sm" style="margin:8px 0">Nenhuma nota encontrada.</p>'}
function vNotas(){
  const n=S.no&&D.notas.find(x=>x.id===S.no&&!x.x);
  let h=`<p class="h1" style="margin-bottom:10px">Notas</p><div class="np ${n?'e':'l'}"><div class="cd2 nlist"><input class="f2" id="sq" type="text" placeholder="Buscar nas notas" value="${esc(S.q)}" style="margin-bottom:8px!important"><div id="nl">${nlist()}</div><div style="margin-top:10px">${bt('nnew',null,'Nova nota','','plus')}</div><p class="sm" style="font-size:11px;margin:8px 0 0">Notas fixadas ficam no topo.</p></div>`;
  if(n){h+=`<div class="cd2 ncard"><div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">${bt('nback',null,'Voltar','phn','chevron-left')}<span style="flex:1"></span>${bt('nhome',n.id,'Hoje',n.h?'sa':'','home')}${bt('npin',n.id,n.p?'Desafixar':'Fixar',n.p?'sa':'','pin')}${bt('ndel',null,'Excluir','dg','trash')}</div>`;
    if(S.nd)h+=`<div class="cd2" style="border-color:var(--border-danger);margin-bottom:10px;display:flex;align-items:center;gap:10px"><span style="flex:1;font-size:13px">Excluir esta nota?</span>${bt('ndelok',null,'Excluir','dg')}${bt('ndelno',null,'Cancelar')}</div>`;
    h+=`<input class="f2" id="ntt" type="text" placeholder="Título" value="${esc(n.t)}" style="font-weight:500;margin-bottom:8px!important"><textarea class="f2" id="ntc" rows="14" placeholder="Escreva aqui">${esc(n.c)}</textarea><div style="margin-top:10px">${bt('nsave',null,'Salvar nota','sa','check')}</div></div>`}
  else h+='<div class="cd2 ncard" style="min-height:240px;display:flex;align-items:center;justify-content:center"><span class="sm">Selecione uma nota ou crie uma nova.</span></div>';
  return h+'</div>'}

/* planilha */
let W={},FIT=false;
function mw(txt,size,weight){const s=$('#msr'),ref=document.querySelector('.in.r')||document.body,cs=getComputedStyle(ref);s.style.fontFamily=cs.fontFamily;s.style.fontSize=size+'px';s.style.fontWeight=weight||400;s.textContent=txt;return s.getBoundingClientRect().width}
function fitW(k){
  const cs=live(D.contas),R=calc(),cw=mw('0',13);let w=0;
  if(k==='t')return 86;
  if(k==='k')return 46;
  if(k==='c'){cs.forEach(c=>{w=Math.max(w,mw(c.n,13))});return Math.max(170,Math.min(380,Math.ceil(w+22+4+8+18)))}
  if(k==='v'){cs.forEach(c=>{w=Math.max(w,mw(dueTxt(c),12))});return Math.max(84,Math.ceil(w+2*cw+22))}
  let wi=0;cs.forEach(c=>{wi=Math.max(wi,mw(nf(c.v[k]||0),13,500))});const r=R[k]||{e:0,so:0,d:0,sd:0};
  wi=Math.max(wi,mw(nf(r.e),14),mw(nf(r.so),12),mw(nf(r.d+r.pf),13));
  const n1=wi+2*cw+12+8+24+4,n2=mw(nf(r.sd),16,500)+cw+34+8,n3=Math.max(mw(nf(r.pg),12),mw(nf(r.d-r.pg),12),mw(nf(r.pf),12))+36;
  return Math.max(124,Math.ceil(Math.max(n1,n2,n3)))}
function fitAll(){colKeys().forEach(k=>{W[k]=UI.w[k]||fitW(k)});applyW()}
function growW(k){if(UI.w[k])return;const w=fitW(k);if(w>(W[k]||0)){W[k]=w;applyW()}}
const colKeys=()=>['t','c','k','v',...rangeM()];
function applyW(){const cols=document.querySelectorAll('#tbl col'),ks=colKeys();let t=0;ks.forEach((k,i)=>{const w=W[k]||124;if(cols[i])cols[i].style.width=w+'px';t+=w});
  const tb=$('#tbl');if(!tb)return;tb.style.width=t+'px';tb.style.setProperty('--l1',(W.t||86)+'px');tb.style.setProperty('--l2',((W.t||86)+(W.c||200))+'px');tb.style.setProperty('--l3',((W.t||86)+(W.c||200)+(W.k||46))+'px')}
const rsz=k=>`<div class="rs" data-k="${k}" title="Arraste para ajustar. Clique duas vezes para ajustar ao conteúdo."></div>`;
const dueTxt=c=>{const d=dueDay(c);return d?pad(d):''};
const cardOfPC=c=>c.pc?D.cards.find(x=>x.id===c.pc&&!x.x):null;
function bumpCard(card,k,dv){const row=cardRow(card);row.v[k]=r2((row.v[k]||0)+dv);if(row.v[k]<=0)delete row.v[k];if(row.o[k]!==undefined){row.o[k]=r2(row.o[k]+dv);if(row.o[k]<=0)delete row.o[k]}touch(row)}
function syncPC(c,k){c.pm=c.pm||{};const old=c.pm[k],card=cardOfPC(c),want=(card&&c.p[k]===1)?r2(c.v[k]||0):0;
  if(!old&&!want)return;if(old&&card&&old[0]===card.id&&old[1]===want)return;
  const nk=addM(k,1);
  if(old){const oc=D.cards.find(x=>x.id===old[0]);if(oc)bumpCard(oc,nk,-old[1]);delete c.pm[k]}
  if(want){bumpCard(card,nk,want);c.pm[k]=[card.id,want]}
  touch(c);syncDom()}
function syncDom(){document.querySelectorAll('input[data-c]').forEach(i=>{if(i===document.activeElement)return;const[cid,k]=i.dataset.c.split('|'),c=D.contas.find(x=>x.id===cid);if(!c)return;const v=c.v[k]||0,t=v?nf(v):'';if(i.value!==t)i.value=t})}
function unwindPC(c){Object.keys(c.pm||{}).forEach(k=>{delete c.p[k];syncPC(c,k)})}
const pk=(c,k)=>c.p[k]===2?YEL:c.p[k]?BLU:RED;
const cyc=(c,k)=>{const p=c.p[k];if(!p)c.p[k]=1;else if(p===1)c.p[k]=2;else delete c.p[k]};
function upd(){const R=calc();
  for(const k of rangeM()){const r=R[k];let e=document.getElementById('an'+k);if(e)e.textContent=nf(r.so);
    e=document.getElementById('ds'+k);if(e)e.textContent=nf(r.d+r.pf);
    e=document.getElementById('sd'+k);if(e){e.textContent=nf(r.sd);e.style.color=r.sd<0?'var(--text-danger)':'var(--text-success)'}
    e=document.getElementById('pg'+k);if(e)e.innerHTML='<div style="color:var(--text-primary)">'+nf(r.d-r.pg)+'</div><div style="color:var(--text-accent);display:flex;justify-content:flex-end;align-items:center;gap:4px">'+ic('circle-check',13,BLU)+nf(r.pg)+'</div><div style="color:var(--pay-out);display:flex;justify-content:flex-end;align-items:center;gap:4px">'+ic('circle-check',13,YEL)+nf(r.pf)+'</div>'}
  document.querySelectorAll('input[data-so]').forEach(i=>{if(i===document.activeElement)return;const r=R[i.dataset.so];if(r){const t=nf(r.so);if(i.value!==t)i.value=t}});
  const m=$('#phs');if(m){const r=R[mk(today())];if(r)m.textContent=rs(r.sd)}}
function vPlan(){
  const R=calc(),M=rangeM(),cur=mk(today()),cs=orderC();
  let h=`<div class="tc"><span>Tom de cinza das linhas de conta</span><input type="range" min="0" max="24" step="1" value="${UI.tone}" data-t="1" aria-label="Tom de cinza das linhas"><span id="tv" style="min-width:30px">${UI.tone}%</span>${bt('trst',null,'Padrão','sm3')}</div>`;
  h+='<div class="mx" id="mx"><table id="tbl"><colgroup>'+colKeys().map(()=>'<col>').join('')+'</colgroup><thead><tr><th class="stk c0">'+origBtn()+'</th><th class="l stk c1">Conta'+sarr('n')+rsz('c')+'</th><th class="stk kc" title="Cartão de crédito em que a conta cai todo mês">'+ic('ic-cartao',15,'var(--text-muted)')+'</th><th class="l stk c2">Venc.'+sarr('v')+rsz('v')+'</th>';
  M.forEach(k=>{h+=`<th class="mo${k===cur?' cur':''}">${mlab(k)}${k===cur?' · atual':''}<span class="mdel" data-a="mdel" data-i="${k}" role="button" aria-label="Excluir mês" title="Excluir este mês">${ic('trash',13)}</span>${rsz(k)}</th>`});
  h+='</tr></thead><tbody><tr class="hl"><td colspan="4" class="l lab stk cs" style="font-size:12px;background:var(--surface-1)">Saldo remanescente</td>';
  M.forEach(k=>{h+=`<td><div class="cl2"><input class="in r" style="font-size:12px!important" data-so="${k}" value="${nf(R[k].so)}" inputmode="decimal" aria-label="Saldo remanescente" title="${R[k].ov?'Valor digitado por você. Apague para voltar ao cálculo automático (saldo total do mês anterior).':'Calculado: saldo total do mês anterior. Digite para ajustar.'}"><span class="ck${R[k].ov?'':' gh'}" title="Valor digitado por você">${ic('pencil',15,'var(--text-secondary)')}</span></div></td>`});
  h+='</tr><tr class="hl"><td colspan="4" class="l lab stk cs" style="font-weight:500;font-size:14px;background:var(--surface-1)">+ Entrada do mês</td>';
  M.forEach(k=>{h+=`<td><div class="cl2"><input class="in r en" data-e="${k}" value="${R[k].e?nf(R[k].e):''}" placeholder="0,00" inputmode="decimal" aria-label="Entrada do mês"><span class="ck gh">${ic('circle',18)}</span></div></td>`});
  h+='</tr>';
  cs.forEach(c=>{const conf=S.dd===c.id,col=rowCol(c),cd=cardOf(c);
    h+=`<tr class="${conf?'dl':'ac2'}" data-r="${c.id}"><td class="ac stk c0"><div class="acr"><div class="grip" data-i="${c.id}" title="Arraste para mover a linha" aria-label="Mover linha">${ic('grip',16)}</div><span class="cfgb" data-a="pk" data-i="${c.id}" role="button" aria-label="Ícone, cor e valor fixo" title="Ícone, cor e valor fixo">${ic('settings',16)}</span><div class="tr" data-a="del" data-i="${c.id}" role="button" aria-label="Excluir conta">${ic('trash',16)}</div></div></td>`;
    if(conf)h+=`<td class="l stk c1"><div class="cn" style="gap:6px;padding:0 8px"><span style="font-size:12px;color:var(--text-danger);flex:1">Excluir esta conta?</span><span class="mb" data-a="delok" data-i="${c.id}" role="button">Sim</span><span class="mb" data-a="delno" role="button">Não</span></div></td>`;
    else h+=`<td class="l stk c1"><div class="cn"><span class="dw" data-a="pk" data-i="${c.id}" role="button" aria-label="Ícone, cor e valor fixo" title="Ícone, cor e valor fixo">${iconDot(c,col,17)}</span><input class="in" data-n="${c.id}" value="${esc(c.n)}" aria-label="Nome da conta"></div></td>`;
    h+=`<td class="stk kc">${pcChip(c)}</td>`;
    h+=`<td class="l stk c2"><div class="vcell${dueDay(c)?'':' none'}" data-a="vp" data-i="${c.id}" role="button" aria-label="Dia do vencimento" title="Escolher o dia do vencimento">${dueDay(c)?pad(dueDay(c)):'--'}</div></td>`;
    M.forEach(k=>{const v=c.v[k]||0,pg=!!c.p[k];h+=`<td><div class="cl2"><input class="in r ${pg?'pg':'up'}" data-c="${c.id}|${k}" value="${v?nf(v):''}" placeholder="0,00" inputmode="decimal" aria-label="Valor"><span class="ck" data-a="pd" data-i="${c.id}|${k}" role="button" aria-label="Alternar: a pagar, pago desta conta, pago de outra conta" title="Clique: a pagar → pago desta conta (azul) → pago por fora (amarelo, não desconta)">${ic(pg?'circle-check':'circle',18,pk(c,k))}</span></div></td>`});
    h+='</tr>'});
  h+='</tbody><tfoot class="ft"><tr><td colspan="4" class="l lab stk cs" style="background:var(--surface-1)">− Despesas do mês</td>';
  M.forEach(k=>{h+=`<td class="num" id="ds${k}" style="color:var(--text-danger)"></td>`});
  h+='</tr><tr><td colspan="4" class="l lab stk cs" style="font-weight:500;background:var(--surface-1)">= Saldo total</td>';
  M.forEach(k=>{h+=`<td class="num sd" id="sd${k}"></td>`});
  h+='</tr><tr><td colspan="4" class="l lab sm stk cs" style="background:var(--surface-1);line-height:1.55;padding-top:6px;padding-bottom:6px"><div style="color:var(--text-primary)">A pagar</div><div style="color:var(--text-accent);display:flex;align-items:center;gap:4px">'+ic('circle-check',13,BLU)+'Pago, sai do saldo ou entra no cartão</div><div style="color:var(--pay-out);display:flex;align-items:center;gap:4px">'+ic('circle-check',13,YEL)+'Pago por fora</div></td>';
  M.forEach(k=>{h+=`<td class="pgl" id="pg${k}"></td>`});
  h+=`</tr></tfoot></table><div id="mxs"></div></div><div class="ab2" data-a="cadd" role="button">${ic('plus',14)} Nova conta</div><div class="ab2" data-a="addm" role="button">${ic('calendar-plus',14)} Novo mês</div>`;
  h+='<div class="lg"><span>Arraste a borda do cabeçalho para mudar a largura. Dois cliques na borda ajustam ao conteúdo.</span></div>';
  return h}
function vPhone(){
  const R=calc(),M=rangeM(),k=S.fm2,r=R[k]||{e:0,so:0,d:0,sd:0,pg:0},cs=orderC(),first=k<=M[0],last=k>=M[M.length-1];
  let h=`<div style="display:flex;align-items:center;gap:4px;margin-bottom:8px">${ibt('fm',-1,'chevron-left','Mês anterior')}<span style="flex:1;text-align:center;font-size:15px;font-weight:500">${MESL[+k.slice(5)-1]} ${k.slice(0,4)}</span>${ibt('fm',1,'chevron-right','Próximo mês')}${ibt('fcol',null,S.fc?'chevron-down':'chevron-up',S.fc?'Mostrar resumo':'Recolher resumo')}</div>`;
  if(!S.fc){const p=r.pg,dm=r.d||1;
    h+=`<div class="cd2" style="padding:8px 12px"><div class="cl"><span>Saldo remanescente${r.ov?' <small style="color:var(--text-warning)">(ajustado)</small>':''}</span><input class="in r" style="width:110px" type="text" inputmode="decimal" data-so="${k}" value="${nf(r.so)}"></div><div class="cl" style="border-top:1px solid var(--box-soft)"><span>+ Entrada do mês</span><input class="in r" style="width:110px" type="text" inputmode="decimal" data-e="${k}" value="${r.e?nf(r.e):''}" placeholder="0,00"></div><div class="cl" style="border-top:1px solid var(--box-soft)"><span>− Despesas do mês</span><span style="color:var(--text-danger)">${rs(r.d+r.pf)}</span></div><div class="cl" style="border-top:.5px solid var(--border-strong);font-weight:500"><span>= Saldo total</span><span style="color:${r.sd<0?'var(--text-danger)':GRN};font-size:16px">${rs(r.sd)}</span></div></div><p class="sm" style="font-size:11px;margin:0 0 8px">O saldo total deste mês passa para o mês seguinte.</p><div style="height:6px;background:var(--surface-1);border-radius:3px;margin-bottom:4px"><div style="height:6px;width:${Math.max(0,Math.min(100,Math.round(p/dm*100)))}%;background:var(--text-accent);border-radius:3px"></div></div><p class="sm" style="font-size:11px;margin:0 0 6px"><span style="color:var(--text-primary)">A pagar ${rs(r.d-p)}</span> · <span style="color:var(--text-accent)">Pago ${rs(p)}</span>${r.pf?` · <span style="color:var(--pay-out)">Por fora ${rs(r.pf)}</span>`:''}</p>`}
  h+=`<div class="sg" style="margin-bottom:8px;align-items:center"><span class="sm" style="font-size:12px">Ordenar:</span>${bt('fsort','n','A–Z'+(S.fs&&S.fs.k==='n'?(S.fs.d<0?' ↓':' ↑'):''),'sm3'+(S.fs&&S.fs.k==='n'?' sa':''))}${bt('fsort','v','Vencimento'+(S.fs&&S.fs.k==='v'?(S.fs.d<0?' ↓':' ↑'):''),'sm3'+(S.fs&&S.fs.k==='v'?' sa':''))}${bt('fsort','orig','Original','sm3'+(S.fs?'':' '))}</div><div class="sg" style="margin-bottom:6px">${bt('conta-new',null,'Conta','sm3','plus')}${bt('addm',null,'Novo mês','sm3','calendar-plus')}${bt('mdel',k,'Excluir mês','sm3 dg','trash')}<span style="flex:1"></span>${bt('fedit',null,S.fe?'Pronto':'Editar','sm3'+(S.fe?' sa':''),'pencil')}</div><div>`;
  cs.forEach(c=>{const v=c.v[k]||0,pg=!!c.p[k],dd=dueDay(c),col=rowCol(c);
    h+=`<div class="rw2" style="gap:8px;padding:8px 0;cursor:default"><span data-a="pd" data-i="${c.id}|${k}" style="display:flex">${ic(pg?'circle-check':'circle',22,pk(c,k))}</span><div style="flex:1;min-width:0;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;${pg?'color:var(--text-secondary)':''}"><span data-a="pk" data-i="${c.id}" role="button" style="display:inline-flex;vertical-align:middle;margin-right:6px">${iconDot(c,col,18)}</span>${esc(c.n)}</div><span style="flex:0 0 auto;transform:scale(.85)">${pcChip(c)}</span><span style="flex:0 0 auto;font-size:10px;white-space:nowrap;color:${dd?'var(--text-secondary)':'var(--text-warning)'}">${dd?pad(dd):'--'}</span>`;
    if(S.fe)h+=ibt('mup',c.id,'chevron-up','Subir','sm2')+ibt('mdn',c.id,'chevron-down','Descer','sm2')+ibt('conta-edit',c.id,'pencil','Editar conta','sm2');
    else h+=`<input class="in r ${v>0?(pg?'pg':'up'):''}" style="width:84px" data-c="${c.id}|${k}" value="${v?nf(v):''}" placeholder="0,00" inputmode="decimal">`;
    h+='</div>'});
  return h+'</div>'}
function vCart(){
  const cards=live(D.cards),tot=cards.reduce((a,c)=>a+usedOf(c),0),cur=mk(today());
  let h=`<div class="mini" style="display:inline-block;margin-bottom:12px">Limite usado (todos os cartões): <b style="font-weight:500;font-size:15px">${rs(tot)}</b></div><div class="g2">`;
  cards.forEach(c=>{const row=D.contas.find(x=>!x.x&&x.card===c.id),fat=row?(row.v[cur]||0):0;
    h+=`<div class="cd2"><div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><span class="dot" style="background:${ccol(c)};width:13px;height:13px"></span><b style="font-weight:500;font-size:14px;flex:1">${esc(c.n)}</b><span class="sm">usado ${rs(usedOf(c))}</span></div><p style="margin:0 0 10px;font-size:13px">Fatura de ${mlab(cur)}: <b style="font-weight:500">${rs(fat)}</b></p><div style="display:flex;gap:12px;align-items:center"><span class="sm">Fecha dia</span><input class="f2" data-cc="${c.id}" type="number" min="1" max="31" value="${c.close}" style="width:70px;text-align:center"><span class="sm">Vence dia</span><input class="f2" data-cd="${c.id}" type="number" min="1" max="31" value="${c.due}" style="width:70px;text-align:center"></div></div>`});
  return h+`</div><div class="cd2" style="margin-top:14px"><p class="sm" style="margin:0 0 6px">Compra no dia do fechamento entra na</p><div class="sg">${bt('cr','atual','Fatura atual',S.cr==='atual'?'sa':'')}${bt('cr','prox','Próxima',S.cr==='prox'?'sa':'')}</div><p class="sm" style="font-size:11px;margin:8px 0 0">"Usado" soma as faturas e parcelas do mês atual em diante. Confira o dia de fechamento de cada cartão no app do banco.</p></div>`}
function vFin(){
  const R=calc(),r=R[mk(today())];
  let h=`<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px"><div><p class="h1">Finanças</p><p class="sm dk" style="margin:2px 0 0">Edite qualquer valor, mesmo de conta já paga: o saldo recalcula e os outros aparelhos recebem a mudança.</p></div><div class="mini">Saldo total de ${mlab(mk(today()))}: <b style="font-weight:500" id="phs">${r?rs(r.sd):''}</b></div></div>`;
  h+=`<div class="sg" style="margin-bottom:12px">${bt('fsub','plan',isPh()?'Mês':'Planilha',S.fsub==='plan'?'sa':'')}${bt('fsub','cart','Cartões',S.fsub==='cart'?'sa':'')}${S.fsub==='cart'?bt('lhopen',null,'Histórico de lançamentos','','history'):''}</div>`;
  return h+(S.fsub==='cart'&&S.lh?modalLH():'')+(S.fsub==='plan'?(isPh()?vPhone():vPlan()):vCart())}
/* ===== Medicações ===== */
const MR={d:'Diário',w:'Semanal',q:'Quinzenal',m:'Mensal'};
const dmy=s=>{const[a,b,c]=s.split('-');return c+'/'+b};
function lastOcc(m,t){const s=m.s||t;if(t<s)return null;
  if(m.r==='m'){const sd=+s.slice(8),y=+t.slice(0,4),mo=+t.slice(5,7);
    let d=Math.min(sd,dim(y,mo)),c=y+'-'+pad(mo)+'-'+pad(d);
    if(c>t){const py=mo===1?y-1:y,pm=mo===1?12:mo-1;d=Math.min(sd,dim(py,pm));c=py+'-'+pad(pm)+'-'+pad(d)}
    return c<s?s:c}
  const n=m.r==='w'?7:m.r==='q'?14:1,diff=Math.round((pd(t)-pd(s))/864e5);
  return addD(s,Math.floor(diff/n)*n)}
function nextOcc(m,t){const l=lastOcc(m,t);if(!l)return m.s;if(m.r==='d')return addD(t,1);
  if(m.r==='m'){const sd=+(m.s||t).slice(8);let y=+l.slice(0,4),mo=+l.slice(5,7)+1;if(mo>12){mo=1;y++}return y+'-'+pad(mo)+'-'+pad(Math.min(sd,dim(y,mo)))}
  return addD(l,m.r==='w'?7:14)}
function medList(){const t=today();
  return live(D.meds).map(m=>{const due=lastOcc(m,t);return{m,due,taken:!!(due&&(m.g||{})[due]),late:!!due&&due<t,next:nextOcc(m,t)}})
   .sort((a,b)=>(a.m.h||'')<(b.m.h||'')?-1:(a.m.h||'')>(b.m.h||'')?1:String(a.m.n).localeCompare(String(b.m.n)))}
const medRow=(x,cp)=>{const m=x.m,ok=x.taken;
  return `<div class="rw2" style="cursor:default" data-tr="${m.id}"><span data-a="msdose" data-i="${m.id}" role="button" aria-label="${ok?'Desmarcar dose':'Marcar dose como tomada'}" style="display:flex;cursor:pointer;padding:4px">${ok?ic('circle-check',24,GRN):ic('circle',24,'var(--text-muted)')}</span><div style="flex:1;min-width:0"><div style="font-size:14px;${ok?'color:var(--text-secondary);text-decoration:line-through':''}">${esc(m.n)}</div><div class="sm" style="font-size:12px">${m.h||'--:--'} · ${MR[m.r]||'Diário'}${!ok&&x.late?` · <span style="color:var(--text-danger)">atrasada, era ${dmy(x.due)}</span>`:''}${ok&&m.r!=='d'?` · próxima ${dmy(x.next)}`:''}</div></div>${cp?'':S.msd===m.id?`<span class="mb" data-a="msdelok" data-i="${m.id}" role="button">Excluir</span><span class="mb" data-a="msdelno" role="button">Não</span>`:`<span data-a="msedit" data-i="${m.id}" role="button" aria-label="Editar" title="Editar" style="display:flex;cursor:pointer;padding:6px">${ic('pencil',17,'var(--text-muted)')}</span><span data-a="msdel" data-i="${m.id}" role="button" aria-label="Excluir" title="Excluir" style="display:flex;cursor:pointer;padding:6px">${ic('trash',17,'var(--text-muted)')}</span>`}</div>`};
function vMed(){
  const f=S.mf,ed=!!S.ms,L=medList(),pend=L.filter(x=>!x.taken&&x.due),done=L.filter(x=>x.taken),fut=L.filter(x=>!x.due);
  const hh=Array.from({length:24},(_,i)=>pad(i)),mm=Array.from({length:12},(_,i)=>pad(i*5));
  const sel=(id,arr,v,lab)=>`<select class="f2" id="${id}" aria-label="${lab}" style="width:auto;min-width:64px">${arr.map(o=>{const k=Array.isArray(o)?o[0]:o,l=Array.isArray(o)?o[1]:o;return `<option value="${k}"${String(k)===String(v)?' selected':''}>${l}</option>`}).join('')}</select>`;
  let h=`<div class="ctr"><p class="h1" style="margin-bottom:10px">Medicações</p><div class="cd2" style="margin-bottom:14px"><p style="font-size:13px;font-weight:500;margin:0 0 8px">${ed?'Editar medicação':'Nova medicação'}</p><input class="f2" id="msn" type="text" placeholder="Nome e dose, ex.: Losartana 50 mg" value="${esc(f.n)}" style="margin-bottom:8px">
  <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px"><span class="sm" style="font-size:12px">Horário</span>${sel('msh',hh,f.h,'Hora')}<span>:</span>${sel('msm',mm,f.m,'Minutos')}${sel('msp',[['d','Diário'],['w','Semanal'],['q','Quinzenal'],['m','Mensal']],f.r,'Repetição')}</div>
  <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><span class="sm" style="font-size:12px">Primeira dose em</span><input class="f2" id="mss" type="date" value="${esc(f.s)}" style="width:auto;min-width:150px"><span style="flex:1"></span>${ed?bt('mscancel',null,'Cancelar'):''}${bt('mssave',null,ed?'Salvar':'Adicionar','sa','plus')}</div><p style="font-size:12px;color:var(--text-danger);margin:6px 0 0">${S.err}</p></div>`;
  h+=`<p class="sm" style="font-weight:500;margin:0 0 2px">${chev('mp')}A tomar (${pend.length})</p>`;
  if(!colp('mp')){if(!pend.length)h+='<p class="sm" style="margin:6px 0 12px">Nenhuma dose pendente.</p>';pend.forEach(x=>{h+=medRow(x)})}
  if(done.length){h+=`<p class="sm" style="font-weight:500;margin:14px 0 2px">${chev('mt')}Tomadas (${done.length})</p>`;if(!colp('mt'))done.forEach(x=>{h+=medRow(x)})}
  if(fut.length){h+=`<p class="sm" style="font-weight:500;margin:14px 0 2px">Ainda não começaram (${fut.length})</p>`;fut.forEach(x=>{h+=`<div class="rw2" style="cursor:default"><div style="flex:1"><div style="font-size:14px">${esc(x.m.n)}</div><div class="sm" style="font-size:12px">${x.m.h} · ${MR[x.m.r]} · começa ${dmy(x.m.s)}</div></div><span data-a="msedit" data-i="${x.m.id}" role="button" style="display:flex;cursor:pointer;padding:6px">${ic('pencil',17,'var(--text-muted)')}</span><span data-a="msdel" data-i="${x.m.id}" role="button" style="display:flex;cursor:pointer;padding:6px">${ic('trash',17,'var(--text-muted)')}</span></div>`})}
  return h+'</div>'}
function medHoje(){const L=medList().filter(x=>x.due);if(!live(D.meds).length)return '';
  const pend=L.filter(x=>!x.taken);
  let h=`<div class="cd2"><p style="font-size:14px;font-weight:500;margin:0 0 ${colp('hm')?0:8}px">${chev('hm')}${ic('pill',16)} Medicações (${pend.length} a tomar)</p>`;
  if(!colp('hm')){if(!L.length)h+='<p class="sm" style="margin:0">Nada para hoje.</p>';L.forEach(x=>{h+=medRow(x,1)})}
  return h+'</div>'}
function medSave(){const f=S.mf,n=(f.n||'').trim();if(!n){S.err='Digite o nome e a dose da medicação';return}S.err='';
  const o={n,h:f.h+':'+f.m,r:f.r,s:f.s||today()};
  if(S.ms){const m=find(D.meds,S.ms);if(m){Object.assign(m,o);touch(m)}}
  else{D.meds.push({id:uid(),...o,g:{}});touch(D.meds[D.meds.length-1])}
  S.ms=null;S.mf={n:'',h:'08',m:'00',r:'d',s:today()}}
/* notificações (só enquanto o app está aberto ou em segundo plano) */
function medNotify(){if(lg('as_ntf_on',0)!==1||typeof Notification==='undefined'||Notification.permission!=='granted')return;
  const t=today(),now=new Date(),hm=pad(now.getHours())+':'+pad(now.getMinutes());let sent=lg('as_ntf',{});let ch=0;
  medList().forEach(x=>{if(!x.due||x.taken||x.due!==t||(x.m.h||'99')>hm)return;const k=x.m.id+'|'+x.due;if(sent[k])return;sent[k]=1;ch=1;
    const o={body:x.m.h+' · '+(MR[x.m.r]||''),tag:k,icon:'icons/icon-192.png',data:{url:'./'}};
    if(navigator.serviceWorker&&navigator.serviceWorker.ready)navigator.serviceWorker.ready.then(r=>r.showNotification('Hora do remédio: '+x.m.n,o)).catch(()=>{try{new Notification('Hora do remédio: '+x.m.n,o)}catch(e){}});
    else{try{new Notification('Hora do remédio: '+x.m.n,o)}catch(e){}}});
  if(ch){const keep={};Object.keys(sent).forEach(k=>{if(k.split('|')[1]>=addD(t,-7))keep[k]=1});ls('as_ntf',keep)}}
setInterval(()=>{try{medNotify()}catch(e){}},30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){try{medNotify()}catch(e){}}});
document.addEventListener('input',e=>{const id=e.target&&e.target.id;if(!id||id.slice(0,2)!=='ms')return;const k={msn:'n',msh:'h',msm:'m',msp:'r',mss:'s'}[id];if(k){S.mf[k]=e.target.value;}});

/* CAC: habitualidades de tiro */
const HL=['Livro','App','Sistema'];
function vCac(){const t=today(),f=S.hf||(S.hf={d:t,l:'Sistema'}),ed=!!S.he,L=live(D.hab).slice().sort((a,b)=>a.d<b.d?1:a.d>b.d?-1:0);
  const val=(D.cac||{}).val||'',dl=val?Math.round((new Date(val+'T12:00')-new Date(t+'T12:00'))/864e5):null;
  const st=dl===null?'<span class="sm">Informe a data de validade.</span>':dl<0?`<span style="color:var(--text-danger);font-weight:500">Vencido há ${-dl} ${-dl===1?'dia':'dias'}</span>`:`<span style="color:${dl<=90?'var(--text-warning)':'var(--text-success)'};font-weight:500">Faltam ${dl} ${dl===1?'dia':'dias'}</span>`;
  const y=t.slice(0,4),c12=addD(t,-365),nY=L.filter(x=>x.d.slice(0,4)===y).length,n12=L.filter(x=>x.d>c12&&x.d<=t).length;
  let h=`<div class="ctr"><p class="h1" style="margin-bottom:10px">CAC · Habitualidades</p>
  <div class="cd2" style="margin-bottom:14px"><p style="font-size:13px;font-weight:500;margin:0 0 8px">${ic('target',16)} Sócio do clube</p><div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><span class="sm" style="font-size:12px">Renovado até</span><input class="f2" id="cacv" type="date" value="${esc(val)}" style="width:auto;min-width:150px">${st}</div></div>
  <div class="cd2" style="margin-bottom:14px"><p style="font-size:13px;font-weight:500;margin:0 0 8px">${ed?'Editar habitualidade':'Nova habitualidade'}</p><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><span class="sm" style="font-size:12px">Data</span><input class="f2" id="hfd" type="date" value="${esc(f.d)}" style="width:auto;min-width:150px"><span class="sm" style="font-size:12px">Registrado em</span><select class="f2" id="hfl" style="width:auto;min-width:100px">${HL.map(o=>`<option${o===f.l?' selected':''}>${o}</option>`).join('')}</select><span style="flex:1"></span>${ed?bt('hcancel',null,'Cancelar'):''}${bt('hsave',null,ed?'Salvar':'Adicionar','sa','plus')}</div><p style="font-size:12px;color:var(--text-danger);margin:6px 0 0">${S.herr||''}</p></div>
  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">${[['Em '+y,nY],['Últimos 12 meses',n12],['Total',L.length]].map(x=>`<div class="cd2" style="flex:1 1 90px;padding:10px 12px"><div class="sm" style="font-size:12px">${x[0]}</div><div style="font-size:22px;font-weight:500">${x[1]}</div></div>`).join('')}</div>`;
  if(!L.length)h+='<p class="sm">Nenhuma habitualidade registrada.</p>';
  let cy='';L.forEach(x=>{const yy=x.d.slice(0,4);if(yy!==cy){cy=yy;const n=L.filter(z=>z.d.slice(0,4)===yy).length;h+=`<p class="sm" style="font-weight:500;margin:14px 0 2px">${yy} (${n})</p>`}
    const del=S.hd===x.id;
    h+=`<div class="rw2" style="cursor:default${S.he===x.id?';background:var(--bg-accent)':''}"><div style="flex:1;font-size:14px;font-variant-numeric:tabular-nums">${x.d.split("-").reverse().join("/")}</div><span style="font-size:12px;padding:2px 8px;border-radius:6px;border:1px solid var(--border-strong);color:var(--text-secondary)">${esc(x.l||'')}</span>${del?`<span class="sm" style="font-size:12px;margin-left:8px">Excluir?</span>${bt('hdelok',x.id,'Sim')}${bt('hdelno',null,'Não')}`:`<span data-a="hedit" data-i="${x.id}" role="button" aria-label="Editar" style="display:flex;cursor:pointer;padding:6px">${ic('pencil',17,'var(--text-muted)')}</span><span data-a="hdel" data-i="${x.id}" role="button" aria-label="Excluir" style="display:flex;cursor:pointer;padding:6px">${ic('trash',17,'var(--text-muted)')}</span>`}</div>`});
  return h+'</div>'}
document.addEventListener('input',e=>{const id=e.target&&e.target.id;if(id==='hfd')S.hf.d=e.target.value;else if(id==='hfl')S.hf.l=e.target.value});
document.addEventListener('change',e=>{const id=e.target&&e.target.id;if(id==='hfl')S.hf.l=e.target.value;else if(id==='cacv'){D.cac=Object.assign({},D.cac,{val:e.target.value});touch(D.cac);draw()}});
const VIEWS={hoje:vHoje,comp:vComp,agenda:vAgenda,tar:vTar,med:vMed,cac:vCac,notas:vNotas,fin:vFin};
function mConta(id){const c=id&&D.contas.find(x=>x.id===id);
  S.set=0;$('#ov').innerHTML=`<div class="ov"><div class="md"><p style="font-size:16px;font-weight:500;margin:0 0 10px">${c?'Editar conta':'Nova conta'}</p><form data-form="conta"><input type="hidden" name="id" value="${c?c.id:''}"><label class="fl"><small>Nome</small><input class="f2" type="text" name="n" required value="${esc(c?c.n:'')}"></label><label class="fl"><small>Dia do vencimento (1 a 31)</small><input class="f2" type="text" name="d" value="${esc(c?c.d||'':'')}"></label>${c?`<div style="margin-top:10px">${bt('pk',c.id,'Ícone, cor e valor fixo','','pencil')}</div>`:''}<div class="sg" style="justify-content:flex-end;margin-top:12px">${c?bt('conta-del',c.id,'Excluir','dg','trash','style="margin-right:auto"'):''}${bt('setclose',null,'Cancelar')}<button class="bt sa" type="submit">Salvar</button></div></form></div></div>`}

const IC={
cartao:['Cartão de crédito','<path d="M3 5m0 3a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3z"/><path d="M3 10l18 0"/><path d="M7 15l.01 0"/><path d="M11 15l2 0"/>'],
impostos:['Impostos','<path d="M9 14l6 -6"/><path d="M9.5 8.5v.01"/><path d="M14.5 13.5v.01"/><path d="M5 21v-16a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v16l-3 -2l-2 2l-2 -2l-2 2l-2 -2l-3 2"/>'],
aluguel:['Aluguel','<path d="M5 12l-2 0l9 -9l9 9l-2 0"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-7"/><path d="M9 21v-6a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v6"/>'],
condominio:['Condomínio','<path d="M3 21l18 0"/><path d="M9 8l1 0"/><path d="M9 12l1 0"/><path d="M9 16l1 0"/><path d="M14 8l1 0"/><path d="M14 12l1 0"/><path d="M14 16l1 0"/><path d="M5 21v-16a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v16"/>'],
financ:['Financiamento do apartamento','<path d="M3 21l18 0"/><path d="M3 10l18 0"/><path d="M5 6l7 -3l7 3"/><path d="M4 10l0 11"/><path d="M20 10l0 11"/><path d="M8 14l0 3"/><path d="M12 14l0 3"/><path d="M16 14l0 3"/>'],
gas:['Gás','<path d="M12 12c2 -2.96 0 -7 -1 -8c0 3.038 -1.773 4.741 -3 6c-1.226 1.26 -2 3.24 -2 5a6 6 0 1 0 12 0c0 -1.532 -1.056 -3.94 -2 -5c-1.786 3 -2.791 3 -4 2z"/>'],
contador:['Contador','<path d="M4 3m0 2a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2z"/><path d="M8 7m0 1a1 1 0 0 1 1 -1h6a1 1 0 0 1 1 1v1a1 1 0 0 1 -1 1h-6a1 1 0 0 1 -1 -1z"/><path d="M8 14l0 .01"/><path d="M12 14l0 .01"/><path d="M16 14l0 .01"/><path d="M8 17l0 .01"/><path d="M12 17l0 .01"/><path d="M16 17l0 .01"/>'],
energia:['Energia','<path d="M13 3l0 7l6 0l-8 11l0 -7l-6 0l8 -11"/>'],
netcel:['Internet e celular','<g transform="translate(-1.5 3) scale(.62)" stroke-width="3"><path d="M12 18l.01 0"/><path d="M9.172 15.172a4 4 0 0 1 5.656 0"/><path d="M6.343 12.343a8 8 0 0 1 11.314 0"/><path d="M3.515 9.515c4.686 -4.687 12.284 -4.687 17 0"/></g><g transform="translate(11.5 3.5) scale(.6)" stroke-width="3"><path d="M7 4a1 1 0 0 1 1 -1h8a1 1 0 0 1 1 1v16a1 1 0 0 1 -1 1h-8a1 1 0 0 1 -1 -1v-16z"/><path d="M12 17v.01"/></g>'],
internet:['Internet','<path d="M12 18l.01 0"/><path d="M9.172 15.172a4 4 0 0 1 5.656 0"/><path d="M6.343 12.343a8 8 0 0 1 11.314 0"/><path d="M3.515 9.515c4.686 -4.687 12.284 -4.687 17 0"/>'],
celular:['Celular','<path d="M7 4a1 1 0 0 1 1 -1h8a1 1 0 0 1 1 1v16a1 1 0 0 1 -1 1h-8a1 1 0 0 1 -1 -1v-16z"/><path d="M11 4h2"/><path d="M12 17v.01"/>'],
maconica:['Loja maçônica','<path d="M12 3l-6.5 16"/><path d="M12 3l6.5 16"/><circle cx="12" cy="3.6" r="1.2"/><path d="M5 13l7 8l7 -8"/>'],
ml:['Mercado Livre','<path d="M6.331 8h11.339a2 2 0 0 1 1.977 2.304l-1.255 8.152a3 3 0 0 1 -2.966 2.544h-6.852a3 3 0 0 1 -2.965 -2.544l-1.255 -8.152a2 2 0 0 1 1.977 -2.304z"/><path d="M9 11v-5a3 3 0 0 1 6 0v5"/>'],
amazon:['Amazon','<path d="M12 3l8 4.5l0 9l-8 4.5l-8 -4.5l0 -9l8 -4.5"/><path d="M12 12l8 -4.5"/><path d="M12 12l0 9"/><path d="M12 12l-8 -4.5"/><path d="M16 5.25l-8 4.5"/>'],
youtube:['YouTube','<path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0"/><path d="M10 9l5 3l-5 3z"/>'],
filantropia:['Filantropia','<path d="M19.5 12.572l-7.5 7.428l-7.5 -7.428a5 5 0 1 1 7.5 -6.566a5 5 0 1 1 7.5 6.572"/>']};
document.body.insertAdjacentHTML('afterbegin','<svg width="0" height="0" style="position:absolute" aria-hidden="true">'+Object.keys(IC).map(k=>`<symbol id="i-ic-${k}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${IC[k][1]}</symbol>`).join('')+'<symbol id="i-grip" viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></symbol></svg>');
const iconDot=(c,col,sz)=>c.ic&&IC[c.ic]?ic('ic-'+c.ic,sz,col||'var(--text-secondary)'):`<span class="dt" style="${col?'background:'+col:'border:1px dashed var(--text-muted)'}"></span>`;
function moveConta(id,tid,before){
  const l=live(D.contas).sort((a,b)=>(a.i||0)-(b.i||0)),it=l.find(x=>x.id===id);if(!it||id===tid)return;
  l.splice(l.indexOf(it),1);const t=l.findIndex(x=>x.id===tid);if(t<0)return;l.splice(t+(before?0:1),0,it);
  l.forEach((c,n)=>{if(c.i!==n){c.i=n;touch(c)}});FIT=false}
function moveNote(id,tid,before){
  const l=notesSorted(),it=l.find(x=>x.id===id),tg=l.find(x=>x.id===tid);if(!it||!tg||id===tid)return;
  if((it.p||0)!==(tg.p||0)){it.p=tg.p||0;touch(it)}
  l.splice(l.indexOf(it),1);const t=l.indexOf(tg);l.splice(t+(before?0:1),0,it);
  l.sort((a,b)=>(b.p||0)-(a.p||0));
  l.forEach((c,n)=>{if(c.i!==n*10){c.i=n*10;touch(c)}})}
function moveTask(id,tid,before){
  const l=openT(),it=l.find(x=>x.id===id),tg=l.find(x=>x.id===tid);if(!it||!tg||id===tid)return;
  if((it.s||0)!==(tg.s||0)){it.s=tg.s||0;touch(it)}
  l.splice(l.indexOf(it),1);const t=l.indexOf(tg);l.splice(t+(before?0:1),0,it);
  l.sort((a,b)=>(b.s||0)-(a.s||0)||0);
  l.forEach((c,n)=>{if(c.i!==n*10){c.i=n*10;touch(c)}})}
const pcChip=c=>{if(c.pc==='deb')return `<div data-a="pcopen" data-i="${c.id}" role="button" aria-label="Débito automático" title="Débito automático (só identificação)" style="display:flex;align-items:center;justify-content:center;height:28px;margin:0 auto;border-radius:6px;font-size:11px;font-weight:600;cursor:pointer;width:34px;background:var(--bg-tertiary,#8881);color:var(--text-secondary);border:1px solid var(--border-strong)">Deb</div>`;const cd=cardOfPC(c),col=cd?(cd.c||CCOL[cd.id]||'#888'):'';return `<div data-a="pcopen" data-i="${c.id}" role="button" aria-label="Cartão em que a conta cai" title="${cd?'Cai no cartão '+esc(cd.n)+' ao dar o check azul':'Sem cartão (Pix ou boleto). Clique para escolher um cartão'}" style="display:flex;align-items:center;justify-content:center;height:28px;margin:0 auto;border-radius:6px;font-size:11px;font-weight:600;cursor:pointer;${cd?`background:${col}22;color:${col};border:1px solid ${col}77;width:34px`:'color:var(--text-muted);width:34px'}">${cd?cd.id.toUpperCase().slice(0,2):'—'}</div>`};
function modalPC(){
  const c=S.pcm&&D.contas.find(x=>x.id===S.pcm&&!x.x);if(!c)return '';
  const rows=live(D.cards).map(cd=>{const col=cd.c||CCOL[cd.id]||'#888';return `<div class="rw2" data-a="pcset" data-i="${c.id}|${cd.id}" role="button" style="padding:10px 6px;cursor:pointer;gap:10px"><span style="width:14px;height:14px;border-radius:50%;background:${col};flex:none"></span><span style="flex:1;font-size:14px">${esc(cd.n)}</span>${c.pc===cd.id?ic('circle-check',20,GRN):''}</div>`}).join('');
  return `<div class="ov"><div class="md" style="width:min(360px,94vw)"><p style="font-size:16px;font-weight:500;margin:0 0 2px">${esc(c.n)}</p><p class="sm" style="margin:0 0 10px">Cartão em que esta conta cai. Ao dar o check azul, o valor entra na fatura do mês seguinte desse cartão, em vez de descontar do saldo.</p>${rows}<div class="rw2" data-a="pcset" data-i="${c.id}|deb" role="button" style="padding:10px 6px;cursor:pointer;gap:10px"><span style="width:14px;height:14px;border-radius:50%;background:var(--text-muted);flex:none"></span><span style="flex:1;font-size:14px">Débito automático (só identificação)</span>${c.pc==='deb'?ic('circle-check',20,GRN):''}</div><div class="rw2" data-a="pcset" data-i="${c.id}|" role="button" style="padding:10px 6px;cursor:pointer;gap:10px"><span style="width:14px;height:14px;border-radius:50%;border:1.5px solid var(--text-muted);flex:none"></span><span style="flex:1;font-size:14px">Nenhum (Pix ou boleto)</span>${c.pc?'':ic('circle-check',20,GRN)}</div><div class="sg" style="justify-content:flex-end;margin-top:12px">${bt('pcclose',null,'Fechar')}</div></div></div>`}
function modalVP(){
  const c=S.vp&&D.contas.find(x=>x.id===S.vp&&!x.x);if(!c)return '';const cd=cardOf(c),cur=dueDay(c);
  let g='';for(let n=1;n<=31;n++)g+=`<div class="dgb${cur===n?' on':''}" data-a="vday" data-i="${c.id}|${n}" role="button">${pad(n)}</div>`;
  return `<div class="ov"><div class="md" style="width:min(340px,94vw)"><p style="font-size:16px;font-weight:500;margin:0 0 2px">Dia do vencimento</p><p class="sm" style="margin:0 0 10px">${esc(c.n)}${cd?' · muda também o vencimento do cartão':''}</p><div class="dg7">${g}</div><div class="sg" style="justify-content:flex-end;margin-top:12px">${cd?'':bt('vnone',c.id,'Sem data')}${bt('vclose',null,'Fechar')}</div></div></div>`}
function modalPK(){
  const c=S.pk&&D.contas.find(x=>x.id===S.pk&&!x.x);if(!c)return '';
  const cols=PAL.map(p=>`<span class="sw${c.c===p?' on':''}" data-a="setc" data-i="${c.id}" data-c="${p}" style="background:${p}" role="button"></span>`).join('')+`<span class="sw" data-a="setc" data-i="${c.id}" data-c="" role="button" aria-label="Sem cor">${ic('x',12)}</span>`;
  const ics=Object.keys(IC).map(k=>`<span class="ib${c.ic===k?' on':''}" data-a="seti" data-i="${c.id}" data-c="${k}" title="${IC[k][0]}" role="button" aria-label="${IC[k][0]}">${ic('ic-'+k,22,rowCol(c)||'var(--text-primary)')}</span>`).join('')+`<span class="ib${c.ic?'':' on'}" data-a="seti" data-i="${c.id}" data-c="" title="Sem ícone" role="button" aria-label="Sem ícone">${ic('x',18,'var(--text-muted)')}</span>`;
  return `<div class="ov"><div class="md" style="width:min(420px,94vw)"><p style="font-size:16px;font-weight:500;margin:0 0 10px">${esc(c.n)}</p><p class="sm" style="margin:0 0 6px">Ícone</p><div class="ig">${ics}</div><p class="sm" style="margin:12px 0 6px">Cor</p><div class="sg" style="gap:8px">${cols}</div><p class="sm" style="margin:14px 0 6px">Valor fixo</p><div class="sg" style="flex-wrap:nowrap;align-items:center"><span class="sm" style="white-space:nowrap">A partir de</span><select class="f2" id="fxm" style="width:auto">${rangeM().map(k=>`<option value="${k}"${k===(S.pks||mk(today()))?' selected':''}>${mlab(k)}</option>`).join('')}</select></div><div class="sg" style="flex-wrap:nowrap;margin-top:6px"><input class="f2" id="fx" type="text" inputmode="decimal" placeholder="0,00" value="${c.fx?nf(c.fx):''}" style="text-align:right">${bt('fixo',null,'Aplicar','sa')}</div><p class="sm" style="font-size:11px;margin:6px 0 0">${S.pkm||'Troca o valor do mês escolhido e de todos os seguintes, e vale também para os meses novos. Meses já pagos não mudam. Depois, cada mês continua editável à mão. Dica: antes de abrir aqui, clique no valor do mês em que quer começar.'}</p><div class="sg" style="justify-content:flex-end;margin-top:12px">${bt('pkclose',null,'Fechar')}</div></div></div>`}
const applyTheme=()=>{const t=lg('as_theme','auto');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t;else document.documentElement.removeAttribute('data-theme')};
let SX=0,DEF=null,SPX=0,FR=(v=>v==='all'?'all':'mes')(lg('as_fr','mes')),FMO=lg('as_fmo','');
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone;
function instUi(){const b=$('#inst');if(b)b.hidden=!DEF||standalone()}
addEventListener('beforeinstallprompt',e=>{e.preventDefault();DEF=e;instUi();if(S.set)draw()});
addEventListener('appinstalled',()=>{DEF=null;instUi();if(S.set)draw()});
function tabsHtml(){return TB.map(t=>`<div class="tbn${S.t===t[0]?' on':''}" data-a="tab" data-i="${t[0]}" role="button">${ic(t[1],16)}${t[2]}</div>`).join('')}
function applyTone(){const a=$('#app');a.style.setProperty('--t1',UI.tone+'%');a.style.setProperty('--t2',(UI.tone+6)+'%');const v=$('#tv');if(v)v.textContent=UI.tone+'%'}
function autoCheck(){const t=today(),k=mk(t),dn=+t.slice(8,10);let ch=0;
  live(D.contas).forEach(c=>{if(!c.pc||c.card)return;const dd=dueDay(c);if(!dd||dd>dn)return;c.ac=c.ac||{};if(c.ac[k]||c.p[k]||!(c.v[k]>0))return;c.ac[k]=1;c.p[k]=1;touch(c);syncPC(c,k);ch=1});return ch}
function draw(){try{autoCheck()}catch(e){}
  const mx=$('#mx');if(mx)SX=mx.scrollLeft;
  const nt=$('#nt'),ntv=nt?nt.value:'';
  $('#tabs').innerHTML=tabsHtml();$('#bnav').innerHTML=tabsHtml();
  $('#main').innerHTML=VIEWS[S.t]();applyTone();
  $('#ov').innerHTML=modalRD()||modalMD()||modalPK()||modalPC()||modalVP()||modalSet();
  if(S.t==='fin'&&S.fsub==='plan'&&!isPh()){upd();if(!FIT){FIT=true;fitAll();const th=document.querySelector('th.cur'),m2=$('#mx');if(th&&m2&&!SX){SX=Math.max(0,th.offsetLeft-(W.t+W.c+W.k+W.v)-4);const tb=$('#tbl'),need=SX-(tb.offsetWidth-m2.clientWidth);if(need>0)SPX=tb.offsetWidth+need}}else applyW();const m2=$('#mx'),sp=$('#mxs');if(sp&&SPX)sp.style.left=SPX+'px';if(m2)m2.scrollLeft=SX}
  else if(S.t==='fin')upd();
  if(nt&&$('#nt'))$('#nt').value=ntv;
  instUi();setSt()}
function softRender(){const a=document.activeElement;if(a&&/INPUT|TEXTAREA|SELECT/.test(a.tagName)&&$('#main').contains(a)){return}if(S.set||S.rd)return;draw()}
function go(t){dropEmpty();S.t=t;ls('as_tab',t);S.no=null;S.nd=0;S.te=null;S.ok='';S.gm=0;resetForm();S.rd='';SPX=0;S.dd=null;S.set=0;S.md=null;if(t==='hoje')S.hd=0;if(t==='comp')S.fm='e';if(t==='fin')FIT=false;SX=0;draw();scrollTo(0,0)}
function resetForm(){S.ne=0;S.nerr='';S.ee='';S.ed='';S.nh='';S.nm='00';S.nn='';S.ni='';S.nr='none';S.nu=''}
function dropEmpty(){if(!S.no)return;const n=D.notas.find(x=>x.id===S.no);if(n&&!n.t&&!n.c){if(n.u){n.x=1;touch(n)}else D.notas.splice(D.notas.indexOf(n),1)}}
function addTask(){const el=$('#nt'),v=el?el.value.trim():'';if(!v){S.err='Digite o nome da tarefa';return}S.err='';const t={id:uid(),n:v,l:S.tl==='Todas'?'Geral':S.tl,d:0,s:0,i:Math.max(0,...live(D.tarefas).map(x=>x.i??0))+10};D.tarefas.push(t);touch(t)}
function saveEv(){
  const nv=S.nn.trim();
  if(!nv){S.nerr='Digite o nome do compromisso';return false}
  const eo=S.ee&&D.eventos.find(x=>x.id===S.ee);let end='';const k=eo?(S.ed||eo.s):S.sel;
  if(S.nr!=='none'&&S.nu.replace(/\s/g,'')){const u=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(S.nu.replace(/\s/g,''));
    if(!u||+u[2]>12||+u[2]<1||+u[1]<1||+u[1]>31){S.nerr='Data final no formato dd/mm/aaaa';return false}
    end=u[3]+'-'+pad(+u[2])+'-'+pad(+u[1]);if(end<k){S.nerr='A data final precisa ser depois do início';return false}}
  const hh=S.nh===''?'':pad(+S.nh)+':'+S.nm;
  if(eo){Object.assign(eo,{s:k,h:hh,t:nv,d:(S.ni||'').trim(),r:S.nr,e:end});if(S.nr==='none')eo.ex=[];touch(eo);S.sel=k;S.ref=k;resetForm();return true}
  const ev={id:uid(),s:k,h:hh,t:nv,d:(S.ni||'').trim(),r:S.nr,e:end,ex:[]};D.eventos.push(ev);touch(ev);resetForm();return true}
function delEv(key,mode){
  const[date,id]=key.split('|'),e=D.eventos.find(x=>x.id===id);if(!e)return;
  if(mode==='one'&&e.r!=='none')e.ex=[...(e.ex||[]),date];
  else if(mode==='next'&&e.r!=='none'){e.e=addD(date,-1);if(e.e<e.s)e.x=1}
  else e.x=1;
  touch(e);S.rd='';S.dc=''}
function lancar(){
  const g=S.g,amt=pv(g.v);
  if(!g.k){S.gerr='Escolha o cartão';return}
  if(!amt){S.gerr='Digite um valor maior que zero';return}
  const card=D.cards.find(c=>c.id===g.k),n=g.par?g.n:1,tt=(g.par&&g.mode==='par')?r2(amt*n):amt,per=r2(tt/n);
  const ks=faturaKeys(card,pdate(),S.cr==='prox'?'proxima':'atual',n),row=cardRow(card),parts=[];
  ks.forEach((k,i)=>{const v=i===n-1?r2(tt-per*(n-1)):per;row.v[k]=r2((row.v[k]||0)+v);if(row.o[k]!==undefined)row.o[k]=r2(row.o[k]+v);parts.push({id:row.id,k,v})});
  touch(row);const he={id:uid(),t:pdate(),at:nowT(),k:card.id,tot:tt,n,parts};D.lanc.push(he);touch(he);live(D.lanc).sort((a,b)=>(b.at||0)-(a.at||0)).slice(10).forEach(o=>{o.x=1;touch(o)});LAN.push({parts,tot:tt,hid:he.id});
  S.ok=`Lançado no ${card.n}: ${rs(tt)}${n>1?' em '+n+'x':' à vista'}. Fatura de ${ml(ks[0])}. Já somado na planilha.`;
  S.gm=0;S.gerr='';FIT=false}
function undoParts(parts){parts.forEach(p=>{const c=D.contas.find(x=>x.id===p.id);if(!c)return;const nv=r2((c.v[p.k]||0)-p.v);if(nv>0)c.v[p.k]=nv;else delete c.v[p.k];
    if(c.o[p.k]!==undefined){const no=r2(c.o[p.k]-p.v);if(no>0)c.o[p.k]=no;else delete c.o[p.k]}touch(c)})}
function desfazer(){const l=LAN.pop();if(!l)return;undoParts(l.parts);if(l.hid){const e=find(D.lanc,l.hid);if(e&&!e.x){e.x=1;touch(e)}}S.ok='Lançamento desfeito.';FIT=false}
function modalLH(){if(!S.lh)return '';const sel=S.lsel||(S.lsel={}),L=live(D.lanc).slice().sort((a,b)=>(b.at||0)-(a.at||0)),ns=L.filter(x=>sel[x.id]).length;
  const tm=ms=>{const d=new Date(ms);return pad(d.getDate())+'/'+pad(d.getMonth()+1)+' '+pad(d.getHours())+':'+pad(d.getMinutes())};
  let rows=L.map(x=>{const cd=D.cards.find(c=>c.id===x.k)||{n:'?'},col=cd.c||CCOL[cd.id]||'#888',k0=(x.parts[0]||{}).k;return `<div class="rw2" data-a="lsel" data-i="${x.id}" role="button" style="cursor:pointer;gap:10px;padding:9px 4px">${ic(sel[x.id]?'circle-check':'circle',20,sel[x.id]?'var(--text-accent)':'var(--text-muted)')}<div style="flex:1;min-width:0"><div style="font-size:14px;display:flex;align-items:center;gap:6px"><span style="width:10px;height:10px;border-radius:50%;background:${col};flex:none"></span>${esc(cd.n)} · <b style="font-weight:500">${rs(x.tot)}</b>${x.n>1?` em ${x.n}x`:' à vista'}</div><div class="sm" style="font-size:12px">Compra de ${dbr(x.t)}${k0?` · fatura de ${ml(k0)}`:''} · lançado ${tm(x.at)}</div></div></div>`}).join('');
  if(!L.length)rows='<p class="sm" style="margin:10px 0">Nenhum lançamento no histórico.</p>';
  return `<div class="cd2" style="margin-bottom:14px;border-color:var(--border-accent)"><div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:2px"><b style="font-weight:500;font-size:15px">Histórico de lançamentos</b>${ibt('lhclose',null,'x','Fechar')}</div><p class="sm" style="margin:0 0 8px">Os 10 mais recentes. Ao lançar o 11º, o mais antigo sai da lista (a planilha não muda). Toque para selecionar.</p>
  ${L.length?`<div class="sg" style="margin-bottom:6px">${bt('lall',null,ns===L.length?'Limpar seleção':'Selecionar todos')}</div>`:''}<div>${rows}</div>
  ${S.lconf?`<p style="font-size:13px;margin:10px 0 6px">${S.lconf==='undo'?`Desfazer ${ns} ${ns===1?'lançamento':'lançamentos'}? Os valores saem das faturas na planilha.`:`Apagar ${ns} ${ns===1?'item':'itens'} só do histórico? A planilha não muda.`}</p><div class="sg" style="justify-content:flex-end">${bt('lno',null,'Cancelar')}${bt('lok',null,'Confirmar','sa')}</div>`:`<div class="sg" style="justify-content:flex-end;margin-top:10px;flex-wrap:wrap">${ns?bt('lask','del','Apagar do histórico ('+ns+')'):''}${ns?bt('lask','undo','Desfazer na planilha ('+ns+')'):''}</div>`}</div>`}

/* ===== ações ===== */
const find=(a,id)=>a.find(x=>x.id===id);
const A={
  tab:(el,v)=>{go(v);return 1},
  hsave:()=>{const f=S.hf;if(!f.d){S.herr='Escolha a data';return}S.herr='';if(S.he){const x=find(D.hab,S.he);if(x){x.d=f.d;x.l=f.l;touch(x)}}else{D.hab.push({id:uid(),d:f.d,l:f.l});touch(D.hab[D.hab.length-1])}S.he=null;S.hf={d:today(),l:f.l}},
  hedit:(el,v)=>{const x=find(D.hab,v);S.he=v;S.hf={d:x.d,l:x.l||'Sistema'};S.herr='';scrollTo({top:0,behavior:'smooth'})},
  hcancel:()=>{S.he=null;S.hf={d:today(),l:'Sistema'};S.herr=''},
  hdel:(el,v)=>{S.hd=v},hdelno:()=>{S.hd=null},
  hdelok:(el,v)=>{const x=find(D.hab,v);x.x=1;touch(x);S.hd=null;if(S.he===v)A.hcancel()},
  hprev:()=>{S.hd--},hnext:()=>{S.hd++},
  gopen:()=>{S.lh=0;S.gm=1;S.g={k:'',v:'',par:0,n:12,mode:'tot',dia:0};S.gerr='';S.ok=''},
  gclose:()=>{S.gm=0},gcard:(el,v)=>{S.g.k=v;S.gerr=''},gpar:(el,v)=>{S.g.par=+v},gmode:(el,v)=>{S.g.mode=v},gdia:(el,v)=>{S.g.dia=+v},
  glan:()=>lancar(),gundo:()=>desfazer(),
  lhopen:()=>{S.gm=0;S.lh=1;S.lsel={};S.lconf=''},lhclose:()=>{S.lh=0;S.lconf=''},
  lsel:(el,v)=>{if(S.lconf)return 1;S.lsel[v]=!S.lsel[v]},
  lall:()=>{const L=live(D.lanc),all=L.every(x=>S.lsel[x.id]);S.lsel={};if(!all)L.forEach(x=>{S.lsel[x.id]=true})},
  lask:(el,v)=>{S.lconf=v},lno:()=>{S.lconf=''},
  lok:()=>{const ids=Object.keys(S.lsel).filter(k=>S.lsel[k]);ids.forEach(id=>{const e=find(D.lanc,id);if(!e||e.x)return;if(S.lconf==='undo')undoParts(e.parts);e.x=1;touch(e)});
    LAN=LAN.filter(l=>!ids.includes(l.hid));S.lsel={};S.lconf='';FIT=false},
  flt:(el,v)=>{S.fm=v;S.o=''},fr:(el,v)=>{FR=(v==='mes'||v==='all')?v:+v;if(v==='mes'){FMO='';ls('as_fmo','')}ls('as_fr',FR)},open:(el,v)=>{S.o=S.o===v?'':v},fcol:()=>{S.fc=S.fc?0:1},
  ppay:(el,v)=>{const[d,id]=v.split('|'),c=find(D.contas,id);cyc(c,mk(d));touch(c);syncPC(c,mk(d))},
  edel:(el,v)=>{const e=find(D.eventos,v.split('|')[1]);if(e&&e.r&&e.r!=='none'){S.rd=v;S.rch='one';S.dc=''}else if(S.dc===v){delEv(v,'all')}else S.dc=v},
  rdsel:(el,v)=>{S.rch=v},rdno:()=>{S.rd=''},rdok:()=>{delEv(S.rd,S.rch)},
  goto:(el,v)=>{S.sel=v;S.ref=v;S.t='agenda';resetForm()},
  aday:(el,v)=>{S.sel=v;S.ref=v;resetForm()},
  atoday:()=>{S.sel=today();S.ref=today()},avw:(el,v)=>{S.av=v;S.ref=S.sel},
  aprev:()=>{S.ref=S.av==='sem'?addD(S.ref,-7):addM(mk(S.ref),-1)+'-01'},
  anext:()=>{S.ref=S.av==='sem'?addD(S.ref,7):addM(mk(S.ref),1)+'-01'},
  eedit:(el,v)=>{const[d,id]=v.split('|'),e=find(D.eventos,id);if(!e)return;resetForm();S.t='agenda';ls('as_tab','agenda');S.sel=d;S.ref=d;S.ne=1;S.ee=id;S.ed=e.s;S.nh=e.h?String(+e.h.slice(0,2)):'';S.nm=e.h?e.h.slice(3):'00';S.nn=e.t;S.ni=e.d||'';S.nr=e.r||'none';S.nu=e.e?dbr(e.e):'';S.dc='';scrollTo(0,0)},
  enew:()=>{resetForm();S.ne=1},ecancel:()=>{resetForm()},esave:()=>{saveEv()},
  einfo:(el,v)=>{S.ei=S.ei||{};S.ei[v]=!S.ei[v]},
  tl:(el,v)=>{S.tl=v;S.te=null},
  msdose:(el,v)=>{const m=find(D.meds,v),due=lastOcc(m,today());if(!due)return;m.g=m.g||{};m.g[due]=m.g[due]?0:1;const cut=addD(today(),-90);Object.keys(m.g).forEach(k=>{if(k<cut)delete m.g[k]});touch(m)},
  msedit:(el,v)=>{const m=find(D.meds,v);S.ms=v;S.mf={n:m.n,h:(m.h||'08:00').slice(0,2),m:(m.h||'08:00').slice(3,5),r:m.r||'d',s:m.s||today()};S.err=''},
  mscancel:()=>{S.ms=null;S.err='';S.mf={n:'',h:'08',m:'00',r:'d',s:today()}},
  mssave:()=>medSave(),
  msdel:(el,v)=>{S.msd=v},msdelno:()=>{S.msd=null},
  msdelok:(el,v)=>{const m=find(D.meds,v);m.x=1;touch(m);S.msd=null;if(S.ms===v)A.mscancel()},
  ntfon:async()=>{if(typeof Notification==='undefined'){alert('Este navegador não suporta notificações.');return}const p=await Notification.requestPermission();ls('as_ntf_on',p==='granted'?1:0);return},
  ntfoff:()=>{ls('as_ntf_on',0)},
  tdone:(el,v)=>{const t=find(D.tarefas,v);t.d=t.d?0:1;S.te=null;touch(t)},
  tstar:(el,v)=>{const t=find(D.tarefas,v);t.s=t.s?0:1;touch(t)},
  tagopen:(el,v)=>{S.te=S.te===v?null:v},
  tagset:(el,v)=>{const q=v.split('|'),t=find(D.tarefas,q[0]);t.l=q[1];S.te=null;touch(t)},
  clr:()=>{D.tarefas.forEach(t=>{if(!t.x&&t.d){t.x=1;touch(t)}})},
  tadd:()=>addTask(),
  tgc:(el,v)=>{UI.col=UI.col||{};UI.col[v]=!UI.col[v];ls('as_ui',UI)},
  tedit:(el,v)=>{S.tx=v;setTimeout(()=>{const i=$('#tedt');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length)}},0)},
  nhome:(el,v)=>{const n=find(D.notas,v);n.h=n.h?0:1;touch(n)},
  nhopen:(el,v)=>{dropEmpty();S.t='notas';ls('as_tab','notas');S.no=v;S.nd=0;S.te=null},
  nopen:(el,v)=>{dropEmpty();S.no=v;S.nd=0},
  nnew:()=>{dropEmpty();const n={id:uid(),t:'',c:'',p:0,i:Math.min(0,...live(D.notas).map(x=>nkey(x)))-10};D.notas.push(n);S.no=n.id;S.nd=0},
  nback:()=>{dropEmpty();S.no=null},
  npin:(el,v)=>{const n=find(D.notas,v);n.p=n.p?0:1;touch(n)},
  ndel:()=>{S.nd=1},ndelno:()=>{S.nd=0},
  ndelok:()=>{const n=find(D.notas,S.no);if(n){n.x=1;touch(n)}S.no=null;S.nd=0},
  nsave:()=>{dropEmpty();S.no=null;S.nd=0},
  fsub:(el,v)=>{S.fsub=v;SX=0;FIT=false},
  cr:(el,v)=>{S.cr=v},
  trst:()=>{UI.tone=6;ls('as_ui',UI)},
  fm:(el,v)=>{S.fm2=addM(S.fm2,+v)},
  fedit:()=>{S.fe=S.fe?0:1},
  pd:(el,v)=>{const[id,k]=v.split('|'),c=find(D.contas,id);cyc(c,k);touch(c);syncPC(c,k)},
  pcopen:(el,v)=>{S.pcm=v},pcclose:()=>{S.pcm=null},
  pcset:(el,v)=>{const[id,cd]=v.split('|'),c=find(D.contas,id);c.pc=cd||'';touch(c);S.pcm=null;const cm=mk(today());Object.keys(Object.assign({},c.p,c.pm||{})).forEach(k=>{if(k>=cm)syncPC(c,k)});FIT=false},
  fsort:(el,v)=>{if(v==='orig')S.fs=null;else S.fs=(S.fs&&S.fs.k===v)?{k:v,d:-S.fs.d}:{k:v,d:1};FIT=false},
  cadd:()=>{const c={id:uid(),n:'Nova conta',d:'',c:null,card:'',v:{},o:{},p:{},i:Math.max(-1,...D.contas.map(x=>x.i||0))+1};D.contas.push(c);touch(c);FIT=false},
  'conta-new':()=>{mConta(null);return 1},
  'conta-edit':(el,v)=>{mConta(v);return 1},
  'conta-del':(el,v)=>{const c=find(D.contas,v);unwindPC(c);c.x=1;touch(c);S.fe=0;$('#ov').innerHTML='';FIT=false},
  mdel:(el,v)=>{S.md=S.md===v?null:v},mdno:()=>{S.md=null},
  mdok:(el,v)=>{const k=v;D.meses[k]={x:1,u:nowT()};live(D.contas).forEach(c=>{if(c.pm&&c.pm[k]){delete c.p[k];syncPC(c,k)}if(k in c.v||k in c.o||k in c.p){delete c.v[k];delete c.o[k];delete c.p[k];touch(c)}});S.md=null;if(S.fm2===k){const M=rangeM();S.fm2=M.includes(mk(today()))?mk(today()):M[M.length-1]}dirty();FIT=false},
  addm:()=>{const M=rangeM(),last=M[M.length-1],nk=addM(last,1);ensureM(nk).u=nowT();D.meses[nk].e=(D.meses[last]||{}).e||0;
    live(D.contas).forEach(c=>{const nv=c.fx||c.v[last];if(nv){c.v[nk]=nv;c.o[nk]=nv;touch(c)}});S.fm2=nk;dirty();FIT=false},
  del:(el,v)=>{S.dd=v},delno:()=>{S.dd=null},
  delok:(el,v)=>{const c=find(D.contas,v);unwindPC(c);c.x=1;touch(c);S.dd=null;FIT=false},
  pk:(el,v)=>{S.pk=S.pk===v?null:v;S.pkm='';S.pks=(S.lf&&S.lf.id===v)?S.lf.k:mk(today());$('#ov').innerHTML=''},
  setc:(el,v)=>{const c=find(D.contas,v);c.c=el.dataset.c||null;touch(c)},
  theme:(el,v)=>{ls('as_theme',v);applyTheme()},
  seti:(el,v)=>{const c=find(D.contas,v);c.ic=el.dataset.c||null;touch(c)},
  pkclose:()=>{S.pk=null;S.pkm=''},
  vp:(el,v)=>{S.vp=v;$('#ov').innerHTML=''},vclose:()=>{S.vp=null},
  vday:(el,v)=>{const[id,n]=v.split('|'),c=find(D.contas,id),cd=cardOf(c);if(cd){cd.due=+n;touch(cd)}else{c.d=String(+n);touch(c)}S.vp=null;FIT=false},
  vnone:(el,v)=>{const c=find(D.contas,v);c.d='';touch(c);S.vp=null;FIT=false},
  mup:(el,v)=>{const l=live(D.contas).sort((a,b)=>(a.i||0)-(b.i||0)),x=l.findIndex(c=>c.id===v);if(x>0)moveConta(v,l[x-1].id,true)},
  mdn:(el,v)=>{const l=live(D.contas).sort((a,b)=>(a.i||0)-(b.i||0)),x=l.findIndex(c=>c.id===v);if(x>=0&&x<l.length-1)moveConta(v,l[x+1].id,false)},
  fixo:()=>{const c=find(D.contas,S.pk),el=$('#fx'),raw=el?el.value.trim():'',n=raw===''?0:pn(raw),st=($('#fxm')||{}).value||S.pks||mk(today());if(!c)return;S.pks=st;
    if(!n){delete c.fx;let a=0,b=0;rangeM().filter(k=>k>=st).forEach(k=>{if(c.p[k]){b++;return}if(c.v[k]||c.o[k]!==undefined){delete c.v[k];delete c.o[k];a++}});
      touch(c);S.pkm=`Zerado de ${mlab(st)} em diante: ${a} ${a===1?'mês':'meses'}. Os meses anteriores continuam como estão${b?`; ${b} já ${b===1?'pago ficou':'pagos ficaram'} como estava${b===1?'':'m'}`:''}.`;FIT=false;return}
    c.fx=n;let a=0,b=0;rangeM().filter(k=>k>=st).forEach(k=>{if(c.p[k]){b++;return}c.v[k]=n;c.o[k]=n;a++});
    touch(c);S.pkm=`Aplicado de ${mlab(st)} em diante: ${a} ${a===1?'mês':'meses'}${b?`; ${b} já ${b===1?'pago ficou':'pagos ficaram'} como estava${b===1?'':'m'}`:''}.`;FIT=false},
  settings:()=>{S.set=1;S.rd=''},
  setclose:()=>{S.set=0;$('#ov').innerHTML=''},
  sync:async()=>{await push();draw()},
  backup:()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(D,null,1)],{type:'application/json'}));a.download='assistente-backup-'+today()+'.json';a.click()},
  install:async()=>{if(!DEF){return}DEF.prompt();try{await DEF.userChoice}catch(e){}DEF=null;instUi();return 1},
  logout:()=>{CFG={repo:CFG.repo};ls('as_cfg',CFG);ls('as_sha',null);SHA=null;ST='off';S.set=0;loginView();return 1},
  local:()=>{CFG.local=1;ls('as_cfg',CFG);boot2();return 1}
};
const F={
  conta:f=>{const id=f.get('id');let c=id&&find(D.contas,id);if(!c){c={id:uid(),c:null,card:'',v:{},o:{},p:{},i:Math.max(-1,...D.contas.map(x=>x.i||0))+1};D.contas.push(c)}
    c.n=f.get('n').trim();c.d=f.get('d').trim();touch(c);$('#ov').innerHTML='';FIT=false;draw()},
  token:async f=>{const repo=f.get('repo').trim(),tok=f.get('token').trim()||CFG.token;
    if(!tok){$('#seterr').textContent='Cole o token do GitHub.';return}
    try{await testToken(repo,tok)}catch(e){$('#seterr').textContent=e.message;return}
    CFG={...CFG,repo,token:tok,local:0};ls('as_cfg',CFG);SHA=null;ETAG=null;S.set=0;draw();push()},
  login:async f=>{const repo=f.get('repo').trim(),tok=f.get('token').trim();
    try{await testToken(repo,tok)}catch(e){loginView(e.message);return}
    CFG={repo,token:tok};ls('as_cfg',CFG);boot2()}
};
function loginView(err=''){
  $('#tabs').innerHTML='';$('#bnav').innerHTML='';
  $('#main').innerHTML=`<div class="login cd2"><h2 style="margin-bottom:8px;font-weight:500">Assistente</h2><p>Para sincronizar entre seus aparelhos, cole o token do GitHub. Ele fica só neste navegador.</p><ol><li>GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token.</li><li>Repositório: somente <b>assistente-dados</b>. Permissão <b>Contents: Read and write</b>.</li></ol><form data-form="login"><label class="fl"><small>Repositório de dados</small><input class="f2" type="text" name="repo" value="${esc(CFG.repo||'joshpunk-JL/assistente-dados')}"></label><label class="fl"><small>Token</small><input class="f2" type="password" name="token" autocomplete="off" placeholder="github_pat_…" required></label><button class="bt sa" type="submit" style="height:34px">Entrar</button><div class="err">${esc(err)}</div></form><p class="sm" style="margin-top:14px">Sem token o app funciona só neste aparelho. <a href="#" data-a="local" style="color:var(--text-accent)">Usar sem sincronizar</a></p></div>`}

document.addEventListener('click',e=>{
  const el=e.target.closest('[data-a]');
  if(!el){if(e.target.closest('.md'))return;if(S.pk||S.pc||S.vp){S.pk=null;S.pc='';S.pkm='';S.vp=null;draw()}return}
  const a=el.dataset.a,v=el.dataset.i;
  if(el.tagName==='A')e.preventDefault();
  const gv=$('#gv');if(gv)S.g.v=gv.value;
  if(a!=='edel')S.dc='';
  if(a!=='pchoose')S.pc='';
  if(!['pk','setc','seti','fixo'].includes(a)){S.pk=null;S.pkm=''}
  const fn=A[a];if(!fn)return;
  const r=fn(el,v);if(r===1)return;
  Promise.resolve(r).then(()=>{if(a!=='sync'&&a!=='backup')draw()})});
document.addEventListener('submit',e=>{const f=e.target.closest('form[data-form]');if(!f)return;e.preventDefault();F[f.dataset.form]?.(new FormData(f),f)});
document.addEventListener('input',e=>{
  const el=e.target,d=el.dataset,id=el.id;
  if(d.t){UI.tone=+el.value;ls('as_ui',UI);applyTone();return}
  if(d.c){const[cid,k]=d.c.split('|'),c=find(D.contas,cid),n=pn(el.value);
    if(c.o[k]===undefined)c.o[k]=r2(c.v[k]||0);
    if(n)c.v[k]=n;else delete c.v[k];
    if(c.pc||c.pm)syncPC(c,k);
    el.classList.toggle('pg',!!c.p[k]&&n>0);el.classList.toggle('up',!c.p[k]&&n>0);touch(c);upd();return}
  if(d.e){const m=ensureM(d.e);m.e=pn(el.value);m.u=nowT();dirty();upd();return}
  if(d.so){const m=ensureM(d.so),raw=el.value.trim();m.a=raw===''?null:pn(raw);m.u=nowT();dirty();upd();return}
  if(d.n){const c=find(D.contas,d.n);c.n=el.value;touch(c);return}
  if(d.d){const c=find(D.contas,d.d);c.d=el.value;touch(c);return}
  if(d.cc||d.cd){const c=find(D.cards,d.cc||d.cd),v=parseInt(el.value,10);if(v>=1&&v<=31){if(d.cc)c.close=v;else c.due=v;touch(c)}return}
  if(id==='nvn'){S.nn=el.value;S.nerr=''}
  if(id==='nve'){S.nu=el.value;S.nerr=''}
  if(id==='nvi'){S.ni=el.value}
  if(id==='nt'&&S.err){S.err='';draw()}
  if(id==='ntt'){const n=find(D.notas,S.no);n.t=el.value;touch(n);$('#nl').innerHTML=nlist()}
  if(id==='ntc'){const n=find(D.notas,S.no);n.c=el.value;touch(n)}
  if(id==='sq'){S.q=el.value;$('#nl').innerHTML=nlist()}
  if(id==='gv'){S.g.v=el.value;S.gerr='';const ge=$('#ge');if(ge)ge.textContent='';$('#gp').innerHTML=gpHtml()}});
function tedCommit(ok){if(!S.tx)return;const t=find(D.tarefas,S.tx),i=$('#tedt');S.tx=null;if(ok&&t&&i){const v=i.value.trim();if(v&&v!==t.n){t.n=v;touch(t)}}draw()}
document.addEventListener('focusout',e=>{if(e.target.id==='tedt')tedCommit(true)});
document.addEventListener('keydown',e=>{if(e.target.id!=='tedt')return;if(e.key==='Enter'){e.preventDefault();tedCommit(true)}else if(e.key==='Escape'){e.preventDefault();tedCommit(false)}});
document.addEventListener('change',e=>{
  const id=e.target.id;
  if(id==='nvd'){S.ed=e.target.value;return}
  if(id==='frm'){if(e.target.value){FR='mes';FMO=e.target.value;ls('as_fr',FR);ls('as_fmo',FMO);S.o='';draw()}return}
  if(id==='frs'){if(e.target.value){FR=+e.target.value;ls('as_fr',FR);S.o='';draw()}return}
  if(id==='fxm'){S.pks=e.target.value;S.pkm='';return}
  if(id==='nvr'){S.nr=e.target.value;draw();return}
  if(id==='nvh'){S.nh=e.target.value;S.nerr='';if(S.nh==='')S.nm='00';draw();return}
  if(id==='nvm'){S.nm=e.target.value;return}
  if(id==='gn'){S.g.n=+e.target.value;$('#gp').innerHTML=gpHtml()}});
document.addEventListener('focusin',e=>{const d=e.target.dataset;if(d&&d.c){const[id,k]=d.c.split('|');S.lf={id,k}}});
document.addEventListener('focusout',e=>{
  const el=e.target,d=el.dataset;if(!d)return;
  if(d.c){const[cid,k]=d.c.split('|'),c=find(D.contas,cid);el.value=c.v[k]?nf(c.v[k]):'';if(S.fsub==='plan'&&!isPh())growW(k)}
  if(d.e){const m=D.meses[d.e];el.value=m&&m.e?nf(m.e):'';growW(d.e)}
  if(d.so){upd();const R=calc();el.value=nf(R[d.so].so)}
  if(d.n)growW('c');
  if(d.d)growW('v');
  setTimeout(()=>{if(S.t==='fin'||S.t==='notas'){/* mantém */}},0)});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&(S.set||S.rd||S.pk||S.vp||$('#ov').innerHTML)){S.set=0;S.rd='';S.pk=null;S.vp=null;S.md=null;$('#ov').innerHTML='';return}
  if(e.target.id==='nt'&&e.key==='Enter'){addTask();draw();$('#nt')?.focus()}
  if(e.target.dataset&&(e.target.dataset.c||e.target.dataset.e||e.target.dataset.so)&&e.key==='Enter')e.target.blur()});
document.addEventListener('mousedown',e=>{
  const el=e.target;if(!el.classList||!el.classList.contains('rs'))return;
  e.preventDefault();const k=el.dataset.k,x0=e.clientX,w0=W[k]||124;
  const mv=ev=>{W[k]=Math.max(50,w0+ev.clientX-x0);applyW()};
  const up=()=>{document.removeEventListener('mousemove',mv);document.removeEventListener('mouseup',up);UI.w[k]=W[k];ls('as_ui',UI)};
  document.addEventListener('mousemove',mv);document.addEventListener('mouseup',up)});
let DT=null;
S.mf={n:'',h:'08',m:'00',r:'d',s:today()};S.ms=null;S.msd=null;
document.addEventListener('click',e=>{if(e.target.closest&&e.target.closest('.tgrip')){e.stopPropagation();e.preventDefault()}},true);
const clrDt=()=>document.querySelectorAll('[data-tr].dropt,[data-tr].dropb').forEach(t=>t.classList.remove('dropt','dropb'));
document.addEventListener('pointerdown',e=>{const g=e.target.closest&&e.target.closest('.tgrip');if(!g)return;e.preventDefault();DT={id:g.dataset.i,k:g.dataset.k||'t',t:null,top:true};try{g.setPointerCapture(e.pointerId)}catch(x){}document.body.classList.add('dragging')});
document.addEventListener('pointermove',e=>{if(!DT)return;const el=document.elementFromPoint(e.clientX,e.clientY),r0=el&&el.closest('[data-tr]');clrDt();DT.t=null;
  if(r0&&r0.dataset.tr!==DT.id){const r=r0.getBoundingClientRect(),top=e.clientY<r.top+r.height/2;r0.classList.add(top?'dropt':'dropb');DT.t=r0.dataset.tr;DT.top=top}});
const endDt=ok=>{if(!DT)return;const d=DT;DT=null;document.body.classList.remove('dragging');clrDt();if(ok&&d.t){(d.k==='n'?moveNote:moveTask)(d.id,d.t,d.top);draw()}};
document.addEventListener('pointerup',()=>endDt(true));document.addEventListener('pointercancel',()=>endDt(false));
let DR=null;
const clrDrop=()=>document.querySelectorAll('tr.dropt,tr.dropb').forEach(t=>t.classList.remove('dropt','dropb'));
document.addEventListener('pointerdown',e=>{const g=e.target.closest&&e.target.closest('.grip');if(!g)return;e.preventDefault();if(S.fs)return;DR={id:g.dataset.i,t:null,top:true};try{g.setPointerCapture(e.pointerId)}catch(x){}document.body.classList.add('dragging')});
document.addEventListener('pointermove',e=>{if(!DR)return;const el=document.elementFromPoint(e.clientX,e.clientY),tr=el&&el.closest('tr[data-r]');clrDrop();DR.t=null;
  if(tr&&tr.dataset.r!==DR.id){const r=tr.getBoundingClientRect(),top=e.clientY<r.top+r.height/2;tr.classList.add(top?'dropt':'dropb');DR.t=tr.dataset.r;DR.top=top}});
const endDrag=(ok)=>{if(!DR)return;const d=DR;DR=null;document.body.classList.remove('dragging');clrDrop();if(ok&&d.t){moveConta(d.id,d.t,d.top);draw()}};
document.addEventListener('pointerup',()=>endDrag(true));document.addEventListener('pointercancel',()=>endDrag(false));
document.addEventListener('dblclick',e=>{const el=e.target;if(!el.classList||!el.classList.contains('rs'))return;const k=el.dataset.k;delete UI.w[k];ls('as_ui',UI);W[k]=fitW(k);applyW()});
matchMedia('(max-width:760px)').addEventListener('change',()=>{if($('#main').innerHTML)draw()});
addEventListener('online',()=>push());addEventListener('offline',()=>setSt('off'));
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&CFG.token)lg('as_dirty',0)?push():pull()});
setInterval(()=>{if(!document.hidden&&CFG.token&&!busy)lg('as_dirty',0)?push():pull()},60000);

function boot2(){FIT=false;draw();if(CFG.token)push()}
(function boot(){
  if('serviceWorker' in navigator&&(location.protocol==='https:'||location.hostname==='localhost'))navigator.serviceWorker.register('sw.js').catch(()=>{});
  if(!CFG.token&&!CFG.local){loginView();setSt();return}
  boot2()
})();
