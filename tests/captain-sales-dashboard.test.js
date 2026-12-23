import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
import {summarizeSales,fetchSales,money} from "../src/renderer/lib/sales-analytics.mjs";
const now=Date.parse("2026-12-23T00:00:00Z"), date=new Date(now-86400000).toISOString();
const base={paid_at:date,currency:"usd"};
const orders=[{...base,id:"a",status:"paid",amount_total:499},{...base,id:"b",status:"refunded",amount_total:299},{...base,id:"c",status:"disputed",amount_total:100},{...base,id:"d",status:"delivered",currency:"jpy",amount_total:1234},{...base,id:"e",status:"pending",amount_total:444,paid_at:null},{...base,id:"f",status:"paid",amount_total:999,paid_at:"2025-01-01"},{...base,id:"g",status:"canceled",amount_total:200}];
const items=[{order_id:"a",product_id:"p",product_name:"WristWatch",quantity:2,amount_total:499,currency:"usd"},{order_id:"b",product_name:"Refunded",quantity:6,amount_total:299,currency:"usd"},{order_id:"d",product_id:"q",product_name:"SpaceScout",quantity:1,amount_total:1234,currency:"jpy"}];
test("paid, refunds, disputed and canceled stay separate, no currency aggregation",()=>{
const s=summarizeSales({orders,items,downloads:{available:true,rows:[{download_count:4},{download_count:1}]}}, "30",now);
assert.equal(s.paid,2);assert.equal(s.flagged,1);assert.equal(s.other,2);assert.equal(s.units,3);assert.equal(s.claims,5);
assert.deepEqual(s.totals,[{currency:"JPY",gross:1234,unflagged:1234,refundValue:0,otherValue:0},{currency:"USD",gross:1098,unflagged:499,refundValue:299,otherValue:300}]);
assert.equal(s.products[0].name,"WristWatch");assert.equal(s.products.length,2);assert.equal(s.timeline[0][1],2);
assert.match(money(100,"jpy"),/100/);assert.match(money(499,"usd"),/4\.99/);
});
test("range is paid_at only, empty records and unavailable downloads are explicit",()=>{
const data={orders,items,downloads:{available:false,rows:[]}};
assert.equal(summarizeSales(data,"all",now).paid,3);assert.equal(summarizeSales(data,"7",now).claims,null);
assert.equal(summarizeSales({orders:[],items:[],downloads:{available:true,rows:[]}},"30",now).claims,0);
});
test("non-Captain denied before any store reads", async()=>{
const db={auth:{getUser:async()=>({data:{user:{id:"x"}}})},from(table){assert.equal(table,"profiles");return {select(){return this},eq(){return this},single:async()=>({data:{rank:"crew"}})}}};
await assert.rejects(fetchSales(db),/Captain access required/);
});
test("Captain data fetch paginates and excludes customer data",async()=>{
let calls=[];
const db={auth:{getUser:async()=>({data:{user:{id:"x"}}})},from(table){return {select(columns){calls.push([table,columns]);return this},not(){return this},eq(){return this},order(){return this},single:async()=>({data:{rank:"Captain"}}),range:async(start)=>({data:table==="store_orders"&&start===0?Array.from({length:500},(_,i)=>({id:String(i)})):[]})}}};
const r=await fetchSales(db);
assert.equal(r.orders.length,500);
assert.equal(r.downloads.available,true);
assert.ok(calls.every(([,columns])=>!/(email|account_id|address|receipt|token|guest_lookup|shipping_name)/i.test(columns)));
});
test("website and desktop use identical sales code and style",{skip:!existsSync(new URL("../../js/sales-analytics.mjs",import.meta.url))},()=>{
for(const [a,b] of [["../src/renderer/lib/sales-analytics.mjs","../../js/sales-analytics.mjs"],["../src/renderer/lib/sales-view.mjs","../../js/sales-view.mjs"],["../src/renderer/components/CaptainSalesDashboard.css","../../css/captain-sales.css"]])assert.equal(readFileSync(new URL(a,import.meta.url),"utf8").replace(/\r\n/g,"\n").replace(/[ \t]+$/gm,"").trimEnd(),readFileSync(new URL(b,import.meta.url),"utf8").replace(/\r\n/g,"\n").replace(/[ \t]+$/gm,"").trimEnd());
});
