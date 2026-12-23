import {fetchSales,summarizeSales,money,ranges} from "./sales-analytics.mjs";
const el=(tag,cls,text)=>{const n=document.createElement(tag); if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const append=(parent,...nodes)=>{parent.append(...nodes);return parent;};
const note=(text)=>el("p","cs-sales-note",text);
const metric=(label,value,desc)=>append(el("article","cs-sales-metric"),el("span","cs-sales-label",label),el("strong","",String(value)),note(desc));
export function mountSales(container,db) {
  let current=null, generation=0, disposed=false;
  const root=el("section","cs-sales");
  const heading=append(el("div"),el("span","cs-sales-kicker","STORE ANALYTICS · CAPTAIN ONLY"),el("h2","","Sales overview"),note("Recorded payments, order activity and digital delivery credits. Both physical and digital products."));
  const range=el("select"); range.setAttribute("aria-label","Sales time range");
  for(const [value,label] of ranges){const o=el("option","",label);o.value=value;range.append(o);}range.value="30";
  const refresh=el("button","cs-sales-button","Refresh");
  refresh.type="button";
  const actions=append(el("div","cs-sales-actions"),range,refresh);
  const status=el("p","cs-sales-status","");status.setAttribute("role","status");
  const body=el("div","cs-sales-body");
  append(root,append(el("header","cs-sales-header"),heading,actions),status,body);container.replaceChildren(root);
  function render(){
    if(!current)return;
    const s=summarizeSales(current,range.value);body.replaceChildren();
    body.append(append(el("div","cs-sales-grid"),metric("Paid orders",s.paid,"Not marked refunded, disputed or canceled"),metric("Items sold",s.units,"Units from those paid orders"),metric("Refund-flagged orders",s.flagged,"Not a refund transaction count"),metric("Download credits claimed",s.claims??"Unavailable","All time • not completed file transfers")));
    const finance=append(el("section","cs-sales-card"),el("h3","","Payment breakdown"),note("By order payment date; includes shipping and taxes. Currencies are never combined."));
    if(!s.totals.length)finance.append(note("No recorded payments in this range."));
    for(const t of s.totals)finance.append(append(el("div","cs-sales-currency"),el("h4","",t.currency),append(el("div","cs-sales-grid"),metric("Gross recorded payments",money(t.gross,t.currency),"Includes subsequently flagged orders"),metric("Unflagged paid order value",money(t.unflagged,t.currency),"Not net income or profit"),metric("Refund-flagged order value",money(t.refundValue,t.currency),"Original order total, not amount refunded"),metric("Other flagged order value",money(t.otherValue,t.currency),"Disputed, canceled or unknown status"))));
    finance.append(note("Refund amounts, Stripe fees and actual net revenue are unavailable in the current store records. Some refunds may be partial."));
    const product=append(el("section","cs-sales-card"),el("h3","","Popular products"),note("Ranked by units from unflagged paid orders; archived orders are included."));
    if(!s.products.length)product.append(note("No paid product sales in this range."));
    else {const max=s.products[0].qty;for(const p of s.products.slice(0,10)){const track=el("div","cs-sales-track");const bar=el("div","cs-sales-bar");bar.style.width=(100*p.qty/max)+"%";track.append(bar);
      product.append(append(el("div","cs-sales-product"),append(el("div","cs-sales-product-label"),el("strong","",p.name),el("span","",p.qty+" unit"+(p.qty===1?"":"s"))),track,note([p.kind==="digital"?"Digital":"Physical",...Object.entries(p.amounts).map(([c,n])=>money(n,c)+" line value")].join(" · "))));}}
    const activity=append(el("section","cs-sales-card"),el("h3","","Recent paid activity"),note("Payment dates (UTC), latest 14 active days."));
    if(!s.timeline.length)activity.append(note("No paid activity in this range."));
    else for(const [day,count] of s.timeline.slice(-14).reverse())activity.append(append(el("div","cs-sales-day"),el("span","",day),el("strong","",count+" order"+(count===1?"":"s"))));
    body.append(finance,append(el("div","cs-sales-split"),product,activity),note("Download credit claims are lifetime totals on retained entitlement records. They exclude free starter downloads, private app updates and removed records; the store does not record completed file transfers or dated claims."));
  }
  async function load(){
    const run=++generation; current=null;body.replaceChildren();refresh.disabled=true;range.disabled=true;status.textContent="Loading private store totals…";
    try{const result=await fetchSales(db);if(disposed||run!==generation)return;current=result;render();status.textContent="Updated "+new Date().toLocaleTimeString();}
    catch{if(disposed||run!==generation)return;status.textContent="Sales data could not be loaded. Check Captain access or refresh to retry.";}
    finally{if(!disposed&&run===generation){refresh.disabled=false;range.disabled=false;}}
  }
  refresh.onclick=load;range.onchange=render;load();
  const auth=db.auth.onAuthStateChange?.((event,session)=>{if(event==="SIGNED_OUT"||(current?.actorId && session?.user?.id && current.actorId!==session.user.id)){generation++;current=null;body.replaceChildren();status.textContent="Sign in as Captain to view sales.";refresh.disabled=false;range.disabled=false;}});
  return ()=>{disposed=true;generation++;auth?.data?.subscription?.unsubscribe();container.replaceChildren();};
}
