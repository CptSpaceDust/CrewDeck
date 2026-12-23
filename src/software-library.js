
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { apps, keyJwk, endpoint } = require("./software-library-catalog.json");
const MAX = 104857600;
const versionPattern = /^\d{1,5}\.\d{1,5}\.\d{1,5}(\.\d{1,5})?$/;
const validApp = id => typeof id === "string" && Object.hasOwn(apps,id);
function requireApp(id) { if (!validApp(id)) throw Error("Unknown software."); return apps[id]; }
function compareVersions(a,b) {
 const x=a.split(".").map(Number), y=b.split(".").map(Number);
 for(let i=0;i<4;i++){const d=(x[i]||0)-(y[i]||0);if(d)return Math.sign(d);}return 0;
}
function verifyManifest(manifest,id,key=keyJwk){
 requireApp(id);
 if(typeof manifest?.payload!=="string"||typeof manifest?.signature!=="string"||manifest.payload.length>8192||manifest.signature.length>1024)throw Error("Invalid release information.");
 const payload=Buffer.from(manifest.payload,"base64"), signature=Buffer.from(manifest.signature,"base64");
 if(!crypto.verify("sha256",payload,crypto.createPublicKey({key,format:"jwk"}),signature))throw Error("Release signature could not be verified.");
 const r=JSON.parse(payload.toString("utf8"));
 if(r.kind!=="bootstrap"||r.app!==id||!versionPattern.test(r.version)||!Number.isSafeInteger(r.bytes)||r.bytes<1||r.bytes>MAX||!/^[a-f0-9]{64}$/.test(r.sha256))throw Error("Invalid signed release.");
 return r;
}
function verifyPackage(bytes,r){
 if(bytes.length!==r.bytes||crypto.createHash("sha256").update(bytes).digest("hex")!==r.sha256)throw Error("Package signature or size mismatch.");
}
function unpack(bytes,id){
 const catalog=requireApp(id), files=new Map(); let total=0;
 function check(ok){if(!ok)throw Error("Unsupported or unsafe ZIP package.");}
 check(bytes.length>=22&&bytes.length<=MAX);
 let end=bytes.length-22;
 while(end>=Math.max(0,bytes.length-65557)&&bytes.readUInt32LE(end)!==0x06054b50)end--;
 check(end>=0&&end+22<=bytes.length&&bytes.readUInt32LE(end)===0x06054b50);
 const count=bytes.readUInt16LE(end+10), size=bytes.readUInt32LE(end+12), offset=bytes.readUInt32LE(end+16);
 check(bytes.readUInt16LE(end+4)===0&&bytes.readUInt16LE(end+6)===0&&bytes.readUInt16LE(end+8)===count&&count>0&&count<=catalog.files.length&&offset+size===end&&end+22+bytes.readUInt16LE(end+20)===bytes.length);
 let pos=offset;
 for(let i=0;i<count;i++){
  check(pos+46<=end&&bytes.readUInt32LE(pos)===0x02014b50);
  const flags=bytes.readUInt16LE(pos+8), method=bytes.readUInt16LE(pos+10), compressed=bytes.readUInt32LE(pos+20), uncompressed=bytes.readUInt32LE(pos+24), n=bytes.readUInt16LE(pos+28), extra=bytes.readUInt16LE(pos+30), comment=bytes.readUInt16LE(pos+32), local=bytes.readUInt32LE(pos+42), ext=bytes.readUInt32LE(pos+38);
  check(pos+46+n+extra+comment<=end&&!(flags&~0x808)&&[0,8].includes(method)&&bytes.readUInt16LE(pos+34)===0&&((ext>>>16)&0xF000)!==0xA000&&!(ext&0x10)&&uncompressed<=MAX&&compressed<=MAX);
  const name=bytes.subarray(pos+46,pos+46+n).toString("utf8");
  check(catalog.files.includes(name)&&!files.has(name)&&local+30<=offset&&bytes.readUInt32LE(local)===0x04034b50);
  const ln=bytes.readUInt16LE(local+26), le=bytes.readUInt16LE(local+28), start=local+30+ln+le;
  check(bytes.readUInt16LE(local+6)===flags&&bytes.readUInt16LE(local+8)===method&&start+compressed<=offset&&bytes.subarray(local+30,local+30+ln).toString("utf8")===name);
  total+=uncompressed;check(total<=MAX);
  const data=bytes.subarray(start,start+compressed);
  const contents=method===0?Buffer.from(data):zlib.inflateRawSync(data,{maxOutputLength:Math.max(1,uncompressed)});
  check(contents.length===uncompressed);files.set(name,contents);
  pos+=46+n+extra+comment;
 }
 check(pos===end&&catalog.files.every(name=>files.has(name)));
 return files;
}
async function request(action,body,token,origin,client=fetch){
 if(typeof token!=="string"||!/^[A-Za-z0-9_.-]{40,4096}$/.test(token))throw Error("Sign in again to verify your purchase.");
 const response=await client(endpoint+action,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",Origin:origin},body:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(120000)});
 if(!response.ok){const e=Error(response.status===401?"Your session expired. Sign in again.":response.status===403?"No eligible purchase found.":response.status===404?"A verified starter is not available yet.":"Download temporarily unavailable.");e.status=response.status;throw e;}
 return response;
}
async function readBytes(response,max){
 if(!response.body)throw Error("Download returned no content.");
 const reader=response.body.getReader(),chunks=[];let count=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;count+=value.length;if(count>max)throw Error("Unexpected download size.");chunks.push(Buffer.from(value));}}
 finally{await reader.cancel().catch(()=>{});}
 return Buffer.concat(chunks);
}
async function getManifest(id,token,origin,client,key){requireApp(id);const r=await request("manifest",{app:id},token,origin,client);return verifyManifest(JSON.parse((await readBytes(r,16384)).toString("utf8")),id,key);}
async function isPlain(p,dir){
 try{const s=await fs.lstat(p);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile());}catch(e){if(e.code==="ENOENT")return false;throw e;}
}
async function safeDir(p,create=false){
 if(create)await fs.mkdir(p,{recursive:true});
 if(!await isPlain(p,true))return false;
 const real=await fs.realpath(p);
 return path.resolve(real).toLowerCase()===path.resolve(p).toLowerCase();
}
async function readVersion(dir,app,fallback){
 try{
 const dll=path.join(dir,app.dll);if(!await isPlain(dll,false))return fallback;
 if(process.platform!=="win32")return fallback;
 const command="[Reflection.AssemblyName]::GetAssemblyName('"+dll.replace(/'/g,"''")+"').Version.ToString()";
 const {stdout}=await promisify(execFile)("powershell.exe",["-NoProfile","-NonInteractive","-EncodedCommand",Buffer.from(command,"utf16le").toString("base64")],{windowsHide:true,timeout:5000,maxBuffer:1024});
 const value=stdout.trim();return versionPattern.test(value)?value:fallback;
 }catch{return fallback;}
}
function createLibrary(root,{origin,client=fetch,launch,openFolder,allow=()=>true,externalRoots=[],key=keyJwk}={}){
 const busy=new Set();
 async function local(id){
  const a=requireApp(id);
  if(await safeDir(root)){
   const base=path.join(root,id);
   if(await safeDir(base)&&await isPlain(path.join(base,"active.json"),false)){
    try{const meta=JSON.parse(await fs.readFile(path.join(base,"active.json"),"utf8"));
     if(versionPattern.test(meta.version)){
      const dir=path.join(base,meta.version);
      if(await safeDir(dir)&&await isPlain(path.join(dir,a.exe),false)){
       return {kind:"managed",version:await readVersion(dir,a,meta.version),dir};
      }
     }
    }catch{}
   }
  }
  for(const ext of externalRoots){
   const dir=path.join(ext,a.folder);
   if(await safeDir(dir)&&await isPlain(path.join(dir,a.exe),false))return {kind:"external",version:await readVersion(dir,a,null),dir};
  }
  return {kind:"missing",version:null,dir:null};
 }
 async function state(id,token){
  const installed=await local(id);
  try{const r=await getManifest(id,token,origin,client,key);return {...installed,owned:true,latest:r.version};}
  catch(e){return {...installed,owned:e.status===403?false:null,error:e.status===403||e.status===401||e.status===404?e.message:"Unable to verify the software release. Try again."};}
 }
 async function install(id,token){
  const a=requireApp(id);
  if(busy.has(id))throw Error("Installation already in progress.");
  busy.add(id);
  try{
   if(!allow())throw Error("CrewDeck is locked.");
   const r=await getManifest(id,token,origin,client,key), installed=await local(id);
   if(installed.kind==="managed"&&compareVersions(installed.version,r.version)>=0)return installed;
   const response=await request("package",{app:id,version:r.version,sha256:r.sha256},token,origin,client);
   const bytes=await readBytes(response,r.bytes);verifyPackage(bytes,r);const files=unpack(bytes,id);
   if(!allow())throw Error("CrewDeck was locked; installation canceled.");
   if(!await safeDir(root,true))throw Error("Unsafe software directory.");
   const base=path.join(root,id);if(!await safeDir(base,true))throw Error("Unsafe software directory.");
   const dir=path.join(base,r.version);
   if(await isPlain(dir,true)||await isPlain(dir,false))throw Error("This version already exists; no files were overwritten.");
   const stage=await fs.mkdtemp(path.join(base,"stage-"));
   for(const [name,data] of files)await fs.writeFile(path.join(stage,name),data,{flag:"wx"});
   if(!allow())throw Error("CrewDeck was locked; installation canceled.");
   await fs.rename(stage,dir);
   const pointer=path.join(base,"active-"+crypto.randomUUID()+".tmp");
   await fs.writeFile(pointer,JSON.stringify({version:r.version}),{flag:"wx"});
   await fs.rename(pointer,path.join(base,"active.json"));
   return {kind:"managed",version:r.version,dir};
  }finally{busy.delete(id);}
 }
 async function run(id,token){
  const a=requireApp(id);await getManifest(id,token,origin,client,key);
  const item=await local(id);
  if(!allow()||!["managed","external"].includes(item.kind))throw Error("No known installation is available.");
  await launch(path.join(item.dir,a.exe),item.dir);
 }
 async function folder(id){const item=await local(id);if(!allow()||!item.dir)throw Error("No installation folder available.");await openFolder(item.dir);}
 return {state,install,run,folder};
}
module.exports={verifyManifest,verifyPackage,unpack,compareVersions,createLibrary};
