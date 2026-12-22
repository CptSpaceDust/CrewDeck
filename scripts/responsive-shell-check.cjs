// Isolated renderer check: synthetic accounts only; no production session or network.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const root = 'D:/General Projects/Sites/Sites/CptSpaceDust-Info-Website/app'; const req = require('node:module').createRequire(path.join(root,'package.json'));
async function main() {
  if (!process.versions.electron) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cpd-interactions-'));
    const dataSource = fs.readFileSync(path.join(root, 'src/renderer/lib/data.js'), 'utf8');
    const names = [...dataSource.matchAll(/export async function (\w+)/g)].map(match => match[1]);
    const mocks = `
      const me={id:'me',username:'Test Captain',rank:'Captain',badges:['Trusted Person']};
      const other={id:'other',username:'Test Member',rank:'Member',badges:'legacy badge',bio:'Profile opened successfully'};
      const values={ensureProfile:async()=>me,getProfile:async id=>id==='me'?me:other,getProfiles:async()=>[other],getConversations:async()=>[{id:'conversation',person:other}],getMessages:async()=>[{id:'message',sender_id:'me',content:'Hi',created_at:new Date().toISOString()}],getMessageRequests:async()=>[],getActiveRestrictions:async()=>[],getIntroductions:async()=>[],editMessage:async(id,user,content)=>{if(content==='fail')throw Error('Test save failure');window.savedMessage=content;return true;}};
      ${names.map(name => `export const ${name}=values.${name}|| (async()=>[]);`).join('\n')}`;
    const supabaseMock = `const query=new Proxy({}, {get:(_,name)=>name==='then'?resolve=>Promise.resolve(resolve({data:[],count:0})):()=>query});const completedOnboarding=new Proxy({}, {get:(_,name)=>name==='then'?resolve=>Promise.resolve(resolve({data:{completed_at:'2026-01-01T00:00:00.000Z'},error:null})):()=>completedOnboarding});const devices=[{device_id:'device-right-ankle',device_name:'Right Ankle',provider_name:'Right Ankle',provider:'openshock',is_paused:false,safety:{max_intensity:100,max_duration:30,high_intensity_threshold:40,cooldown_seconds:3,hold_milliseconds:800,require_hold_to_shock:true}},{device_id:'device-left-thigh-long-name',device_name:'Left Thigh · Long Device Name',provider_name:'Left Thigh',provider:'pishock',is_paused:false,safety:{max_intensity:72,max_duration:18,high_intensity_threshold:35,cooldown_seconds:4,hold_milliseconds:900,require_hold_to_shock:true}}];const invoke=async(name,{body}={})=>{if(name!=='control-provider')return{data:{success:true},error:null};if(body?.action==='status')return{data:{success:true,paired:{user_id:'me',provider:'mixed'},connections:[{id:'connection-a',provider:'openshock',connection_label:'Primary devices',status:'active'},{id:'connection-b',provider:'pishock',connection_label:'Travel devices',status:'active'}],owners:[],trusted_people:[],crew_options:[]},error:null};if(body?.action==='devices')return{data:{success:true,devices},error:null};if(body?.action==='shares')return{data:{success:true,links:[]},error:null};return{data:{success:true},error:null};};const channel={on(){return channel},subscribe(){return channel}};const rpc=async(name)=>name==='request_current_device_approval'?{data:{approved:true,required:false},error:null}:{data:{},error:null};export const supabase={from:(table)=>table==='member_onboarding_preferences'?completedOnboarding:query,rpc,functions:{invoke},channel:()=>channel,removeChannel:async()=>{},realtime:{setAuth:async()=>{}},auth:{getSession:async()=>({data:{session:{user:{id:'me'}}}}),getUser:async()=>({data:{user:{id:'me'}},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal1',nextLevel:'aal1'}})}}};export const HCAPTCHA_HOST='localhost';export const HCAPTCHA_SITE_KEY='test';`;
    await req('esbuild').build({entryPoints:[path.join(root,'src/renderer/main.jsx')],bundle:true,outfile:path.join(dir,'app.js'),jsx:'automatic',assetNames:'assets/[name]-[hash]',loader:{'.css':'css','.png':'file','.mp3':'file','.wav':'file'},plugins:[{name:'fixtures',setup(build){build.onLoad({filter:/lib[\\/]data\.js$/},()=>({contents:mocks,loader:'js'}));build.onLoad({filter:/lib[\\/]supabase\.js$/},()=>({contents:supabaseMock,loader:'js'}));}}]});
    fs.writeFileSync(path.join(dir,'index.html'),'<html><head><link rel="stylesheet" href="app.css"></head><body><div id="root"></div><script>window.desktop={notify:()=>{},onNavigate:()=>()=>{},onDeepLink:()=>()=>{},onTrayPresence:()=>()=>{},badges:{setUnread:()=>{}},appLock:{getState:async()=>({loading:false,locked:false,enabled:false,timeoutMinutes:15}),setPin:async()=>({ok:true}),disable:async()=>({ok:true}),setTimeout:async()=>({ok:true}),lockNow:()=>{},onState:()=>()=>{}},notifications:{getStatus:async()=>({supported:true,permission:"granted"}),test:async()=>({ok:true})},system:{getStartup:async()=>({enabled:false}),getInstallInfo:async()=>null,setStartup:async()=>({ok:true}),getPowerState:async()=>({onBattery:false}),onPowerState:()=>()=>{}},updater:{getState:async()=>({status:"idle",currentVersion:"3.0.0",message:""}),onState:()=>()=>{},check:()=>{},install:()=>{}},openExternal:()=>{},repair:async()=>({ok:true}),globalPtt:{enable:async()=>({ok:true}),onToggle:()=>()=>{}}};</script><script src="app.js"></script></body></html>');
    const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
    const child=require('node:child_process').spawn(req('electron'),[__filename,dir],{stdio:'inherit',env});
    child.on('exit',code=>{process.exitCode=code||0;});return;
  }
  const {app,BrowserWindow,session}=require('electron');
  app.setPath('userData',path.join(process.argv[2],'user-data'));
  await app.whenReady();
  session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,callback)=>callback({cancel:true}));
  const win=new BrowserWindow({show:false,width:1480,height:940,webPreferences:{contextIsolation:true,nodeIntegration:false}});
  const errors=[];win.webContents.on('console-message',(_event,level,message)=>{if(level===3&&!message.includes('ERR_BLOCKED'))errors.push(message);});
  await win.loadFile(path.join(process.argv[2],'index.html'));
  const run=expression=>win.webContents.executeJavaScript(expression,true);
  const wait=async expression=>{for(let i=0;i<100;i++){if(await run(expression))return;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('Timed out: '+expression+'\nVisible text: '+await run("document.body.innerText.slice(0,1800)"));};
  const click=label=>run(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)} || b.getAttribute('aria-label')===${JSON.stringify(label)})?.click()`);
  try {
    const progress=(step)=>console.log(`[visual-check] ${step}`);
    const evidenceDir=path.join(root,'..','audit-evidence','dec22-responsive');fs.mkdirSync(evidenceDir,{recursive:true});async function capture(name){win.showInactive();await new Promise(resolve=>setTimeout(resolve,250));await win.webContents.capturePage();await new Promise(resolve=>setTimeout(resolve,150));fs.writeFileSync(path.join(evidenceDir,name),(await win.webContents.capturePage()).toPNG());win.hide()}

    const assert=require('node:assert/strict');
    await wait("!!document.querySelector('.app-shell .primary-navigation-drawer')");
    await click('Start exploring');
    for(const target of [1440,760,390]){
      win.setContentSize(target,820);
      await new Promise(r=>setTimeout(r,350));
      const check=await run("(()=>({width:innerWidth,drawer:getComputedStyle(document.querySelector('.primary-navigation-drawer')).display,toggle:getComputedStyle(document.querySelector('.mobile-nav-toggle')).display,topbar:document.querySelector('.topbar').getBoundingClientRect().top,title:parseFloat(getComputedStyle(document.querySelector('.app-shell')).getPropertyValue('--crewdeck-titlebar-height'))||42,scroll:document.documentElement.scrollWidth}))()");
      assert.equal(check.width,target);
      assert.equal(check.drawer==='none',target<=900);
      assert.equal(check.toggle==='none',target>900);
      assert(check.topbar>=check.title-1,JSON.stringify(check));
      if(target<=900){
        await click('Open navigation');await wait("document.querySelector('.primary-navigation-drawer').dataset.open==='true'");
        assert.equal(await run("document.activeElement.getAttribute('aria-label')"),'Close navigation');
        assert.equal(await run("document.querySelector('.main-shell').inert"),true);
        assert.equal(await run("getComputedStyle(document.querySelector('.nav-item span')).display"),'block');
        assert.equal(await run("Array.from(document.querySelectorAll('.nav-item')).every(b=>b.title&&b.getAttribute('aria-label'))"),true);
        await run("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
        await wait("document.querySelector('.primary-navigation-drawer').dataset.open==='false'");
        assert.equal(await run("document.activeElement.id"),'mobile-nav-toggle');
        assert.equal(await run("document.querySelector('.main-shell').inert"),false);
        await click('Open navigation');await click('Meetup Calendar');await wait("document.querySelector('.primary-navigation-drawer').dataset.open==='false'");
        await new Promise(r=>setTimeout(r,300));
        await capture('responsive-meetup-'+target+'.png');
        assert.equal(await run("document.documentElement.scrollWidth<=innerWidth+1"),true);
        await click('Open navigation');await capture('responsive-drawer-'+target+'.png');
        await click('Communities');await wait("document.querySelector('.primary-navigation-drawer').dataset.open==='false'");
        await new Promise(r=>setTimeout(r,300));
        assert.equal(await run("document.documentElement.scrollWidth<=innerWidth+1"),true);
      }
      console.log(JSON.stringify(check));
    }
    console.log(JSON.stringify({rendererErrors:errors}));win.destroy();app.exit(0);

  }catch(error){if(errors.length)console.error('Renderer errors:\n'+errors.join('\n'));console.error(error);win.destroy();app.exit(1);}
}
main().catch(error=>{console.error(error);process.exit(1)});
