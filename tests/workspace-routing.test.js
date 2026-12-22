import {test} from "node:test";
import assert from "node:assert/strict";
import {parseWorkspaceHash,workspaceHash,isWebWorkspace} from "../src/renderer/lib/workspaceRouting.mjs";
test("workspace hash round-trips known routes including messages and deep links",()=>{
 assert.equal(parseWorkspaceHash("#calls").page,"calls");
 assert.deepEqual(parseWorkspaceHash(workspaceHash("messages",{conversation:"abc-123",message:"m1",view:"dm"})),{page:"messages",conversation:"abc-123",group:null,message:"m1",view:"dm",call:null,startCall:false});
});
test("unsafe or unknown routes fall back safely and never start a call",()=>{
 assert.equal(parseWorkspaceHash("#https://other.invalid").page,"overview");
 assert.equal(parseWorkspaceHash("#messages?conversation=..%2Fsecret&start_call=1&call=evil").conversation,null);
 assert.equal(parseWorkspaceHash("#messages?start_call=1").startCall,false);
 assert.equal(workspaceHash("messages",{startCall:true,call:"x"}),"#messages");
 assert.equal(workspaceHash("profile",{conversation:"x"}),"#profile");
 assert.equal(isWebWorkspace({documentElement:{dataset:{crewdeckSurface:"web"}}}),true);
});
