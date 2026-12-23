// One canonical browser route for the shared CrewDeck renderer.
// Transient call-start/join actions never survive reload or back/forward.
const PAGES = new Set(["overview","software-library","introductions","messages","calls","friends","communities","guidelines","birthdays","help-requests","meetups","my-meetups","community-calendar","support-requests","support","control-center","notifications","profile","settings","captain"]);
const VALID_ID=/^[a-zA-Z0-9_-]{1,100}$/;
export function parseWorkspaceHash(hash){
  const raw=String(hash||"").replace(/^#/,"");
  const [name,query=""]=raw.split("?",2);
  const current=({people:"friends",community:"communities",account:"profile",crew:"friends"})[name]||name;
  const page=PAGES.has(current)?current:"overview";
  const params=new URLSearchParams(query);
  const read=key=>VALID_ID.test(params.get(key)||"")?params.get(key):null;
  return {page,conversation:page==="messages"?read("conversation")||read("id"):null,group:page==="messages"?read("group"):null,message:page==="messages"?read("message"):null,view:page==="messages"&&["dm","group","archived"].includes(params.get("view"))?params.get("view"):null,call:null,startCall:false};
}
export function workspaceHash(page,route={}){
  const canonical=page==="crew"?"friends":page;
  const key=PAGES.has(canonical)?canonical:"overview";
  const p=new URLSearchParams();
  if(key==="messages"){
    for(const name of ["conversation","group","message"])if(VALID_ID.test(route?.[name]||""))p.set(name,route[name]);
    if(["dm","group","archived"].includes(route?.view))p.set("view",route.view);
  }
  return "#"+key+(p.size?"?"+p.toString():"");
}
export function isWebWorkspace(doc=typeof document==="undefined"?null:document){
  return doc?.documentElement?.dataset?.crewdeckSurface==="web";
}
