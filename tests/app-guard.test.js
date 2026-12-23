const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {allowedExe,normalizeApps,AppGuardStore}=require("../src/app-guard-store");
test("app guard permits selected ordinary EXEs only",()=>{
 assert.equal(allowedExe("C:\\Windows\\System32\\taskmgr.exe"),null);
 assert.equal(allowedExe("D:\\Other Apps\\CrewDeck\\CREWDECK.EXE"),null);
 assert.equal(allowedExe("\\\\server\\share\\app.exe"),null);
 assert.equal(allowedExe("D:\\test\\file.txt"),null);
 assert.equal(allowedExe("D:\\test\\..\\test\\Player.exe"),"D:\\test\\Player.exe");
 assert.equal(normalizeApps([{path:"D:\\Player.exe"},{path:"d:\\player.EXE"}]).length,1);
});
test("local protected apps preferences default off and can be disabled without deleting list",()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"crewdeck-guard-"));
 const store=new AppGuardStore(dir,path.join(dir,"none.exe"),"D:\\CrewDeck.exe");
 assert.deepEqual(store.read(),{enabled:false,apps:[]});
 assert.equal(store.setEnabled(true).ok,false);
 store.save({enabled:true,apps:[{path:"D:\\Player.exe"},{path:"C:\\Windows\\explorer.exe"}]});
 assert.equal(store.read().apps.length,1);
 assert.equal(store.read().enabled,true);
 store.setEnabled(false);assert.equal(store.read().enabled,false);assert.equal(store.read().apps.length,1);
 store.remove("D:\\Player.exe");assert.equal(store.read().apps.length,0);
});
test("IPC requires freshly present key, uses native executable picker, and starts detached guard",()=>{
 const main=fs.readFileSync(path.join(__dirname,"../src/main.js"),"utf8");
 assert.match(main,/event\.sender!==mainWindow\.webContents/);
 assert.match(main,/accessKeyStore\.findMatchingDrive\(await listRemovableDrives\(\)\)/);
 assert.match(main,/dialog\.showOpenDialog\(mainWindow/);
 assert.match(main,/appGuardStore\?\.setEnabled\(false\)/);
 const helper=fs.readFileSync(path.join(__dirname,"../native/CrewDeckAppGuard.cs"),"utf8");
 assert.match(helper,/ShowWindowAsync\(h,0\)/);
 assert.match(helper,/SaveHeld\(\)/);
 assert.doesNotMatch(helper,/\.Kill\(|TerminateProcess|LockWorkStation|taskkill/);
});
