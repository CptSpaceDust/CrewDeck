const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const deny = new Set(["crewdeck","explorer","taskmgr","cmd","powershell","pwsh","regedit","msiexec","winlogon","csrss","lsass","services","svchost","msmpeng","securityhealthsystray","securityhealthservice","codex","openai.codex"]);
function allowedExe(input, windowsRoot = process.env.WINDIR || "C:\\Windows") {
  if(typeof input!=="string" || !/^[a-z]:\\/i.test(input) || input.length>1024 || input.includes("\0")) return null;
  const p=path.win32.resolve(input), lower=p.toLowerCase(), win=path.win32.resolve(windowsRoot).toLowerCase()+"\\";
  const name=path.win32.basename(lower,".exe");
  if(!lower.endsWith(".exe")||lower.startsWith(win)||deny.has(name)||name.startsWith("crewdeckappguard")||name.includes("antivirus")||name.includes("defender")) return null;
  return p;
}
function normalizeApps(input) {
  const found=new Set(); const apps=[];
  for(const item of Array.isArray(input)?input:[]){
    const exe=allowedExe(item?.path);if(!exe||found.has(exe.toLowerCase()))continue;
    found.add(exe.toLowerCase());apps.push({path:exe,label:path.win32.basename(exe,".exe")});
    if(apps.length===32)break;
  }return apps;
}
function atomic(file,obj){const tmp=file+".tmp";fs.writeFileSync(tmp,JSON.stringify(obj,null,2),{encoding:"utf8",mode:0o600});fs.renameSync(tmp,file);}
class AppGuardStore {
  constructor(dir,helper,owner){this.dir=dir;this.helper=helper;this.owner=owner;this.file=path.join(dir,"protected-apps.json");this.status=path.join(dir,"app-guard-status.json");this.journal=path.join(dir,"protected-windows-recovery.json");this.lastLaunch=0;}
  read(){
    try{const o=JSON.parse(fs.readFileSync(this.file,"utf8"));return {enabled:o.enabled===true,apps:normalizeApps(o.apps)};}
    catch{return {enabled:false,apps:[]};}
  }
  save(next){const apps=normalizeApps(next.apps);fs.mkdirSync(this.dir,{recursive:true});atomic(this.file,{enabled:next.enabled===true&&apps.length>0,apps,ownerExe:this.owner});return this.read();}
  publicState(){
    let native={state:"off",hidden:0,heartbeat:0};try{native=JSON.parse(fs.readFileSync(this.status,"utf8").replace(/^\uFEFF/,""));}catch{}
    const running=Number.isFinite(native.heartbeat)&&Math.abs(Date.now()-native.heartbeat)<5000;
    return {...this.read(),available:fs.existsSync(this.helper),running,state:running?native.state:"off",hidden:running?Math.max(0,Number(native.hidden)||0):0};
  }
  add(files){
    const current=this.read();const add=[];
    for(const input of files){
      let file=allowedExe(input);if(!file)continue;
      try{file=allowedExe(fs.realpathSync.native(file));if(!file||!fs.statSync(file).isFile())continue;}catch{continue;}
      add.push({path:file});
    }
    if(!add.length)return {ok:false,error:"Choose a local, non-system application EXE. Windows, security and CrewDeck executables cannot be protected."};
    const result=this.save({enabled:current.enabled,apps:[...current.apps,...add]});
    return {ok:true,...result};
  }
  remove(exe){const p=allowedExe(exe);if(!p)return {ok:false,error:"Invalid application."};const cur=this.read();this.save({...cur,apps:cur.apps.filter(x=>x.path.toLowerCase()!==p.toLowerCase())});return {ok:true};}
  setEnabled(enabled){const cur=this.read();if(enabled&&!cur.apps.length)return {ok:false,error:"Add an application first."};this.save({...cur,enabled:enabled===true});return {ok:true};}
  ensure(keyEnabled){
    if(process.platform!=="win32")return;
    const state=this.publicState();
    if(!fs.existsSync(this.helper)||(!fs.existsSync(this.journal)&&(!state.enabled||!keyEnabled))||state.running||Date.now()-this.lastLaunch<8000)return;
    this.lastLaunch=Date.now();
    try{
      const local=path.join(this.dir,"app-guard","CrewDeckAppGuard-1.exe");fs.mkdirSync(path.dirname(local),{recursive:true});
      if(!fs.existsSync(local))fs.copyFileSync(this.helper,local);else if(!fs.readFileSync(this.helper).equals(fs.readFileSync(local)))return;
      // Detached, user-session only. It monitors the config even after CrewDeck exits.
      const child=spawn(local,[this.dir],{detached:true,windowsHide:true,stdio:"ignore"});child.on("error",()=>{});child.unref();
    }catch{}
  }
}
module.exports={AppGuardStore,allowedExe,normalizeApps};
