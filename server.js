// Amulya OS: data store + local network server. Data stays on this computer.
const http=require('http'),fs=require('fs'),path=require('path'),os=require('os'),zlib=require('zlib'),crypto=require('crypto');
const TYPES={'.html':'text/html; charset=utf-8','.woff2':'font/woff2','.png':'image/png'};
const SITES=['Direct (Walk-in)','Mera Hotel','OYO','Booking.com'],WAS=['Booking.com,Mera Hotel,OYO','Direct,OYO','Direct,OYO,Booking.com,MakeMyTrip,Goibibo,Agoda,Airbnb'];
const REV_URL=/^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/;
// The QR opens a plain page (site/r in this repository) and not Google's own, which fails on phones signed in to several Google accounts
const PAGE='https://stayatsrinn-git.github.io/amulya-os/r/';
const PATH_OK=/^(config|items|orders|stock|waste|stays|rstate|brand|slips|payouts|reviews)\/[\w-]{1,60}$/;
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
 const c1=docs.get('config/main');if(c1&&!c1.v.rev)docs.set('config/main',{v:{...c1.v,rev:{}},r:++seq});
 // the kitchen's raw material list is added once; items already there are left alone
 const c2=docs.get('config/main');
 if(c2&&!c2.v.stk){const have=new Set([...docs].filter(([p])=>p.startsWith('stock/')).map(([,d])=>String(d.v.name).trim().toLowerCase()));let n=0;
  for(const [grp,l] of Object.entries(require('./stock-list')))for(const [name,unit] of l){const id='k'+String(++n).padStart(3,'0');if(!have.has(name.toLowerCase())&&!docs.has('stock/'+id))docs.set('stock/'+id,{v:{id,name,grp,unit,qty:0,min:0,rate:0},r:++seq})}
  docs.set('config/main',{v:{...c2.v,stk:1},r:++seq})}
 // first rules for stock that goes down by itself; the user edits them in Admin > Auto stock
 const c3=docs.get('config/main');
 if(c3&&!c3.v.rules){
  // lists added by 1.4.x: polythene in two sizes, forks and spoons counted one by one
  const st=n=>[...docs].find(([p,d])=>p.startsWith('stock/')&&String(d.v.name).trim().toLowerCase()==n.toLowerCase()),was=st('Silver Polythene'),blank=v=>!+v.qty&&!+v.min&&!+v.rate;
  if(was&&blank(was[1].v)&&!st('Silver Polythene Small'))docs.set(was[0],{v:{...was[1].v,name:'Silver Polythene Small',unit:'pcs'},r:++seq});
  for(const [id,name] of [['kpoly1','Silver Polythene Small'],['kpoly2','Silver Polythene Large'],['ksach1','Ketchup Sachet'],['ksach2','Oregano Sachet'],['ksach3','Chilli Flakes Sachet'],['kkulh1','Kulhad']])if(!st(name))docs.set('stock/'+id,{v:{id,name,grp:'Packaging & Disposals',unit:'pcs',qty:0,min:0,rate:0},r:++seq});
  for(const n of ['Fork','Spoon','Straw Pipe','Envelope','Butter Paper']){const d=st(n);if(d&&d[1].v.unit=='packet'&&blank(d[1].v))docs.set(d[0],{v:{...d[1].v,unit:'pcs'},r:++seq})}
  const by=n=>([...docs].find(([p,d])=>p.startsWith('stock/')&&String(d.v.name).trim().toLowerCase()==n.toLowerCase())||[,{v:{}}])[1].v.id;
  const cold='cold drink, coke, coca cola, pepsi, sprite, thums up, limca, fanta, mountain dew, maaza',not=', -noodle, -chowmein, -rice, -pizza, -burger, -sandwich, -pasta, -soup, -roll, -maggi, -maggie',nr='noodle, chowmein, rice, -roll, -maggi, -maggie',only=', -burger, -pizza, -sandwich, -roll',fry='french fry, french fries, peri peri'+only,mg='maggi, maggie',
   gr='chilli potato, paneer manchurian, veg manchurian, paneer chilli, chicken chilli, pepper corn, corn chilli, crispy corn, mushroom chilli, chilli baby corn, garlic chicken'+not,sh='shake, milkshake, cold coffee',P='parcel';
  const rules=[['order','','',P,'Carry Bag'],['word','water','','','Water'],['word',cold,'','','Cold Drinks'],
   ['word',nr,'Half',P,'Silver Polythene Small'],['word',nr,'Full',P,'Silver Polythene Large'],['word','noodle, chowmein, -roll, -maggi, -maggie','',P,'Fork'],['word','rice, -roll','',P,'Spoon'],
   ['word',gr,'Half',P,by('Milky Container 300')?'Milky Container 300':'Milky Container 350'],['word',gr,'Full',P,'Milky Container 500'],['word',gr,'',P,'Fork'],
   ['word','burger','','','Burger Base'],['word','burger','',P,'Burger Box'],['word','burger','',P,'Ketchup Sachet'],
   ['word','sandwich','',P,'Sandwich Box'],['word','sandwich','',P,'Ketchup Sachet'],
   ['word','pasta','',P,'Milky Container 500'],['word','pasta','',P,'Fork'],
   ['word','pizza','','','Pizza Base'],['word','pizza','Small',P,'Pizza Box 7"'],['word','pizza','Medium',P,'Pizza Box 9"'],['word','pizza','Small',P,'Oregano Sachet'],['word','pizza','Medium',P,'Oregano Sachet',2],['word','pizza','',P,'Ketchup Sachet'],['word','pizza','',P,'Chilli Flakes Sachet'],
   ['word',sh,'',P,'Shake Glass'],['word',sh,'',P,'Straw Pipe'],['word',fry,'',P,'Envelope'],['word',fry,'',P,'Ketchup Sachet'],
   ['word','chicken fry, pakoda, pakora, pakoras, pakode, pakauda'+only,'',P,'Envelope'],['word','chicken fry'+only,'',P,'Lemon',0.5],
   ['word',mg,'',P,'Milky Container 500'],['word',mg,'',P,'Fork'],['word','roll','',P,'Butter Paper'],['word','roll','',P,'Ketchup Sachet'],
   ['word','tea, chai, coffee, -cold, -ice, -iced, -shake, -frappe','','','Kulhad']]
   .map(([on,k,z,w,n,q=1],i)=>({id:'r'+(i+1),on,k,z,w,s:by(n),q})).filter(r=>r.s);
  docs.set('config/main',{v:{...c3.v,rules},r:++seq})}
 // added once: napkins go down every day, tea or coffee sold at 30, 35, 40 or 45 is not served in a kulhad, and one cold drink is half a bottle
 const c4=docs.get('config/main');
 if(c4&&c4.v.stk==1&&c4.v.rules){const nm=id=>String((docs.get('stock/'+id)||{v:{}}).v.name||'').trim().toLowerCase(),nap=[...docs].find(([p,d])=>p.startsWith('stock/')&&/^(paper )?napkins?$/i.test(String(d.v.name).trim()));
  const rules=c4.v.rules.map(r=>nm(r.s)=='kulhad'&&!r.x?{...r,x:'30, 35, 40, 45'}:nm(r.s)=='cold drinks'&&+r.q==1?{...r,q:.5}:r);if(nap&&!rules.some(r=>r.on=='day'))rules.push({id:'rday1',on:'day',k:'',z:'',w:'',s:nap[1].v.id,q:3});
  docs.set('config/main',{v:{...c4.v,stk:2,rules},r:++seq})}
 // comma separated; every word of a part must be in the name, and a part starting with - rules the item out
 const norm=t=>String(t).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(w=>/^chil+(i|y|ie)$/.test(w)?'chilli':w);
 const words=(k,name)=>{const n=norm(name),has=t=>{const w=norm(t);return w.length>0&&w.every(x=>n.includes(x)||n.includes(x+'s'))},l=String(k||'').split(',').map(x=>x.trim());return l.some(x=>x[0]!='-'&&has(x))&&!l.some(x=>x[0]=='-'&&has(x.slice(1)))};
 // once: the Swiggy and Zomato items go into the menu. A name that would change what an item takes out of stock is left alone
 const c5=docs.get('config/main');
 if(c5&&!c5.v.mrg){const L=[...docs].filter(([p])=>p.startsWith('items/')).map(([,d])=>d.v).sort((a,b)=>(a.n||0)-(b.n||0)),R=(c5.v.rules||[]).filter(r=>r.on=='word');
  const m=require('./menu-list')(L,c5.v.cats||[],(i,n)=>R.every(r=>words(r.k,i.name)==words(r.k,n))),t=Date.now();
  for(const {id,name} of m.rename){const o=docs.get('items/'+id);docs.set('items/'+id,{v:{...o.v,name,was:o.v.name},r:++seq})}
  m.add.forEach((i,j)=>{if(!docs.has('items/'+i.id))docs.set('items/'+i.id,{v:{...i,n:t+j},r:++seq})});
  docs.set('config/main',{v:{...c5.v,cats:m.cats,mrg:1},r:++seq})}
 // compact on start, one line per document
 writeSafe(file,[...docs].map(([p,d])=>JSON.stringify([{p,...d}])).join('\n')+'\n');
 let day='',fd=fs.openSync(file,'a');
 const backup=()=>{const d=new Date(),k=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');if(k==day)return;day=k;
  const b=path.join(dir,'backups');fs.copyFileSync(file,path.join(b,k+'.jsonl'));
  fs.readdirSync(b).filter(f=>/^\d{4}-.*\.jsonl$/.test(f)).sort().slice(0,-30).forEach(f=>fs.unlinkSync(path.join(b,f)))};
 backup();
 // what one order takes out of stock, by the rules
 const uses=v=>{const u={};if(!v||v.status=='cancel'||!(v.lines||[]).length)return u;
  const rules=(docs.get('config/main')||{v:{}}).v.rules||[],parcel=v.type!='Table'&&v.type!='Room';
  for(const r of rules){const q=+r.q||0;if(r.on=='day'||!r.s||!(q>0)||(r.w=='parcel'&&!parcel)||(r.w=='dine'&&parcel))continue;
   if(r.on=='order'){u[r.s]=(u[r.s]||0)+q;continue}
   const skip=String(r.x||'').split(/[^\d.]+/).filter(Boolean).map(Number);
   for(const l of v.lines){if(skip.includes(+l.price))continue;const [id,z='']=String(l.id).split('~');const n=z=='Half'||z=='Full'?0:+(/^\d+$/.test(z)?z:(String(l.name).match(/(\d+)\s*(?:pcs?|pieces?)\b/i)||[])[1]||0),half=n?(n<=8?'Half':'Full'):z||'Full';
    if(r.z&&r.z!=z&&r.z!=half)continue; // up to 8 pieces counts as Half, more as Full, and an item without sizes as Full
    const it=(docs.get('items/'+id)||{v:{}}).v,cat=l.cat||it.cat;
    const hit=r.on=='cat'?cat==r.k:r.on=='sec'?cat+'~'+(it.sec||'')==r.k:r.on=='item'?id==r.k:r.on=='word'?words(r.k,l.name):false;
    if(hit)u[r.s]=(u[r.s]||0)+q*(+l.q||0)}}
  return u};
 // keeps in the order what was taken, so a changed or cancelled order gives back exactly that
 const sold=(old,v)=>{const key=o=>JSON.stringify([o.type,o.status=='cancel',(o.lines||[]).map(l=>[l.id,l.q])]);
  if(old&&key(old)==key(v))return[old.used,{}];
  const was=old?(old.used||uses(old)):{},a=uses(v),b=uses(old),want={},d={};
  if(v.status=='cancel'){if(old&&old.used)for(const k in was)d[k]=-was[k];return[{},d]}
  for(const k of new Set([...Object.keys(was),...Object.keys(a)])){const n=Math.round(Math.max(0,(was[k]||0)+(a[k]||0)-(old?b[k]||0:0))*1000)/1000;if(n)want[k]=n;if(n!=(was[k]||0))d[k]=n-(was[k]||0)}
  return[want,d]};
 return{
  docs,
  // all or nothing: a stale copy never overwrites newer data
  commit(changes,staff,shut,raw){
   const no=[],orders=()=>[...docs].filter(([p])=>p.startsWith('orders/')).map(([,d])=>d.v);
   for(const {p,v,r} of changes){
    if(!PATH_OK.test(p)||(v!=null&&typeof v!='object'))return{bad:true};
    const cur=docs.get(p);
    if(shut&&(!openMay(p,cur&&cur.v,v)||!editMay(p,cur&&cur.v,v)))return{locked:true};
    if(staff&&!staffMay(p,cur&&cur.v,v,docs))return{denied:true};
    if((cur?cur.r:0)!==(r||0)){no.push(p);continue}
    if(!cur&&v&&p.startsWith('orders/')&&v.status=='open'&&(v.type=='Table'||v.type=='Room')&&orders().some(o=>o.status=='open'&&o.type==v.type&&o.place==v.place))no.push(p);
    if(!cur&&v&&p.startsWith('stays/')&&v.status=='in'&&[...docs].some(([k,d])=>k.startsWith('stays/')&&d.v.status=='in'&&d.v.room==v.room))no.push(p);
   }
   if(no.length)return{conflict:no};
   const take={},sep=o=>!!(o.onlNo||o.online),next=(v,p)=>[...docs].filter(([k,d])=>k.startsWith('orders/')&&k!=p&&sep(d.v)==sep(v)).reduce((m,[,d])=>Math.max(m,d.v.no||0),0)+1; // online orders are numbered apart from bills
   const out=changes.map(({p,v})=>{
    if(v&&!raw&&p.startsWith('orders/')){const [used,d]=sold((docs.get(p)||{}).v,v);v={...v};if(used)v.used=used;else delete v.used;for(const k in d)take[k]=(take[k]||0)+d[k]}
    if(v&&!docs.has(p)&&p.startsWith('orders/')){if(orders().some(o=>sep(o)==sep(v)&&o.no==v.no))v={...v,no:next(v,p)}}
    else if(v&&!raw&&p.startsWith('orders/')&&sep(docs.get(p).v)!=sep(v))v={...v,no:next(v,p)}
    if(v&&!docs.has(p)&&p.startsWith('stays/')){const top=[...docs].reduce((m,[k,d])=>k.startsWith('stays/')?Math.max(m,d.v.inv||0):m,0),c=docs.get('config/main');v={...v,inv:Math.max(top+1,Math.round(+(c&&c.v.nextInv))||1)}}
    const d={p,v:v??null,r:++seq};v==null?docs.delete(p):docs.set(p,{v,r:d.r});return d});
   const auto=Object.entries(take).filter(([k,n])=>n&&docs.has('stock/'+k)).map(([k,n])=>{const p='stock/'+k,o=docs.get(p).v,d={p,v:{...o,qty:Math.round(((+o.qty||0)-n)*1000)/1000},r:++seq};docs.set(p,{v:d.v,r:d.r});return d});
   out.push(...auto);
   if(out.length){fs.writeSync(fd,JSON.stringify(out)+'\n');fs.fsyncSync(fd);try{backup()}catch{}}
   return{ok:out,auto:auto.map(d=>d.p)};
  },
  snap(n){fs.copyFileSync(file,path.join(dir,'backups',n+'.jsonl'))},
  close(){try{fs.closeSync(fd)}catch{}}
 };
}
// Changing or cancelling an order, bill, booking or payout needs the Admin password. Normal work does not:
// new orders, adding items, taking payment, kitchen "Ready", check-in, further room payments and check-out.
const lineCount=o=>(o.lines||[]).reduce((m,l)=>(m[l.id+'@'+l.price]=(m[l.id+'@'+l.price]||0)+l.q,m),{});
const STAY=['room','kind','name','phone','idType','idNo','people','g','others','via','company','cgst','caddr','inT','nights','hours','rate','custom','gst'];
function editMay(p,old,v){
 if(!/^(orders|stays|payouts)\//.test(p))return true;
 if(!old)return!v||v.status!='cancel';
 if(!v||p.startsWith('payouts/')||v.status=='cancel'&&old.status!='cancel')return false;
 if(p.startsWith('stays/')){const a=old.pays||[],b=v.pays||[];
  return(old.status=='in'||old.status==v.status)&&STAY.every(k=>JSON.stringify(old[k])==JSON.stringify(v[k]))&&JSON.stringify(a)==JSON.stringify(b.slice(0,a.length))}
 if(old.status=='open'){const a=lineCount(old),b=lineCount(v);return Object.keys(a).every(k=>b[k]>=a[k])}
 const f=o=>JSON.stringify({...o,pay:0,pays:undefined,used:0,kots:(o.kots||[]).map(k=>({...k,done:0}))}).replace(',"used":0','');
 // taking pending money is fine: no other part may shrink and the parts must still add up
 const g=o=>(o.pays||[]).reduce((m,p)=>(m[p.m]=(m[p.m]||0)+(+p.amt||0),m),{}),a=g(old),b=g(v),sum=m=>Object.values(m).reduce((s,n)=>s+n,0);
 if(f(old)!=f(v))return false;
 if(old.pay==v.pay&&JSON.stringify(old.pays)==JSON.stringify(v.pays))return true;
 if(!old.pays)return old.pay=='Pending'&&!v.pays;
 return a.Pending>0&&!!v.pays&&Math.abs(sum(a)-sum(b))<.01&&Object.keys(a).every(m=>m=='Pending'?(b[m]||0)<=a[m]:b[m]>=a[m]);
}
// While Admin is locked: tables can be added and items switched on or off, nothing else in the setup changes.
function openMay(p,old,v){
 const f=(o,k)=>JSON.stringify(Object.entries({...o,[k]:0}).sort((a,b)=>a[0]<b[0]?-1:1));
 if(p.startsWith('config/'))return!!old&&!!v&&f(old,'tables')==f(v,'tables')&&Array.isArray(v.tables)&&old.tables.every(t=>v.tables.includes(t));
 if(p.startsWith('items/'))return!!old&&!!v&&f(old,'on')==f(v,'on');
 if(p.startsWith('brand/'))return false;
 // a customer's words and stars cannot be changed or removed, only marked as read and answered
 if(p.startsWith('reviews/')){const g=o=>JSON.stringify([o.id,o.t,o.s,o.r,o.f,o.x,o.n,o.m,o.b,o.bi,o.ok,o.why]);return!!old&&!!v&&g(old)==g(v)}
 return true;
}
// Staff phones can take orders, but never lower a bill, take payment or touch closed bills.
const RATES={101:1500,102:1200,103:2000,104:2000,105:1700,106:2000};
// Staff can make a new room entry at the room rate or at a custom rate typed by hand. Changing or cancelling it, further payments and check-out stay at the counter.
function staffStay(v,docs){
 const c=(docs.get('config/main')||{v:{}}).v,own=v.custom===true,rate=own?+v.rate:+(c.rates||{})[v.room]||RATES[v.room]||2000,H=v.kind=='Hourly',q=H?1:+v.nights,gst=rate>7500?18:5,pays=v.pays;
 return v.by=='staff'&&v.status=='in'&&!v.end&&(c.rooms||[]).includes(v.room)&&(H?+v.hours>0:v.kind=='Day-Night'&&Number.isInteger(q)&&q>0&&q<=60)&&+v.rate===rate&&(own?rate>0&&rate<=100000:!v.custom)&&+v.gst===gst&&Math.abs(+v.inT-Date.now())<2*864e5
  &&!!String(v.name||'').trim()&&![...docs].some(([k,d])=>k.startsWith('rstate/')&&d.v.room==v.room&&d.v.s)
  &&Array.isArray(pays)&&pays.every(x=>['Cash','UPI','Prepaid'].includes(x.m)&&x.amt>0)&&pays.reduce((s,x)=>s+x.amt,0)<=Math.round(rate*q*(1+gst/100))}
function paidRight(v,docs){
 const c=(docs.get('config/main')||{v:{}}).v,ok=[...(c.pays||[]),'Pending'],sub=v.lines.reduce((s,l)=>s+l.q*l.price,0),less=Math.min(sub,v.discP?sub*Math.min(100,+v.disc||0)/100:+v.disc||0);
 if(+(v.gst||0)!=+(c.gst||0)&&!docs.has('orders/'+v.id))return false;
 const net=sub-less+(sub-less)*(+v.svc||0)/100+['cabin','pack','del'].reduce((s,k)=>s+(+v[k]||0),0),total=Math.round(net*(1+(+v.gst||0)/100));
 // Others: the owner's own order, closed without payment
 if(v.free||v.pay=='Others')return v.free===1&&v.pay=='Others'&&!v.pays;
 if(!v.pays)return ok.includes(v.pay);
 return Array.isArray(v.pays)&&v.pays.length>1&&v.pays.every(x=>ok.includes(x.m)&&x.amt>0)&&v.pay==v.pays.map(x=>x.m).join(' + ')&&Math.abs(v.pays.reduce((s,x)=>s+x.amt,0)-total)<.01}
function staffMay(p,old,v,docs){
 if(p.startsWith('stays/'))return!old&&!!v&&staffStay(v,docs);
 if(p.startsWith('rstate/'))return!!v&&v.s===''&&(!old||old.room==v.room&&old.s!='repair');
 if(p.startsWith('items/'))return!!old&&!!v&&JSON.stringify({...old,on:0})==JSON.stringify({...v,on:0});
 if(!p.startsWith('orders/')||!v)return false;
 if(old&&old.status!='open'){ // only "Ready" in the kitchen
  const f=o=>JSON.stringify({...o,kots:(o.kots||[]).map(k=>({...k,done:0}))});return f(old)==f(v)}
 // a staff phone may also close a bill by taking its payment, for exactly the total of the bill
 const pay=v.status=='settled'&&v.by=='staff'&&!v.online&&!(v.hold||[]).length&&(v.lines||[]).length>0&&paidRight(v,docs);
 if(!pay&&(v.status!='open'||v.pays||v.free))return false;
 const o=old||{lines:[]},n=k=>(k.lines||[]).reduce((m,l)=>(m[l.id+'@'+l.price]=(m[l.id+'@'+l.price]||0)+l.q,m),{}),a=n(o),b=n(v);
 if(Object.keys(a).some(k=>!(b[k]>=a[k])))return false;
 if((v.lines||[]).some(l=>!(l.q>0)||!(l.price>=0)))return false;
 // charges may be added or raised from a staff phone; lowering or removing one is for the counter
 if(!['cabin','pack','del'].every(k=>{const x=+(o[k]||0),y=+(v[k]||0);return y>=x&&y<=10000}))return false;
 return['disc','discP','svc','gst','pay'].every(k=>String(o[k]||'')==String(v[k]||'')||(!old&&k=='gst')||(pay&&k=='pay'));
}
// What a staff phone receives: rooms show only as occupied, never who is staying.
function forStaff({p,v,r}){
 if(/^(stock|waste|brand|payouts|reviews)\//.test(p))return null;
 if(p=='config/main'&&v){const {hotel,nextInv,rev,...c}=v;return{p,v:{...c,rev:rev&&rev.url?{url:rev.url,bill:rev.bill}:{},hotel:{},nextInv:1},r}}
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
 const rev=()=>(store.docs.get('config/main')||{v:{}}).v.rev||{};
 const pub=()=>({ver:info.ver,upd:info.upd,update:info.update,preview:set.preview,printerA4:set.printerA4,printer:set.printer,autoKot:set.autoKot,paper:set.paper,seen:info.seen,moved:info.moved,lock:!!set.pass,rev:info.rev,revNew:!!set.revNew&&set.revNew==rev().url});
 const info={seen:0,moved:false,ver:'',update:'',upd:'',rev:''};
 const toks=new Set(),newTok=()=>{const t=crypto.randomBytes(18).toString('hex');toks.add(t);return t};let wrong=0,wait=0;
 const hash=p=>{const s=crypto.randomBytes(16).toString('hex');return s+':'+crypto.scryptSync(p,s,32).toString('hex')};
 const same=(p,h)=>{const [s,x]=String(h||'').split(':');return!!x&&crypto.timingSafeEqual(crypto.scryptSync(String(p||''),s,32),Buffer.from(x,'hex'))};
 const live=new Set(),cast=m=>{const w=m=>'data: '+JSON.stringify(m)+'\n\n',s=w(m),t=m.ch?w({ch:m.ch.map(forStaff).filter(Boolean)}):s;for(const r of live)r.write(r.staff?t:s)};
 const body=q=>new Promise((ok,no)=>{const c=[];let n=0;q.on('data',d=>{n+=d.length;if(n>1e8){no(Error('big'));q.destroy()}else c.push(d)}).on('end',()=>{try{ok(JSON.parse(Buffer.concat(c).toString()))}catch(e){no(e)}}).on('error',no)});
 // customer reviews wait on the owner's own Google page; they are collected here every minute and then removed there
 const got=new Set();let pulling=false;
 // Each bill carries its own code (bill number + 4 letters made from the secret key), so one bill can give one counted review and nobody can make up a code
 const billCode=(id,no)=>{const h=crypto.createHmac('sha256',String(rev().key)).update('bill:'+id).digest(),A='ACDEFGHJKMNPQRTUVWXY3479';return no+'-'+[0,1,2,3].map(i=>A[h[i]%24]).join('')};
 function checkBill(f,t,used){
  const m=/^([RH])~(\d{1,9})-?([A-Z0-9]{4})$/.exec(f),z={f:m?(m[1]=='H'?'Hotel room':'Restaurant'):f};if(!m)return{...z,ok:0,why:'none'};
  const c=m[2]+'-'+m[3];for(const [p,d] of store.docs){if(!p.startsWith('orders/')||String(d.v.no)!=m[2]||billCode(d.v.id,d.v.no)!=c)continue;
   const w={...z,b:d.v.no,bi:d.v.id};if(d.v.status=='cancel')return{...w,ok:0,why:'cancel'};if(t-(d.v.end||d.v.t)>7*864e5)return{...w,ok:0,why:'old'};
   if(used.has(d.v.id))return{...w,ok:0,why:'used'};used.add(d.v.id);return{...w,ok:1}}
  return{...z,ok:0,why:'wrong'}}
 async function pull(){
  if(pulling)return;const {url,key}=rev(),say=s=>{if(info.rev!=s){info.rev=s;cast({set:pub()})}};if(!key||!REV_URL.test(url||''))return say('');
  pulling=true;
  try{
   const sent=[...got],q=await fetch(url,{method:'POST',body:JSON.stringify({k:key,got:sent}),signal:AbortSignal.timeout(30000)});let j;
   try{j=JSON.parse(await q.text())}catch{return say('access')}
   if(j.e||!Array.isArray(j.r))return say(j.e=='key'?'key':'access');
   sent.forEach(i=>got.delete(i));const cut=(v,n)=>String(v??'').slice(0,n),add=[],used=new Set([...store.docs].filter(([p,d])=>p.startsWith('reviews/')&&d.v.ok&&d.v.bi).map(([,d])=>d.v.bi));
   for(const r of j.r.slice(0,300)){if(!r||!/^[\w-]{1,40}$/.test(r.id||'')||sent.includes(r.id))continue;got.add(r.id);const k=[0,1,2].map(i=>{const n=Math.round(+(r.r||[])[i]);return n>=1&&n<=5?n:0}),n=k.filter(Boolean),s=Math.round(n.reduce((a,b)=>a+b,0)/n.length),p='reviews/'+r.id;
    if(!(s>=1&&s<=5)||store.docs.has(p))continue;add.push({p,r:0,v:{id:r.id,t:+r.t||Date.now(),s,r:k,...checkBill(cut(r.f,20),+r.t||Date.now(),used),x:cut(r.x,600),n:cut(r.n,60),m:cut(r.m,15).replace(/\D/g,'')}})}
   if(add.length){const c=store.commit(add);if(c.ok)cast({ch:c.ok});else add.forEach(a=>got.delete(a.v.id))}
   if(+j.v>=2&&set.revNew!=url){set.revNew=url;keep();cast({set:pub()})}
   say('ok');
  }catch{say('error')}finally{pulling=false}
 }
 // shows on the Connect phone page whether any phone can reach this computer at all
 const own=()=>new Set(Object.values(os.networkInterfaces()).flat().map(a=>a.address));
 const srv=http.createServer(async(q,s)=>{
  const from=String(q.socket.remoteAddress||'').replace('::ffff:','');if(!/^127\.|^::1$/.test(from)&&Date.now()-info.seen>20000&&!own().has(from)){info.seen=Date.now();const to=String(q.socket.localAddress||'').replace('::ffff:','');if(to&&set.phoneIp!=to){set.phoneIp=to;keep()}cast({set:pub()})}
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
   if(shut&&['pc','set','newkey','revcode','fw'].includes(a))return send({e:'locked'},403);
   if(a=='live'){s.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store'});s.write('data: {"hi":1}\n\n');s.staff=staff;live.add(s);q.on('close',()=>live.delete(s));return}
   if(a=='state'){const j=JSON.stringify({docs:[...store.docs].filter(([p,d])=>owner||p.startsWith('config/')||p.startsWith('stays/')||p.startsWith('rstate/')||p.startsWith('slips/')||p.startsWith('items/')||(p.startsWith('orders/')&&(d.v.status=='open'||(d.v.status!='cancel'&&(d.v.kots||[]).some(k=>!k.done))))).map(([p,d])=>({p,...d})).map(d=>owner?d:forStaff(d)).filter(d=>d&&d.v),set:pub(),role:owner?'owner':'staff'});s.writeHead(200,{'content-type':'application/json','cache-control':'no-store',...(local?{}:{'content-encoding':'gzip'})});return s.end(local?j:zlib.gzipSync(j))}
   if(a=='save'&&post){const r=store.commit(await body(q),staff,shut,owner&&u.searchParams.has('raw'));if(r.locked)return send(r,403);if(r.denied)return send(r,403);if(r.bad)return send(r,400);if(r.conflict)return send(r,409);cast({ch:r.ok});return send(r)}
   if(a=='print'&&post){const m=await body(q);return send(await api.print({title:String(m.title||'Bill').slice(0,60),html:String(m.html||''),a4:!!m.a4&&owner},set))}
   if(a=='pdf'&&post&&owner){const m=await body(q),b=await api.pdf(String(m.html||''));s.writeHead(200,{'content-type':'application/pdf','cache-control':'no-store'});return s.end(b)}
   if(a=='revcode'&&owner){const c=store.docs.get('config/main').v;if(!rev().key)return send({e:'nahi mila'},404);const js=t=>JSON.stringify(t).replace(/</g,'\\u003c');
    return send({code:fs.readFileSync(path.join(__dirname,'review-script.txt'),'utf8').replace('__KEY__',()=>js(rev().key)).replace('__NAME__',()=>js(c.name||'Amulya'))})}
   if(a=='revqr'){if(!REV_URL.test(rev().url||''))return send({});const bq=post?await body(q):null,Q=require('qrcode'),m=rev().url.match(/\/macros\/s\/([\w-]+)\/exec$/),t=set.revNew==rev().url&&m?PAGE+'#'+m[1]+'~'+encodeURIComponent(String(store.docs.get('config/main').v.name||'Amulya').slice(0,30)):rev().url;if(bq){if(!t.startsWith(PAGE)||!bq.id||!/^\d{1,9}$/.test(bq.no))return send({});const code=billCode(String(bq.id),bq.no);return send({code,svg:await Q.toString(t+'~'+code,{type:'svg',margin:0,errorCorrectionLevel:'L'})})}
    return send({qr:await Q.toDataURL(t,{width:900,margin:2}),svg:await Q.toString(t,{type:'svg',margin:0,errorCorrectionLevel:'L'}),stand:await Q.toString(t,{type:'svg',margin:0,errorCorrectionLevel:'M'})})}
   if(a=='revcheck'&&post&&owner){await pull();return send({rev:info.rev,revNew:pub().revNew})}
   if(a=='check'&&post&&owner){send({});return api.check()}
   if(a=='update'&&post&&owner){send({});return api.install()}
   if(a=='pc'){if(!local)return send({remote:true});
    const QR=require('qrcode'),l=addresses().map(ip=>`http://${ip}:${srv.address().port}`),qr=t=>QR.toDataURL(t,{width:300,margin:2});
    return send({links:await Promise.all(l.slice(0,3).map(async t=>({t,owner:await qr(t+'/?k='+set.key),staff:await qr(t+'/?k='+set.staff)}))),printers:await api.printers(),dir})}
   if(a=='net'&&local)return send(await api.net());
   if(a=='fw'&&post&&local)return send(await api.allowPhones(srv.address().port))
   if(a=='set'&&post&&local){const m=await body(q);if('printer'in m)set.printer=String(m.printer);if('printerA4'in m)set.printerA4=String(m.printerA4);if('preview'in m)set.preview=!!m.preview;if('autoKot'in m)set.autoKot=!!m.autoKot;if('paper'in m)set.paper=m.paper==58?58:80;keep();cast({set:pub()});return send(pub())}
   if(a=='newkey'&&post&&local){set.key=crypto.randomBytes(12).toString('hex');set.staff=crypto.randomBytes(12).toString('hex');keep();for(const r of live)r.end();return send({key:set.key})}
   send({e:'nahi mila'},404);
  }catch(e){if(!s.headersSent)send({e:String(e.message||e)},500);else s.end()}
 });
 srv.keepAliveTimeout=65000;
 const mail=setInterval(pull,60000);setTimeout(pull,3000);
 // the router can give this computer another address after a restart; the old QR is dead then
 const look=()=>{const l=addresses(),m=!!set.phoneIp&&l.length>0&&!l.includes(set.phoneIp);if(m!=info.moved){info.moved=m;cast({set:pub()})}api.awake(Date.now()-info.seen<3*36e5)};
 // The owner asked for this once: on 1 January 2027 every closed order, bill, booking and online payout from before that day goes, and numbers start from 001.
 // Open orders, guests still in their rooms and anything made since that day stay and get the first numbers, in order. The mark is kept in the settings, so it never runs again, also not after a backup is restored.
 const CUT=+new Date(2027,0,1);
 const newYear=()=>{if(set.fresh2027||Date.now()<CUT)return;
  const D=[...store.docs],on=(p,v)=>(p.startsWith('orders/')&&v.status=='open')||(p.startsWith('stays/')&&v.status=='in'),when=(p,v)=>+(p.startsWith('orders/')?v.end||v.t:v.t)||0;
  const old=D.filter(([p,d])=>/^(orders|stays|payouts)\//.test(p)&&!on(p,d.v)&&when(p,d.v)<CUT),ch=old.map(([p,d])=>({p,v:null,r:d.r}));
  if(old.length){
   for(const [k,f] of [['orders/','no'],['stays/','inv']]){const left=D.filter(([p,d])=>p.startsWith(k)&&!old.some(o=>o[0]==p));const n=[0,0];left.sort((a,b)=>a[1].v.t-b[1].v.t).forEach(([p,d])=>{const i=++n[d.v.onlNo||d.v.online?1:0];if(d.v[f]!=i)ch.push({p,r:d.r,v:{...d.v,[f]:i}})})}
   const c=store.docs.get('config/main');if(+c.v.nextInv!=1)ch.push({p:'config/main',v:{...c.v,nextInv:1},r:c.r});
   const r=store.commit(ch,false,false,true);if(!r.ok)return;cast({ch:r.ok})}
  set.fresh2027=1;keep()};
 newYear();
 // rules for "Every day": once on each day the app is open, never below zero
 const daily=()=>{const t=new Date(),day=t.getFullYear()+'-'+(t.getMonth()+1)+'-'+t.getDate(),done=set.days||{},R=(store.docs.get('config/main')||{v:{}}).v.rules||[],take={},ids=[];
  for(const r of R){if(r.on!='day'||!(+r.q>0)||done[r.id]==day||!store.docs.has('stock/'+r.s))continue;ids.push(r.id);take[r.s]=(take[r.s]||0)+ +r.q}
  if(!ids.length)return;
  const ch=Object.entries(take).map(([k,n])=>{const d=store.docs.get('stock/'+k),q=+d.v.qty||0;return{p:'stock/'+k,r:d.r,v:{...d.v,qty:q>0?Math.max(0,Math.round((q-n)*1000)/1000):q}}}).filter(c=>c.v.qty!==store.docs.get(c.p).v.qty);
  if(ch.length){const c=store.commit(ch);if(!c.ok)return;cast({ch:c.ok})}
  set.days={...Object.fromEntries(R.filter(r=>done[r.id]).map(r=>[r.id,done[r.id]])),...Object.fromEntries(ids.map(i=>[i,day]))};keep()};
 daily();
 const beat=setInterval(()=>{look();newYear();daily();for(const r of live)r.write(': .\n\n')},20000);
 await new Promise((ok,no)=>{let n=0;/* the same address first: right after an update the old copy may still be closing */srv.on('error',e=>{if(e.code=='EADDRINUSE'&&n++<16)setTimeout(()=>srv.listen(port+Math.max(0,n-8),host||'0.0.0.0'),n<=8?500:0);else no(e)});srv.on('listening',ok);srv.listen(port,host||'0.0.0.0')});
 const api={staffUrl:()=>`http://127.0.0.1:${srv.address().port}/?k=${set.staff}`,url:()=>`http://127.0.0.1:${srv.address().port}/?k=${set.key}`,settings:()=>set,print:async()=>({ok:false}),pdf:async()=>Buffer.alloc(0),install(){},check(){},updState(s){info.upd=s;cast({set:pub()})},version(v){info.ver=v},updateReady(v){try{store.snap('update-'+String(v).replace(/[^\w.-]/g,''))}catch{}info.update=v;cast({set:pub()})},printers:async()=>[],awake(){},net:async()=>({}),allowPhones:async()=>({fw:false}),stop(){clearInterval(beat);clearInterval(mail);srv.close();srv.closeAllConnections();store.close()}};
 return api;
}
module.exports={start,openStore};
