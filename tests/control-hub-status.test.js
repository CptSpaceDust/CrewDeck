const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const load = () => import("../src/renderer/lib/controlHubStatus.mjs");
const devices = [
  {id:"a",provider:"pishock"},{id:"b",provider:"pishock"},{id:"c",provider:"openshock"},
];
test("offline, mixed and missing hubs never display device cards", async () => {
  const {inventoryForHubStatus,groupHubStatus,onlineDeviceIds} = await load();
  const inventory=inventoryForHubStatus(devices);
  const rows=[{device_id:"a",hub_key:"p",provider:"pishock",state:"offline"},{device_id:"b",hub_key:"p",provider:"pishock",state:"online"},{device_id:"c",hub_key:"o",provider:"openshock",state:"online"}];
  assert.deepEqual([...onlineDeviceIds(groupHubStatus(inventory,rows))],["c"]);
  assert.equal(groupHubStatus(inventory,[]).length,2);
  assert.deepEqual([...onlineDeviceIds(groupHubStatus(inventory,[]))],[]);
  rows[1].state="offline";
  assert.equal(groupHubStatus(inventory,rows)[0].state,"offline");
});
test("scoped status refresh preserves unrelated hubs and ignores stray response rows", async () => {
  const {mergeHubSnapshot,groupHubStatus,inventoryForHubStatus,onlineDeviceIds} = await load();
  const rows=[{device_id:"a",hub_key:"p",provider:"pishock",state:"offline"},{device_id:"b",hub_key:"p",provider:"pishock",state:"offline"},{device_id:"c",hub_key:"o",provider:"openshock",state:"online"}];
  const updated=mergeHubSnapshot(rows,["a","b"],[{...rows[0],state:"online"},{...rows[1],state:"online"},{...rows[2],state:"offline"}]);
  assert.deepEqual([...onlineDeviceIds(groupHubStatus(inventoryForHubStatus(devices),updated))].sort(),["a","b","c"]);
  const missing=mergeHubSnapshot(updated,["a","b"],[]);
  assert.deepEqual([...onlineDeviceIds(groupHubStatus(inventoryForHubStatus(devices),missing))],["c"]);
  assert.ok(missing.filter(row=>row.hub_key==="p").every(row=>row.state==="unknown"));
});
test("hub view has only the status endpoint and scoped refresh button; no controls or credentials", () => {
  const source=fs.readFileSync(path.join(__dirname,"../src/renderer/components/ControlHubStatus.jsx"),"utf8");
  assert.match(source,/guestSession \? "control-guest-hub-status" : "control-hub-status"/);
  assert.equal((source.match(/functions\.invoke\(/g)||[]).length,1);
  assert.match(source,/body: guestSession \? \{ session_token: guestSession, device_ids: requested \} : \{ device_ids: requested \}/);
  assert.match(source,/refresh\(group\.rows\.map\(row => row\.device_id\)\)/);
  assert.match(source,/hubWarningCopy\(isOwner, checking\)/);
  assert.doesNotMatch(source,/Connection not confirmed/i);
  const page=fs.readFileSync(path.join(__dirname,"../src/renderer/pages/ControlCenterPage.jsx"),"utf8");
  assert.match(page,/devices\.filter\(\(device\) => hubStatus\.onlineIds\.has\(device\.id\)\)/);
  assert.match(page,/Sent by/);
  assert.match(page,/guestDevices\.filter\(device => guestHubStatus\.onlineIds\.has\(device\.shocker_id\)\)/);
});


test("owner warning and PING differ from shared viewer warning and REFRESH", async () => {
  const {hubWarningCopy}=await load();
  assert.deepEqual(hubWarningCopy(true),{warning:"Before operating, please make sure your hub is plugged in and online",button:"PING"});
  assert.deepEqual(hubWarningCopy(false),{warning:"Have the owner of this hub turn it on before operating!",button:"REFRESH"});
  assert.equal(hubWarningCopy(false,true).button,"REFRESHING…");
  const page=fs.readFileSync(path.join(__dirname,"../src/renderer/pages/ControlCenterPage.jsx"),"utf8");
  assert.match(page,/onRefresh=\{guestHubStatus\.refreshHub\} isOwner=\{false\}/);
  assert.match(page,/onRefresh=\{hubStatus\.refreshHub\} isOwner=\{activeOwner\?\.own === true\}/);
});
