const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {createLibrary,verifyManifest,verifyPackage,unpack,compareVersions}=require("../src/software-library");
const {apps}=require("../src/software-library-catalog.json");
const {publicKey,privateKey}=crypto.generateKeyPairSync("rsa",{modulusLength:2048});
const key=publicKey.export({format:"jwk"});
const id="spacescout",token="a".repeat(80),origin="https://app.cptspacedust.local";
function zip(entries){
 let offset=0;const locals=[],central=[];
 for(const [name,value] of entries){
  const n=Buffer.from(name),data=Buffer.from(value),l=Buffer.alloc(30),c=Buffer.alloc(46);
  l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt32LE(data.length,18);l.writeUInt32LE(data.length,22);l.writeUInt16LE(n.length,26);
  c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt32LE(data.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(offset,42);
  locals.push(l,n,data);central.push(c,n);offset+=l.length+n.length+data.length;
 }
 const cd=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(cd.length,12);end.writeUInt32LE(offset,16);
 return Buffer.concat([...locals,cd,end]);
}
const entries=apps[id].files.map(name=>[name,"fixture"]);
const bytes=zip(entries);
function signed(version="0.2.1",app=id,packageBytes=bytes){
 const release={kind:"bootstrap",app,version,bytes:packageBytes.length,sha256:crypto.createHash("sha256").update(packageBytes).digest("hex")};
 const payload=Buffer.from(JSON.stringify(release));
 return {release,manifest:{payload:payload.toString("base64"),signature:crypto.sign("sha256",payload,privateKey).toString("base64")}};
}
test("signature, app binding, byte count/hash and archive allowlist",()=>{
 const {manifest,release}=signed();assert.equal(verifyManifest(manifest,id,key).version,"0.2.1");verifyPackage(bytes,release);
 assert.throws(()=>verifyManifest({...manifest,payload:Buffer.from("tamper").toString("base64")},id,key));
 assert.throws(()=>verifyManifest(signed("0.2.1","wristwatch-vr").manifest,id,key));
 assert.throws(()=>verifyPackage(Buffer.from("bad"),release));
 assert.deepEqual([...unpack(bytes,id).keys()],apps[id].files);
 for(const name of ["../evil.exe","C:/evil.exe","SpaceScout.exe:evil","unknown.exe"])assert.throws(()=>unpack(zip([...entries.slice(0,-1),[name,"x"]]),id),/unsafe/);
 assert.throws(()=>unpack(zip([...entries.slice(0,-1),entries[0]]),id),/unsafe/);
 assert.throws(()=>unpack(bytes.subarray(0,bytes.length-1),id),/unsafe/);
 assert.equal(compareVersions("0.2.1.0","0.2.1"),0);
});
test("isolated managed installation, version update, external copy untouched, entitlement and lock guards",async t=>{
 // Windows CI may expose TEMP through an 8.3 alias; use the actual directory for the fixture.
 const tempRoot=await fs.realpath(os.tmpdir());
 const fixture=await fs.mkdtemp(path.join(tempRoot,"crewdeck-library-test-"));
 t.after(async()=>{if(path.dirname(fixture)===tempRoot&&path.basename(fixture).startsWith("crewdeck-library-test-"))await fs.rm(fixture,{recursive:true,force:true});});
 const root=path.join(fixture,"managed"),ext=path.join(fixture,"external"),existing=path.join(ext,apps[id].folder);
 await fs.mkdir(existing,{recursive:true});await fs.writeFile(path.join(existing,apps[id].exe),"original");
 let release=signed(),allowed=true,fail=false,packageCalls=0,runPath;
 const client=async(url,opts)=>{
  assert.equal(opts.headers.Origin,origin);
  if(opts.headers.Authorization!=="Bearer "+token || fail)return new Response(null,{status:403});
  const body=JSON.parse(opts.body);assert.equal(body.app,id);
  if(url.endsWith("manifest"))return Response.json(release.manifest);
  packageCalls++;assert.equal(body.sha256,release.release.sha256);return new Response(bytes);
 };
 const library=createLibrary(root,{origin,client,key,externalRoots:[ext],allow:()=>allowed,launch:async p=>{runPath=p;},openFolder:async()=>{}});
 assert.equal((await library.state(id,token)).kind,"external");
 assert.equal((await library.state(id,token)).owned,true);
 await library.run(id,token);assert.equal(runPath,path.join(existing,apps[id].exe));
 assert.equal((await library.state(id,"b".repeat(80))).owned,false);
 await assert.rejects(library.install(id,"b".repeat(80)),/No eligible/);assert.equal(packageCalls,0);
 allowed=false;await assert.rejects(library.install(id,token),/locked/);allowed=true;
 const installed=await library.install(id,token);assert.equal(installed.kind,"managed");assert.equal(packageCalls,1);
 assert.equal(await fs.readFile(path.join(existing,apps[id].exe),"utf8"),"original");
 await library.run(id,token);assert.equal(runPath,path.join(installed.dir,apps[id].exe));
 fail=true;await assert.rejects(library.run(id,token),/No eligible/);fail=false;
 release=signed("0.2.2");const updated=await library.install(id,token);assert.equal(updated.version,"0.2.2");
 assert.equal(await fs.readFile(path.join(installed.dir,apps[id].exe),"utf8"),"fixture");
 assert.equal((await library.state(id,token)).version,"0.2.2");
 assert.equal((await library.install(id,token)).version,"0.2.2");assert.equal(packageCalls,2);
});
test("software library route is canonical in web workspace",async()=>{
 const {parseWorkspaceHash,workspaceHash}=await import("../src/renderer/lib/workspaceRouting.mjs");
 assert.equal(parseWorkspaceHash("#software-library").page,"software-library");assert.equal(workspaceHash("software-library"),"#software-library");
});
