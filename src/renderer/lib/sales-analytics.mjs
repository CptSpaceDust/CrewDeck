// Captain-only read model: no customer details are selected.
const PAID = new Set(["paid","processing","preparing","partially_shipped","shipped","delivered"]);
export const ranges = [["7","Last 7 days"],["30","Last 30 days"],["90","Last 90 days"],["all","All time"]];
const amount = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
export const money = (minor, currency) => {
  const c = String(currency || "").toUpperCase();
  if (!/^[A-Z]{3}$/.test(c)) return minor + " minor units (unknown currency)";
  // Stripe charges use zero-decimal JPY/KRW etc.; ISK/UGX use two API decimals.
  const zero = new Set(["BIF","CLP","DJF","GNF","JPY","KMF","KRW","MGA","PYG","RWF","VND","VUV","XAF","XOF","XPF"]);
  const divisor = zero.has(c) ? 1 : 100;
  try { return new Intl.NumberFormat(undefined,{style:"currency",currency:c,currencyDisplay:"code",maximumFractionDigits:zero.has(c)?0:2,minimumFractionDigits:zero.has(c)?0:2}).format(minor/divisor); }
  catch { return minor + " " + c + " minor units"; }
};
async function pages(db, table, columns, filter = q=>q) {
  const rows = [];
  for(let offset = 0; ; offset += 500) {
    const {data,error}=await filter(db.from(table).select(columns)).order("id",{ascending:true}).range(offset, offset+499);
    if(error) throw error;
    if(!Array.isArray(data)) throw new Error("Unexpected sales data response.");
    rows.push(...data);
    if(data.length<500) return rows;
  }
}
export async function fetchSales(db) {
  const {data:{user},error}=await db.auth.getUser();
  if(error || !user) throw Error("Sign in as Captain to view store sales.");
  const {data:profile,error:rankError}=await db.from("profiles").select("rank").eq("id",user.id).single();
  if(rankError || String(profile?.rank).toLowerCase()!=="captain") throw Error("Captain access required.");
  const [orders,items,downloads]=await Promise.all([
    pages(db,"store_orders","id,status,amount_total,currency,paid_at",q=>q.not("paid_at","is",null)),
    pages(db,"store_order_items","id,order_id,product_id,product_name,product_kind,quantity,amount_total,currency,store_orders!inner(paid_at)",q=>q.not("store_orders.paid_at","is",null)),
    pages(db,"store_digital_entitlements","id,download_count").then(rows=>({rows,available:true})).catch(()=>({rows:[],available:false}))
  ]);
  // Confirm session still authorized before showing any data.
  const {data:{user:current}}=await db.auth.getUser();
  const {data:currentProfile}=await db.from("profiles").select("rank").eq("id",user.id).single();
  if(current?.id!==user.id || String(currentProfile?.rank).toLowerCase()!=="captain") throw Error("Captain access changed.");
  return {orders,items,downloads,actorId:user.id};
}
export function summarizeSales(data, range="30", now=Date.now()) {
  const cutoff=range==="all"?-Infinity:now-Number(range)*86400000;
  const totals=new Map(), kept=new Set(), products=new Map(), timeline=new Map();
  let paid=0, flagged=0, other=0, units=0;
  for(const order of data.orders) {
    const date=Date.parse(order.paid_at);
    if(!Number.isFinite(date)||date<cutoff||date>now) continue;
    const c=String(order.currency||"unknown").toUpperCase();
    const t=totals.get(c)||{currency:c,gross:0,unflagged:0,refundValue:0,otherValue:0};
    const n=amount(order.amount_total);
    t.gross+=n;
    if(PAID.has(order.status)){ t.unflagged+=n; paid++; kept.add(order.id);
      const day=new Date(date).toISOString().slice(0,10);
      const d=timeline.get(day)||0;timeline.set(day,d+1);
    } else if(order.status==="refunded"){ t.refundValue+=n; flagged++; }
    else { t.otherValue+=n; other++; }
    totals.set(c,t);
  }
  for(const row of data.items) {
    if(!kept.has(row.order_id)) continue;
    const qty=amount(row.quantity); if(!qty) continue;
    units+=qty;
    const key=row.product_id||row.product_name;
    const product=products.get(key)||{name:row.product_name||"Unnamed product",kind:row.product_kind,qty:0,amounts:{}};
    const c=String(row.currency||"unknown").toUpperCase();
    product.qty+=qty; product.amounts[c]=(product.amounts[c]||0)+amount(row.amount_total);
    products.set(key,product);
  }
  return {paid,flagged,other,units,totals:[...totals.values()].sort((a,b)=>a.currency.localeCompare(b.currency)),products:[...products.values()].sort((a,b)=>b.qty-a.qty||a.name.localeCompare(b.name)),timeline:[...timeline.entries()].sort((a,b)=>a[0].localeCompare(b[0])),claims:data.downloads.available?data.downloads.rows.reduce((sum,r)=>sum+amount(r.download_count),0):null};
}
