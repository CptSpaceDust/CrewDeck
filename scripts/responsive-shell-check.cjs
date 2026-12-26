// Run with node scripts/responsive-shell-check.cjs [--web] [--capture].
// Synthetic accounts only. No production session or network.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const root = path.resolve(__dirname, "..");
const req = require("node:module").createRequire(path.join(root, "package.json"));
const web = process.argv.includes("--web");
const captureScreens = process.argv.includes("--capture");
const surface = web ? "web" : "desktop";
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
    const supabaseMock = `const query=new Proxy({}, {get:(_,name)=>name==='maybeSingle'||name==='single'?async()=>({data:null,error:null}):name==='then'?resolve=>Promise.resolve(resolve({data:[],count:0})):()=>query});const completedOnboarding=new Proxy({}, {get:(_,name)=>name==='then'?resolve=>Promise.resolve(resolve({data:{completed_at:'2026-01-01T00:00:00.000Z'},error:null})):()=>completedOnboarding});const devices=[{device_id:'device-right-ankle',device_name:'Right Ankle',provider_name:'Right Ankle',provider:'openshock',is_paused:false,safety:{max_intensity:100,max_duration:30,high_intensity_threshold:40,cooldown_seconds:3,hold_milliseconds:800,require_hold_to_shock:true}},{device_id:'device-left-thigh-long-name',device_name:'Left Thigh · Long Device Name',provider_name:'Left Thigh',provider:'pishock',is_paused:false,safety:{max_intensity:72,max_duration:18,high_intensity_threshold:35,cooldown_seconds:4,hold_milliseconds:900,require_hold_to_shock:true}}];const invoke=async(name,{body}={})=>{if(name!=='control-provider')return{data:{success:true},error:null};if(body?.action==='status')return{data:{success:true,paired:{user_id:'me',provider:'mixed'},connections:[{id:'connection-a',provider:'openshock',connection_label:'Primary devices',status:'active'},{id:'connection-b',provider:'pishock',connection_label:'Travel devices',status:'active'}],owners:[],trusted_people:[],crew_options:[]},error:null};if(body?.action==='devices')return{data:{success:true,devices},error:null};if(body?.action==='shares')return{data:{success:true,links:[]},error:null};return{data:{success:true},error:null};};const channel={on(){return channel},subscribe(){return channel}};const rpc=async(name)=>name==='request_current_device_approval'?{data:{approved:true,required:false},error:null}:{data:{},error:null};export const supabase={from:(table)=>table==='member_onboarding_preferences'?completedOnboarding:query,rpc,functions:{invoke},channel:()=>channel,removeChannel:async()=>{},realtime:{setAuth:async()=>{}},auth:{getSession:async()=>({data:{session:{user:{id:'me'}}}}),getUser:async()=>({data:{user:{id:'me'}},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal1',nextLevel:'aal1'}})}}};export const HCAPTCHA_HOST='localhost';export const HCAPTCHA_SITE_KEY='test';`;
    await req('esbuild').build({entryPoints:[path.join(root,'src/renderer/main.jsx')],bundle:true,format:"esm",outfile:path.join(dir,'app.js'),jsx:'automatic',assetNames:'assets/[name]-[hash]',loader:{'.css':'css','.png':'file','.mp3':'file','.wav':'file'},plugins:[{name:'fixtures',setup(build){build.onLoad({filter:/lib[\\/]data\.js$/},()=>({contents:mocks,loader:'js'}));build.onLoad({filter:/lib[\\/]supabase\.js$/},()=>({contents:supabaseMock,loader:'js'}));}}]});
    const html = web ? '<!doctype html><html data-crewdeck-surface="web">' : '<!doctype html><html>';
    fs.writeFileSync(path.join(dir,'index.html'),html + '<head><link rel="stylesheet" href="app.css"></head><body><div id="root"></div><script>window.desktop={notify:()=>{},onNavigate:()=>()=>{},onDeepLink:()=>()=>{},onTrayPresence:()=>()=>{},badges:{setUnread:()=>{}},appLock:{getState:async()=>({loading:false,locked:false,enabled:false,timeoutMinutes:15}),setPin:async()=>({ok:true}),disable:async()=>({ok:true}),setTimeout:async()=>({ok:true}),lockNow:()=>{},onState:()=>()=>{}},notifications:{getStatus:async()=>({supported:true,permission:"granted"}),test:async()=>({ok:true})},system:{getStartup:async()=>({enabled:false}),getInstallInfo:async()=>null,setStartup:async()=>({ok:true}),getPowerState:async()=>({onBattery:false}),onPowerState:()=>()=>{}},updater:{getState:async()=>({status:"idle",currentVersion:"3.0.0",message:""}),onState:()=>()=>{},check:()=>{},install:()=>{}},openExternal:()=>{},repair:async()=>({ok:true}),globalPtt:{enable:async()=>({ok:true}),onToggle:()=>()=>{}}};</script><script type="module" src="app.js"></script></body></html>');
    const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
    const child=require('node:child_process').spawn(req('electron'),[__filename,dir,...process.argv.slice(2)],{stdio:'inherit',env,windowsHide:true});
    child.on('exit',code=>{process.exitCode=code??1;});return;
  }
  const {app,BrowserWindow,session}=require('electron');
  app.setPath('userData',path.join(process.argv[2],'user-data'));
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch("force-device-scale-factor", "1");
  await app.whenReady();
  session.defaultSession.webRequest.onBeforeRequest(
    {urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"]},
    (_, callback) => callback({ cancel: true })
  );
  const win = new BrowserWindow({
    show: false, frame: false, width: 1440, height: 900,
    webPreferences: { offscreen: true, sandbox: true, backgroundThrottling: false, contextIsolation: true, nodeIntegration: false },
  });
  const errors = [];
  win.webContents.setAudioMuted(true);
  win.webContents.on("console-message", event => {
    if (event.level === "error" && !event.message.includes("ERR_BLOCKED")) errors.push(event.message);
  });
  const assert = require("node:assert/strict");
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const run = expression => win.webContents.executeJavaScript(expression, true);
  async function wait(condition) {
    for (let i = 0; i < 120; i++) {
      if (await run(condition)) return;
      await pause(50);
    }
    throw Error(surface + " timed out waiting for " + condition);
  }
  const click = label => run("[...document.querySelectorAll('button')].find(b => " +
    "b.textContent.trim()===" + JSON.stringify(label) + " || b.getAttribute('aria-label')===" + JSON.stringify(label) + ")?.click()");
  async function capture(name) {
    if (!captureScreens) return;
    const dir = path.join(root, "..", "audit-evidence", "chrome-check", "signed-" + surface);
    fs.mkdirSync(dir, {recursive: true});
    await pause(200);
    fs.writeFileSync(path.join(dir, name + ".png"), (await win.webContents.capturePage()).toPNG());
  }
  async function openDrawer() {
    await click("Open navigation");
    await wait("document.querySelector('.primary-navigation-drawer').dataset.open==='true' && document.querySelector('.main-shell').inert");
  }
  async function select(label) {
    if (await run("matchMedia('(max-width:900px)').matches")) await openDrawer();
    await click(label);
    await wait("document.querySelector('.primary-navigation-drawer').dataset.open==='false' && !document.querySelector('.main-shell').inert");
    await wait("document.querySelector('.primary-navigation-drawer [aria-current=page]')?.getAttribute('aria-label')===" + JSON.stringify(label));
  }
  async function checkPanels(selector) {
    await wait("!!document.querySelector(" + JSON.stringify(selector) + ")");
    const clipped = await run("Array.from(document.querySelectorAll(" + JSON.stringify(selector) +
      ")).filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className || e.tagName)");
    assert.deepEqual(clipped, [], "Content wider than its panel on " + surface + " at " + await run("innerWidth"));
  }
  const fits = async name => {
    assert.ok(await run("document.documentElement.scrollWidth<=innerWidth+1"), surface + " overflow on " + name);
  };
  try {
    await win.loadFile(path.join(process.argv[2], "index.html"));
    await wait("!!document.querySelector('.app-shell .primary-navigation-drawer')");
    await click("Start exploring");
    assert.equal(await run("document.querySelector('.sidebar-website-link')?.getAttribute('href') || null"), web ? "/Home.html" : null);
    for (const [width, height] of [[1440,900],[960,760],[901,800],[900,720],[760,820],[390,844],[320,568],[568,320]]) {
      win.setContentSize(width, height);
      await wait("innerWidth===" + width + " && innerHeight===" + height);
      await pause(150);
      const narrow = width <= 900;
      assert.equal(await run("getComputedStyle(document.querySelector('.primary-navigation-drawer')).display==='none'"), narrow);
      assert.equal(await run("getComputedStyle(document.querySelector('.mobile-nav-toggle')).display!=='none'"), narrow);
      assert.ok(await run("document.querySelector('.topbar').getBoundingClientRect().top+1 >= (parseFloat(getComputedStyle(document.querySelector('.app-shell')).getPropertyValue('--crewdeck-titlebar-height'))||0)"));
      await fits("workspace");
      if (narrow) {
        await openDrawer();
        assert.equal(await run("document.activeElement.getAttribute('aria-label')"), "Close navigation");
        assert.equal(await run("getComputedStyle(document.querySelector('.nav-item span')).display"), "block");
        assert.ok(await run("Array.from(document.querySelectorAll('.nav-item')).every(b=>b.title && b.getAttribute('aria-label'))"));
        assert.ok(await run("Array.from(document.querySelectorAll('.sidebar-footer :is(a,button)')).every(b=>{const r=b.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth&&r.height>=44})"));
        await run("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
        await wait("document.activeElement.id==='mobile-nav-toggle' && !document.querySelector('.main-shell').inert");
        await select("Messages");
        await wait("!!document.querySelector('.message-mode-tabs')");
        await fits("messages");
        await click("Archived");
        await wait("document.querySelector('.message-mode-tabs').innerText.includes('Back to active')");
        await fits("archived messages");
        await click("Group Messages");
        await wait("document.querySelector('.message-mode-tabs .active').innerText.includes('Group')");
        await fits("group messages");
        await run("window.scrollTo(0,450)");
      }
      await select("Meetup Calendar");
      await wait("!!document.querySelector('.meetup-segmented-control')");
      assert.equal(await run("scrollY"), 0, "A new page must start at the top");
      await fits("meetup calendar");
      await checkPanels(".calendar-card, .calendar-weekdays, .calendar-grid");
      await capture("meetup-" + width);
      if (narrow) {
        await openDrawer();
        assert.ok(await run("(()=>{const nav=document.querySelector('.sidebar nav').getBoundingClientRect(),item=document.querySelector('.sidebar nav [aria-current]').getBoundingClientRect();return item.top>=nav.top-1&&item.bottom<=nav.bottom+1})()"));
        await capture("drawer-" + width);
        await click("Communities");
        await wait("!!document.querySelector('.communities-workspace') && !document.querySelector('.main-shell').inert");
        await fits("communities");
        await select("App settings");
        await fits("settings");
      }
      await select("My profile");
      await wait("!!document.querySelector('.profile-privacy-preview')");
      await fits("profile");
      await checkPanels(".profile-page-stack, .profile-privacy-preview label, .profile-form .form-grid");
      await select("Overview");
      await capture("workspace-" + width);
      console.log(surface, width + "x" + height, "passed");
    }
    assert.deepEqual(errors, []);
    win.destroy();
    app.exit(0);
  } catch (error) {
    console.error(error, errors);
    win.destroy();
    app.exit(1);
  }
}
main().catch(error => { console.error(error); process.exit(1); });
