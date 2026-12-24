// Amulya OS: data store + local network server. Data stays on this computer.
const http=require('http'),fs=require('fs'),path=require('path'),os=require('os'),zlib=require('zlib'),crypto=require('crypto');
const TYPES={'.html':'text/html; charset=utf-8','.woff2':'font/woff2','.png':'image/png'};
const SITES=['Direct (Walk-in)','Mera Hotel','OYO','Booking.com'],WAS=['Booking.com,Mera Hotel,OYO','Direct,OYO','Direct,OYO,Booking.com,MakeMyTrip,Goibibo,Agoda,Airbnb'];
const PATH_OK=/^(config|items|orders|stock|waste|stays|rstate|brand|slips)\/[\w-]{1,60}$/;
function writeSafe(f,s){const t=f+'.tmp',fd=fs.openSync(t,'w');fs.writeSync(fd,s);fs.fsyncSync(fd);fs.closeSync(fd);fs.renameSync(t,f)}
function openStore(dir){
 fs.mkdirSync(path.join(dir,'backups'),{recursive:true});
 const file=path.join(dir,'data.jsonl'),docs=new Map();let seq=0;
 if(fs.existsSync(file)){
  const raw=fs.readFileSync(file,'utf8');
  let bad=0;for(const l of raw.split('\n')){if(!l)continue;try{const c=JSON.parse(l);for(const {p,v,r} of c){seq=Math.max(seq,r);v==null?docs.delete(p):docs.set(p,{v,r})}}catch{bad++}}
  if(bad)fs.copyFileSync(file,path.join(dir,'backups','kharab-'+Date.now()+'.jsonl'));
 }else{
  const put=(p,v)=>docs.set(p,{v,r:++seq});
  put('config/main',{name:'Amulya',address:'',gstin:'',gst:0,pays:['UPI','Cash'],cats:['Chinese','Continental','Beverages'],types:['Table','Room','Takeaway','Swiggy','Zomato'].map(name=>({name,com:0})),tables:Array.from({length:20},(_,i)=>String(i+1)),rooms:['101','102','103','104','105','106']});
  let id=1;[['Chinese',60],['Continental',10],['Beverages',10]].forEach(([c,n])=>{for(let i=1;i<=n;i++,id++)put('items/'+id,{id:String(id),n:id,cat:c,name:c+' Item '+i,price:100,cost:0,on:true})});
 }
 // settings added by newer versions
 const cfg=docs.get('config/main');
 if(cfg){const add={hotel:{name:'',address:'',phone:'',email:'',gstin:''},rates:{},via:SITES,nextInv:1,fullId:false};if(cfg.v.via&&WAS.includes(cfg.v.via.join()))docs.set('config/main',{v:{...add,...cfg.v,via:SITES},r:++seq});else if(Object.keys(add).some(k=>!(k in cfg.v)))docs.set('config/main',{v:{...add,...cfg.v},r:++seq})}
 // the kitchen's raw material list is added once; items already there are left alone
 const c2=docs.get('config/main');
 if(c2&&!c2.v.stk){const have=new Set([...docs].filter(([p])=>p.startsWith('stock/')).map(([,d])=>String(d.v.name).trim().toLowerCase()));let n=0;
  for(const [grp,l] of Object.entries(require('./stock-list')))for(const [name,unit] of l){const id='k'+String(++n).padStart(3,'0');if(!have.has(name.toLowerCase())&&!docs.has('stock/'+id))docs.set('stock/'+id,{v:{id,name,grp,unit,qty:0,min:0,rate:0},r:++seq})}
  docs.set('config/main',{v:{...c2.v,stk:1},r:++seq})}
 // compact on start, one line per document
 writeSafe(file,[...docs].map(([p,d])=>JSON.stringify([{p,...d}])).join('\n')+'\n');
 let day='',fd=fs.openSync(file,'a');
 const backup=()=>{const d=new Date(),k=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');if(k==day)return;day=k;
  const b=path.join(dir,'backups');fs.copyFileSync(file,path.join(b,k+'.jsonl'));
  fs.readdirSync(b).filter(f=>/^\d{4}-.*\.jsonl$/.test(f)).sort().slice(0,-30).forEach(f=>fs.unlinkSync(path.join(b,f)))};
 backup();
 return{
  docs,
  // all or nothing: a stale copy never overwrites newer data
  commit(changes,staff,shut){
   const no=[],orders=()=>[...docs].filter(([p])=>p.startsWith('orders/')).map(([,d])=>d.v);
   for(const {p,v,r} of changes){
    if(!PATH_OK.test(p)||(v!=null&&typeof v!='object'))return{bad:true};
    const cur=docs.get(p);
    if(shut&&!openMay(p,cur&&cur.v,v))return{locked:true};
    if(staff&&!staffMay(p,cur&&cur.v,v))return{denied:true};
    if((cur?cur.r:0)!==(r||0)){no.push(p);continue}
    if(!cur&&v&&p.startsWith('orders/')&&v.status=='open'&&(v.type=='Table'||v.type=='Room')&&orders().some(o=>o.status=='open'&&o.type==v.type&&o.place==v.place))no.push(p);
    if(!cur&&v&&p.startsWith('stays/')&&v.status=='in'&&[...docs].some(([k,d])=>k.startsWith('stays/')&&d.v.status=='in'&&d.v.room==v.room))no.push(p);
   }
   if(no.length)return{conflict:no};
   const out=changes.map(({p,v})=>{
    if(v&&!docs.has(p)&&p.startsWith('orders/')){const all=orders();if(all.some(o=>o.no==v.no))v={...v,no:all.reduce((m,o)=>Math.max(m,o.no||0),0)+1}}
    if(v&&!docs.has(p)&&p.startsWith('stays/')){const top=[...docs].reduce((m,[k,d])=>k.startsWith('stays/')?Math.max(m,d.v.inv||0):m,0),c=docs.get('config/main');v={...v,inv:Math.max(top+1,Math.round(+(c&&c.v.nextInv))||1)}}
    const d={p,v:v??null,r:++seq};v==null?docs.delete(p):docs.set(p,{v,r:d.r});return d});
   if(out.length){fs.writeSync(fd,JSON.stringify(out)+'\n');fs.fsyncSync(fd);try{backup()}catch{}}
   return{ok:out};
  },
  snap(n){fs.copyFileSync(file,path.join(dir,'backups',n+'.jsonl'))},
  close(){try{fs.closeSync(fd)}catch{}}
 };
}
// While Admin is locked: tables can be added and items switched on or off, nothing else in the setup changes.
function openMay(p,old,v){
 const f=(o,k)=>JSON.stringify({...o,[k]:0});
 if(p.startsWith('config/'))return!!old&&!!v&&f(old,'tables')==f(v,'tables')&&Array.isArray(v.tables)&&old.tables.every(t=>v.tables.includes(t));
 if(p.startsWith('items/'))return!!old&&!!v&&f(old,'on')==f(v,'on');
 if(p.startsWith('brand/'))return false;
 return true;
}
// Staff phones can take orders, but never lower a bill, take payment or touch closed bills.
function staffMay(p,old,v){
 if(p.startsWith('items/'))return!!old&&!!v&&JSON.stringify({...old,on:0})==JSON.stringify({...v,on:0});
 if(!p.startsWith('orders/')||!v)return false;
 if(old&&old.status!='open'){ // only "Ready" in the kitchen
  const f=o=>JSON.stringify({...o,kots:(o.kots||[]).map(k=>({...k,done:0}))});return f(old)==f(v)}
 if(v.status!='open')return false;
 const o=old||{lines:[]},n=k=>(k.lines||[]).reduce((m,l)=>(m[l.id+'@'+l.price]=(m[l.id+'@'+l.price]||0)+l.q,m),{}),a=n(o),b=n(v);
 if(Object.keys(a).some(k=>!(b[k]>=a[k])))return false;
 if((v.lines||[]).some(l=>!(l.q>0)||!(l.price>=0)))return false;
 return['disc','discP','svc','pack','del','gst','pay'].every(k=>String(o[k]||'')==String(v[k]||'')||(!old&&k=='gst'));
}
// What a staff phone receives: rooms show only as occupied, never who is staying.
function forStaff({p,v,r}){
 if(/^(stock|waste|brand)\//.test(p))return null;
 if(p=='config/main'&&v){const {hotel,rates,nextInv,...c}=v;return{p,v:{...c,hotel:{},rates:{},nextInv:1},r}}
 if(p.startsWith('stays/'))return v&&v.status=='in'?{p,v:{id:v.id,room:v.room,status:'in',kind:v.kind,inT:v.inT,nights:v.nights,hours:v.hours},r}:{p,v:null,r};
 return{p,v,r};
}
function addresses(){
 const bad=/virtual|vmware|vbox|hyper-v|vethernet|wsl|docker|tailscale|zerotier|bluetooth|loopback/i,out=[];
 for(const [n,l] of Object.entries(os.networkInterfaces()))for(const a of l)if(a.family=='IPv4'&&!a.internal&&!a.address.startsWith('169.254'))out.push({n,ip:a.address,s:(bad.test(n)?10:0)+(/wi-?fi|wlan|wireless/i.test(n)?0:1)+(a.address.startsWith('192.168')?0:1)});
 return out.sort((a,b)=>a.s-b.s).map(a=>a.ip);
}
async function start({dir,ui,port=4747,host}){
 const store=openStore(dir),sf=path.join(dir,'settings.json');
 let set={};try{set=JSON.parse(fs.readFileSync(sf,'utf8'))}catch{}
 set={key:crypto.randomBytes(12).toString('hex'),staff:crypto.randomBytes(12).toString('hex'),printer:'',printerA4:'',preview:true,autoKot:false,paper:80,...set};
 const keep=()=>writeSafe(sf,JSON.stringify(set));keep();
 const pub=()=>({ver:info.ver,upd:info.upd,update:info.update,preview:set.preview,printerA4:set.printerA4,printer:set.printer,autoKot:set.autoKot,paper:set.paper,lock:!!set.pass});
 const info={ver:'',update:'',upd:''};
 const toks=new Set(),newTok=()=>{const t=crypto.randomBytes(18).toString('hex');toks.add(t);return t};let wrong=0,wait=0;
 const hash=p=>{const s=crypto.randomBytes(16).toString('hex');return s+':'+crypto.scryptSync(p,s,32).toString('hex')};
 const same=(p,h)=>{const [s,x]=String(h||'').split(':');return!!x&&crypto.timingSafeEqual(crypto.scryptSync(String(p||''),s,32),Buffer.from(x,'hex'))};
 const live=new Set(),cast=m=>{const w=m=>'data: '+JSON.stringify(m)+'\n\n',s=w(m),t=m.ch?w({ch:m.ch.map(forStaff).filter(Boolean)}):s;for(const r of live)r.write(r.staff?t:s)};
 const body=q=>new Promise((ok,no)=>{const c=[];let n=0;q.on('data',d=>{n+=d.length;if(n>1e8){no(Error('big'));q.destroy()}else c.push(d)}).on('end',()=>{try{ok(JSON.parse(Buffer.concat(c).toString()))}catch(e){no(e)}}).on('error',no)});
 const srv=http.createServer(async(q,s)=>{
  const u=new URL(q.url,'http://x'),send=(o,c=200)=>{s.writeHead(c,{'content-type':'application/json','cache-control':'no-store'});s.end(JSON.stringify(o))};
  try{
   if(!u.pathname.startsWith('/api/')){
    const f=u.pathname=='/'?'index.html':u.pathname.slice(1);
    if(!/^(index\.html|icon\.png|f\/[\w-]+\.woff2)$/.test(f)){s.writeHead(404);return s.end()}
    s.writeHead(200,{'content-type':TYPES[path.extname(f)],'cache-control':'no-cache','referrer-policy':'no-referrer','x-frame-options':'DENY'});
    return s.end(fs.readFileSync(path.join(ui,f)));
   }
   const k=Buffer.from(String(q.headers['x-key']||u.searchParams.get('k')||'')),is=w=>k.length==w.length&&crypto.timingSafeEqual(k,Buffer.from(w)),owner=is(set.key),staff=!owner&&is(set.staff);
   if(!owner&&!staff)return send({e:'key'},401);
   const local=/^(::ffff:)?127\.|^::1$/.test(q.socket.remoteAddress||'')&&owner,a=u.pathname.slice(5),post=q.method=='POST';
   const tok=String(q.headers['x-tok']||''),shut=!!set.pass&&!toks.has(tok);
   if(a=='unlock'&&post&&owner){
    if(Date.now()<wait)return send({e:'wait'},429);
    const m=await body(q);
    if(same(m.pw,set.pass)){wrong=0;return send({tok:newTok()})}
    if(local&&set.code&&same(m.pw,set.code)){wrong=0;set.pass='';set.code='';keep();toks.clear();cast({set:pub()});return send({reset:true})}
    if(++wrong>=5){wrong=0;wait=Date.now()+30000}return send({e:'wrong'},403)}
   if(a=='lock'&&post){toks.delete(tok);return send({})}
   if(a=='setpass'&&post&&owner){
    if(shut)return send({e:'locked'},403);
    const m=await body(q),p=String(m.pw||'');toks.clear();
    if(!p){set.pass='';set.code='';keep();cast({set:pub()});return send({})}
    if(p.length<4)return send({e:'short'},400);
    const code=String(crypto.randomInt(1e7,1e8));set.pass=hash(p);set.code=hash(code);keep();cast({set:pub()});return send({tok:newTok(),code})}
   if(shut&&['pc','set','newkey'].includes(a))return send({e:'locked'},403);
   if(a=='live'){s.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store'});s.write('data: {"hi":1}\n\n');s.staff=staff;live.add(s);q.on('close',()=>live.delete(s));return}
   if(a=='state'){const j=JSON.stringify({docs:[...store.docs].filter(([p,d])=>owner||p.startsWith('config/')||p.startsWith('stays/')||p.startsWith('rstate/')||p.startsWith('slips/')||p.startsWith('items/')||(p.startsWith('orders/')&&(d.v.status=='open'||(d.v.status!='cancel'&&(d.v.kots||[]).some(k=>!k.done))))).map(([p,d])=>({p,...d})).map(d=>owner?d:forStaff(d)).filter(d=>d&&d.v),set:pub(),role:owner?'owner':'staff'});s.writeHead(200,{'content-type':'application/json','cache-control':'no-store',...(local?{}:{'content-encoding':'gzip'})});return s.end(local?j:zlib.gzipSync(j))}
   if(a=='save'&&post){const r=store.commit(await body(q),staff,shut);if(r.locked)return send(r,403);if(r.denied)return send(r,403);if(r.bad)return send(r,400);if(r.conflict)return send(r,409);cast({ch:r.ok});return send(r)}
   if(a=='print'&&post){const m=await body(q);return send(await api.print({title:String(m.title||'Bill').slice(0,60),html:String(m.html||''),a4:!!m.a4&&owner},set))}
   if(a=='pdf'&&post&&owner){const m=await body(q),b=await api.pdf(String(m.html||''));s.writeHead(200,{'content-type':'application/pdf','cache-control':'no-store'});return s.end(b)}
   if(a=='check'&&post&&owner){send({});return api.check()}
   if(a=='update'&&post&&owner){send({});return api.install()}
   if(a=='pc'){if(!local)return send({remote:true});
    const QR=require('qrcode'),l=addresses().map(ip=>`http://${ip}:${srv.address().port}`),qr=t=>QR.toDataURL(t,{width:300,margin:2});
    return send({links:await Promise.all(l.slice(0,3).map(async t=>({t,owner:await qr(t+'/?k='+set.key),staff:await qr(t+'/?k='+set.staff)}))),printers:await api.printers(),dir})}
   if(a=='set'&&post&&local){const m=await body(q);if('printer'in m)set.printer=String(m.printer);if('printerA4'in m)set.printerA4=String(m.printerA4);if('preview'in m)set.preview=!!m.preview;if('autoKot'in m)set.autoKot=!!m.autoKot;if('paper'in m)set.paper=m.paper==58?58:80;keep();cast({set:pub()});return send(pub())}
   if(a=='newkey'&&post&&local){set.key=crypto.randomBytes(12).toString('hex');set.staff=crypto.randomBytes(12).toString('hex');keep();for(const r of live)r.end();return send({key:set.key})}
   send({e:'nahi mila'},404);
  }catch(e){if(!s.headersSent)send({e:String(e.message||e)},500);else s.end()}
 });
 srv.keepAliveTimeout=65000;
 const beat=setInterval(()=>{for(const r of live)r.write(': .\n\n')},20000);
 await new Promise((ok,no)=>{let n=0;srv.on('error',e=>{if(e.code=='EADDRINUSE'&&n++<10)srv.listen(port+n,host||'0.0.0.0');else no(e)});srv.on('listening',ok);srv.listen(port,host||'0.0.0.0')});
 const api={staffUrl:()=>`http://127.0.0.1:${srv.address().port}/?k=${set.staff}`,url:()=>`http://127.0.0.1:${srv.address().port}/?k=${set.key}`,settings:()=>set,print:async()=>({ok:false}),pdf:async()=>Buffer.alloc(0),install(){},check(){},updState(s){info.upd=s;cast({set:pub()})},version(v){info.ver=v},updateReady(v){try{store.snap('update-'+String(v).replace(/[^\w.-]/g,''))}catch{}info.update=v;cast({set:pub()})},printers:async()=>[],stop(){clearInterval(beat);srv.close();srv.closeAllConnections();store.close()}};
 return api;
}
module.exports={start,openStore};
