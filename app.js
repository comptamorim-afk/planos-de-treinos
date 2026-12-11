'use strict';
const $=id=>document.getElementById(id);
const esc=t=>String(t??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const ls={get(k,f){try{return JSON.parse(localStorage.getItem(k))??f}catch{return f}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
function toast(t){const e=$('toast');e.textContent=t;e.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(()=>e.classList.remove('on'),2600)}

/* ============ ACESSO AOS DADOS ============ */
const CFG=window.GK_CONFIG||{};
const REMOTE=!!(CFG.SUPABASE_URL&&CFG.SUPABASE_ANON_KEY&&window.supabase);
const mail=u=>u.toLowerCase()+'@goleiros.app';
const okUser=u=>/^[a-zA-Z0-9_]{3,20}$/.test(u);
const okMail=e=>e.length<=120&&/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
/* link de e-mail do Supabase: "criar nova senha" (type=recovery) ou link vencido (error=...) */
const LINK=location.hash+location.search,RECOVERY=/[#&?]type=recovery/.test(LINK),LINKERR=/[#&?](error_code|error)=/.test(LINK);
/* foto de perfil: JPEG pequeno em base64 (o servidor confere o mesmo formato e tamanho) */
const okAvatar=v=>typeof v==='string'&&v.length<60000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(v)?v:'';

const remote=(()=>{let sb,uid0;
 const mailOf=u=>/@goleiros\.app$/i.test(u.email||'')?'':String(u.email||'');
 /* nome e foto vêm do perfil guardado no servidor; se o banco ainda não foi atualizado, usa o nome do cadastro */
 async function perfil(u){
  try{const get=()=>sb.from('perfis').select('nome,avatar').eq('owner',u.id).maybeSingle();let r=await get();
   if(!r.error&&!r.data){await sb.from('perfis').insert({owner:u.id});r=await get()}
   if(!r.error&&r.data)return{name:String(r.data.nome||'').slice(0,20),avatar:okAvatar(r.data.avatar)}}catch{}
  return{name:String(u.user_metadata?.username||(u.email||'').split('@')[0]).slice(0,20),avatar:''}}
 const who=async u=>{uid0=u.id;return{id:u.id,email:mailOf(u),...await perfil(u)}};
 return{
 init(){sb=window.supabase.createClient(CFG.SUPABASE_URL,CFG.SUPABASE_ANON_KEY)},
 async user(){const{data}=await sb.auth.getSession();const u=data.session?.user;return u?who(u):null},
 async signUp(n,p,email){
  const{data:free,error:fe}=await sb.rpc('gk_nome_livre',{n});if(!fe&&free===false)throw new Error('already registered');
  const{data,error}=await sb.auth.signUp({email:email?email.toLowerCase():mail(n),password:p,options:{data:{username:n}}});if(error)throw error;
  if(!data.session)throw new Error('Desligue "Confirm email" no Supabase (Authentication > Providers > Email).');return who(data.user)},
 /* quem tem e-mail cadastrado entra com o e-mail; contas sem e-mail continuam entrando com o usuário */
 async signIn(id,p){const{data,error}=await sb.auth.signInWithPassword({email:id.includes('@')?id.toLowerCase():mail(id),password:p});if(error)throw error;return who(data.user)},
 async signOut(){await sb.auth.signOut()},
 async saveAvatar(av){const{data,error}=await sb.from('perfis').update({avatar:av||null}).eq('owner',uid0).select('avatar').maybeSingle();
  if(error)throw error;if(!data)throw new Error('Não foi possível salvar a foto.')},
 async setPassword(p){const{error}=await sb.auth.updateUser({password:p});if(error)throw error},
 async setEmail(e){const{error}=await sb.auth.updateUser({email:e.toLowerCase()});if(error)throw error;
  const{data}=await sb.auth.getUser();return{done:String(data.user?.email||'').toLowerCase()===e.toLowerCase()}},
 async forgot(e){const{error}=await sb.auth.resetPasswordForEmail(e.toLowerCase(),{redirectTo:location.origin+location.pathname});if(error)throw error},
 /* meus dados (todos) + os 150 itens públicos mais recentes de outros treinadores */
 async list(t,uid){const q=()=>sb.from(t).select('*');
  const[a,b]=await Promise.all([q().eq('owner',uid).order('created_at').limit(1000),
   t==='keepers'?{data:[]}:q().eq('pub',true).neq('owner',uid).order('created_at',{ascending:false}).limit(150)]);
  if(a.error)throw a.error;if(b.error)throw b.error;return[...a.data,...b.data]},
 async save(t,r){const q=r.id?sb.from(t).update({data:r.data,pub:r.pub}).eq('id',r.id):sb.from(t).insert({data:r.data,pub:r.pub});
  const{data,error}=await q.select().single();if(error)throw error;return data},
 async del(t,id){const{error}=await sb.from(t).delete().eq('id',id);if(error)throw error}}})();

const local=(()=>{const db=()=>ls.get('gk-demo',{users:{},rows:{drills:[],plans:[],keepers:[]},cur:null}),put=v=>ls.set('gk-demo',v);
 const hash=async s=>{try{const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('gk'+s));return[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')}catch{return s}};
 return{init(){},
 async user(){const d=db(),u=d.cur&&d.users[d.cur];return u?{id:u.id,name:u.name||d.cur,avatar:okAvatar(u.av),email:''}:null},
 async signUp(n,p){const d=db(),k=n.toLowerCase();if(d.users[k])throw new Error('Esse usuário já existe.');d.users[k]={id:uid(),h:await hash(p),name:n};d.cur=k;put(d);return{id:d.users[k].id,name:n,avatar:'',email:''}},
 async signIn(n,p){const d=db(),k=n.toLowerCase(),u=d.users[k];if(!u||u.h!==await hash(p))throw new Error('Usuário ou senha incorretos.');d.cur=k;put(d);return{id:u.id,name:u.name,avatar:okAvatar(u.av),email:''}},
 async signOut(){const d=db();d.cur=null;put(d)},
 async saveAvatar(av){const d=db();d.users[d.cur].av=av||'';put(d)},
 async setPassword(p){const d=db();d.users[d.cur].h=await hash(p);put(d)},
 async setEmail(){throw new Error('E-mail só funciona com o Supabase configurado.')},
 async forgot(){throw new Error('Recuperar senha só funciona com o Supabase configurado.')},
 async list(t){const d=db(),me=d.users[d.cur]?.id;return d.rows[t].filter(r=>r.pub||r.owner===me)},
 async save(t,r){const d=db(),u=d.users[d.cur],rows=d.rows[t];let x=r.id&&rows.find(q=>q.id===r.id);
  if(x){if(x.owner!==u.id)throw new Error('Sem permissão.');x.data=r.data;x.pub=t==='keepers'?false:r.pub}
  else{x={id:uid(),owner:u.id,owner_name:u.name,data:r.data,pub:t==='keepers'?false:r.pub,created_at:Date.now()};rows.push(x)}put(d);return x},
 async del(t,id){const d=db(),u=d.users[d.cur];d.rows[t]=d.rows[t].filter(r=>!(r.id===id&&r.owner===u.id));put(d)}}})();
/* Tudo que vem do banco passa por aqui antes de tocar a tela: qualquer usuário pode gravar
   JSON arbitrário pela API pública, então números, textos e tipos de peça são revalidados. */
const txt=(v,n)=>String(v??'').slice(0,n);
const num=(v,d=0,lo=-1e3,hi=1e3)=>{v=+v;return Number.isFinite(v)?Math.min(hi,Math.max(lo,v)):d};
const txts=(a,n,m)=>Array.isArray(a)?a.slice(0,m).map(t=>txt(t,n)):[];
function cleanDrill(x){
 if(!x||typeof x!=='object'||!Array.isArray(x.pieces))return null;
 const pieces=x.pieces.slice(0,60).filter(q=>q&&Object.hasOwn(KINDS,q.k)&&Array.isArray(q.pts)&&q.pts.length).map(q=>({k:q.k,
  pts:q.pts.slice(0,14).map(p=>({x:num(p?.x),y:num(p?.y),a:num(p?.a,0,0,360),cx:p?.cx==null?null:num(p.cx),cy:p?.cx==null?null:num(p.cy)}))}));
 return{n:txt(x.n,50),m:Math.round(num(x.m,10,1,90)),goal:txt(x.goal,140),how:txts(x.how,400,20),tips:txts(x.tips,400,20),mat:txt(x.mat,100),
  load:x.load?txt(x.load,80):'',pos:POS.includes(x.pos)?x.pos:'',field:Object.hasOwn(MODES,x.field)?x.field:'area',pieces}}
function cleanPlan(x){
 if(!x||typeof x!=='object')return null;
 return{name:txt(x.name,50)||'Treino',items:(Array.isArray(x.items)?x.items:[]).slice(0,40).filter(i=>i&&typeof i.d==='string')
  .map(i=>({u:txt(i.u,30)||uid(),d:txt(i.d,60),m:Math.round(num(i.m,10,1,90))}))}}
function cleanKeeper(x){
 if(!x||typeof x!=='object')return null;
 return{n:txt(x.n,40),t:x.t==='l'?'l':'g',s:Array.isArray(x.s)?x.s.slice(0,5).map(v=>{v=Math.round(+v);return v>=1&&v<=5?String(v):''}):[]}}
const CLEAN={drills:cleanDrill,plans:cleanPlan,keepers:cleanKeeper};
const norm=(t,r)=>{const d=r&&CLEAN[t](r.data);return d?{...r,id:txt(r.id,60),data:d,owner_name:txt(r.owner_name,40),pub:!!r.pub}:null};
const store=REMOTE?remote:local;
const api={init:()=>store.init(),user:()=>store.user(),signUp:(n,p,e)=>store.signUp(n,p,e),signIn:(n,p)=>store.signIn(n,p),signOut:()=>store.signOut(),
 saveAvatar:a=>store.saveAvatar(a),setPassword:p=>store.setPassword(p),setEmail:e=>store.setEmail(e),forgot:e=>store.forgot(e),
 async list(t,uid){return(await store.list(t,uid)).map(r=>norm(t,r)).filter(Boolean)},
 async save(t,r){const x=norm(t,await store.save(t,r));if(!x)throw new Error('O servidor devolveu um dado inválido.');return x},
 del:(t,id)=>store.del(t,id)};

/* ============ CAMPO E PEÇAS ============ */
/* coordenadas em metros: x=0 no centro do campo, y=0 na linha de fundo do gol de baixo, 105 = outro gol.
   ângulo em graus, 0 = para cima (ataque), sentido horário. */
const KINDS={
 g:{n:'Goleiro',l:'GK',c:'#ffd21f',t:'#111',mv:1},
 z:{n:'Zagueiro',l:'ZAG',c:'#1f4fc4',t:'#fff',mv:1},
 l:{n:'Lateral',l2:'LAT',l:'LAT',c:'#2f7bd9',t:'#fff',mv:1},
 v:{n:'Volante',l:'VOL',c:'#143a8f',t:'#fff',mv:1},
 m:{n:'Meia',l:'MEI',c:'#5a3fc4',t:'#fff',mv:1},
 p:{n:'Ponta',l:'PON',c:'#e0762b',t:'#111',mv:1},
 a:{n:'Atacante',l:'ATA',c:'#d63b2f',t:'#fff',mv:1},
 t:{n:'Treinador',l:'T',c:'#222',t:'#fff',mv:1},
 b:{n:'Bola',mv:1},
 s:{n:'Bola parada'},c:{n:'Cone'},o:{n:'Mini-gol'}};
const NEW_ANGLE={t:180,a:180};
const MODES={area:{vb:[-21,-22,42,25]},meio:{vb:[-35,-54,70,57]},campo:{vb:[-35,-108,70,111]}};
const pt=(x,y,a=0)=>({x,y,a,cx:null,cy:null});

function pitch(mode){
 const w=mode==='area'?.14:.25,L={fill:'none',stroke:'#fff','stroke-width':w,opacity:.9};
 let s='';
 for(let i=0;i<14;i+=2)s+=`<rect x="-40" y="${-(i+1)*7.5}" width="80" height="7.5" fill="var(--grass2)"/>`;
 const at=(a)=>Object.entries(a).map(([k,v])=>`${k}="${v}"`).join(' ');
 const box=`<rect ${at({x:-20.16,y:-16.5,width:40.32,height:16.5,...L})}/><rect ${at({x:-9.16,y:-5.5,width:18.32,height:5.5,...L})}/><circle cx="0" cy="-11" r="${w*1.2}" fill="#fff"/>
  <path ${at({d:'M-7.31 -16.5A9.15 9.15 0 0 1 7.31 -16.5',...L})}/><rect x="-3.66" y="0" width="7.32" height="2" fill="#ffffff22" stroke="#fff" stroke-width="${w*1.6}"/>`;
 s+=`<rect ${at({x:-34,y:-105,width:68,height:105,...L})}/><path ${at({d:'M-34 -52.5H34',...L})}/><circle ${at({cx:0,cy:-52.5,r:9.15,...L})}/><circle cx="0" cy="-52.5" r="${w*1.2}" fill="#fff"/>`;
 s+=box+`<g transform="translate(0 -105) scale(1 -1)">${box}</g>`;
 return s;
}

/* converte um ponto de peça para o desenho */
function shape(k,r,id){
 const K=KINDS[k];
 if(k==='b'||k==='s'){const q=r*.45,sp=[0,1,2,3,4].map(i=>{const a=i*72*Math.PI/180;return[Math.sin(a),-Math.cos(a)]});
  return `<circle r="${q}" fill="#fff" stroke="#111" stroke-width="${r*.12}"/><polygon points="${sp.map(p=>p.map(v=>(v*q*.4).toFixed(3)).join(',')).join(' ')}" fill="#111"/>`+
  sp.filter((_,i)=>i%2===0).map(p=>`<path d="M${(p[0]*q*.4).toFixed(3)} ${(p[1]*q*.4).toFixed(3)}L${(p[0]*q*.95).toFixed(3)} ${(p[1]*q*.95).toFixed(3)}" stroke="#111" stroke-width="${r*.09}"/>`).join('')}
 if(k==='c')return `<path d="M0 ${-r*.7}l${r*.65} ${r*1.2}h${-r*1.3}z" fill="#ff7a00" stroke="#5a2b00" stroke-width="${r*.08}"/>`;
 if(k==='o')return `<rect x="${-r*2}" y="${-r*.55}" width="${r*4}" height="${r*1.1}" fill="#ffffff33" stroke="#fff" stroke-width="${r*.14}"/><path d="M${-r*2} ${-r*.55}V${r*.55}M${r*2} ${-r*.55}V${r*.55}" stroke="#fff" stroke-width="${r*.3}"/>`;
 return `<path d="M0 ${-r*1.6}L${r*.55} ${-r*1.05}H${-r*.55}Z" fill="${K.c}" stroke="#0b1a10" stroke-width="${r*.1}"/><circle r="${r}" fill="${K.c}" stroke="#0b1a10" stroke-width="${r*.14}"/>`;
}
const label=(k,r)=>KINDS[k].l?`<text text-anchor="middle" y="${r*.28}" font-size="${r*(KINDS[k].l.length>2?.62:.95)}" font-weight="700" fill="${KINDS[k].t}" font-family="Barlow,sans-serif">${KINDS[k].l}</text>`:'';

/* ============ ANIMAÇÃO ============ */
const lerp=(a,b,t)=>a+(b-a)*t;
function pos(q,v){
 const P=q.pts,n=P.length;if(n<2)return P[0];
 const seg=Math.min(Math.max(v,0),1)*(n-1),k=Math.min(n-2,Math.floor(seg)),t=seg-k,e=t*t*(3-2*t),A=P[k],B=P[k+1];
 const cx=B.cx??(A.x+B.x)/2,cy=B.cy??(A.y+B.y)/2,m=1-e;
 const da=((B.a-A.a+540)%360)-180;
 return{x:m*m*A.x+2*m*e*cx+e*e*B.x,y:m*m*A.y+2*m*e*cy+e*e*B.y,a:A.a+da*e};
}
const pathD=q=>q.pts.map((p,i)=>i===0?`M${p.x} ${-p.y}`:(p.cx!=null?`Q${p.cx} ${-p.cy} ${p.x} ${-p.y}`:`L${p.x} ${-p.y}`)).join(' ');
const steps=d=>Math.max(1,...d.pieces.map(q=>q.pts.length));
const isMoving=k=>!!KINDS[k].mv;

/* modelos prontos (convertidos do formato simples) */
const SEED={
aq:{n:'Aquecimento com bola',m:10,goal:'Ativar o corpo e acostumar as mãos com a bola.',cones:[[-4,2],[-2,4],[0,2],[2,4],[4,2]],t:[[0,8]],g:[[-5,3],[-3,3],[-1,3],[1,3],[3,3],[5,3],[0,3]],b:[[0,7.3],[0,7.3],[0,7.3],[0,7.3],[0,7.3],[0,7.3],[5,3],[0,3]],how:['Goleiro contorna os cones em corrida leve e passada lateral.','Volta ao centro e recebe a bola do treinador.','Devolve com a mão e repete no outro sentido.'],tips:['Joelhos soltos, apoio na ponta dos pés.','Olhar na bola desde a saída da mão.'],mat:'5 cones, 3 bolas'},
pg:{n:'Pegada de bola',m:12,goal:'Segurar com firmeza bola rasteira, na barriga e no alto.',t:[[0,7]],g:[[0,2]],b:[[0,6.4],[0,2.5],[0,6.4],[-.6,2.5],[0,6.4],[.6,2.5],[0,6.4]],how:['Treinador a 5 m lança 5 bolas rasteiras.','Depois 5 na altura da barriga (encaixe).','Depois 5 acima da cabeça.'],tips:['No alto, polegares e indicadores formam um W.','Rasteira: um joelho quase no chão, fechando o espaço entre as pernas.','Trazer a bola ao peito.'],mat:'6 bolas'},
dl:{n:'Deslocamento lateral',m:10,goal:'Chegar de um lado a outro do gol sem cruzar as pernas.',cones:[[-3,1.5],[0,2.5],[3,1.5]],t:[[-5,8],[5,8]],g:[[0,1.5],[-2.7,1.2],[0,1.5],[2.7,1.2],[0,1.5]],b:[[-5,7.4],[-3,1.7],[5,7.4],[3,1.7],[-5,7.4]],how:['Goleiro começa no centro.','Desloca até o cone indicado e defende o passe.','Retorna ao centro antes da próxima bola.'],tips:['Passadas curtas e laterais.','Parar equilibrado antes do chute.','Corpo de frente para a bola.'],mat:'3 cones, 6 bolas'},
qd:{n:'Queda lateral',m:12,goal:'Aprender a cair de lado com segurança.',t:[[0,8]],g:[[0,1.5],[0,1.5],[-2.6,1.5],[0,1.5],[0,1.5],[2.6,1.5],[0,1.5]],b:[[0,7.4],[0,7.4],[-3,1.7],[0,7.4],[0,7.4],[3,1.7],[0,7.4]],how:['Fase 1: ajoelhado, bola rolada ao lado.','Fase 2: agachado.','Fase 3: em pé, com um passo antes de cair.'],tips:['Apoiar lateral da perna, quadril e ombro, nessa ordem.','Não cair de barriga nem sobre o cotovelo.','Mão de cima trava a bola contra o chão.'],mat:'6 bolas, grama macia'},
an:{n:'Posicionamento no ângulo',m:15,goal:'Ficar na linha entre a bola e o centro do gol.',balls:[[-9,6],[-6,10],[0,11],[6,10],[9,6]],t:[[0,13]],cones:[[-2.2,1],[-1.4,2.3],[0,2.8],[1.4,2.3],[2.2,1]],g:[[-2,1.1],[-1.2,2.2],[0,2.6],[1.2,2.2],[2,1.1]],b:[[-9,6],[-6,10],[0,11],[6,10],[9,6]],how:['5 bolas posicionadas em arco.','Goleiro ajusta a posição para a bola apontada.','Treinador chuta só depois que ele parar.'],tips:['Avançar um pouco para reduzir o ângulo.','Mãos à frente, peso adiante.','Usar a marca do pênalti como referência.'],mat:'5 cones, 5 a 10 bolas'},
x1:{n:'Saída 1 contra 1',m:12,goal:'Decidir a hora de sair e fechar o atacante.',a:[[0,15]],cones:[[-2,15],[2,15]],g:[[0,1.5],[0,3],[0,5],[0,7.5],[0,8]],b:[[0,14.2],[0,13],[.2,11.5],[.1,9.5],[0,8.3]],am:1,how:['Atacante parte conduzindo de 15 m.','Goleiro avança quando a bola se afasta do pé dele.','Para e baixa o corpo antes do chute.'],tips:['Avançar rápido e frear antes do contato.','Mãos baixas e abertas.','Ir à bola, nunca ao corpo do atacante.'],mat:'2 cones, bolas, 1 atacante'},
rf:{n:'Reflexo em dois tempos',m:10,goal:'Levantar rápido e defender a segunda bola.',t:[[-4,7],[4,7]],g:[[0,1.5],[-2,1.5],[0,1.7],[2,1.8],[0,1.5]],b:[[-4,6.4],[-2.4,1.8],[4,6.4],[2.4,2],[-4,6.4]],how:['Primeiro auxiliar chuta de um lado.','Assim que defender, o segundo lança do outro.','Séries curtas, com descanso.'],tips:['Levantar olhando para a próxima bola.','Se não der para segurar, espalmar para o lado.'],mat:'8 bolas, 2 auxiliares'},
cz:{n:'Bola aérea e cruzamento',m:15,goal:'Atacar a bola no ponto mais alto.',t:[[-14,6]],a:[[2,8]],g:[[.5,1.5],[.5,1.5],[-.5,3],[-1,5],[0,2]],b:[[-13.4,6],[-9,8],[-4,7],[-1,5.3],[0,2.3]],how:['Auxiliar lança com a mão da lateral da área.','Goleiro grita "minha!" e ataca a bola.','Comece sem atacante; depois adicione oposição leve.'],tips:['Impulso em um pé, joelho à frente como proteção.','Pegar com os braços estendidos.','Na dúvida, socar para longe do gol.'],mat:'6 bolas, 1 auxiliar'},
rp:{n:'Reposição de bola',m:12,goal:'Iniciar o jogo com precisão, com a mão e com o pé.',cones:[[-12,14],[-10,14],[10,14],[12,14],[-1,18],[1,18]],t:[[-11,15],[11,15]],g:[[0,4]],b:[[0,4.5],[-11,14.3],[0,4.5],[11,14.3],[0,4.5],[0,18]],how:['Mini-gols de cones são os alvos.','Treinador diz o alvo na hora.','Alterne arremesso rasteiro, por cima e passe com o pé.'],tips:['Olhar o alvo antes de soltar.','Pé de apoio apontado para o destino.','Treinar os dois pés.'],mat:'6 cones, 8 bolas'},
vc:{n:'Volta à calma e conversa',m:6,goal:'Baixar o ritmo e fixar o aprendizado.',t:[[0,6]],g:[[-2,3]],b:[[0,5.3]],how:['Trote leve e alongamento suave.','Cada goleiro diz um acerto e um ponto a melhorar.','Hidratação.'],tips:['Elogie algo específico em cada atleta.'],mat:'Água'}};
function convert(x){
 const raw=[...(x.cones||[]).map(p=>['c',[p]]),...(x.balls||[]).map(p=>['s',[p]]),...(x.t||[]).map(p=>['t',[p]]),...(x.a||[]).map(p=>['a',x.am?x.b.map(q=>[q[0],q[1]+.9]):[p]]),['g',x.g],['b',x.b]];
 const L=Math.max(...raw.filter(r=>isMoving(r[0])).map(r=>r[1].length));
 const pieces=raw.map(([k,p])=>{
  if(!isMoving(k))return{k,pts:[pt(p[0][0],p[0][1])]};
  const lin=Array.from({length:L},(_,i)=>{const f=L>1?i/(L-1)*(p.length-1):0,j=Math.min(p.length-2,Math.floor(f));return p.length<2?p[0]:[lerp(p[j][0],p[j+1][0],f-j),lerp(p[j][1],p[j+1][1],f-j)]});
  return{k,pts:lin.map(q=>pt(Math.round(q[0]*10)/10,Math.round(q[1]*10)/10,NEW_ANGLE[k]||0))}});
 return{n:x.n,m:x.m,goal:x.goal,how:x.how,tips:x.tips,mat:x.mat,field:'area',pos:x.pos||'Goleiro',load:x.load||'',pieces};
}

/* exercícios para jogadores de linha, escritos passo a passo.
   fixo = peça parada · mov = caminho (um ponto por passo; o ângulo segue o movimento, ou fica fixo se o 4º argumento for true)
   follow = posições da bola conduzida junto ao pé do jogador */
const POS=['Goleiro','Defesa','Meio','Ataque','Geral'];
const fixo=(k,x,y,a=0)=>({k,pts:[pt(x,y,a)]});
const mov=(k,path,a0=0,lock=false)=>{let last=a0;return{k,pts:path.map((p,i)=>{
 if(lock)last=a0;else if(p[2]!=null)last=p[2];else{const nx=path.slice(i+1).find(q=>q[0]!==p[0]||q[1]!==p[1]);if(nx)last=Math.round((Math.atan2(nx[0]-p[0],nx[1]-p[1])*180/Math.PI+360)%360)}
 return pt(p[0],p[1],last)})}};
const follow=(path,d=.9)=>{let ux=0,uy=1;return path.map((p,i)=>{const nx=path.slice(i+1).find(q=>q[0]!==p[0]||q[1]!==p[1]);
 if(nx){const l=Math.hypot(nx[0]-p[0],nx[1]-p[1]);ux=(nx[0]-p[0])/l;uy=(nx[1]-p[1])/l}return[+(p[0]+ux*d).toFixed(1),+(p[1]+uy*d).toFixed(1)]})};
const slalom=[[-9,12],[-6,13.8],[-3,10.2],[0,13.8],[3,10.2],[6,13.8],[9,12]];
const tabela=[[-8,19.5],[-8,19.5],[-5,15],[-3,11],[-2,10]];
const FIELD=[
['fa',{n:'Condução em slalom',m:10,pos:'Geral',field:'area',goal:'Conduzir a bola com os dois pés, mudando de direção sem perder o controle.',
 load:'4 a 6 passagens por jogador',mat:'5 cones, 1 bola por jogador',
 how:['O jogador conduz a bola em zigue-zague, passando por fora de cada cone.','Na primeira passagem use só o pé de fora; na segunda, só o pé de dentro; depois alterne os dois pés.','Ao chegar ao fim, passe para o próximo da fila e volte ao final dela.'],
 tips:['Cabeça levantada entre os toques.','Bola perto do pé, toques curtos nas curvas.','Só aumente a velocidade quando não perder o controle.'],
 pieces:[...[-6,-3,0,3,6].map(x=>fixo('c',x,12)),mov('m',slalom),mov('b',follow(slalom))]}],
['fr',{n:'Rondo 4 contra 2',m:12,pos:'Meio',field:'area',goal:'Trocar passes sob pressão, com o corpo orientado e primeiro toque de qualidade.',
 load:'3 séries de 3 minutos, com 1 minuto de descanso',mat:'4 cones, 1 bola, coletes de 2 cores',
 how:['Quatro jogadores ficam nos lados de um quadrado de 10 x 10 m e dois no meio.','Os de fora trocam passes com no máximo dois toques; os do meio tentam roubar a bola.','Quem errar o passe troca de lugar com o jogador do meio que recuperou a bola.'],
 tips:['Ofereça linha de passe em ângulo, nunca atrás de um marcador.','Primeiro toque já orientado para longe da pressão.','Quem está no meio pressiona em dupla, fechando as linhas de passe.'],
 pieces:[...[[-5,6],[5,6],[5,16],[-5,16]].map(p=>fixo('c',...p)),fixo('m',0,16,180),fixo('m',5,11,270),fixo('m',0,6,0),fixo('m',-5,11,90),
  mov('v',[[0,14.2],[3.8,11.8],[1,7.8],[-3.8,10.5],[-1,14.2]],180,true),mov('v',[[-1.5,11.5],[1.5,12.5],[3,9.5],[-1.5,9],[1.5,11]],180,true),
  mov('b',[[0,15.1],[4.1,11],[0,6.9],[-4.1,11],[0,15.1]])]}],
['fs',{n:'Saída de bola com a defesa',m:15,pos:'Defesa',field:'meio',goal:'Sair jogando desde o goleiro, escolhendo o passe certo sob pressão.',
 load:'4 séries de 4 minutos',mat:'6 bolas, coletes para os 2 atacantes',
 how:['O goleiro inicia com o pé para o zagueiro da esquerda.','O zagueiro toca para o volante, que baixa para receber de frente para o jogo.','O volante inverte para o zagueiro da direita, que acha o lateral subindo pelo corredor.','Dois atacantes pressionam: primeiro só fechando linhas de passe, depois disputando a bola.'],
 tips:['Zagueiros abertos, dando largura e ângulo de passe ao goleiro.','Peça a bola com o corpo aberto para ver o campo todo.','Primeiro toque já decidindo o próximo passe.','Linha de passe fechada: jogue em profundidade ou volte ao goleiro.'],
 pieces:[fixo('g',0,3),fixo('z',-9,10),fixo('z',9,10),
  mov('l',[[-26,14],[-26,16],[-26,20],[-26,24],[-26,26]],0,true),mov('l',[[26,14],[26,14],[26,16],[26,20],[26,26]],0,true),mov('v',[[0,24],[0,24],[0,22],[0,22],[0,26]],0,true),
  mov('a',[[-4,38],[-4,36],[-6,32],[-2,31],[3,31]],180,true),mov('a',[[5,38],[5,36],[2,32],[4,30],[8,29]],180,true),
  mov('b',[[0,4.6],[-9,11.6],[0,23.6],[9,11.6],[26,27.6]])]}],
['fd',{n:'1 contra 1 defensivo',m:12,pos:'Defesa',field:'area',goal:'Controlar a distância, conduzir o atacante para fora e esperar a hora certa de entrar.',
 load:'2 séries de 5 tentativas por função',mat:'6 bolas, 1 gol com goleiro',
 how:['O atacante parte com a bola de uns 20 m e tenta chegar ao gol; o defensor sai de frente e recua.','O defensor mantém uma distância de braço e meio e empurra o atacante para o lado.','Só dá o bote quando o atacante toca longe do pé ou vira de costas.','Cada dupla faz 5 tentativas e troca de função.'],
 tips:['Corpo de lado, pé de trás armado para correr.','Não se jogue no chão: recue e espere o erro.','Conduza o atacante para o lado do pé mais fraco dele.','O goleiro orienta o zagueiro com a voz.'],
 pieces:[mov('g',[[0,2],[0,2.2],[1,2.4],[2,2.8],[2.5,2.8]],0,true),mov('z',[[1,15.5],[1.5,13.5],[3.5,11.5],[5.5,9.5],[6.5,8]],0,true),
  mov('a',[[2,19.5],[2,17.5],[5,14.5],[7,12],[8,10]]),mov('b',[[2,18.6],[2,16.6],[5,13.6],[7,11.1],[6.5,8.9]])]}],
['ft',{n:'Tabela e finalização',m:12,pos:'Ataque',field:'area',goal:'Combinar com o companheiro, passar pelo marcador e finalizar.',
 mat:'6 bolas, 1 gol com goleiro, 1 marcador (colete)',
 how:['O meia conduz e toca para o atacante.','O atacante devolve de primeira (parede) e já parte para o espaço.','O meia corre para a bola devolvida, passando pelo marcador, e finaliza.','O atacante segue para o segundo poste, buscando o rebote.'],
 tips:['Devolva de primeira e na direção da corrida do parceiro.','Quem passa arranca imediatamente depois do passe.','Chute com o pé de apoio firme ao lado da bola, buscando o canto.'],
 pieces:[mov('g',[[0,2],[0,2],[0,2.4],[-1,2.6],[1.5,2.2]],0,true),mov('z',[[-4,17],[-4,16.5],[-3,15.5],[-2,14],[-2,13]],0,true),
  mov('a',[[0,15,180],[0,15,180],[2,13],[3,10],[3,8]]),mov('m',tabela),mov('b',[[-8,18.6],[0,14.1],[-5,14.1],[-3,10.1],[1,.8]])]}],
['fc',{n:'Cruzamento e finalização',m:15,pos:'Ataque',field:'meio',goal:'Levantar a bola na área e atacar o espaço entre goleiro e zagueiros.',
 load:'3 séries de 6 cruzamentos por lado',mat:'8 bolas, 1 gol com goleiro, coletes para 2 defensores',
 how:['O lateral conduz pelo corredor até a linha de cruzamento e levanta a bola na área.','Dois atacantes entram na área: um no primeiro poste e outro no segundo.','Goleiro e dois defensores marcam; finalize de primeira.','Depois das bolas de um lado, troque de lado e de função.'],
 tips:['Cruze rasteiro ou na zona entre goleiro e zagueiros.','Corridas curvas, de fora para dentro, para não ser marcado por trás.','Ataque a bola: nunca espere ela chegar.','Finalize de primeira, sem ajeitar.'],
 pieces:[mov('g',[[0,2],[0,2.5],[.5,3],[2,3.5],[1,2]],0,true),
  mov('z',[[-4,19],[-4,18],[-3,15],[-1,12],[-1,10]],0,true),mov('z',[[3,20],[4,18],[5,15],[6,12.5],[5,10.5]],0,true),
  mov('l',[[26,43],[28,36],[29,28],[29,25],[29,25]]),
  mov('a',[[-6,26],[-6,22],[-4,16],[-2,12],[0,9]]),mov('a',[[6,28],[6,24],[8,18],[8,13],[6,9]]),
  mov('b',[[26.2,42.1],[28.1,35.1],[29.1,27.1],[8,13.9],[1,.8]])]}]];
const BUILTIN={};Object.entries(SEED).forEach(([k,x])=>{BUILTIN['m-'+k]={id:'m-'+k,owner:'modelo',owner_name:'Modelo',pub:true,data:convert(x)}});
FIELD.forEach(([k,x])=>{BUILTIN['m-'+k]={id:'m-'+k,owner:'modelo',owner_name:'Modelo',pub:true,data:x}});
const DEFAULT_PLANS=[['Sessão A · Fundamentos',['aq','pg','dl','qd','vc']],['Sessão B · Posição e decisão',['aq','an','x1','rf','vc']],['Sessão C · Área e saída',['aq','cz','rp','pg','vc']],['Sessão D · Jogadores de linha',['fa','fr','fs','ft','fc']]];
const AGE=[['2 séries de 6 repetições','Sub-9: priorize brincadeira e confiança. Use bola menor e mais leve, gol reduzido, distâncias cerca de 30% menores e pouca queda em pé.'],
['3 séries de 6 repetições','Sub-11 / Sub-13: foco na técnica correta antes da velocidade. Adapte as distâncias ao tamanho do campo e do gol.'],
['3 a 4 séries de 8 repetições','Sub-15 ou mais: pode aumentar a força dos chutes, a oposição e a velocidade, mantendo descanso entre séries.']];

/* ============ ESTADO ============ */
let me=null,drills=new Map(),plans=[],keepers=[],si=0,foreign=null,view='treinar';
let id=null,mins=10,draft=null,editing=false,step=0,sel=-1,drag=null,undo=[];
let raf=0,playing=false,u=0,last=0,tick=0,left=0,wantPlay=!matchMedia('(prefers-reduced-motion: reduce)').matches;
const done=ls.get('gk-done3',{});
const getDrill=i=>BUILTIN[i]||drills.get(i);
const curPlan=()=>foreign||plans[si];
const readOnly=()=>!!foreign;
const mine=r=>r&&r.owner===me.id;

/* ============ DESENHO ============ */
let overrideMode='';
function svgFor(d,{edit=false,thumb=false,stepIdx=0}={}){
 const mode=draft&&edit?draft.field:(thumb?(d.field||'area'):(overrideMode||d.field||'area')),M=MODES[mode]||MODES.area,r=Math.max(.6,M.vb[2]/56);
 /* uma ponta de seta por cor (context-stroke não funciona no Safari) */
 /* cores escuras (treinador, volante) ganham um tom mais claro na seta para aparecer no gramado */
 const cols=new Set(),pre=thumb?'at':'ar',colOf=q=>q.k==='b'?'#fff':{'#222':'#ddd','#143a8f':'#8fb0ff'}[KINDS[q.k].c]||KINDS[q.k].c;
 let s=pitch(mode);
 d.pieces.forEach(q=>{
  if(!isMoving(q.k)||q.pts.length<2)return;
  const still=q.pts.every(p=>p.x===q.pts[0].x&&p.y===q.pts[0].y);if(still)return;
  const c=colOf(q);cols.add(c);
  s+=`<path d="${pathD(q)}" fill="none" stroke="${c}" stroke-width="${r*.2}" opacity=".8" marker-end="url(#${pre}${c.slice(1)})" ${q.k==='b'?`stroke-dasharray="${r*.6} ${r*.45}"`:''}/>`});
 s='<defs>'+[...cols].map(c=>`<marker id="${pre}${c.slice(1)}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0L10 5L0 10z" fill="${c}"/></marker>`).join('')+'</defs>'+s;
 d.pieces.forEach((q,i)=>{const p=q.pts[Math.min(stepIdx,q.pts.length-1)];
  s+=`<g id="p${i}" transform="translate(${p.x} ${-p.y})">${edit&&i===sel?`<circle r="${r*1.7}" fill="none" stroke="#fff" stroke-width="${r*.16}" stroke-dasharray="${r*.4} ${r*.3}"/>`:''}<g id="r${i}" transform="rotate(${p.a})">${shape(q.k,r,i)}</g>${label(q.k,r)}</g>`});
 if(edit&&sel>=0&&d.pieces[sel]){
  const q=d.pieces[sel],p=q.pts[Math.min(stepIdx,q.pts.length-1)],a=p.a*Math.PI/180,hr=r*2.5;
  s+=`<path d="M${p.x} ${-p.y}L${p.x+Math.sin(a)*hr} ${-(p.y+Math.cos(a)*hr)}" stroke="#fff" stroke-width="${r*.1}"/><circle cx="${p.x+Math.sin(a)*hr}" cy="${-(p.y+Math.cos(a)*hr)}" r="${r*.55}" fill="#fff" stroke="#111" stroke-width="${r*.12}"/>`;
  const h=ctrl(q,stepIdx);if(h)s+=`<path d="M${q.pts[stepIdx-1].x} ${-q.pts[stepIdx-1].y}L${h[0]} ${-h[1]}L${p.x} ${-p.y}" stroke="#fff" stroke-width="${r*.08}" stroke-dasharray="${r*.3} ${r*.3}" fill="none" opacity=".7"/><path d="M${h[0]} ${-h[1]-r*.7}l${r*.7} ${r*.7}l${-r*.7} ${r*.7}l${-r*.7} ${-r*.7}z" fill="#ffd21f" stroke="#111" stroke-width="${r*.1}"/>`;
 }
 return{s,vb:M.vb,r};
}
function ctrl(q,i){if(!(i>0&&q.pts[i]&&q.pts[i].cx!=null))return null;return[q.pts[i].cx,q.pts[i].cy]}
function draw(){
 const d=draft||getDrill(id)?.data;const f=$('field');if(!d||!d.pieces){f.innerHTML='';return}
 const o=svgFor(d,{edit:!!draft,stepIdx:step});f.setAttribute('viewBox',o.vb.join(' '));f.innerHTML=o.s;f.classList.toggle('edit',!!draft);f.setAttribute('aria-label','Visão aérea: '+(d.n||'exercício'));
 f.dataset.r=o.r;
 const used=[...new Set(d.pieces.map(q=>q.k))];
 $('legend').innerHTML=used.map(k=>KINDS[k].c&&KINDS[k].l?`<span><i style="background:${KINDS[k].c}"></i>${KINDS[k].l} ${KINDS[k].n}</span>`:`<span>${KINDS[k].n}</span>`).join('')+'<span>┅ bola</span><span>— movimento</span>';
}
function place(v){const d=draft||getDrill(id).data;d.pieces.forEach((q,i)=>{const p=pos(q,v),g=$('p'+i),rg=$('r'+i);if(g){g.setAttribute('transform',`translate(${p.x} ${-p.y})`);rg.setAttribute('transform',`rotate(${p.a})`)}})}
function frame(now){const d=draft||getDrill(id).data,dur=Math.max(1,steps(d)-1)*1100/+$('speed').value;u+=(now-last)/dur;last=now;if(u>1+900/dur)u=0;place(Math.min(1,u));raf=requestAnimationFrame(frame)}
/* ícones em SVG: os símbolos ▶ e ❚❚ viram emoji colorido no iPhone */
const ICON=n=>`<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
function setPlay(on){$('play').innerHTML=ICON(on?'pause':'play')+`<span class="lbl">${on?'Pausar':'Animar'}</span>`;$('play').setAttribute('aria-label',on?'Pausar animação':'Animar');$('preview').innerHTML=ICON(on?'pause':'play')+(on?'Pausar':'Ver animação')}
function halt(){cancelAnimationFrame(raf);playing=false;setPlay(false)}
function run(){cancelAnimationFrame(raf);playing=true;u=0;last=performance.now();setPlay(true);raf=requestAnimationFrame(frame)}
$('play').onclick=()=>{wantPlay=!playing;playing?halt():run()};
$('preview').onclick=()=>{if(playing){halt();draw()}else if(steps(draft)>1){draw();run()}else $('msg').textContent='Crie um segundo passo para animar.'};

/* ============ CRONÔMETRO ============ */
const fmt=s=>String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');
let ac=null,wl=null;
const AC=window.AudioContext||window.webkitAudioContext;
/* mantém a tela acesa enquanto o cronômetro roda (onde o navegador permite) */
const awake=async on=>{try{if(on){wl=await navigator.wakeLock?.request('screen')}else{await wl?.release();wl=null}}catch{}};
function beep(){try{ac=ac||new AC();ac.resume();[0,.35,.7].forEach(t=>{const o=ac.createOscillator(),g=ac.createGain();o.frequency.value=880;g.gain.value=.25;o.connect(g);g.connect(ac.destination);o.start(ac.currentTime+t);o.stop(ac.currentTime+t+.2)})}catch{}
 try{navigator.vibrate?.([300,150,300,150,300])}catch{}}
function stop(){clearInterval(tick);tick=0;$('timer').textContent='Iniciar';awake(false)}
$('timer').onclick=()=>{if(tick){stop();return}
 try{ac=ac||new AC();ac.resume()}catch{} /* o som só é liberado a partir de um toque do usuário */
 awake(true);if(!left)left=mins*60;const end=Date.now()+left*1000;$('timer').textContent='Pausar';
 tick=setInterval(()=>{left=Math.max(0,Math.round((end-Date.now())/1000));$('clock').textContent=fmt(left);if(!left){stop();$('timer').textContent='Tempo! Reiniciar';beep()}},250)};
document.addEventListener('visibilitychange',()=>{if(tick&&document.visibilityState==='visible')awake(true)});
$('reset').onclick=()=>{stop();left=mins*60;$('clock').textContent=fmt(left)};

/* ============ TREINAR ============ */
const li=a=>(a||[]).map(t=>`<li>${esc(t)}</li>`).join('');
const btn=(txt,fn,label,cls)=>{const b=document.createElement('button');b.type='button';b.textContent=txt;b.onclick=fn;if(label)b.setAttribute('aria-label',label);if(cls)b.className=cls;return b};
function confirmBtn(b,fn){const t=b.textContent;if(b.dataset.ok){delete b.dataset.ok;fn()}else{b.dataset.ok=1;b.textContent='Confirmar?';setTimeout(()=>{if(b.dataset.ok){delete b.dataset.ok;b.textContent=t}},3000)}}
let saveT={};const later=(k,fn)=>{clearTimeout(saveT[k]);saveT[k]=setTimeout(fn,500)};
/* só copia os campos que o servidor define: copiar r.data apagaria edições feitas enquanto o salvamento estava em andamento */
async function savePlan(p){later('p'+p.id,async()=>{try{const r=await api.save('plans',p);Object.assign(p,{id:r.id,owner:r.owner,owner_name:r.owner_name,created_at:r.created_at})}catch(e){toast('Não salvou o treino: '+friendly(e))}})}

function side(){
 const ro=readOnly(),p=curPlan();
 $('banner').hidden=!ro;
 if(ro){$('banner').innerHTML=`<span>Treino de <b>${esc(p.owner_name)}</b>, somente leitura.</span>`;const row=document.createElement('span');row.className='row';
  row.append(btn('Copiar para meus treinos',copyPlan,null,'primary'),btn('Voltar aos meus',()=>{foreign=null;nav('treinar')}));$('banner').append(row)}
 $('sessions').innerHTML='';plans.forEach((s,i)=>{const b=btn(s.data.name,()=>{if(draft)return;foreign=null;si=i;go(s.data.items[0])});b.setAttribute('aria-pressed',!ro&&i===si);$('sessions').append(b)});
 $('newS').hidden=ro;$('planBtns').hidden=ro;
 if(!p){$('sName').textContent='Sem treino';$('sMeta').textContent='';$('list').innerHTML='';return}
 $('sName').textContent=p.data.name.split(' · ')[0];
 const total=p.data.items.reduce((t,i)=>t+i.m,0),n=p.data.items.filter(i=>done[i.u]).length;
 $('sMeta').textContent=`${total} min · ${ro?p.data.items.length+' exercícios':n+' de '+p.data.items.length+' concluídos'}`;
 const ed=editing&&!ro;
 $('editS').textContent=ed?'Concluir':'Editar treino';$('editS').setAttribute('aria-pressed',ed);$('list').classList.toggle('editing',ed);
 $('tools').hidden=!ed;$('rename').value=p.data.name;$('pubS').checked=p.pub;
 const opt=(label,rows)=>rows.length?`<optgroup label="${esc(label)}">${rows.map(r=>`<option value="${esc(r.id)}">${esc(r.data.n)} (${esc(r.data.m)} min)</option>`).join('')}</optgroup>`:'';
 const all=[...drills.values()];
 $('lib').innerHTML=POS.map(g=>opt('Modelos · '+g,Object.values(BUILTIN).filter(r=>r.data.pos===g))).join('')+opt('Meus exercícios',all.filter(mine))+opt('Da comunidade',all.filter(r=>!mine(r)));
 $('list').innerHTML=p.data.items.length||!ed?'':'<p class="mute">Nenhum exercício ainda. Escolha um acima e toque em “Adicionar ao treino”.</p>';
 p.data.items.forEach((it,j)=>{const dr=getDrill(it.d);if(!dr)return;const row=document.createElement('div');row.className=ed?'item ed':'item';
  const name=btn('',()=>{if(!draft)go(it)},null,'nm');name.innerHTML=`<span>${esc(dr.data.n)}</span>`+(ed?'':`<span>${it.m}'</span>`);name.setAttribute('aria-pressed',it.d===id);
  if(ed){
   const m=document.createElement('input');m.type='number';m.min=1;m.max=90;m.value=it.m;m.setAttribute('aria-label','Minutos');m.onchange=()=>{it.m=Math.min(90,Math.max(1,Math.round(+m.value)||1));savePlan(p);side()};
   const mv=k=>{if(!p.data.items[k])return;[p.data.items[j],p.data.items[k]]=[p.data.items[k],p.data.items[j]];savePlan(p);side()};
   row.append(name,m,btn('↑',()=>mv(j-1),'Subir','sm'),btn('↓',()=>mv(j+1),'Descer','sm'),btn('✕',()=>{p.data.items.splice(j,1);savePlan(p);side()},'Tirar do treino','sm'));
  }else{
   if(!ro){const c=document.createElement('input');c.type='checkbox';c.checked=!!done[it.u];c.setAttribute('aria-label','Concluído: '+dr.data.n);c.onchange=()=>{done[it.u]=c.checked;ls.set('gk-done3',done);side()};const lab=document.createElement('label');lab.className='ck';lab.append(c);row.append(lab)}
   row.append(name)}
  $('list').append(row)});
}
function show(){
 halt();step=0;const r=getDrill(id),a=+$('age').value;
 /* treino sem exercício: mostra o campo vazio com uma orientação, em vez de uma tela em branco */
 const empty=!r;['info','timerRow','ctl','acts','legendBox'].forEach(i=>$(i).hidden=empty);
 if(empty){const p=curPlan(),none=!p||!p.data.items.length,M=MODES[overrideMode]||MODES.area,f=$('field');
  $('title').textContent=none?'Treino vazio':'Escolha um exercício';
  $('goal').textContent=none?(readOnly()?'Este treino ainda não tem exercícios.':'Adicione exercícios em “Editar treino” ou desenhe o seu em “Novo exercício”.'):'Toque em um exercício da lista.';
  f.setAttribute('viewBox',M.vb.join(' '));f.setAttribute('aria-label','Campo vazio');f.classList.remove('edit');
  f.innerHTML=pitch(overrideMode||'area')+`<text x="0" y="${M.vb[1]+M.vb[3]*.42}" text-anchor="middle" font-size="${M.vb[2]/20}" font-weight="700" fill="#fff" opacity=".85" font-family="Barlow,sans-serif">Nenhum exercício aqui ainda</text>`;
  $('legend').innerHTML='';side();return}
 const x=r.data;$('mode').value=overrideMode||x.field||'area';
 $('title').textContent=x.n;$('goal').textContent=(x.goal?x.goal+' · ':'')+mins+' min';
 $('how').innerHTML=li(x.how);$('tips').innerHTML=li(x.tips);
 $('load').textContent=x.load||(/^m-(aq|vc)$/.test(id)?mins+' minutos contínuos':AGE[a][0]);$('mat').textContent='Material: '+(x.mat||'a definir');
 $('author').textContent=r.owner==='modelo'?'Exercício modelo':'Criado por '+r.owner_name;$('ageNote').textContent=AGE[a][1];
 $('copy').textContent=mine(r)?'Editar desenho':'Copiar e editar';$('delD').hidden=!mine(r);
 side();draw();const frm=steps(x)>1;$('play').disabled=!frm;if(wantPlay&&frm)run();
}
function go(it){if(!it){id=null;show();return}id=it.d;mins=it.m;overrideMode='';stop();left=mins*60;$('clock').textContent=fmt(left);show()}
$('age').onchange=()=>{if(!draft)show()};
$('mode').onchange=e=>{if(draft)return;overrideMode=e.target.value;halt();draw();if(wantPlay&&steps(getDrill(id).data)>1)run()};
$('speed').onchange=()=>{};

/* montagem */
$('newS').onclick=async()=>{if(draft)return;try{const r=await api.save('plans',{data:{name:'Meu treino '+(plans.length+1),items:[]},pub:true});plans.push(r);si=plans.length-1;editing=true;foreign=null;go(null);side()}catch(e){toast(e.message)}};
$('editS').onclick=()=>{if(draft)return;editing=!editing;side()};
$('rename').onchange=e=>{const p=curPlan();p.data.name=e.target.value.trim()||p.data.name;savePlan(p);side()};
$('pubS').onchange=e=>{const p=curPlan();p.pub=e.target.checked;savePlan(p);toast(p.pub?'Treino visível para outros treinadores':'Treino privado')};
$('addEx').onclick=()=>{const d=$('lib').value,p=curPlan(),r=getDrill(d);if(!r)return;const it={u:uid(),d,m:r.data.m};p.data.items.push(it);savePlan(p);go(it)};
$('delS').onclick=e=>confirmBtn(e.target,async()=>{const p=curPlan();try{if(p.id)await api.del('plans',p.id)}catch(x){toast(x.message);return}plans.splice(si,1);si=0;editing=false;go(plans[0]?.data.items[0]);side()});
async function copyPlan(){const p=foreign;if(!p)return;toast('Copiando…');
 try{const map={};
  for(const it of p.data.items){const r=getDrill(it.d);if(!r||mine(r)||r.owner==='modelo'){map[it.d]=it.d;continue}
   if(!map[it.d]){const c=await api.save('drills',{data:{...r.data,n:r.data.n},pub:false});drills.set(c.id,c);map[it.d]=c.id}}
  const np=await api.save('plans',{data:{name:p.data.name+' (cópia)',items:p.data.items.map(i=>({u:uid(),d:map[i.d],m:i.m}))},pub:false});
  plans.push(np);foreign=null;si=plans.length-1;toast('Treino copiado para a sua conta');nav('treinar');go(np.data.items[0])}
 catch(e){toast('Não copiou: '+e.message)}}

/* ============ EDITOR ============ */
const clone=o=>JSON.parse(JSON.stringify(o));
const snap=()=>{undo.push(JSON.stringify(draft.pieces));if(undo.length>40)undo.shift()};
function open(src,key){
 halt();stop();const L=src?steps(src):1;
 const pieces=src?clone(src.pieces).map(q=>{if(isMoving(q.k)&&q.pts.length<L)while(q.pts.length<L)q.pts.push({...q.pts[q.pts.length-1],cx:null,cy:null});return q}):[{k:'g',pts:[pt(0,2)]},{k:'b',pts:[pt(0,8)]},{k:'t',pts:[pt(2,9,180)]}];
 draft={key:key||null,len:L,pieces,field:src?.field||'area',pub:true,n:src?.n||''};step=0;sel=-1;undo=[];editing=false;
 const fromOther=src&&!key;
 $('eName').value=src?(fromOther?src.n+' (meu)':src.n):'';$('eMin').value=src?.m||10;$('eGoal').value=src?.goal||'';
 $('eHow').value=(src?.how||[]).join('\n');$('eTips').value=(src?.tips||[]).join('\n');$('eMat').value=src?.mat||'';$('eField').value=draft.field;
 $('ePub').checked=key?getDrill(key).pub:true;
 $('title').textContent=key?'Editando exercício':'Novo exercício';$('goal').textContent='';$('msg').textContent='';
 ['info','timerRow','ctl','acts','legendBox'].forEach(i=>$(i).hidden=true);$('editor').hidden=false;$('title').scrollIntoView({block:'start'});side();stepsUI();draw();
}
function close(){halt();draft=null;sel=-1;['info','timerRow','ctl','acts','legendBox'].forEach(i=>$(i).hidden=false);$('editor').hidden=true}
function stepsUI(){$('steps').innerHTML='';for(let i=0;i<draft.len;i++){const b=btn(i+1,()=>{halt();step=i;stepsUI();draw()},'Passo '+(i+1));b.setAttribute('aria-pressed',i===step);$('steps').append(b)}
 $('delStep').disabled=draft.len<2;const q=draft.pieces[sel];$('selName').textContent=q?KINDS[q.k].n+(q.pts.length>1||!isMoving(q.k)?'':''):'Nenhuma peça selecionada';
 const mv=q&&isMoving(q.k);$('curve').disabled=!mv||step===0;$('straight').disabled=!mv||step===0||!(q.pts[step]?.cx!=null);$('rotL').disabled=$('rotR').disabled=$('delP').disabled=!q;$('undo').disabled=!undo.length}
const cur$=()=>draft.pieces[sel]?.pts[Math.min(step,draft.pieces[sel].pts.length-1)];
$('newD').onclick=()=>{if(!draft){foreign&&(foreign=null);open(null)}};
$('copy').onclick=()=>{const r=getDrill(id);open(r.data,mine(r)?r.id:null)};
$('delD').onclick=e=>confirmBtn(e.target,async()=>{const r=getDrill(id);if(!mine(r))return;try{await api.del('drills',r.id)}catch(x){toast(x.message);return}
 drills.delete(r.id);for(const p of plans){const n=p.data.items.length;p.data.items=p.data.items.filter(i=>i.d!==r.id);if(n!==p.data.items.length)savePlan(p)}
 go(curPlan()?.data.items[0])});
Object.entries(KINDS).forEach(([k,K])=>{const b=btn('',()=>{if(k==='b'&&draft.pieces.some(q=>q.k==='b')){$('msg').textContent='Já há uma bola em movimento. Use “Bola parada” para outras.';return}
  halt();snap();const n=draft.pieces.filter(q=>q.k===k).length,x=-6+(n%9)*1.5,y=k==='g'?2:7;
  draft.pieces.push({k,pts:isMoving(k)?Array.from({length:draft.len},()=>pt(x,y,NEW_ANGLE[k]||0)):[pt(x,y)]});sel=draft.pieces.length-1;$('msg').textContent='';stepsUI();draw()});
 b.className='pk';b.innerHTML=`<i style="background:${K.c||(k==='c'?'#ff7a00':'#fff')}"></i>${K.n}`;$('pieces').append(b)});
$('addStep').onclick=()=>{if(draft.len>=14){$('msg').textContent='Máximo de 14 passos.';return}halt();snap();draft.pieces.forEach(q=>{if(isMoving(q.k)){const p=q.pts[step];q.pts.splice(step+1,0,{...p,cx:null,cy:null})}});draft.len++;step++;stepsUI();draw()};
$('delStep').onclick=()=>{if(draft.len<2)return;halt();snap();draft.pieces.forEach(q=>{if(isMoving(q.k))q.pts.splice(step,1)});draft.len--;step=Math.min(step,draft.len-1);stepsUI();draw()};
$('delP').onclick=()=>{if(sel<0)return;halt();snap();draft.pieces.splice(sel,1);sel=-1;stepsUI();draw()};
const turn=d=>()=>{const p=cur$();if(!p)return;snap();p.a=(p.a+d+360)%360;draw();stepsUI()};$('rotL').onclick=turn(-45);$('rotR').onclick=turn(45);
$('curve').onclick=()=>{const q=draft.pieces[sel];if(!q||step===0)return;snap();const A=q.pts[step-1],B=q.pts[step],mx=(A.x+B.x)/2,my=(A.y+B.y)/2,dx=B.x-A.x,dy=B.y-A.y,l=Math.hypot(dx,dy)||1,k=Math.max(2,l*.3);
 B.cx=Math.round((mx-dy/l*k)*10)/10;B.cy=Math.round((my+dx/l*k)*10)/10;draw();stepsUI()};
$('straight').onclick=()=>{const q=draft.pieces[sel];if(!q)return;snap();q.pts[step].cx=q.pts[step].cy=null;draw();stepsUI()};
$('undo').onclick=()=>{if(!undo.length)return;halt();draft.pieces=JSON.parse(undo.pop());draft.len=steps(draft);step=Math.min(step,draft.len-1);if(sel>=draft.pieces.length)sel=-1;stepsUI();draw()};
$('eField').onchange=e=>{halt();draft.field=e.target.value;draw()};
/* arrastar */
const PT=e=>{const f=$('field'),p=new DOMPoint(e.clientX,e.clientY).matrixTransform(f.getScreenCTM().inverse());return{x:Math.round(p.x*10)/10,y:Math.round(-p.y*10)/10}};
$('field').onpointerdown=e=>{if(!draft)return;if(playing){halt();draw()}
 const m=PT(e),r=+$('field').dataset.r;drag=null;
 if(sel>=0&&draft.pieces[sel]){const q=draft.pieces[sel],p=cur$(),a=p.a*Math.PI/180,hx=p.x+Math.sin(a)*r*2.5,hy=p.y+Math.cos(a)*r*2.5;
  if(Math.hypot(m.x-hx,m.y-hy)<r*1.2)drag={t:'rot'};
  else{const h=ctrl(q,Math.min(step,q.pts.length-1));if(h&&Math.hypot(m.x-h[0],m.y-h[1])<r*1.3)drag={t:'ctl'}}}
 if(!drag){let best=r*2.2,hit=-1;draft.pieces.forEach((q,i)=>{const p=q.pts[Math.min(step,q.pts.length-1)],d=Math.hypot(p.x-m.x,p.y-m.y);if(d<=best){best=d;hit=i}});
  sel=hit;if(hit>=0)drag={t:'move'}}
 if(drag){$('field').setPointerCapture(e.pointerId);drag.moved=false}stepsUI();draw()};
$('field').onpointermove=e=>{if(!draft||!drag)return;const m=PT(e),p=cur$();if(!p)return;
 if(!drag.moved){drag.moved=true;snap()} /* só entra no “Desfazer” se a peça realmente se mexeu */
 if(drag.t==='move'){const M=MODES[draft.field].vb;p.x=Math.max(M[0]+.5,Math.min(-M[0]-.5,m.x));p.y=Math.max(-2,Math.min(-M[1]-3,m.y))}
 else if(drag.t==='rot'){p.a=Math.round((Math.atan2(m.x-p.x,m.y-p.y)*180/Math.PI+360)%360/5)*5%360}
 else{p.cx=m.x;p.cy=m.y}
 draw()};
$('field').onpointerup=$('field').onpointercancel=()=>{if(drag){drag=null;stepsUI();draw()}};
/* avisa antes de fechar a página com um exercício em edição */
addEventListener('beforeunload',e=>{if(draft){e.preventDefault();e.returnValue=''}});
$('cancel').onclick=()=>{close();go(curPlan()?.data.items.find(i=>i.d===id)||curPlan()?.data.items[0])};
$('save').onclick=async()=>{const n=$('eName').value.trim();if(!n){$('msg').textContent='Dê um nome ao exercício.';$('eName').focus();return}
 if(!draft.pieces.length){$('msg').textContent='Coloque ao menos uma peça no campo.';return}
 const lines=i=>$(i).value.split('\n').map(t=>t.trim().slice(0,400)).filter(Boolean).slice(0,20);
 const data={n,m:Math.min(90,Math.max(1,Math.round(+$('eMin').value)||10)),goal:$('eGoal').value.trim(),how:lines('eHow'),tips:lines('eTips'),mat:$('eMat').value.trim(),field:draft.field,pieces:draft.pieces};
 $('save').disabled=true;
 try{const r=await api.save('drills',{id:draft.key||undefined,data,pub:$('ePub').checked});drills.set(r.id,r);
  let it;const p=plans[si];
  if(!draft.key){if(!p)throw new Error('Crie um treino antes.');it={u:uid(),d:r.id,m:data.m};p.data.items.push(it);savePlan(p);foreign=null}
  else{for(const q of plans){q.data.items.forEach(i=>{if(i.d===r.id)i.m=data.m});savePlan(q)}it=p.data.items.find(i=>i.d===r.id)||{d:r.id,m:data.m}}
  close();wantPlay=true;toast('Exercício salvo');go(it)}
 catch(e){$('msg').textContent='Não salvou: '+e.message}finally{$('save').disabled=false}};

/* ============ COMUNIDADE ============ */
function thumb(r){const o=svgFor(r.data,{thumb:true});return `<svg viewBox="${o.vb.join(' ')}" aria-hidden="true">${o.s.replace(/ id="[pr]\d+"/g,'')}</svg>`}
function community(){
 const q=$('q').value.trim().toLowerCase(),hit=(...t)=>!q||t.join(' ').toLowerCase().includes(q);
 const recent=(a,b)=>(+new Date(b.created_at)||0)-(+new Date(a.created_at)||0);
 const others=allPlans.filter(p=>!mine(p)&&hit(p.data.name,p.owner_name)).sort(recent),D=[...drills.values()].filter(r=>!mine(r)&&hit(r.data.n,r.owner_name)).sort(recent);
 $('comPlans').innerHTML=others.length?'':'<p class="mute">Nenhum treino de outros treinadores ainda.</p>';
 others.forEach(p=>{const c=document.createElement('div');c.className='card';const mm=p.data.items.reduce((t,i)=>t+i.m,0);
  c.innerHTML=`<h3>${esc(p.data.name)}</h3><span class="by">por <b>${esc(p.owner_name)}</b> · ${p.data.items.length} exercícios · ${esc(mm)} min</span><span class="mute">${esc(p.data.items.map(i=>getDrill(i.d)?.data.n).filter(Boolean).join(', '))}</span>`;
  const row=document.createElement('div');row.className='row';row.append(btn('Ver',()=>{foreign=p;editing=false;nav('treinar');go(p.data.items[0])},null,'primary'),btn('Copiar',async()=>{foreign=p;await copyPlan()}));c.append(row);$('comPlans').append(c)});
 $('comDrills').innerHTML=D.length?'':'<p class="mute">Nenhum exercício de outros treinadores ainda.</p>';
 D.forEach(r=>{const c=document.createElement('div');c.className='card';
  c.innerHTML=thumb(r)+`<h3>${esc(r.data.n)}</h3><span class="by">por <b>${esc(r.owner_name)}</b> · ${esc(r.data.m)} min</span>`;
  c.append(btn('Copiar e editar',()=>{nav('treinar');foreign=null;id=r.id;mins=r.data.m;open(r.data,null)}));$('comDrills').append(c)});
}
$('q').oninput=community;

/* imprimir: monta uma folha limpa (desenho + instruções) de cada exercício do treino */
function printPlan(){
 const p=curPlan();if(!p||draft)return;
 const total=p.data.items.reduce((t,i)=>t+i.m,0);
 $('print').innerHTML=`<h1>${esc(p.data.name)}</h1><p class="meta">${esc(total)} min${readOnly()?' · por '+esc(p.owner_name):''}</p>`+
  p.data.items.map((it,j)=>{const r=getDrill(it.d);if(!r)return'';const x=r.data;
   return `<section class="pi"><h2>${j+1}. ${esc(x.n)} <small>${esc(it.m)} min</small></h2><div class="pr">${thumb(r)}<div>${x.goal?`<p><b>Objetivo:</b> ${esc(x.goal)}</p>`:''}<h3>Como fazer</h3><ol>${li(x.how)}</ol><h3>O que corrigir</h3><ul>${li(x.tips)}</ul><p><b>Material:</b> ${esc(x.mat||'a definir')}</p></div></div></section>`}).join('');
 const t=document.title;document.title=p.data.name;window.print();document.title=t}
$('printS').onclick=printPlan;
let allPlans=[];

/* ============ GOLEIROS ============ */
const SKL={g:['Pegada','Deslocamento','Queda','Posição','Reposição'],l:['Passe','Controle','Posicionamento','Finalização','Decisão']};
const GROUPS={g:'Goleiros',l:'Jogadores de linha'};
function table(){const t=$('eval');t.innerHTML='';
 if(!keepers.length){t.innerHTML='<tr><td class="mute">Nenhum atleta ainda. Digite o nome acima.</td></tr>';return}
 for(const ty of['g','l']){const list=keepers.filter(k=>k.data.t===ty);if(!list.length)continue;
  t.insertRow().innerHTML=`<th>${GROUPS[ty]}</th>`+SKL[ty].map(k=>`<th>${k}</th>`).join('')+'<th></th>';
  list.forEach(k=>{const tr=t.insertRow();tr.insertCell().textContent=k.data.n;
   SKL[ty].forEach((s,j)=>{const sel=document.createElement('select');sel.setAttribute('aria-label',s+' de '+k.data.n);['–',1,2,3,4,5].forEach(v=>sel.add(new Option(v,v)));sel.value=k.data.s[j]||'–';
    sel.onchange=()=>{k.data.s[j]=sel.value==='–'?'':sel.value;later('k'+k.id,()=>api.save('keepers',k).catch(e=>toast(friendly(e))))};tr.insertCell().append(sel)});
   const b=document.createElement('button');b.textContent='Remover';b.onclick=()=>confirmBtn(b,async()=>{try{await api.del('keepers',k.id);keepers=keepers.filter(x=>x!==k);table()}catch(e){toast(friendly(e))}});tr.insertCell().append(b)})}}
$('add').onsubmit=async e=>{e.preventDefault();const n=$('name').value.trim();if(!n)return;try{keepers.push(await api.save('keepers',{data:{n,t:$('ktype').value,s:[]},pub:false}));$('name').value='';table()}catch(x){toast(friendly(x))}};

/* ciclo de 4 semanas, por tipo de atleta */
const CICLO={g:[['Postura e pegada','Ritmo lento, correção individual'],['Deslocamento e queda','Juntar passada lateral com defesa'],['Posicionamento e 1x1','Chutes de ângulos variados'],['Situações de jogo','Decisão rápida e reavaliação dos atletas']],
 l:[['Base técnica: passe, controle e condução','Ritmo controlado, correção individual'],['Movimentação sem bola: apoio e desmarque','Acrescentar oposição passiva'],['Decisão sob pressão: jogos reduzidos e 1x1','Oposição ativa, menos tempo para decidir'],['Situações de jogo: transições e finalização','Jogo condicionado e reavaliação dos atletas']]};
function cycle(){const k=$('cycleSel').value;ls.set('gk-cycle',k);
 $('cycle').innerHTML='<tr><th>Semana</th><th>Foco</th><th>Como progredir</th></tr>'+CICLO[k].map((r,i)=>`<tr><td>${i+1}</td><td>${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('')}
$('cycleSel').value=CICLO[ls.get('gk-cycle','g')]?ls.get('gk-cycle','g'):'g';$('cycleSel').onchange=cycle;cycle();

/* ============ NAVEGAÇÃO / LOGIN ============ */
function nav(v){view=v;['treinar','comunidade','goleiros'].forEach(x=>{$('v-'+x).hidden=x!==v});document.querySelectorAll('[data-v]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===v));scrollTo({top:0});
 if(v!=='treinar')halt();else if(id)show();
 if(v==='comunidade'){community();refreshCommunity().then(()=>{if(view==='comunidade')community()})}}
/* menu do topo (computador) e barra inferior (celular) */
document.addEventListener('click',e=>{const b=e.target.closest('[data-v]');if(b&&!draft)nav(b.dataset.v)});
/* abas "Como fazer / Corrigir / Material" */
function setTab(k){document.querySelectorAll('#info [data-tab]').forEach(b=>{const on=b.dataset.tab===k;b.setAttribute('aria-pressed',on);$('tab-'+b.dataset.tab).hidden=!on})}
$('info').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(b)setTab(b.dataset.tab)});
setTab('how');setPlay(false);
/* tela de entrada: in = entrar · up = criar conta · forgot = pedir link por e-mail · reset = escolher nova senha */
let mode='in';
const HINT={in:'Monte treinos, desenhe exercícios e veja o que outros treinadores criaram.',up:'Crie sua conta para salvar seus treinos e compartilhar com outros treinadores.',
 forgot:'Digite o e-mail da sua conta. Enviaremos um link para você criar uma nova senha.',reset:'Escolha uma nova senha para a sua conta.'};
function authMode(m){mode=m;const tab=m==='in'||m==='up',E=REMOTE;
 $('tabIn').setAttribute('aria-pressed',m==='in');$('tabUp').setAttribute('aria-pressed',m==='up');$('seg').hidden=!tab;
 $('fUser').hidden=!tab;$('fEmail').hidden=!(E&&(m==='up'||m==='forgot'));$('fPass').hidden=!(tab||m==='reset');$('fPass2').hidden=m!=='reset';
 $('forgotLink').hidden=!(E&&m==='in');$('backLink').hidden=!(m==='forgot');
 $('fUser').firstElementChild.textContent=m==='up'?'Nome de usuário (3 a 20 letras, números ou _)':E?'Usuário ou e-mail':'Usuário';
 $('user').placeholder=m==='up'?'ex: prof_carlos':E?'seu usuário ou e-mail':'ex: prof_carlos';$('fEmail').firstElementChild.textContent=m==='forgot'?'E-mail da conta':'E-mail (para recuperar a senha)';$('user').maxLength=m==='up'?20:120;
 $('fPass').firstElementChild.textContent=m==='reset'?'Nova senha':'Senha';
 $('authBtn').textContent={in:'Entrar',up:'Criar conta',forgot:'Enviar link',reset:'Salvar nova senha'}[m];
 $('pass').autocomplete=m==='in'?'current-password':'new-password';$('authHint').textContent=HINT[m];
 setMsg($('authMsg'),'')}
function setMsg(el,t,good){el.textContent=t;el.classList.toggle('ok',!!good)}
$('tabIn').onclick=()=>authMode('in');$('tabUp').onclick=()=>authMode('up');
$('forgotLink').onclick=()=>authMode('forgot');$('backLink').onclick=()=>authMode('in');
$('authForm').onsubmit=async e=>{e.preventDefault();const m=$('authMsg'),id=$('user').value.trim(),em=$('email').value.trim(),p=$('pass').value;setMsg(m,'');
 if(mode==='forgot'){if(!okMail(em)){setMsg(m,'Digite um e-mail válido.');return}
  $('authBtn').disabled=true;
  try{await api.forgot(em);setMsg(m,'Pronto! Se esse e-mail tiver uma conta, enviamos um link para criar a nova senha. Veja também a caixa de spam.',true)}
  catch(x){setMsg(m,friendly(x))}finally{$('authBtn').disabled=false}return}
 if(mode==='reset'){if(p.length<6){setMsg(m,'A senha precisa ter ao menos 6 caracteres.');return}
  if(p!==$('pass2').value){setMsg(m,'As duas senhas não são iguais.');return}
  $('authBtn').disabled=true;
  try{await api.setPassword(p);$('pass').value=$('pass2').value='';history.replaceState(null,'',location.pathname);toast('Senha alterada');await enter()}
  catch(x){setMsg(m,friendly(x))}finally{$('authBtn').disabled=false}return}
 const useMail=REMOTE&&mode==='in'&&id.includes('@');
 if(useMail?!okMail(id):!okUser(id)){setMsg(m,mode==='in'&&REMOTE?'Digite seu usuário (3 a 20 letras, números ou _) ou seu e-mail.':'Use de 3 a 20 letras, números ou _ (sem espaços).');return}
 if(mode==='up'&&REMOTE&&!okMail(em)){setMsg(m,'Digite um e-mail válido: é por ele que você recupera a senha.');return}
 if(p.length<6){setMsg(m,'A senha precisa ter ao menos 6 caracteres.');return}
 $('authBtn').disabled=true;
 try{me=await(mode==='in'?api.signIn(id,p):api.signUp(id,p,REMOTE?em:''));$('pass').value='';await enter()}
 catch(x){setMsg(m,friendly(x))}
 finally{$('authBtn').disabled=false}};
async function logout(){profile(false);halt();stop();try{await api.signOut()}catch{}me=null;draft=null;$('app').hidden=true;$('auth').hidden=false;$('pass').value='';authMode('in')}
$('out').onclick=logout;$('profOut').onclick=logout;
/* traduz erros técnicos em algo que o treinador consegue resolver */
function friendly(e){const m=String(e?.message||e);
 if(/does not exist|schema cache|PGRST20|42P01/i.test(m))return'O banco ainda não foi preparado. Rode o arquivo supabase.sql no Supabase (veja o README).';
 if(/Invalid login/i.test(m))return'Usuário/e-mail ou senha incorretos. Se você cadastrou um e-mail, entre com ele em vez do usuário.';
 if(/already (registered|exists)|database error saving new user|duplicate key/i.test(m))return'Esse usuário ou e-mail já tem conta. Escolha outro nome ou use “Entrar” (ou “Esqueci minha senha”).';
 if(/rate limit|too many|security purposes/i.test(m))return'Muitas tentativas seguidas. Espere um minuto e tente de novo.';
 if(/same password|different from the old/i.test(m))return'A nova senha precisa ser diferente da atual.';
 if(/password.*(at least|should be)|weak/i.test(m))return'Essa senha é fraca demais. Use ao menos 6 caracteres, de preferência misturando letras e números.';
 if(/invalid email|email address.*invalid|unable to validate email/i.test(m))return'Esse e-mail não parece válido.';
 if(/sending.*email|error sending|smtp/i.test(m))return'O Supabase não conseguiu enviar o e-mail. Configure um servidor de e-mail (SMTP) no painel do Supabase (veja o README).';
 if(/failed to fetch|networkerror|load failed/i.test(m))return'Sem conexão com o servidor. Verifique a internet e tente de novo.';
 return m}

/* ============ PERFIL (bolinha no topo) ============ */
function paintAv(el){el.textContent='';const a=okAvatar(me?.avatar);
 if(a){const i=new Image();i.alt='';i.src=a;el.append(i)}else el.textContent=(me?.name||'?')[0].toUpperCase()}
let profFrom=null;
function fillProfile(){paintAv($('avBig'));$('pNome').textContent='@'+me.name;
 $('mailBox').hidden=!REMOTE;$('pMail').textContent=me.email||'Nenhum e-mail cadastrado';$('newMail').value='';
 $('fotoDel').hidden=!okAvatar(me.avatar);$('newPass').value='';$('newPass').type='password';$('showPass').textContent='Mostrar';
 setMsg($('pMsg'),'')}
function profile(on){const p=$('prof');if(!on){if(p.hidden)return;p.hidden=true;document.body.classList.remove('modal');profFrom?.focus?.();return}
 if(!me)return;profFrom=document.activeElement;fillProfile();p.hidden=false;document.body.classList.add('modal');$('profX').focus()}
$('av').onclick=()=>profile(true);$('profX').onclick=()=>profile(false);
$('prof').addEventListener('click',e=>{if(e.target===$('prof'))profile(false)});
document.addEventListener('keydown',e=>{const p=$('prof');if(p.hidden)return;
 if(e.key==='Escape'){profile(false);return}
 if(e.key==='Tab'){const f=[...p.querySelectorAll('button,input,summary')].filter(x=>!x.disabled&&x.type!=='file'&&x.offsetParent!==null);
  if(!f.length)return;const a=f[0],z=f[f.length-1];
  if(e.shiftKey&&document.activeElement===a){e.preventDefault();z.focus()}else if(!e.shiftKey&&document.activeElement===z){e.preventDefault();a.focus()}}});
/* foto: recorta o centro em quadrado, reduz para 192 px e salva como JPEG leve */
function shrink(file){return new Promise((res,rej)=>{
 if(!/^image\//.test(file.type)||file.size>20e6)return rej(new Error('Escolha uma foto (imagem) de até 20 MB.'));
 const r=new FileReader();r.onerror=()=>rej(new Error('Não consegui ler esse arquivo.'));
 r.onload=()=>{const i=new Image();i.onerror=()=>rej(new Error('Não consegui abrir essa imagem. Tente outra foto.'));
  i.onload=()=>{const S=192,c=document.createElement('canvas');c.width=c.height=S;const x=c.getContext('2d'),m=Math.min(i.width,i.height);
   if(!m)return rej(new Error('Imagem vazia.'));
   x.fillStyle='#fff';x.fillRect(0,0,S,S);x.drawImage(i,(i.width-m)/2,(i.height-m)/2,m,m,0,0,S,S);
   for(const q of[.85,.7,.55,.4]){const u=c.toDataURL('image/jpeg',q);if(okAvatar(u))return res(u)}rej(new Error('Foto complexa demais. Tente outra.'))};
  i.src=r.result};r.readAsDataURL(file)})}
$('foto').onclick=()=>$('fotoIn').click();
$('fotoIn').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;setMsg($('pMsg'),'Enviando foto…',true);
 try{const av=await shrink(f);await api.saveAvatar(av);me.avatar=av;paintAv($('av'));paintAv($('avBig'));$('fotoDel').hidden=false;setMsg($('pMsg'),'Foto atualizada.',true)}
 catch(x){setMsg($('pMsg'),friendly(x))}};
$('fotoDel').onclick=async()=>{try{await api.saveAvatar(null);me.avatar='';paintAv($('av'));paintAv($('avBig'));$('fotoDel').hidden=true;setMsg($('pMsg'),'Foto removida.',true)}catch(x){setMsg($('pMsg'),friendly(x))}};
$('showPass').onclick=()=>{const show=$('newPass').type==='password';$('newPass').type=show?'text':'password';$('showPass').textContent=show?'Ocultar':'Mostrar'};
$('passForm').onsubmit=async e=>{e.preventDefault();const p=$('newPass').value;
 if(p.length<6){setMsg($('pMsg'),'A senha precisa ter ao menos 6 caracteres.');return}
 try{await api.setPassword(p);$('newPass').value='';setMsg($('pMsg'),'Senha alterada.',true)}catch(x){setMsg($('pMsg'),friendly(x))}};
$('mailForm').onsubmit=async e=>{e.preventDefault();const v=$('newMail').value.trim();
 if(!okMail(v)){setMsg($('pMsg'),'Digite um e-mail válido.');return}
 try{const r=await api.setEmail(v);
  if(r.done){me.email=v.toLowerCase();fillProfile();setMsg($('pMsg'),'E-mail salvo. Daqui em diante, entre com ele.',true)}
  else setMsg($('pMsg'),'Enviamos um link de confirmação para '+v+'. Abra o e-mail e confirme; depois disso, entre com o e-mail.',true)}
 catch(x){setMsg($('pMsg'),friendly(x))}};

async function enter(){
 $('auth').hidden=true;$('app').hidden=false;$('me').textContent='@'+me.name;paintAv($('av'));
 try{
  const [D,P,K]=await Promise.all([api.list('drills',me.id),api.list('plans',me.id),api.list('keepers',me.id)]);
  drills=new Map(D.map(r=>[r.id,r]));allPlans=P;plans=P.filter(mine);keepers=K.filter(mine);
  /* treinos de exemplo ficam privados: publicar é decisão de cada um */
  if(!plans.length){for(const[n,ids]of DEFAULT_PLANS){const r=await api.save('plans',{data:{name:n,items:ids.map(d=>({u:uid(),d:'m-'+d,m:BUILTIN['m-'+d].data.m}))},pub:false});plans.push(r);allPlans.push(r)}}
 }catch(e){$('app').hidden=true;$('auth').hidden=false;throw e}
 plans.forEach(p=>{p.data.items=p.data.items.filter(i=>getDrill(i.d))});
 si=0;foreign=null;editing=false;draft=null;view='treinar';
 nav('treinar');go(plans[0]?.data.items[0]);table();
}
/* recarrega o que outros treinadores publicaram desde que você entrou */
async function refreshCommunity(){
 try{const[D,P]=await Promise.all([api.list('drills',me.id),api.list('plans',me.id)]);
  D.forEach(r=>{if(!mine(r)||!drills.has(r.id))drills.set(r.id,r)});allPlans=[...plans,...P.filter(p=>!mine(p))]}
 catch(e){toast('Não atualizou a comunidade: '+friendly(e))}}
(async()=>{
 api.init();$('demo').hidden=REMOTE;authMode('in');
 try{me=await api.user()}catch{me=null}
 /* veio de um link do e-mail: "criar nova senha" ou link vencido */
 if(REMOTE&&(RECOVERY||LINKERR)){$('auth').hidden=false;history.replaceState(null,'',location.pathname);
  if(RECOVERY&&me)authMode('reset');else setMsg($('authMsg'),'Esse link venceu ou já foi usado. Toque em “Esqueci minha senha” para receber outro.');return}
 if(me)try{await enter()}catch(e){setMsg($('authMsg'),'Não foi possível carregar: '+friendly(e))}else $('auth').hidden=false;
})();
