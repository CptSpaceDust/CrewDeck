import React,{useEffect,useState} from "react";
import {Package,Download,RefreshCw,Play,FolderOpen,ExternalLink,ShieldCheck} from "lucide-react";
import {supabase} from "../lib/supabase";
import catalog from "../../software-library-catalog.json";
import "./software-library.css";

const descriptions={"wristwatch-vr":"A SteamVR wrist stopwatch and private session journal.",spacescout:"Find large files, exact duplicates and recoverable storage."};
const downloads=id=>"https://cptspacedust.com/AppDownloads.html?app="+id;
const versionCompare=(a,b)=>{const x=a.split(".").map(Number),y=b.split(".").map(Number);for(let i=0;i<4;i++){const d=(x[i]||0)-(y[i]||0);if(d)return Math.sign(d);}return 0;};
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function token(){
 const {data,error}=await supabase.auth.getSession();
 if(error||!data?.session?.access_token)throw Error("Sign in again to verify your purchase.");
 return data.session.access_token;
}
async function webState(id,jwt){
 const r=await fetch(catalog.endpoint+"manifest",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({app:id}),redirect:"error",cache:"no-store"});
 if(!r.ok)return {owned:r.status===403?false:null,error:r.status===403?"No eligible purchase found.":r.status===401?"Sign in again.":r.status===404?"Verified release not available yet.":"Verification temporarily unavailable."};
 const m=await r.json();
 if(typeof m?.payload!=="string"||typeof m?.signature!=="string"||m.payload.length>8192||m.signature.length>1024)throw Error("Invalid release information.");
 const key=await crypto.subtle.importKey("jwk",catalog.keyJwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
 const payload=decode(m.payload);
 if(!await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,decode(m.signature),payload))throw Error("Invalid release signature.");
 const release=JSON.parse(new TextDecoder().decode(payload));
 if(release.kind!=="bootstrap"||release.app!==id||!/^\d{1,5}\.\d{1,5}\.\d{1,5}(\.\d{1,5})?$/.test(release.version)||!Number.isSafeInteger(release.bytes)||release.bytes<1||release.bytes>104857600||!/^[a-f0-9]{64}$/.test(release.sha256))throw Error("Invalid signed release.");
 return {owned:true,latest:release.version};
}
export default function SoftwareLibrary({user,web}){
 const desktop=!web&&window.desktop?.softwareLibrary;
 const [states,setStates]=useState({}),[busy,setBusy]=useState({}),[notices,setNotices]=useState({}),[revision,setRevision]=useState(0);
 useEffect(()=>{let live=true;setStates({});
 (async()=>{let jwt;try{jwt=await token();}catch{if(live)setStates(Object.fromEntries(Object.keys(catalog.apps).map(id=>[id,{owned:null,error:"Sign in again."}])));return;}
 await Promise.all(Object.keys(catalog.apps).map(async id=>{let state;try{state=desktop?await desktop.state(id,jwt):await webState(id,jwt);}catch{state={owned:null,error:"Unable to verify this release. Try again."};}if(live)setStates(old=>({...old,[id]:state}));}));})();
 return()=>{live=false;};
 },[user.id,revision,desktop]);
 const open=url=>desktop?window.desktop.openExternal(url):window.open(url,"_blank","noopener,noreferrer");
 async function action(id,kind){
 if(busy[id])return;
 if(kind==="install"&&states[id]?.kind==="external"&&!window.confirm("A separate copy already exists. Install a new CrewDeck-managed copy? Your original program and saved data will not be changed."))return;
 setBusy(old=>({...old,[id]:kind}));setNotices(old=>({...old,[id]:""}));
 try{const result=kind==="folder"?await desktop.folder(id):await desktop[kind](id,await token());if(!result?.ok)throw Error(result?.error||"Operation failed.");setNotices(old=>({...old,[id]:kind==="install"?"Verified installation ready.":kind==="run"?"App opened.":""}));}
 catch(e){setNotices(old=>({...old,[id]:e.message==="Sign in again to verify your purchase."?e.message:""+(typeof e.message==="string"&&e.message.length<180?e.message:"Operation failed.")}));}
 finally{setBusy(old=>({...old,[id]:null}));setRevision(n=>n+1);}
 }
 return <section className="software-library">
 <header className="software-heading"><div><h1><Package size={27}/> Software Library</h1><p>All your purchased CptSpaceDust desktop utilities, together.</p></div><button className="software-secondary" onClick={()=>setRevision(n=>n+1)}><RefreshCw size={16}/> Refresh</button></header>
 <div className="software-info"><ShieldCheck size={22}/><div><strong>Verified downloads only</strong><p>{desktop?"Installs go into a separate CrewDeck-managed location. Existing copies and personal files stay untouched.":"Use the verified starter download on Windows. Install and launch from CrewDeck desktop."} No additional purchase or download credit is required.</p></div></div>
 <div className="software-grid">{Object.entries(catalog.apps).map(([id,app])=>{const s=states[id], pending=busy[id], managed=s?.kind==="managed",external=s?.kind==="external",updatable=managed&&s?.owned&&s.version&&s.latest&&versionCompare(s.latest,s.version)>0;
 return <article key={id} className="software-card">
 <div className="software-card-top"><Package size={27}/><span className={"software-status "+(s?.owned===true?"owned":"")}>{!s?"Checking…":s.owned===true?"Owned":s.owned===false?"Not owned":"Verification unavailable"}</span></div>
 <h2>{app.name}</h2><p>{descriptions[id]}</p>
 <dl><div><dt>Latest signed starter</dt><dd>{s?.latest||"—"}</dd></div>{desktop&&<div><dt>Installation</dt><dd>{managed?"CrewDeck managed"+(s.version?" · "+s.version:""):external?"Existing separate copy"+(s.version?" · "+s.version:""):"Not installed"}</dd></div>}</dl>
 {external&&<p className="software-note">Your existing copy can keep using its own updater. CrewDeck will not replace it.</p>}
 {s?.error&&<p className="software-note">{s.error}</p>}
 {notices[id]&&<p role="status" className="software-note">{notices[id]}</p>}
 <div className="software-actions">
 {desktop&&s?.owned===true&&(!managed||updatable)&&<button className="software-primary" disabled={Boolean(pending)} onClick={()=>action(id,"install")}><Download size={16}/>{pending==="install"?"Verifying / installing…":updatable?"Update":external?"Install separate copy":"Install"}</button>}
 {desktop&&(managed||external)&&s?.owned===true&&<button className="software-primary" disabled={Boolean(pending)} onClick={()=>action(id,"run")}><Play size={16}/> {external?"Launch existing":"Launch"}</button>}
 {desktop&&(managed||external)&&<button className="software-secondary" disabled={Boolean(pending)} onClick={()=>action(id,"folder")}><FolderOpen size={16}/> Open folder</button>}
 <button className="software-secondary" disabled={Boolean(pending)} onClick={()=>open(downloads(id))}><ExternalLink size={16}/>{s?.owned===true?(desktop?"Download / recovery":"Download for Windows"):"Purchase / claim receipt"}</button>
 </div></article>})}</div>
 <p className="software-foot">Purchased as a guest? Open the app’s download page to claim your receipt. Need help? <button onClick={()=>open("https://cptspacedust.com/Store.html")}>Visit the store</button>.</p>
 </section>;
}
