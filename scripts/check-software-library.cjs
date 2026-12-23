const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),assert=require("node:assert/strict"),{spawn}=require("node:child_process");
const root=path.resolve(__dirname,"..");
(async()=>{
 if(!process.versions.electron){
   const dir=fs.mkdtempSync(path.join(os.tmpdir(),"software-library-ui-"));
   await require("esbuild").build({absWorkingDir:root,bundle:true,jsx:"automatic",entryPoints:["tests/fixtures/software-library.jsx"],outfile:path.join(dir,"app.js"),loader:{".png":"file",".mp3":"file",".wav":"file"},plugins:[{name:"offline-fixture",setup(build){build.onLoad({filter:/[\\/]lib[\\/]supabase\.js$/},()=>({contents:'export const supabase={auth:{getSession:async()=>({data:{session:{access_token:"x".repeat(80)}}})}};',loader:"js"}));}}]});
   fs.writeFileSync(path.join(dir,"index.html"),'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="app.css"></head><body><div id="root"></div><script src="app.js"></script></body></html>');
   const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
   process.exitCode=await new Promise((resolve,reject)=>{const c=spawn(require("electron"),[__filename,dir],{stdio:"inherit",env,windowsHide:true});c.on("exit",resolve);c.on("error",reject);});return;
 }
 const {app,BrowserWindow,session}=require("electron"),dir=process.argv[2];app.setPath("userData",path.join(dir,"profile"));app.disableHardwareAcceleration();
 await app.whenReady();session.defaultSession.webRequest.onBeforeRequest({urls:["http://*/*","https://*/*"]},(_,cb)=>cb({cancel:true}));
 const w=new BrowserWindow({show:false,width:1150,height:780,webPreferences:{contextIsolation:true,nodeIntegration:false,offscreen:true}});
 const js=x=>w.webContents.executeJavaScript(x);
 async function wait(q){for(let i=0;i<80;i++){if(await js(q))return;await new Promise(r=>setTimeout(r,50));}throw Error("Fixture failed: "+q);}
 try{
  await w.loadFile(path.join(dir,"index.html"));await wait('[...document.querySelectorAll(".software-card")].every(c=>c.querySelector(".software-status").textContent==="Owned")&&document.querySelectorAll(".software-card").length===2');
  await new Promise(r=>setTimeout(r,400));
  fs.mkdirSync(path.join(root,"audit-evidence"),{recursive:true});fs.writeFileSync(path.join(root,"audit-evidence","software-library-preview.png"),(await w.webContents.capturePage()).toPNG());
  await js('[...document.querySelectorAll(".software-card button")].find(b=>b.textContent.includes("Launch existing")).click()');
  await wait('window.testLog.some(x=>x[0]==="run"&&x[1]==="wristwatch-vr")');
  await js('[...document.querySelectorAll(".software-card button")].find(b=>b.textContent.trim()==="Update").click()');
  await wait('window.testLog.some(x=>x[0]==="install"&&x[1]==="spacescout")&&document.querySelectorAll(".software-card")[1].textContent.includes("0.2.1")');
  w.setSize(490,780);await new Promise(r=>setTimeout(r,200));assert.equal(await js('document.documentElement.scrollWidth<=innerWidth+2'),true);
  console.log("PASS: verified cards, existing launch, managed update and narrow layout; synthetic IPC only.");
 }finally{w.destroy();app.quit();}
})().catch(e=>{console.error(e);process.exit(1);});
