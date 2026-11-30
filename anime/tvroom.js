function first(n,s){const a=n?n.select(s):[];return a.length?a[0]:null}
const mangayomiSources=[{id:1230463291,name:"티비룸",lang:"ko",baseUrl:"https://tvroom49.org",version:"1.0.52",isNsfw:!1,itemType:1,isManga:!1,},],USER_AGENT="Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36",CATEGORIES=[["드라마","드라마"],["영화","영화"],["TV예능","TV예능"],["음악프로","음악프로"],["애니","애니"],["시사다큐","시사/다큐"],],text=(t,e)=>String((e?first(t,e):t)?.text||"").replace(/\s+/g," ").trim(),attr=(t,e)=>String(t?.attr(e)||"").trim();
// 보안 확인 화면 알아보기(Cloudflare·AWS) — 이 저장소는 자동 통과하지 않고 사용자가 웹뷰로 통과하도록 안내만 함
// 1.0.46: "challenge-platform" 만으로는 판단하지 않음 — Cloudflare 가 정상 화면에도 감시용 스크립트(/cdn-cgi/challenge-platform/scripts/…)를
// 끼워 넣어, 웹뷰로 통과한 뒤에도 정상(HTTP 200) 목록을 보안 확인으로 잘못 봤음. 진짜 확인 화면에만 있는 chl_page·cf_chl_opt 등으로
const SEC_RE = /<title>\s*Just a moment|id=["']cf-chl|challenge-platform\/h\/[^"']*chl_page|cf_chl_opt|awswaf|AwsWafIntegration|gokuProps/i;
function secIs(code, body) {
    code = Number(code); body = String(body || "");
    // 정상 응답에 작품 목록·작품 화면이 보이면 보안 확인이 아님
    if (code === 200 && (/episode-list|detail-pic/.test(body) || (/v-item/.test(body) && /\/video\//.test(body)))) return false;
    if (SEC_RE.test(body)) return true;
    if (code === 202 && body.length < 3000) return true;
    return code === 403 && (body.length < 30000 || /cloudflare|cf-ray/i.test(body));
}
function secKind(code, body) {
    body = String(body || "");
    return /awswaf|AwsWaf|gokuProps/i.test(body) || Number(code) === 202 ? "AWS 보안 확인" : /Just a moment|cf-chl|chl_page|cf_chl/i.test(body) ? "Cloudflare 보안 확인" : "접근 막힘";
}
class DefaultExtension extends MProvider{get supportsLatest(){return!0;}pref(t){try{return String(new SharedPreferences().get(t)||"");}catch(t){return"";}}get baseUrl(){const t=this.pref("base_url").trim().replace(/\/+$/,"");if(!t)return this.source.baseUrl;if(!/^https?:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[0-9]{1,5})?$/i.test(t))throw new Error("http:// 또는 https://로 시작하는 사이트 주소를 입력해 주세요.",);return t;}get client(){return(this._client||(this._client=new Client({timeout:20,connectTimeout:8})));}getHeaders(t){const e=/^https?:\/\/[^/?#]+/i.exec(String(t||""))?.[0]||this.baseUrl;return{"User-Agent":USER_AGENT,Referer:e+"/"};}getSourcePreferences(){return[{key:"relay_url",editTextPreference:{title:"열쇠 중계 서버 주소",summary:"비워 두면 기본 서버를 씁니다. 서버가 안 되면 자동으로 기존 방식으로 재생합니다.",value:"",dialogTitle:"열쇠 중계 서버 주소",dialogMessage:"https:// 로 시작하는 주소 (끝의 / 는 없어도 됩니다)"}},{key:"base_url",editTextPreference:{title:"사이트 주소",summary:"주소가 바뀌면 새 주소를 넣어 주세요. 비워 두면 기본 주소를 씁니다.",value:"",dialogTitle:"사이트 주소",dialogMessage:"예: https://tvroom46.org/",},},];}path(t,e=!1){let r=String(t).trim().replace(/^https?:\/\/[^/]+(?=\/)/i,"").replace(/&amp;/g,"&").split(/[?#]/)[0];try{r=decodeURIComponent(r);}catch(t){}const s=/^\/video\/([^/]+?)(?:\/([^/]+?))?\/?$/.exec(r);if(!s||(e&&!s[2]))throw new Error(e?"올바른 회차 주소가 아닙니다.":`잘못된 작품 주소입니다: ${t}`,);return{slug:s[1],episode:s[2]||"",series:`/video/${s[1]}`};}encode(t){return String(t).replace(/[^\x00-\x7f]+/g,(t)=>encodeURIComponent(t));}async html(t){const e=this._pageClient||(this._pageClient=new Client({timeout:20,connectTimeout:8,followRedirects:!1,useDartHttpClient:!0,}));let r;for(let s=0;s<6&&((r=await e.get(this.baseUrl+this.encode(t),this.getHeaders())),[301,302,303,307,308].includes(r.statusCode));s++){let e=String(Object.entries(r.headers||{}).find(([t])=>"location"===t.toLowerCase(),)?.[1]||"",);if(/^[\x00-\xff]*$/.test(e))try{e=decodeURIComponent([...e].map((t)=>"%"+t.charCodeAt(0).toString(16).padStart(2,"0")).join(""),);}catch(t){}if(((t=e.startsWith(this.baseUrl+"/")?e.slice(this.baseUrl.length):e),!/^\/(?!\/)/.test(t))){const o=(/^https?:\/\/[^/?#]+/i.exec(e)||[""])[0].toLowerCase().replace(/^http:/,"https:").replace("://www.","://"),x=new Error("티비룸 주소가 바뀐 것 같아요"+(o?" ("+o.replace("https://","")+")":"")+". 새 주소를 확인하지 못했어요 — 잠시 뒤 다시 열거나, 웹뷰에서 열리는 주소를 검색창에 붙여 넣어 주세요.");x.moved=o;throw x};}if(secIs(r.statusCode,r.body)){const U=this.baseUrl+this.encode(t);throw new Error(secKind(r.statusCode,r.body)+" 화면이 왔어요. 오른쪽 위 지구본(웹뷰)으로 한 번 열어 통과한 뒤 다시 불러오세요. [HTTP "+r.statusCode+" · "+U.replace(/^https?:\/\//,"").split("?")[0].slice(0,50)+"]")}if(200!==r.statusCode)throw new Error(`사이트 요청에 실패했습니다 (HTTP ${r.statusCode}).`);return r.body;}async document(t){return new Document((await this.html(t)).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,"",),).body;}cards(t){const e=new Map();for(const r of[...t.select(".v-item"),...t.select(".search-result-item"),]){const t=first(r,"a[href]");let s;try{s=this.path(attr(t,"href")).series;}catch(t){continue;}const i=first(r,"img"),n=attr(t,"aria-label")||text(r,".v-item-title")||text(r,".title")||attr(i,"alt");if(!n||e.has(s))continue;const a=attr(i,"data-src")||attr(i,"src");e.set(s,{name:n,link:s,imageUrl:/^https?:\/\//i.test(a)?a:"",});}return[...e.values()];}async listing(t,e){if(!Number.isSafeInteger(e)||e<1)throw new Error("올바른 목록 페이지가 아닙니다.");const r=await this.document(`${t}?page=${e}`),s=this.cards(r),i=Math.max(0,...r.select("a.page-link[href]").map((t)=>Number(/[?&]page=(\d+)/.exec(attr(t,"href"))?.[1]||0)),);return{list:s,hasNextPage:s.length>0&&i>e};}getPopular(t){return this.listing("/video/드라마",t);}async getLatestUpdates(t){return 1!==t?{list:[],hasNextPage:!1}:{list:this.cards(await this.document("/")),hasNextPage:!1};}search(t,e,r){const s=String(t||"").trim();if(s)return this.listing(`/search/${encodeURIComponent(s)}`,e);const i=(r||[]).find((t)=>"category"===t.type);return this.listing(`/video/${i?.values?.[i.state]?.value||"드라마"}`,e);}getFilterList(){return[{type_name:"HeaderFilter",name:"검색어가 있으면 분류는 무시됩니다"},{type_name:"SelectFilter",type:"category",name:"분류",state:0,values:CATEGORIES.map(([t,e])=>({type_name:"SelectOption",name:e,value:t,})),},];}async getDetail(t){const{series:e}=this.path(t),r=await this.document(e),s=text(r,".episode-list a.episode-item-active"),i=text(r,"h1"),n=text(r,".play-box-side .detail-title strong")||(s&&i.endsWith(` - ${s}`)?i.slice(0,-s.length-3):i).trim();if(!n)throw new Error("작품 정보를 찾지 못했습니다. WebView에서 접속을 확인하세요.",);const a=[],o=new Set();for(const t of r.select(".episode-list a.episode-item")){let e;try{const r=this.path(attr(t,"href"),!0);e=`${r.series}/${r.episode}`;}catch(t){continue;}const r=text(t);if(!r)continue;if(o.has(e)){const k=a.findIndex((x)=>x.url===e);if(k>=0)a.splice(k,1);}o.add(e);const s=/(\d{2})(\d{2})(\d{2})$/.exec(r),i=s&&s[2]>=1&&s[2]<=12&&s[3]>=1&&s[3]<=31;a.push({name:r,url:e,dateUpload:i?String(Date.UTC(2e3+Number(s[1]),s[2]-1,Number(s[3]))):null,});}if(!a.length)throw new Error("회차 목록을 찾지 못했습니다.");const c={};for(const t of r.select(".detail-info-row"))c[text(t,".detail-info-row-side").replace(/:$/,"")]=t.select("a").map((t)=>text(t)).filter(Boolean);const l=first(r,".detail-pic img"),h=attr(l,"data-src")||attr(l,"src"),u=(c["출연"]||[]).join(", ");return{name:n,link:e,imageUrl:/^https?:\/\//.test(h)?h:"",description:text(r,".detail-desc")+(u?`\n출연: ${u}`:""),author:(c["감독"]||[]).join(", "),genre:[...(c["장르"]||[]),...(c["국가"]||[])],status:5,chapters:a,};}async getVideoList(t){const{series:e,episode:r}=this.path(t,!0),s=await this.document(`${e}/${r}`),i=attr(s.selectFirst("iframe#view_iframe"),"src");if(!/^https:\/\//.test(i))throw new Error("재생 정보를 찾지 못했습니다. WebView에서 회차 페이지를 확인하세요.",);const n=i.replace(/^(https?:\/\/[^/]+).*/,"$1"),a={"User-Agent":USER_AGENT,Referer:n+"/",Origin:n,Accept:"*/*",},o=await this.client.get(i,{"User-Agent":USER_AGENT,Referer:this.baseUrl+"/",});if(200!==o.statusCode)throw new Error(`플레이어 페이지 요청에 실패했습니다 (HTTP ${o.statusCode}).`,);const c=/https?:\/\/[^"'\s<>\\]+\/stream\/m3u8\/[^"'\s<>\\]+/.exec(String(o.body).replace(/\\\//g,"/"),)?.[0];if(!c)throw new Error("영상 주소(m3u8)를 찾지 못했습니다.");const l=await this.client.get(c,a);if(200!==l.statusCode||!/^#EXTM3U/.test(String(l.body).trim()))throw new Error("재생 목록을 받지 못했습니다. 회차를 다시 열어 주세요.");const h={...a},u=/#EXT-X-KEY:[^\n]*URI="(https?:\/\/[^"]+)"/.exec(l.body)?.[1];if(u){const t=await this.client.get(u,a);if(200!==t.statusCode)throw new Error(`재생 키를 받지 못했습니다 (HTTP ${t.statusCode}).`);h["X-Hls-Key"]=this.unscramble(t.body)}if("function"!=typeof createHlsProxyUrl)throw new Error("재생용 HLS 프록시를 사용할 수 없습니다.",);let pd="",pu0=c;try{const abs=(b,x)=>/^https?:\/\//.test(x)?x:x.startsWith("/")?b.replace(/^(https?:\/\/[^/]+).*/,"$1")+x:b.replace(/[?#].*$/,"").replace(/[^/]*$/,"")+x;const first=(b)=>String(b).split(/\r?\n/).map((z)=>z.trim()).find((z)=>z&&!z.startsWith("#"));let pu=c,pb=String(l.body),seg=first(pb);if(seg&&/\.m3u8|\/m3u8/i.test(seg.split("?")[0])){pu=abs(c,seg);const v=await this.client.get(pu,a);pb=String(v.body);seg=first(pb)}pd=pb;pu0=pu;if(seg){const su=abs(pu,seg),cands=[[n+"/",n],[i,n],[this.baseUrl+"/",this.baseUrl],["",""]];let sc=0,tried=[];for(const [rf,og] of cands){const hh={"User-Agent":USER_AGENT,Accept:"*/*",Range:"bytes=0-15"};if(rf)hh.Referer=rf;if(og)hh.Origin=og;let cd=0;try{const rr=await this.client.get(su,hh);cd=Number(rr.statusCode);}catch(_){cd=-1}tried.push(cd);if(cd>0&&cd<400){sc=cd;for(const o of[a,h]){if(rf)o.Referer=rf;else delete o.Referer;if(og)o.Origin=og;else delete o.Origin}break}}if(!sc&&tried.every((z)=>z>=400))throw new Error("영상 조각을 받지 못했습니다 [HTTP "+tried.join("/")+" · "+su.replace(/^https?:\/\//,"").slice(0,50)+"]")}}catch(e){if(/영상 조각/.test(String(e&&e.message)))throw e}let gUrl=c;const rb=(this.pref("relay_url").trim()||"https://wbeb0fd3053.k8293d9725b.workers.dev").replace(/\/+$/,"");if(/^https:\/\//.test(rb)&&pd&&h["X-Hls-Key"]){try{const rp=await this.client.post(rb+"/api/p",{"Content-Type":"application/json"},{playlist:String(pd),base:pu0,key:h["X-Hls-Key"]});const rj=JSON.parse(String(rp.body||"{}"));if(Number(rp.statusCode)===200&&rj.path){gUrl=rb+rj.path}}catch(e){}}const g=await createHlsProxyUrl(gUrl,h);if("string"!=typeof g||!/^http:\/\/127\.0\.0\.1:\d+\//.test(g))throw new Error("HLS 프록시를 시작하지 못했습니다.",);return[{url:g,originalUrl:c,quality:"자동 (HLS)",headers:a}];}unscramble(t){const e=String(t||"");if(16===e.length&&!/^[A-Za-z0-9+/=\s]+$/.test(e))return hex(bytesOf(e));let r;try{r=JSON.parse(String.fromCharCode(...base64Bytes(e)));}catch(t){r=null;}const s=r?.rule,i=s?.segment_sizes,n=s?.permutation,a=Number(s?.noise_length||0);if(!Array.isArray(i)||!Array.isArray(n)||n.length!==i.length||[...n].sort((t,e)=>t-e).some((t,e)=>t!==e))throw new Error("지원하지 않는 재생 키 형식입니다.");const o=base64Bytes(String(r.encrypted_key||"")),c=new Array(n.length);let l=0;i.forEach((t,e)=>{(c[n[e]]=o.slice(l,l+t)),(l+=t+a);});const h=c.flat();if(h.length!==(Number(s.key_length)||16)||l>o.length)throw new Error("재생 키를 복원하지 못했습니다.");return hex(h);}}
function bytesOf(t){const e=[];for(let r=0;r<t.length;r++)e.push(255&t.charCodeAt(r));return e;}function hex(t){return t.map((t)=>t.toString(16).padStart(2,"0")).join("");}function base64Bytes(t){const e=String(t).replace(/-/g,"+").replace(/_/g,"/").replace(/[^A-Za-z0-9+/]/g,""),r=[];let s=0,i=0;for(const t of e)(i=(i<<6)|"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".indexOf(t,)),(s+=6),s>=8&&((s-=8),r.push((i>>s)&255),(i&=(1<<s)-1));return r;}const TVROOM_BASE_HTML=DefaultExtension.prototype.html;const SOURCE_KEY="tvroom";(function(P,k){const S=mangayomiSources[0],R="https://raw.githubusercontent.com/insid0909-max/my-ext/main/",D=k==='tvroom'?/^https:\/\/(?:www\.)?tvroom\d*\.org$/i:/^https:\/\/(?:www\.)?tvwiki\d+\.net$/i,C=CATEGORIES,T=k==='tvwiki'?SORTS:[['시간순','시간순'],['인기순','인기순']],RG=k==='tvroom'?[['전체','전체'],['한국','한국'],['외국','해외']]:[],F=P.getFilterList,H=P.html,Q=P.search,G=P.getDetail,N=P.document,U=P.getPopular,V=P.getLatestUpdates;const read=(a,d='')=>{try{return String(new SharedPreferences().getString(k+'_'+a,d)||d)}catch(_){return d}},save=(a,v)=>{try{new SharedPreferences().setString(k+'_'+a,String(v))}catch(_){}},rule=a=>{const v=read(a).split(',').map(Number);return(v.length===2||v.length===3)&&v.every((n,i)=>Number.isInteger(n)&&n>=0&&n<[C.length,Math.max(T.length,1),Math.max(RG.length,1)][i])?v:null},state=(f,t)=>Number((f||[]).find(x=>x.type===t)?.state)||0;Object.defineProperty(P,'baseUrl',{configurable:true,get(){const v=this.pref('base_url').trim().replace(/\/+$/,'');if(v&&!D.test(v))throw Error('해당 사이트의 https 주소를 입력해 주세요.');return v||this._origin||(D.test(read('auto_domain'))?read('auto_domain'):S.baseUrl)}});P.site=async function(){if(this.pref('base_url').trim()||this._resolved)return this.baseUrl;this._resolved=true;try{const r=await this.client.get(R+'domains.json',{}),d=JSON.parse(r.body).domains?.[k],u=String(d?.baseUrl||d||'').replace(/\/+$/,'');if(r.statusCode===200&&D.test(u)){this._origin=u;save('auto_domain',u)}}catch(_){}if(k==='tvwiki')try{const r=await this.client.get('https://tvwiki.store/',{}),u=/https:\/\/(?:www\.)?tvwiki\d+\.net/i.exec(String(r.body))?.[0];if(r.statusCode===200&&D.test(u)){this._origin=u;save('auto_domain',u)}}catch(_){}return this.baseUrl};P.html=async function(path){await this.site();try{return await H.call(this,path)}catch(e){const s=String(e.message||e);if(/451/.test(s))throw Error('HTTP 451: 법적 사유로 접근이 제한되었습니다. 차단을 우회하지 않습니다.');if(/WebView|인증|403|503/.test(s))throw Error('웹뷰에서 사이트 접속·인증을 직접 확인해 주세요.');if(!this.pref('base_url').trim()&&!/HTTP \d+/.test(s)){const m=/^(https:\/\/(?:www\.)?tv(?:room|wiki))(\d+)(\.(?:net|org))$/.exec(this.baseUrl);if(m)for(let n=1;n<=3;n++){const u=m[1]+(+m[2]+n)+m[3];try{const r=await this.client.get(u+'/',this.getHeaders(u+'/'));if(r.statusCode===200&&/v-item|episode-list|bo_v_|ep-link/.test(String(r.body))){this._origin=u;save('auto_domain',u);return await H.call(this,path)}}catch(_){}}}throw Error('사이트 요청 실패. 현재 주소를 확인하고 새 주소를 검색창에 붙여 넣거나 설정에 직접 지정해 주세요.')}};P.document=async function(path){const d=await N.call(this,path);this._docs=this._docs||new Map();this._docs.set(String(path).split(/[?#]/)[0],d);if(this._docs.size>8)this._docs.delete(this._docs.keys().next().value);return d};P._listRule=function(a,page){return k==='tvwiki'?this.listing('/'+C[a[0]][0]+'?sst='+T[a[1]][0]+'&page='+page,page):this.listing('/video/'+C[a[0]][0]+'/'+RG[a[2]||0][0]+'/'+T[a[1]||0][0],page)};P._refresh=async function(){if(Date.now()-Number(read('notes_at','0'))<3600000)return;try{const[a,b]=await Promise.all([this.client.get(R+'index.json',{}),this.client.get(R+'changelog.json',{})]);if(a.statusCode===200){const v=JSON.parse(a.body).find(x=>x.id===S.id)?.version;if(v)save('version',v)}if(b.statusCode===200)save('notes',JSON.stringify(JSON.parse(b.body).items?.[k]||[]));save('notes_at',Date.now())}catch(_){}};P.getPopular=async function(p){await this._refresh();const a=rule('pop_rule');return a?this._listRule(a,p):U.call(this,p)};P.getLatestUpdates=async function(p){await this._refresh();const a=rule('latest_rule');return a?this._listRule(a,p):V.call(this,p)};P.search=async function(q,p,f){q=String(q||'').trim();const m=/^(?:https?:\/\/)?((?:www\.)?(?:tvroom\d*\.org|tvwiki\d+\.net))(\/[^#]*)?(?:#.*)?$/i.exec(q);if(m){const u='https://'+m[1].toLowerCase();if(!D.test(u))throw Error('이 확장의 사이트 주소가 아닙니다.');if(this.pref('base_url').trim()&&u!==this.baseUrl)throw Error('직접 지정 주소가 우선입니다. 설정의 주소를 비운 뒤 다시 적용해 주세요.');const r=await this.client.get(u+'/',this.getHeaders(u+'/'));if(r.statusCode!==200||!/v-item|episode-list|bo_v_|ep-link/.test(String(r.body)))throw Error('사이트 화면을 확인하지 못했습니다. 웹뷰로 확인해 주세요.');this._origin=u;this._resolved=true;save('auto_domain',u);const path=m[2]||'/';if(path==='/')return this.getPopular(p);if(k==='tvroom'&&C.some(x=>path==='/video/'+x[0]))return this.listing(path,p);try{const t=this.path(path);if(p>1)return{list:[],hasNextPage:false};const d=await this.getDetail(t.series);return{list:[{name:d.name,link:d.link,imageUrl:d.imageUrl}],hasNextPage:false}}catch(e){if(/^\/(?:video\/[^/]+|[a-z_]+\/\d+)/.test(path))throw e;const z=path.replace(/([?&])page=\d+/,'$1page='+p);return this.listing(z+(/[?&]page=/.test(z)?'':(z.includes('?')?'&':'?')+'page='+p),p)}}const a=[Math.min(Math.max(state(f,'category'),0),C.length-1),Math.min(Math.max(state(f,'sort'),0),Math.max(T.length-1,0))].concat(RG.length?[Math.min(Math.max(state(f,'region'),0),RG.length-1)]:[]),r=state(f,'rule');if(!q){if(r===1)save('pop_rule',a.join(','));if(r===2)save('latest_rule',a.join(','));if(r===3||r===5)save('pop_rule','');if(r===4||r===5)save('latest_rule','');return this._listRule(a,p)}const c=q.replace(/\s+/g,'');let t=p>1&&read('compact_query')===q?c:q;let out=await Q.call(this,t,p,f);if(p===1){save('compact_query','');if(!out.list.length&&c!==q){out=await Q.call(this,c,p,f);if(out.list.length)save('compact_query',q)}}return out};P.getFilterList=function(){const v=read('version'),cmp=(a,b)=>{const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<Math.max(x.length,y.length);i++){const d=(x[i]||0)-(y[i]||0);if(d)return d}return 0};let n=[];try{n=JSON.parse(read('notes','[]')).slice(0,3)}catch(_){}const text=a=>a?C[a[0]][1]+(RG.length?' · '+RG[a[2]||0][1]:'')+(T.length?' · '+T[a[1]||0][1]:''):'기본값',sel=(type,name,list)=>({type_name:'SelectFilter',type,name,state:0,values:list.map(([value,nm])=>({type_name:'SelectOption',name:nm,value}))}),a=F.call(this).filter(x=>x.type_name!=='HeaderFilter').concat(k==='tvroom'?[sel('region','지역',RG),sel('sort','정렬',T)]:[]),last=n.find(x=>x&&x.t),tail=last?' · '+String(last.d||'').slice(5).replace('-','.')+' '+String(last.t).replace(/^[\d.]+:\s*/,''):'';return[{type_name:'HeaderFilter',name:v&&cmp(v,S.version)>0?'📝 ⚠️ OLD '+S.version+' → 새 버전 '+v+' 있음, 확장 화면에서 업데이트':'📝 '+(v?'🆕 NEW ':'')+S.version+tail},{type_name:'HeaderFilter',name:'현재 주소: '+this.baseUrl},{type_name:'HeaderFilter',name:'검색창에 새 주소·작품 주소 붙여 넣기 / 검색어가 있으면 분류 무시'},...a,{type_name:'SeparatorFilter'},{type_name:'HeaderFilter',name:'현재 인기: '+(rule('pop_rule')?text(rule('pop_rule')):k==='tvroom'?'드라마 목록 (기본)':'사이트 인기 (기본)')},{type_name:'HeaderFilter',name:'현재 최신: '+(rule('latest_rule')?text(rule('latest_rule')):k==='tvroom'?'첫 화면 · 다음 쪽 없음 (기본)':'드라마 최근 방영순 (기본)')},{type_name:'SelectFilter',type:'rule',name:'인기/최신 탭 규칙',state:0,values:['저장하지 않음 (필터 결과만 보기)','현재 조건을 인기 탭에 저장','현재 조건을 최신 탭에 저장','인기 탭을 기본값으로 복원','최신 탭을 기본값으로 복원','두 탭 모두 기본값으로 복원'].map((name,i)=>({type_name:'SelectOption',name,value:String(i)}))},...Array.from({length:3},()=>({type_name:'HeaderFilter',name:' '}))]};function date(s){s=String(s||'');let m=/(20\d{2})[-./년]\s*(\d{1,2})[-./월]\s*(\d{1,2})/.exec(s);if(!m){m=/(?:^|\D)(\d{2})(\d{2})(\d{2})(?:\D|$)/.exec(s);if(m)m[1]='20'+m[1]}if(!m)return null;const y=+m[1],mo=+m[2],d=+m[3],t=Date.UTC(y,mo-1,d),x=new Date(t);return x.getUTCFullYear()===y&&x.getUTCMonth()===mo-1&&x.getUTCDate()===d?String(t):null}P._date=date;P.getDetail=async function(u){const d=await G.call(this,u),doc=this._docs?.get(this.path(u).series),dates=new Map();for(const row of doc?doc.select(k==='tvwiki'?'li[data-ep-idx]':'.episode-list a.episode-item'):[]){try{const a=k==='tvwiki'?first(row,'a.title.ep-link'):row,p=this.path(attr(a,'href'),true),time=first(row,'time[datetime]'),v=date(attr(time,'datetime')||attr(row,'data-date')||text(row));if(v)dates.set(p.series+'/'+p.episode,v)}catch(_){}}const list=d.episodes||d.chapters||[];for(const e of list)if(!e.dateUpload)e.dateUpload=dates.get(e.url)||date(e.name)||null;d.episodes=list;d.chapters=list;const nums=[...new Set(list.map(e=>/(?:제\s*)?(\d+)\s*(?:회|화)/.exec(e.name)?.[1]).filter(Boolean).map(Number))].sort((a,b)=>a-b),miss=[];for(let i=1;i<nums.length&&miss.length<30;i++)for(let j=nums[i-1]+1;j<nums[i]&&miss.length<30;j++)miss.push(j);if(miss.length)d.description=(d.description||'')+'\n목록상 빠진 회차 번호: '+miss.join(', ')+' (사이트 등록 여부 확인 필요)';return d};})(DefaultExtension.prototype,SOURCE_KEY);


;(function(P){
const GUIDE='https://xn--jt2bx0hu7u.com/',S=mangayomiSources[0],ROOT='https://raw.githubusercontent.com/insid0909-max/my-ext/main/',old={popular:P.getPopular,latest:P.getLatestUpdates,search:P.search,detail:P.getDetail,prefs:P.getSourcePreferences,listing:P.listing,cards:P.cards};
const read=(k,d='')=>{try{return String(new SharedPreferences().getString('tvroom_'+k,d)??d)}catch(_){return d}}/* 1.0.19: setString 으로 저장한 값은 getString 으로 읽어야 함(get 은 설정 화면 값만) — 찾은 새 주소를 못 읽어 옛 주소에 머물던 원인 */,put=(k,v)=>{try{new SharedPreferences().setString('tvroom_'+k,String(v))}catch(_){}},manual=()=>{try{const v=String(new SharedPreferences().get('base_url')||'').trim().replace(/\/+$/,'');return v&&!/^https?:\/\//i.test(v)?'https://'+v:v}catch(_){return ''}},valid=u=>/^https:\/\/(?:www\.)?tvroom\d*\.org$/i.test(String(u)),num=u=>Number(/tvroom(\d+)/i.exec(String(u))?.[1]||0),on=()=>!['1','false'].includes(read('auto_on','0')),first=(n,s)=>{const a=n?n.select(s):[];return a.length?a[0]:null},attr=(n,k)=>String(n?.attr(k)||'').trim(),text=(n,s)=>String((s?first(n,s):n)?.text||'').replace(/\s+/g,' ').trim();
function limit(p,ms){if(typeof setTimeout!=="function")return Promise.resolve(p);let settled=false;const timer=new Promise((_,bad)=>{setTimeout(()=>{if(!settled)bad(Error("요청 시간이 길어 중단했습니다. 잠시 뒤 다시 시도해 주세요."))},ms)});return Promise.race([Promise.resolve(p),timer]).finally(()=>{settled=true})}
function real(b){b=String(b||'');return /episode-list|detail-pic/.test(b)||(/v-item/.test(b)&&/\/video\//.test(b))}
Object.defineProperty(P,'baseUrl',{configurable:true,get(){const m=manual(),a=read('auto_domain'),v=valid(a)&&read('verified_domain')===a?a:'';if(m&&!valid(m))throw Error('티비룸의 https 주소를 입력해 주세요.');if(m){if(on()&&v&&num(v)>num(m)){try{new SharedPreferences().setString('base_url',v)}catch(_){}return v}return m}return v&&(num(v)>=num(S.baseUrl)||!num(v))?v:S.baseUrl}});
P.getSourcePreferences=function(){return [...old.prefs.call(this),{key:'tvroom_auto_on',listPreference:{title:'주소 자동 찾기',summary:'확인된 주소만 저장합니다. 끄면 직접 지정한 주소를 유지합니다.',valueIndex:0,entries:['켬','끔'],entryValues:['0','1']}}]};
P.site=async function(){return this.baseUrl};
P._commonAdopt=async function(u,direct){if(!valid(u))return false;const r=await limit(this.client.get(u+'/',this.getHeaders(u+'/')),3000);if(Number(r.statusCode)!==200||!real(r.body)||/Just a moment|cf-chl|captcha/i.test(String(r.body)))return false;put('auto_domain',u);put('verified_domain',u);if(direct||(manual()&&num(u)>num(manual())))new SharedPreferences().setString('base_url',u);this._commonCache?.clear();return true};
P._commonMoved=async function(u){if(!on())return false;this._commonStep='주소 넘김 확인';/* 1.0.35: 하루 한 번만 확인(매번 보내면 앱이 403 알림을 띄움) */if(Date.now()-Number(read('moved_at','0'))<86400000)return false;put('moved_at',Date.now());try{const c=new Client({useDartHttpClient:true,followRedirects:false,timeout:3,connectTimeout:3});const r=await limit(c.get(u+'/',this.getHeaders(u+'/')),2500),loc=Object.entries(r.headers||{}).find(([k])=>k.toLowerCase()==='location')?.[1]||'',v=/^https:\/\/[^/?#]+/i.exec(String(loc))?.[0];return [301,302,303,307,308].includes(Number(r.statusCode))&&valid(v)&&num(v)>num(u)?await this._commonAdopt(v,false):false}catch(_){return false}};
P._commonDiscover=async function(){if(!on()||Date.now()-Number(read('discover_at','0'))<60000)return false;put('discover_at',Date.now());this._commonStep='새 주소 찾기';const work=async()=>{const attempt=async u=>{try{return valid(u)&&u!==this.baseUrl&&await this._commonAdopt(u,false)}catch(_){return false}};try{const r=await limit(this.client.get(ROOT+'domains.json',{}),1800);if(Number(r.statusCode)===200&&await attempt(JSON.parse(r.body).domains?.tvroom?.baseUrl))return true}catch(_){}if(await this._commonMoved(this.baseUrl))return true;/* 1.0.14: 공식 안내 페이지(티비룸주소.com, 2026-11-11 사용자) — 메인 tvroom.org·보조 tvroomN.org, 적힌 번호 주소 큰 것부터 → 번호 없는 메인 */try{const r=await limit(this.client.get(GUIDE,{}),2200),a=[...new Set((String(r.body).match(/https?:\/\/(?:www\.)?tvroom\d*\.org/gi)||[]).map(x=>x.toLowerCase().replace(/^http:/,'https:').replace('://www.','://')))].sort((x,y)=>num(y)-num(x));for(const u of a.filter(num).slice(0,3))if(await attempt(u))return true;for(const u of a.filter(x=>!num(x)))if(await attempt(u))return true}catch(_){}const n=num(this.baseUrl);for(let i=1;i<=3;i++)if(n&&await attempt('https://tvroom'+(n+i)+'.org'))return true;if(await attempt(S.baseUrl))return true;return await attempt('https://tvroom.org')};try{return await limit(work(),7000)}catch(_){return false}};
P.html=async function(path){if(!this._commonHttpReady){const c=new Client({useDartHttpClient:true,followRedirects:false,timeout:6,connectTimeout:4}),alt=new Client({useDartHttpClient:true,followRedirects:false,persistentConnection:false,noProxy:true,timeout:8,connectTimeout:4});this._pageClient={get:async(u,h)=>{const pause=Math.max(0,(this._commonLastRequest||0)+300-Date.now());if(pause&&typeof setTimeout==='function')await new Promise(r=>setTimeout(r,pause));this._commonLastRequest=Date.now();let r;const h0={...(h||{})};for(const x of Object.keys(h0))if(x.toLowerCase()==='user-agent')delete h0[x];let md='0';try{md=String(new SharedPreferences().getString('tvroom_uamode','0')||'0')}catch(_){}const hs=md==='0'?[h0,h]:[h,h0];this._commonStep='사이트 '+String(u).replace(/^https?:\/\//,'').split('?')[0].slice(0,40);try{r=await c.get(u,hs[0]);if(Number(r.statusCode)===403&&/Just a moment|cf-chl|cf_chl_opt|captcha/i.test(String(r.body||'')))throw Error('웹뷰에서 사이트 인증을 직접 확인해 주세요. [보안 확인 HTTP 403]');if(Number(r.statusCode)===403){const r2=await c.get(u,hs[1]);if(Number(r2.statusCode)!==403){r=r2;try{new SharedPreferences().setString('tvroom_uamode',md==='0'?'1':'0')}catch(_){}}}}catch(_){if(/인증/.test(String(_&&_.message)))throw _;if(/timeout|timed out/i.test(String(_&&_.message)))throw Error(AUTH_SLOW+' ['+this._commonStep+']');this._commonStep+=' (예비 통신)';r=await alt.get(u,h)}if(Number(r.statusCode)===451)throw Error('HTTP 451: 법적 사유로 접근이 제한되었습니다.');if(/Just a moment|cf-chl|captcha/i.test(String(r.body||'')))throw Error('웹뷰에서 사이트 인증을 직접 확인해 주세요.');return r}};this._commonHttpReady=true}const b=this.baseUrl;this._commonChecked=this._commonChecked||new Set();if(on()&&!this._commonChecked.has(b)){this._commonChecked.add(b);await this._commonMoved(b)}try{return await TVROOM_BASE_HTML.call(this,path)}catch(e){/* 1.0.17: 옛 주소가 새 주소로 넘겨 주면(tvroom46 → 47) 진짜 화면 확인 뒤 그 주소로 바꾸고 다시 */if(e&&e.moved&&valid(e.moved)&&e.moved!==this.baseUrl&&on()&&await this._commonAdopt(e.moved,!!manual()))return TVROOM_BASE_HTML.call(this,path);if(e&&e.moved)throw e;const m=String(e.message||e),status=Number(/HTTP (\d+)/.exec(m)?.[1]||0);if(/451|403|인증|WebView|captcha|6초 넘게/i.test(m))throw e;if((!status||status>=500)&&await this._commonDiscover())return TVROOM_BASE_HTML.call(this,path);throw Error('사이트 연결 실패. 잠시 뒤 다시 시도하거나 앱 재시작·DNS·새 주소를 확인해 주세요. 검색창에 새 주소를 붙여 넣을 수 있습니다. ['+m+']')}};
P._refresh=async function(){if(Date.now()-Number(read('notes_at','0'))<3600000)return;try{const [a,b]=await limit(Promise.all([this.client.get(ROOT+'index.json',{}),this.client.get(ROOT+'changelog.json',{})]),2000);if(Number(a.statusCode)===200){const v=JSON.parse(a.body).find(x=>x.id===S.id)?.version;if(v)put('version',v)}if(Number(b.statusCode)===200)put('notes',JSON.stringify(JSON.parse(b.body).items?.tvroom||[]));put('notes_at',Date.now())}catch(_){}};
for(const [name,fn] of [['getPopular',old.popular],['getLatestUpdates',old.latest]])P[name]=function(page){this._commonStep='';return limit(fn.call(this,page),29000).catch(e=>{if(/요청 시간이 길어/.test(String(e&&e.message)))throw Error('티비룸 응답이 너무 늦어 멈췄어요. 사이트가 보안 확인 중일 수 있어요 — 오른쪽 위 지구본(웹뷰)으로 한 번 열어 통과한 뒤 다시 불러오세요. [마지막 단계: '+(this._commonStep||'처음')+']');throw e})};
P.listing=async function(path,page){const c=this._commonCache||(this._commonCache=new Map()),key=this.baseUrl+path+'|'+page,h=c.get(key);if(h&&Date.now()-h.t<300000)return JSON.parse(JSON.stringify(h.v));let r=await old.listing.call(this,path,page);if(page===1&&!String(path).startsWith('/search')&&!r.list.length&&on()){const b=await this.html('/');if(!real(b)&&await this._commonDiscover())r=await old.listing.call(this,path,page)}if(r.list.length){c.set(this.baseUrl+path+'|'+page,{t:Date.now(),v:JSON.parse(JSON.stringify(r))});if(c.size>30)c.delete(c.keys().next().value)}return r};
function queries(q){const clean=q.replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim(),w=clean.split(' '),a=[q,clean,w.slice(0,Math.max(1,w.length-1)).join(' '),w[0],clean.replace(/\s+/g,'')];for(let n=clean.length-2;n>=2;n-=2)a.push(clean.slice(0,n).trim());return [...new Set(a.filter(Boolean))].slice(0,8)}
P.search=function(q,page,f){return limit((async()=>{q=String(q||'').trim();const m=/^(?:https?:\/\/)?((?:www\.)?tvroom\d*\.org)(\/[^#]*)?(?:#.*)?$/i.exec(q);if(m){if(!await this._commonAdopt('https://'+m[1].toLowerCase(),true))throw Error('진짜 티비룸 화면을 확인하지 못했습니다. 웹뷰로 확인해 주세요.');const path=m[2]||'/';if(path==='/')return this.getPopular(page);if(CATEGORIES.some(x=>path==='/video/'+x[0]))return this.listing(path,page);if(page>1)return {list:[],hasNextPage:false};const d=await this.getDetail(this.path(path).series);return {list:[{name:d.name,link:d.link,imageUrl:d.imageUrl}],hasNextPage:false}}if(!q)return old.search.call(this,q,page,f);const norm=x=>String(x).replace(/\s*\((?:19|20)\d{2}\)\s*$/,'').replace(/[^\p{L}\p{N}]/gu,'').toLowerCase(),n=norm(q),a=page>1&&read('last_query')===q?[read('used_query',q)]:queries(q);let out={list:[],hasNextPage:false};const G=8,gather=async s=>{/* 1.0.15: 검색 첫 화면은 사이트 검색 8쪽까지 한 번에 받아 제목 맞는 작품을 모두 앞으로, 다음 화면은 9쪽부터 */const path='/search/'+encodeURIComponent(s);if(page>1)return this.listing(path,page+G-1);const all=[],seen=new Set();let r={list:[],hasNextPage:false};for(let p=1;p<=G;p++){r=await this.listing(path,p);for(const e of r.list)if(!seen.has(e.link)){seen.add(e.link);all.push(e)}if(!r.hasNextPage||!r.list.length)break}return {list:all,hasNextPage:!!r.hasNextPage}};for(const s of a){out=await gather(s);if(s!==q)out.list=out.list.filter(e=>{const t=norm(e.name);return t.includes(n)||(t.length>=2&&n.includes(t))});/* 1.0.15: 사이트 검색은 출연자·설명에서도 찾고 순서가 제목과 상관없음("리처" → 리처드 출연작이 앞) → 제목에 검색어가 든 작품을 맨 앞으로, 나머지는 원래 순서 */{const esc=q.replace(/\s+/g,'').replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),word=new RegExp('(^|[^\\p{L}\\p{N}])'+esc+'($|[^\\p{L}\\p{N}])','u'),hit=e=>{const t=String(e.name).replace(/\s*\((?:19|20)\d{2}\)\s*$/,'');return word.test(t)||word.test(t.replace(/\s+/g,''))&&norm(t)===n?0:norm(e.name).includes(n)?1:2};out.list=out.list.map((e,i)=>[e,i]).sort((x,y)=>hit(x[0])-hit(y[0])||x[1]-y[1]).map(x=>x[0])}if(out.list.length){put('last_query',q);put('used_query',s);return out}}return out})(),29000)};
function date(s){s=String(s||'');if(/^\d{4}-\d{2}-\d{2}T/.test(s)&&/(?:Z|[+-]\d{2}:?\d{2})$/.test(s)){if(!date(s.slice(0,10)))return null;const t=Date.parse(s);return Number.isFinite(t)?String(t):null}let m=/(?:^|\D)(20\d{2}|\d{2})[-./년]\s*(\d{1,2})[-./월]\s*(\d{1,2})(?:일|\D|$)/.exec(s);if(!m){m=/(?:^|\D)(20\d{2}|\d{2})(\d{2})(\d{2})(?:\D|$)/.exec(s);if(!m)return null}const y=+m[1]+(m[1].length===2?2000:0),mo=+m[2],d=+m[3],t=Date.UTC(y,mo-1,d)-32400000,x=new Date(t+32400000);return x.getUTCFullYear()===y&&x.getUTCMonth()===mo-1&&x.getUTCDate()===d?String(t):null}
function number(s){s=String(s||'');if(/^\s*\d{2,4}[-./]\d{1,2}[-./]\d{1,2}\s*$/.test(s)&&date(s))return null;{const sp=/(?:제\s*)?(\d+)\s*-\s*(\d{1,2})\s*[화회]/.exec(s);if(sp)return Number(sp[1])+Math.min(Number(sp[2]),99)/100}const m=/^\s*(\d+(?:\.\d+)?)\s*(?:[.화회]|\s|$)|(?:제\s*)?(\d+(?:\.\d+)?)\s*[화회]|\b(?:EP?|episode)\s*(\d+(?:\.\d+)?)/i.exec(s.replace(/·\s*남은\s*\d+\s*[화회].*$/,''));return m?Number(m[1]||m[2]||m[3]):null}
function normalise(list,title,movie){const seen=new Set(),a=list.filter(e=>{if(!e.url||seen.has(e.url))return false;seen.add(e.url);return true}).map(e=>({...e}));if(movie){a.forEach((e,i)=>{const extra=/자막|더빙|감독판|무삭제/.test(e.name)?' ('+e.name.replace(/^\s*\d+[. ]*/,'').replace(/본편|바로보기|다시보기/g,'').trim().replace(/^[()\s]+|[()\s]+$/g,'')+')':'';e.name=(i+1)+'. 본편'+extra});return a}const nums=a.map(e=>number(String(e.name).split(title).join(''))),app=a.map(e=>Number(/\d+(?:\.\d+)?/.exec(String(e.name).split(title).join(''))?.[0]??NaN));if(nums.every(x=>x!==null)&&new Set(nums).size===nums.length&&app.every(Number.isFinite)&&new Set(app).size===app.length)return a;const order=a.map((e,i)=>({e,n:nums[i],t:Number(e.dateUpload)||Number(date(e.name))||0}));if(order.every(x=>x.t))order.sort((x,y)=>x.t-y.t);else if(nums.filter(x=>x!==null).length>=2&&nums.find(x=>x!==null)>[...nums].reverse().find(x=>x!==null))order.reverse();const used=new Set();let last=0;for(const x of order){let n=x.n===null?last+1:x.n;while(used.has(n))n=Math.round((n+0.01)*100)/100;used.add(n);last=n;const season=/(?:season|시즌)\s*(\d+)/i.exec(x.e.name)?.[1];if(season)x.e.scanlator='시즌'+season;x.e.name=n+'. '+x.e.name}return a}
function airStatus(movie,latest,siteStatus,now=Date.now()){if(movie)return 1;latest=Number(latest);if(Number.isFinite(latest)&&latest>0){const age=Math.floor((now+32400000)/86400000)-Math.floor((latest+32400000)/86400000);if(age>=0)return age<=21?0:1}return /완결|종영/.test(siteStatus)?1:/방영\s*중|연재\s*중/.test(siteStatus)?0:5}
function formatEpisode(e,movie){if(movie)return e;const name=String(e.name||'');if(/특집|특별편|예고|외전|전편|후편|미방영|무삭제|확장판|\d+\s*부|\b(?:OVA|SP\d*|SPECIAL|PREVIEW)\b/i.test(name))return e;const lead=/^\s*(\d+(?:\.\d+)?)\.\s+/.exec(name),plain=lead?name.slice(lead[0].length):name,normal=/(?:제\s*)?\d+(?:\.\d+)?\s*(회|화)/.exec(plain),datedOnly=/^\s*(?:\d{6}|\d{8}|\d{2,4}[-./]\d{1,2}[-./]\d{1,2})\s*$/.test(plain)&&date(plain);if((!normal&&!datedOnly)||(datedOnly&&!lead))return e;const n=lead?Number(lead[1]):number(plain);if(!Number.isFinite(n)||n<0)return e;const time=Number(e.dateUpload)||Number(date(plain))||0,day=Number.isFinite(time)&&time>0?new Date(time+32400000):null,pad=x=>String(x).padStart(2,'0'),short=day?pad(day.getUTCMonth()+1)+'.'+pad(day.getUTCDate()):/\((\d{2}\.\d{2})\)/.exec(plain)?.[1]||'';return {...e,name:n+(normal?.[1]||'회')+(short?' ('+short+')':'')}}
P.getDetail=async function(u){const d=await old.detail.call(this,u),doc=this._docs?.get(this.path(u).series),raw=d.name,list=d.episodes||d.chapters||[],dates=new Map();for(const row of doc?doc.select('.episode-list a.episode-item'):[]){try{const p=this.path(attr(row,'href'),true),t=date(attr(first(row,'time[datetime]'),'datetime')||attr(row,'data-date')||text(row));if(t)dates.set(p.series+'/'+p.episode,t)}catch(_){}}for(const e of list)e.dateUpload=dates.get(e.url)||date(e.name)||e.dateUpload||null;const movie=(d.genre||[]).includes('영화')||(list.length===1&&number(list[0].name)===null&&!date(list[0].name));d.episodes=normalise(list,raw,movie).map(e=>formatEpisode(e,movie));d.chapters=d.episodes;let status='',year='';for(const row of doc?doc.select('.detail-info-row'):[]){const k=text(row,'.detail-info-row-side'),v=text(row).replace(k,'').trim();if(/상태/.test(k))status=v;if(/개봉|제작|연도|방영년도/.test(k))year=/(?:19|20)\d{2}/.exec(v)?.[0]||year}const latest=Math.max(0,...d.episodes.map(e=>Number(e.dateUpload)||0));d.status=airStatus(movie,latest,status);const day=latest?new Date(latest+32400000):null,pad=n=>String(n).padStart(2,'0');if(d.status===0&&day)d.name=raw.replace(/\s*\((?:19|20)\d{2}\)\s*$/,'')+' · '+pad(day.getUTCMonth()+1)+'.'+pad(day.getUTCDate());else if(d.status===1&&year&&!/\((?:19|20)\d{2}\)$/.test(raw))d.name=raw+' ('+year+')';if(day)d.description=(d.status===0?'방영 중 · ':d.status===1?'종영 · ':'')+'최근 방영: '+day.getUTCFullYear()+'.'+pad(day.getUTCMonth()+1)+'.'+pad(day.getUTCDate())+'\n'+(d.description||'');const c=this._commonDetails||(this._commonDetails=new Map());c.set(d.link,{name:d.name,imageUrl:d.imageUrl});if(c.size>60)c.delete(c.keys().next().value);return d};
P.cards=function(doc){const a=old.cards.call(this,doc);for(const e of a){const d=this._commonDetails?.get(e.link);if(d){e.name=d.name;if(d.imageUrl)e.imageUrl=d.imageUrl}}return a};
P._commonHelpers={real,queries,date,number,normalise,valid};
})(DefaultExtension.prototype);
// ── 인증 알림 (2026-11-30, 사용자 "인증 유지 시간을 늘릴 수 없으면 빨리 알려 주기"): 인증(보안 확인) 화면을 본 때·지나간 때를 기록해
// 필터에 "🛡 마지막 인증 HH:mm · 보통 약 N분 유지 → HH:mm쯤 다시 필요" 를 보여 줌. 유지 시간은 사이트가 정해 늘릴 수 없음.
function authKit(get, set) {
    const hm = (t) => { const d = new Date(Number(t) + 9 * 3600000), p = (n) => String(n).padStart(2, "0"); return p(d.getUTCHours()) + ":" + p(d.getUTCMinutes()); };
    const kept = () => { try { const a = JSON.parse(get("kept", "[]")); return Array.isArray(a) ? a.filter((x) => x > 0) : []; } catch (e) { return []; } };
    return {
        mark(need) {
            const now = Date.now(), wait = get("wait", "") === "1";
            if (need) {
                if (wait) return;
                const pass = Number(get("pass_at", "0")) || 0;
                if (pass) { const a = kept(); a.push(Math.max(1, Math.round((now - pass) / 60000))); set("kept", JSON.stringify(a.slice(-5))); }
                set("wait", "1"); set("need_at", String(now));
            } else if (wait) { set("wait", "0"); set("pass_at", String(now)); }
        },
        line() {
            const a = kept().sort((x, y) => x - y), med = a.length ? a[Math.floor(a.length / 2)] : 0;
            const keep = med ? " · 보통 약 " + (med >= 120 ? Math.round(med / 60) + "시간" : med + "분") + " 유지" : "";
            if (get("wait", "") === "1") return "🛡 인증 필요 (" + hm(get("need_at", "0")) + "부터) — 오른쪽 위 지구본(웹뷰)으로 통과한 뒤 다시" + keep;
            const pass = Number(get("pass_at", "0")) || 0;
            if (!pass) return "";
            return "🛡 마지막 인증 " + hm(pass) + (med ? keep + " → " + hm(pass + med * 60000) + "쯤 다시 필요" : " · 유지 시간 재는 중");
        },
    };
}
function authInsert(list, line) {
    if (!line || !Array.isArray(list)) return list;
    let i = list.findIndex((f) => f && f.type_name === "HeaderFilter" && /^📝/.test(String(f.name || "")));
    if (i < 0) i = list.findIndex((f) => f && f.type_name === "HeaderFilter" && /^📡/.test(String(f.name || "")));
    const out = list.slice();
    out.splice(i + 1, 0, { type_name: "HeaderFilter", name: line });
    return out;
}
const AUTH_SLOW = "응답이 6초 넘게 없어요 — 사이트가 인증(보안 확인)을 기다리거나 느린 것 같아요. 오른쪽 위 지구본(웹뷰)으로 한 번 열어 확인한 뒤 다시 불러오세요.";
(function () {
    const ext = DefaultExtension.prototype;
    const sp = () => new SharedPreferences();
    const A = authKit((k, d) => { try { return String(sp().getString("tvroom_auth_" + k, d) ?? d); } catch (e) { return d; } }, (k, v) => { try { sp().setString("tvroom_auth_" + k, String(v)); } catch (e) { /* 저장 실패 */ } });
    const html = ext.html;
    // 1.0.49 (사용자 허락 2026-11-30 "2 진행"): 인증 화면이면 숨은 웹뷰로 딱 한 번·6초만 열어 봄 — Cloudflare 가 체크칸 없이 저절로 넘겨 주면 그대로 목록,
    // 체크칸이 나오면(확장이 누르지 않음) 바로 지구본 안내. 같은 인증이 이어지는 10분 동안은 다시 시도하지 않음.
    const tryWeb = async (url) => {
        if (typeof evaluateJavascriptViaWebview !== "function") return "";
        const script = "(function(){var done=false;function send(h){if(done)return;done=true;window.flutter_inappwebview.callHandler('setResponse',h);}" +
            "function ok(){var h=document.documentElement.outerHTML;if(h.length>2000&&/episode-list|detail-pic|v-item/.test(h)&&!/cf-chl|cf_chl_opt|Just a moment/i.test(h)){send(h);return true;}return false;}" +
            "if(ok())return;var t=setInterval(function(){if(done||ok())clearInterval(t);},300);})();";
        try {
            const w = await Promise.race([evaluateJavascriptViaWebview(url, {}, [script], 6), new Promise((ok) => setTimeout(() => ok(null), 6500))]);
            const h = w == null ? "" : String(w);
            return h.length > 2000 && /episode-list|detail-pic|v-item/.test(h) && !/cf-chl|cf_chl_opt|Just a moment/i.test(h) ? h : "";
        } catch (e) { return ""; }
    };
    ext.html = async function (p) {
        try {
            const b = await html.apply(this, arguments);
            if (String(b || "").length > 2000) A.mark(false);
            return b;
        } catch (e) {
            const m0 = String((e && e.message) || e);
            if (/보안 확인 HTTP|인증을 직접/.test(m0) && Date.now() - (Number(sp().getString("tvroom_auth_tried_at", "0")) || 0) > 600000) {
                try { sp().setString("tvroom_auth_tried_at", String(Date.now())); } catch (x) { /* 저장 실패 */ }
                const w = await tryWeb(this.baseUrl + this.encode(String(p)));
                if (w) { A.mark(false); return w; }
            }
            { const m = String((e && e.message) || e); if (!/6초 넘게/.test(m) && /보안 확인|인증/.test(m)) A.mark(true); }
            throw e;
        }
    };
    const filters = ext.getFilterList;
    ext.getFilterList = function () { return authInsert(filters.call(this), A.line()); };
})();
// ── 요청 줄이기 (2026-11-30 사용자 "1 2 진행" — 요청이 몰리면 인증이 더 자주 뜸): 첫 화면 5분·작품 화면 3분 기억(목록은 원래 5분, 요청 간격 0.3초는 원래 있음).
// 회차 화면(/video/작품/회차 — 재생용)은 매번 새로.
(function () {
    const ext = DefaultExtension.prototype;
    const PAGES = new Map();
    const html = ext.html;
    ext.html = async function (p) {
        const path = String(p || "").split("#")[0];
        const ttl = path === "/" ? 300000 : /^\/video\/[^/?]+\/?$/.test(path) ? 180000 : 0;
        if (!ttl) return html.apply(this, arguments);
        const key = this.baseUrl + path, hit = PAGES.get(key);
        if (hit && Date.now() - hit.at < ttl) return hit.body;
        const body = await html.apply(this, arguments);
        if (typeof body === "string" && body.length > 2000) {
            PAGES.set(key, { at: Date.now(), body });
            if (PAGES.size > 40) PAGES.delete(PAGES.keys().next().value);
        }
        return body;
    };
})();
// ── 앱을 꺼도 남는 기억 (2026-11-30 사용자 "앱 킬하면 다시 요청하지 않도록"): 다 읽은 목록(5분)·작품(3분) 결과를 휴대폰 저장 칸에 작게 저장 →
// 앱을 껐다 켜도 그 안이면 사이트에 다시 묻지 않음(요청이 줄어 보안 확인이 덜 뜸). 화면 글 전체가 아니라 결과만, 한 개 60KB·최대 15개, 재생 주소는 저장 안 함.
// 탭 규칙을 저장·복원하면 목록 기억을 비움.
(function (PFX) {
    const ext = DefaultExtension.prototype;
    const sp = () => { try { return new SharedPreferences(); } catch (e) { return null; } };
    const h32 = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
    const idx = () => { try { const a = JSON.parse((sp() && sp().getString(PFX + "keep_idx", "[]")) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
    const get = (key, ttl) => {
        try {
            const raw = sp() && sp().getString(PFX + "keep_" + h32(key), "");
            if (!raw) return null;
            const e = JSON.parse(raw);
            return e && e.k === key && Date.now() - e.t < ttl ? e.v : null;
        } catch (e) { return null; }
    };
    const put = (key, v, kind) => {
        try {
            const p = sp(); if (!p) return;
            const raw = JSON.stringify({ k: key, t: Date.now(), kind, v });
            if (raw.length > 60000) return;
            const id = h32(key);
            p.setString(PFX + "keep_" + id, raw);
            const a = idx().filter((x) => x && x.id !== id);
            a.push({ id, kind });
            while (a.length > 15) { const old = a.shift(); p.setString(PFX + "keep_" + old.id, ""); }
            p.setString(PFX + "keep_idx", JSON.stringify(a));
        } catch (e) { /* 저장 못 해도 동작엔 영향 없음 */ }
    };
    const clearLists = () => {
        try {
            const p = sp(); if (!p) return;
            const a = idx();
            for (const x of a) if (x.kind === "list") p.setString(PFX + "keep_" + x.id, "");
            p.setString(PFX + "keep_idx", JSON.stringify(a.filter((x) => x.kind !== "list")));
        } catch (e) { /* 넘어감 */ }
    };
    const base = (self) => { try { return String(self.getBaseUrl ? self.getBaseUrl() : self.baseUrl || ""); } catch (e) { return ""; } };
    const wrapList = (name) => {
        const fn = ext[name];
        if (typeof fn !== "function") return;
        ext[name] = async function (page) {
            const key = name + "|" + base(this) + "|" + page;
            const hit = get(key, 300000);
            if (hit) return hit;
            const r = await fn.apply(this, arguments);
            if (r && Array.isArray(r.list) && r.list.length) put(key, r, "list");
            return r;
        };
    };
    wrapList("getPopular");
    wrapList("getLatestUpdates");
    const detail = ext.getDetail;
    if (typeof detail === "function") {
        ext.getDetail = async function (url) {
            const key = "detail|" + base(this) + "|" + String(url);
            const hit = get(key, 180000);
            if (hit) return hit;
            const d = await detail.apply(this, arguments);
            if (d && ((Array.isArray(d.chapters) && d.chapters.length) || (Array.isArray(d.episodes) && d.episodes.length))) put(key, d, "detail");
            return d;
        };
    }
    const search = ext.search;
    if (typeof search === "function") {
        ext.search = function (q, page, filters) {
            try {
                if ((filters || []).some((f) => f && /탭 규칙|탭에 저장|규칙/.test(String(f.name || "")) && Number(f.state) > 0)) clearLists();
            } catch (e) { /* 넘어감 */ }
            return search.apply(this, arguments);
        };
    }
})("tvroom_");
// ── 웹뷰의 진짜 브라우저 표시 (2026-11-30 사용자 "1 3 진행" — 인증 유효 시간을 끝까지 쓰기): 보안 확인 통과 쿠키는 웹뷰의 브라우저 표시(User-Agent)에 묶임.
// 확장 코드에 박힌 가짜 표시(Pixel 7 크롬 등)로 보내면 그 요청은 인증이 안 맞음 → 숨은 웹뷰에서 navigator.userAgent 를 한 번 읽어(1주일마다 다시) 저장하고,
// 표지·고정 표시 모드 등 표시를 넣는 모든 곳에 그 값을 씀(애니요미 WebUa 와 같은 생각). 못 읽으면 예전 값 그대로.
var WEB_UA_CACHE = null;
function webUa() {
    if (WEB_UA_CACHE === null) {
        WEB_UA_CACHE = "";
        try { WEB_UA_CACHE = String(new SharedPreferences().getString("webview_ua", "") || ""); } catch (e) { WEB_UA_CACHE = ""; }
    }
    return WEB_UA_CACHE;
}
function uaFix(h) {
    const ua = webUa();
    if (!ua || !h || typeof h !== "object") return h;
    const out = {};
    for (const k in h) out[k] = k.toLowerCase() === "user-agent" ? ua : h[k];
    return out;
}
async function webUaLearn() {
    if (typeof evaluateJavascriptViaWebview !== "function") return;
    let sp;
    try { sp = new SharedPreferences(); } catch (e) { return; }
    if (webUa() && Date.now() - (Number(sp.getString("webview_ua_at", "0")) || 0) < 7 * 86400000) return;
    if (Date.now() - (Number(sp.getString("webview_ua_try", "0")) || 0) < 3600000) return;
    sp.setString("webview_ua_try", String(Date.now()));
    try {
        const r = await Promise.race([
            evaluateJavascriptViaWebview("https://raw.githubusercontent.com/insid0909-max/aniyomi-extensions/master/domains.json", {}, ["window.flutter_inappwebview.callHandler('setResponse','UA:'+navigator.userAgent);"], 5),
            new Promise((ok) => setTimeout(() => ok(null), 5500)),
        ]);
        const s = String(r || "");
        if (s.startsWith("UA:") && /^Mozilla\/5\.0 /.test(s.slice(3)) && s.length < 400) {
            WEB_UA_CACHE = s.slice(3);
            sp.setString("webview_ua", WEB_UA_CACHE);
            sp.setString("webview_ua_at", String(Date.now()));
        }
    } catch (e) { /* 다음에 다시 */ }
}
(function () {
    const ext = DefaultExtension.prototype;
    for (const name of ["getHeaders", "headers"]) {
        const fn = ext[name];
        if (typeof fn !== "function") continue;
        ext[name] = function () { return uaFix(fn.apply(this, arguments)); };
    }
    for (const name of ["getPopular", "getLatestUpdates"]) {
        const fn = ext[name];
        if (typeof fn !== "function") continue;
        ext[name] = async function (page) {
            if (Number(page) === 1) { try { await webUaLearn(); } catch (e) { /* 목록은 그대로 */ } }
            return fn.apply(this, arguments);
        };
    }
})();
