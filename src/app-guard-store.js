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
  constructor(dir,helper,owner){this.dir=dir;this.helper=helper;this.owner=owner;this.file=path.join(dir,"protected-apps.json");this.status=path.join(dir,"app-guard-status.json");this.journal=path.join(dir,"protected-windows-recovery.json");this.lastLaunch=0;this.migration=path.join(dir,"app-guard-migration.json");}
  readFile(file=this.file){
    try{return JSON.parse(fs.readFileSync(file,"utf8"));}catch{return {};}
  }
  read(){
    const o=fs.existsSync(this.migration)?this.readFile(this.migration):this.readFile();
    return {enabled:o.enabled===true,apps:normalizeApps(o.apps)};
  }
  // Stop the v1 helper by explicit config disable before the v2 helper starts.
  // Persist the desired settings so interruption cannot erase the selected apps.
  migrate(keyEnabled){
    let raw=this.readFile();let pending=fs.existsSync(this.migration);
    if(!pending&&raw.protocol!==2&&raw.enabled===true&&normalizeApps(raw.apps).length){
      atomic(this.migration,{enabled:true,apps:normalizeApps(raw.apps)});
      pending=true;atomic(this.file,{protocol:2,enabled:false,apps:normalizeApps(raw.apps),ownerExe:this.owner});
    }
    if(!pending)return true;
    // Re-assert the stop request if an interruption left old settings active.
    raw=this.readFile();if(raw.enabled===true)atomic(this.file,{protocol:2,enabled:false,apps:normalizeApps(raw.apps),ownerExe:this.owner});
    const native=this.readFile(this.status);
    const legacyRunning=native.protocol!==2&&native.state!=="off"&&Number.isFinite(native.heartbeat)&&Math.abs(Date.now()-native.heartbeat)<5000;
    if(legacyRunning)return false;
    const wanted=this.readFile(this.migration);
    atomic(this.file,{protocol:2,enabled:keyEnabled&&wanted.enabled===true,apps:normalizeApps(wanted.apps),ownerExe:this.owner});
    fs.unlinkSync(this.migration);return true;
  }
  save(next){const apps=normalizeApps(next.apps);fs.mkdirSync(this.dir,{recursive:true});atomic(this.file,{protocol:2,enabled:next.enabled===true&&apps.length>0,apps,ownerExe:this.owner});if(fs.existsSync(this.migration))atomic(this.migration,{enabled:next.enabled===true&&apps.length>0,apps});return this.read();}
  publicState(){
    let native={state:"off",hidden:0,heartbeat:0};try{native=JSON.parse(fs.readFileSync(this.status,"utf8").replace(/^\uFEFF/,""));}catch{}
    const migrating=fs.existsSync(this.migration);const running=native.protocol===2&&Number.isFinite(native.heartbeat)&&Math.abs(Date.now()-native.heartbeat)<5000;
    return {...this.read(),available:fs.existsSync(this.helper),running,migrating,state:migrating?"upgrading":running?native.state:"off",covered:running?Math.max(0,Number(native.covered)||0):0,blocked:running?Math.max(0,Number(native.blocked)||0):0,failures:running?Math.max(0,Number(native.failures)||0):0};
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
    if(process.platform!=="win32")return;try{if(!this.migrate(keyEnabled))return;}catch{return;}
    const state=this.publicState();
    if(!fs.existsSync(this.helper)||(!fs.existsSync(this.journal)&&(!state.enabled||!keyEnabled))||state.running||Date.now()-this.lastLaunch<8000)return;
    this.lastLaunch=Date.now();
    try{
      const local=path.join(this.dir,"app-guard","CrewDeckAppGuard-2.exe");fs.mkdirSync(path.dirname(local),{recursive:true});
      if(!fs.existsSync(local))fs.copyFileSync(this.helper,local);else if(!fs.readFileSync(this.helper).equals(fs.readFileSync(local)))return;
      // Detached, user-session only. It monitors the config even after CrewDeck exits.
      const child=spawn(local,[this.dir],{detached:true,windowsHide:true,stdio:"ignore"});child.on("error",()=>{});child.unref();
    }catch{}
  }
}
module.exports={AppGuardStore,allowedExe,normalizeApps};
