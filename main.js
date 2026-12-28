const {app,BrowserWindow,shell,dialog,Menu}=require('electron'),path=require('path'),fs=require('fs'),os=require('os');
const {start}=require('./server');
app.setName('Amulya OS');app.setAppUserModelId('in.amulya.os');
if(process.env.AMULYA_DATA)app.setPath('userData',process.env.AMULYA_DATA);
if(!app.requestSingleInstanceLock())app.quit();
else{
 let win,srv;
 app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus()}});
 // Prints a bill or KOT here, whichever device asked for it.
 async function print({title,html,a4},set){
  const name=a4?set.printerA4:set.printer,silent=!!name,f=path.join(os.tmpdir(),'amulya-'+Date.now()+'-'+Math.random().toString(36).slice(2)+'.html');
  fs.writeFileSync(f,html);
  const w=new BrowserWindow({width:a4?860:420,height:a4?900:640,show:!silent,title,parent:silent?undefined:win,autoHideMenuBar:true,webPreferences:{sandbox:true,partition:'print'}});
  w.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  try{
   await w.loadFile(f);
   const px=await w.webContents.executeJavaScript('document.documentElement.scrollHeight');
   const o=a4?{silent,...(silent?{deviceName:name}:{}),printBackground:true,margins:{marginType:'none'},pageSize:'A4'}:silent?{silent,deviceName:name,printBackground:true,margins:{marginType:'none'},pageSize:{width:set.paper*1000,height:Math.max(60000,Math.ceil(px*264.6)+12000)}}:{silent};
   return await new Promise(r=>w.webContents.print(o,(ok,why)=>r({ok,why:ok?'':why})));
  }catch(e){return{ok:false,why:String(e.message||e)}}
  finally{if(!w.isDestroyed())w.destroy();fs.rm(f,()=>{})}
 }
 async function pdf(html){
  const f=path.join(os.tmpdir(),'amulya-'+Date.now()+'-'+Math.random().toString(36).slice(2)+'.html');fs.writeFileSync(f,html);
  const w=new BrowserWindow({show:false,webPreferences:{sandbox:true,partition:'print'}});
  try{await w.loadFile(f);return await w.webContents.printToPDF({printBackground:true,preferCSSPageSize:true})}finally{w.destroy();fs.rm(f,()=>{})}
 }
 // Windows blocks phones when its firewall question was closed or answered No. These look at that and, with the Windows permission box, allow phones of the same network only.
 // netsh is used because it answers without administrator rights, and antivirus programs often stop hidden PowerShell scripts.
 const RULE='Amulya OS phones',{execFile}=require('child_process'),win32=process.platform=='win32';
 const run=(f,a,ms=20000)=>new Promise(ok=>execFile(f,a,{windowsHide:true,timeout:ms},(e,out,err)=>ok({code:e?(typeof e.code=='number'?e.code:1):0,out:(String(out||'')+String(err||'')).trim()})));
 const sys=p=>path.join(process.env.SystemRoot||'C:\\Windows','System32',p),PS=()=>sys('WindowsPowerShell\\v1.0\\powershell.exe');
 const allowed=async()=>(await run(sys('netsh.exe'),['advfirewall','firewall','show','rule','name='+RULE])).code==0;
 const net=async()=>{if(!win32)return{};const [fw,n]=await Promise.all([allowed(),run(PS(),['-NoProfile','-NonInteractive','-Command','Get-NetConnectionProfile -ErrorAction SilentlyContinue | ForEach-Object Name'])]);return{fw,nets:n.code?[]:n.out.split(/\r?\n/).map(t=>t.trim()).filter(Boolean)}};
 async function allowPhones(port){
  if(!win32)return{fw:false};
  const exe=app.getPath('exe'),log=path.join(app.getPath('userData'),'phones.log'),n='"'+sys('netsh.exe')+'" advfirewall firewall ';fs.rmSync(log,{force:true});
  const cmd=`/d /c "${n}delete rule name=all dir=in program="${exe}" >"${log}" 2>&1 & ${n}delete rule name="${RULE}" >>"${log}" 2>&1 & ${n}add rule name="${RULE}" dir=in action=allow protocol=TCP localport=4747-4757 program="${exe}" profile=any remoteip=localsubnet >>"${log}" 2>&1"`;
  const q=t=>"'"+t.replace(/'/g,"''")+"'",r=await run(PS(),['-NoProfile','-NonInteractive','-Command',`try{$p=Start-Process -FilePath ${q(sys('cmd.exe'))} -ArgumentList ${q(cmd)} -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ErrorAction Stop;'exit '+$p.ExitCode}catch{'stopped: '+$_.Exception.Message;exit 5}`],120000);
  const s=await net();if(s.fw)return s;
  let t='';try{t=fs.readFileSync(log,'utf8')}catch{}
  return{...s,why:(r.out.replace(/^exit 0$/,'')+' '+t.split(/\r?\n/).map(x=>x.trim()).filter(Boolean).pop()).replace(/undefined/g,'').trim().slice(0,300)||'Windows gave no answer.'}}
 // Fetches a new version from GitHub in the background; it goes on when the app is closed.
 function updates(){
  if(!app.isPackaged)return;
  const {autoUpdater:u}=require('electron-updater'),log=t=>{try{fs.appendFileSync(path.join(app.getPath('userData'),'update.log'),new Date().toISOString()+' '+t+'\n')}catch{}};
  u.autoDownload=true;u.autoInstallOnAppQuit=true;
  let state='',tell=s=>{state=s;srv.updState(s)};
  u.on('checking-for-update',()=>tell('checking'));u.on('update-available',i=>{log('available '+i.version);tell('downloading '+i.version)});u.on('update-not-available',()=>{log('latest');tell('latest')});u.on('error',e=>{log('error '+String(e&&e.message||e).slice(0,300));tell('error')});
  u.on('update-downloaded',i=>{log('downloaded '+i.version);tell('ready');srv.updateReady(i.version)});
  srv.install=()=>setTimeout(()=>u.quitAndInstall(true,true),600);
  const go=()=>/^(checking|downloading|ready)/.test(state)?0:u.checkForUpdates().catch(()=>{});srv.check=go;setTimeout(go,5000);setInterval(go,15*6e4);
 }
 app.whenReady().then(async()=>{
  Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'Amulya OS',submenu:[{role:'reload',label:'Reload'},{role:'togglefullscreen',label:'Full screen'},{role:'zoomIn',label:'Zoom in'},{role:'zoomOut',label:'Zoom out'},{type:'separator'},{role:'quit',label:'Quit'}]},{role:'editMenu'}]));
  try{srv=await start({dir:path.join(app.getPath('userData'),'data'),ui:path.join(__dirname,'ui')})}
  catch(e){dialog.showErrorBox('Amulya OS could not open',String(e.message||e));return app.quit()}
  let stay=null;const {powerSaveBlocker:pb}=require('electron');srv.awake=on=>{if(on&&stay==null)stay=pb.start('prevent-app-suspension');else if(!on&&stay!=null){pb.stop(stay);stay=null}};
  srv.print=print;srv.pdf=pdf;srv.net=net;srv.allowPhones=allowPhones;srv.version(app.getVersion());updates();
  srv.printers=async()=>(await win.webContents.getPrintersAsync()).map(p=>({name:p.name,label:p.displayName||p.name}));
  win=new BrowserWindow({width:1280,height:820,minWidth:380,minHeight:500,title:'Amulya OS',backgroundColor:'#f5f5f7',autoHideMenuBar:true,icon:path.join(__dirname,'ui','icon.png'),webPreferences:{sandbox:true,contextIsolation:true}});
  win.webContents.setWindowOpenHandler(({url})=>{if(/^https?:/.test(url))shell.openExternal(url);return{action:'deny'}});
  win.webContents.on('will-navigate',(e,u)=>{if(new URL(u).origin!=new URL(srv.url()).origin)e.preventDefault()});
  win.loadURL(srv.url());
  win.on('closed',()=>app.quit());
 });
 app.on('window-all-closed',()=>app.quit());
 app.on('will-quit',()=>srv&&srv.stop());
}
