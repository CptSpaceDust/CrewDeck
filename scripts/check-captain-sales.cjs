// Synthetic UI only; no production account or network.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const parent=path.resolve(__dirname,"..");
async function main(){
 if(!process.versions.electron){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"captain-sales-"));
 const src=path.join(parent,"src/renderer/lib/sales-view.mjs");
 const mock=`import {mountSales} from ${JSON.stringify(src)};
 const date=new Date(Date.now()-86400000).toISOString();
 const mock={store_orders:[{id:"o1",status:"paid",amount_total:499,currency:"usd",paid_at:date},{id:"o2",status:"paid",amount_total:299,currency:"usd",paid_at:date},{id:"o3",status:"refunded",amount_total:499,currency:"usd",paid_at:date}],store_order_items:[{order_id:"o1",product_id:"p1",product_name:"WristWatch VR",product_kind:"digital",quantity:1,amount_total:499,currency:"usd"},{order_id:"o2",product_id:"p2",product_name:"SpaceScout",product_kind:"digital",quantity:1,amount_total:299,currency:"usd"}],store_digital_entitlements:[{download_count:2}]};
 const db={auth:{getUser:async()=>({data:{user:{id:"demo"}}})},from(table){return {select(){return this},eq(){return this},not(){return this},order(){return this},single:async()=>({data:{rank:"Captain"}}),range:async(start)=>({data:start?[]:mock[table]||[]})}}};
 mountSales(document.getElementById("root"),db);`;
 await require("esbuild").build({stdin:{contents:mock,resolveDir:parent},bundle:true,outfile:path.join(dir,"ui.js")});
 fs.copyFileSync(path.join(parent,"src/renderer/components/CaptainSalesDashboard.css"),path.join(dir,"ui.css"));
 fs.writeFileSync(path.join(dir,"index.html"),'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="ui.css"></head><body style="margin:0;padding:24px;background:#0b1424;font-family:Segoe UI,sans-serif"><p style="font-size:12px;color:#9bb4cf">SYNTHETIC QA DATA — NOT ACTUAL SALES</p><div id="root"></div><script src="ui.js"></script></body></html>');
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
 const child=require("node:child_process").spawn(require("electron"),[__filename,dir],{env,stdio:"inherit"});child.on("exit",(code)=>process.exitCode=code||0);return;
 }
 const {app,BrowserWindow,session}=require("electron");const dir=process.argv[2];app.setPath("userData",path.join(dir,"profile"));await app.whenReady();
 session.defaultSession.webRequest.onBeforeRequest({urls:["http://*/*","https://*/*"]},(_,cb)=>cb({cancel:true}));
 const win=new BrowserWindow({show:false,width:1280,height:980,webPreferences:{contextIsolation:true,nodeIntegration:false}});
 try{
 await win.loadFile(path.join(dir,"index.html"));let ready=false;for(let i=0;i<40;i++){ready=await win.webContents.executeJavaScript('document.body.innerText.includes("Popular products")');if(ready)break;await new Promise(r=>setTimeout(r,50));}if(!ready)throw Error("Sales fixture failed");
 const run=e=>win.webContents.executeJavaScript(e);
 if(!await run('document.body.innerText.includes("WristWatch VR") && document.body.innerText.includes("Refund-flagged order value")'))throw Error("Missing fixture data");
 const folder=path.join(parent,"..","audit-evidence","captain-sales");fs.mkdirSync(folder,{recursive:true});
 for(const [width,height,name] of [[1280,980,"desktop"],[390,1370,"mobile"]]){
 win.setSize(width,height);await new Promise(r=>setTimeout(r,180));
 const overflow=await run('document.documentElement.scrollWidth>document.documentElement.clientWidth+1');
 if(overflow)throw Error("Horizontal overflow at "+width);
 fs.writeFileSync(path.join(folder,name+".png"),(await win.webContents.capturePage()).toPNG());
 }
 await run('document.querySelector("select").value="all";document.querySelector("select").dispatchEvent(new Event("change"));document.querySelector(".cs-sales-button").click()');
 console.log("PASS Synthetic fixture desktop/mobile, private sales cards, range and refresh; screenshots:",folder);
 } finally{win.destroy();app.quit();}
}
main().catch(err=>{console.error(err);process.exit(1)});
