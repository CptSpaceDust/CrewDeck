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

const guid="12345678-1234-1234-1234-123456789abc";
test("web profile, communities and board routes preserve validated deep links",()=>{
  assert.equal(parseWorkspaceHash(workspaceHash("crew-profile",{person:guid})).person,guid);
  assert.equal(parseWorkspaceHash(workspaceHash("communities",{community:guid,section:"forums"})).community,guid);
  assert.equal(parseWorkspaceHash(workspaceHash("communities",{community:guid,section:"forums"})).section,"forums");
  for(const page of ["ideas","collabs"]) assert.equal(parseWorkspaceHash(workspaceHash(page,{post:guid})).post,guid);
  assert.equal(parseWorkspaceHash("#messages?view=groups").view,"group");
  assert.equal(parseWorkspaceHash("#messages?view=dms").view,"dm");
  assert.equal(workspaceHash("messages",{view:"groups"}),"#messages?view=group");
  assert.equal(workspaceHash("messages",{view:"dms"}),"#messages?view=dm");
  assert.equal(parseWorkspaceHash("#messages?view=archived").view,"archived");
});
test("deep links accept only relevant, unambiguous safe identifiers",()=>{
  assert.equal(parseWorkspaceHash("#crew-profile?person=evil").page,"friends");
  assert.equal(parseWorkspaceHash("#crew-profile?person="+guid+"&person="+guid).page,"friends");
  assert.equal(parseWorkspaceHash("#communities?community=evil&section=../admin").section,null);
  assert.equal(parseWorkspaceHash("#ideas?post="+guid+"&post="+guid).post,null);
  assert.equal(parseWorkspaceHash("#messages?conversation=x&conversation=y").conversation,null);
  assert.equal(parseWorkspaceHash("#messages?view=group&view=dm").view,null);
  assert.equal(workspaceHash("crew-profile",{person:"//evil.test/"}),"#friends");
  assert.equal(workspaceHash("ideas",{post:guid,person:guid,access_token:"secret",call:"x"}),"#ideas?post="+guid);
});
