// One canonical browser route for the shared CrewDeck renderer.
// Transient call-start/join actions never survive reload or back/forward.
const PAGES = new Set(["overview","software-library","introductions","messages","calls","friends","communities","guidelines","birthdays","help-requests","meetups","my-meetups","community-calendar","support-requests","support","control-center","notifications","profile","settings","captain","crew-profile","ideas","collabs"]);
const VALID_ID=/^[a-zA-Z0-9_-]{1,100}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMMUNITY_SECTIONS=new Set(["channels","events","forums","members"]);
export function parseWorkspaceHash(hash){
  const raw=String(hash||"").replace(/^#/,"");
  const [name,query=""]=raw.split("?",2);
  const current=({people:"friends",community:"communities",account:"profile",crew:"friends"})[name]||name;
  const page=PAGES.has(current)?current:"overview";
  const params=new URLSearchParams(query);
  const read=key=>params.getAll(key).length===1&&VALID_ID.test(params.get(key)||"")?params.get(key):null;
  const selectedView=read("view");
  const view=selectedView==="groups"?"group":selectedView==="dms"?"dm":selectedView;
  const result={page,conversation:page==="messages"?read("conversation")||read("id"):null,group:page==="messages"?read("group"):null,message:page==="messages"?read("message"):null,view:page==="messages"&&["dm","group","archived"].includes(view)?view:null,call:null,startCall:false};
  if(page==="communities"){
    result.section=COMMUNITY_SECTIONS.has(read("section"))?read("section"):null;
    if(UUID.test(read("community")||""))result.community=read("community");
  }
  if(page==="crew-profile"){
    if(UUID.test(read("person")||""))result.person=read("person");
    else result.page="friends";
  }
  if(page==="ideas"||page==="collabs")result.post=UUID.test(read("post")||"")?read("post"):null;
  return result;
}
export function workspaceHash(page,route={}){
  const canonical=page==="crew"?"friends":page;
  const key=canonical==="crew-profile"&&!UUID.test(route?.person||"")?"friends":PAGES.has(canonical)?canonical:"overview";
  const p=new URLSearchParams();
  if(key==="messages"){
    for(const name of ["conversation","group","message"])if(VALID_ID.test(route?.[name]||""))p.set(name,route[name]);
    const view=route?.view==="groups"?"group":route?.view==="dms"?"dm":route?.view;
    if(["dm","group","archived"].includes(view))p.set("view",view);
  }
  if(key==="communities"){
    if(COMMUNITY_SECTIONS.has(route?.section))p.set("section",route.section);
    if(UUID.test(route?.community||""))p.set("community",route.community);
  }
  if(key==="crew-profile"&&UUID.test(route?.person||""))p.set("person",route.person);
  if((key==="ideas"||key==="collabs")&&UUID.test(route?.post||""))p.set("post",route.post);
  return "#"+key+(p.size?"?"+p.toString():"");
}
export function isWebWorkspace(doc=typeof document==="undefined"?null:document){
  return doc?.documentElement?.dataset?.crewdeckSurface==="web";
}
