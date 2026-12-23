const {app,BrowserWindow,shell,dialog,Menu}=require('electron'),path=require('path'),fs=require('fs'),os=require('os');
const {start}=require('./server');
app.setName('Amulya OS');app.setAppUserModelId('in.amulya.os');
if(process.env.AMULYA_DATA)app.setPath('userData',process.env.AMULYA_DATA);
if(!app.requestSingleInstanceLock())app.quit();
else{
 let win,srv;
 app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus()}});
 // Prints a bill or KOT here, whichever device asked for it.
 async function print({title,html},set){
  const silent=!!set.printer,f=path.join(os.tmpdir(),'amulya-'+Date.now()+'-'+Math.random().toString(36).slice(2)+'.html');
  fs.writeFileSync(f,html);
  const w=new BrowserWindow({width:420,height:640,show:!silent,title,parent:silent?undefined:win,autoHideMenuBar:true,webPreferences:{sandbox:true,partition:'print'}});
  w.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  try{
   await w.loadFile(f);
   const px=await w.webContents.executeJavaScript('document.documentElement.scrollHeight');
   const o=silent?{silent,deviceName:set.printer,printBackground:true,margins:{marginType:'none'},pageSize:{width:set.paper*1000,height:Math.max(60000,Math.ceil(px*264.6)+12000)}}:{silent};
   return await new Promise(r=>w.webContents.print(o,(ok,why)=>r({ok,why:ok?'':why})));
  }catch(e){return{ok:false,why:String(e.message||e)}}
  finally{if(!w.isDestroyed())w.destroy();fs.rm(f,()=>{})}
 }
 app.whenReady().then(async()=>{
  Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'Amulya OS',submenu:[{role:'reload',label:'Dobara load karein'},{role:'togglefullscreen',label:'Poori screen'},{role:'zoomIn',label:'Bada karein'},{role:'zoomOut',label:'Chhota karein'},{type:'separator'},{role:'quit',label:'Band karein'}]},{role:'editMenu'}]));
  try{srv=await start({dir:path.join(app.getPath('userData'),'data'),ui:path.join(__dirname,'ui')})}
  catch(e){dialog.showErrorBox('Amulya OS nahi khula',String(e.message||e));return app.quit()}
  srv.print=print;
  srv.printers=async()=>(await win.webContents.getPrintersAsync()).map(p=>({name:p.name,label:p.displayName||p.name}));
  win=new BrowserWindow({width:1280,height:820,minWidth:380,minHeight:500,title:'Amulya OS',backgroundColor:'#0f4c3a',autoHideMenuBar:true,icon:path.join(__dirname,'ui','icon.png'),webPreferences:{sandbox:true,contextIsolation:true}});
  win.webContents.setWindowOpenHandler(({url})=>{if(/^https?:/.test(url))shell.openExternal(url);return{action:'deny'}});
  win.webContents.on('will-navigate',(e,u)=>{if(new URL(u).origin!=new URL(srv.url()).origin)e.preventDefault()});
  win.loadURL(srv.url());
  win.on('closed',()=>app.quit());
 });
 app.on('window-all-closed',()=>app.quit());
 app.on('will-quit',()=>srv&&srv.stop());
}
