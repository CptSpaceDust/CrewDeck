const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const os=require("node:os");
const {spawn}=require("node:child_process");
const root=path.resolve(__dirname,"..");
(async()=>{
 if(!process.versions.electron){
   const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"guard-ui-"));
   await require("esbuild").build({absWorkingDir:root,bundle:true,jsx:"automatic",entryPoints:["tests/fixtures/app-guard.jsx"],outfile:path.join(tmp,"app.js"),loader:{".png":"file",".mp3":"file",".wav":"file"}});
   fs.writeFileSync(path.join(tmp,"index.html"),'<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="app.css"></head><body><div id="root"></div><script src="app.js"></script></body></html>');
   const e={...process.env};delete e.ELECTRON_RUN_AS_NODE;
   process.exitCode=await new Promise((done,fail)=>{const child=spawn(require("electron"),[__filename,tmp],{stdio:"inherit",env:e,windowsHide:true});child.on("exit",done);child.on("error",fail);});return;
 }
 const {app,BrowserWindow,session}=require("electron"), tmp=process.argv[2];
 app.setPath("userData",path.join(tmp,"profile"));app.disableHardwareAcceleration();
 await app.whenReady();session.defaultSession.webRequest.onBeforeRequest({urls:["http://*/*","https://*/*"]},(_,cb)=>cb({cancel:true}));
 const w=new BrowserWindow({show:false,width:1100,height:950,webPreferences:{contextIsolation:true,nodeIntegration:false,offscreen:true}});
 const run=x=>w.webContents.executeJavaScript(x);
 const wait=async condition=>{for(let i=0;i<80;i++){if(await run(condition))return;await new Promise(r=>setTimeout(r,50));}throw Error("UI assertion: "+condition);};
 try{
   await w.loadFile(path.join(tmp,"index.html"));
   await wait("document.querySelector('.protected-app-card button.primary')?.disabled===false");
   await run("document.querySelector('.protected-app-card button.primary').click()");
   await wait("document.querySelector('.protected-app-card ul').textContent.includes('Music player')");
   await run("document.querySelector('.protected-app-card input[type=checkbox]').click()");
   await wait("document.querySelector('.protected-app-card [role=status]').textContent.includes('Key connected')");
   try{fs.writeFileSync(path.join(root,"audit-app-guard","protected-apps-preview.png"),(await w.webContents.capturePage()).toPNG());}catch(e){console.log("Capture not available; continuing functional checks.");}
   w.setSize(560,920);await new Promise(r=>setTimeout(r,300));
   assert.equal(await run("document.documentElement.scrollWidth<=innerWidth+2"),true,"narrow overflow");
   await run("document.querySelector('.protected-app-card li button').click()");
   await wait("document.querySelector('.protected-app-card ul').textContent.includes('No apps selected')");
   console.log("PASS: add application, enable, status, narrow layout, remove; no real account or USB used.");
 }finally{w.destroy();app.quit();}
})().catch(e=>{console.error(e);process.exit(1);});
