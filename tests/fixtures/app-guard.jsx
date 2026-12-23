import React from "react";
import {createRoot} from "react-dom/client";
import PhysicalAccessKey from "../../src/renderer/components/PhysicalAccessKey.jsx";
import "../../src/renderer/styles.css";
import "../../src/renderer/space-glass.css";
import "../../src/renderer/captain.css";
const state={available:true,apps:[],enabled:false,running:false,state:"off",hidden:0};
window.desktop={accessKey:{
  getState:async()=>({enabled:true,present:true,driveLabel:"Test USB key",rootHint:"Q:\\"}),
  listDrives:async()=>[],disable:async()=>({ok:true})
},appGuard:{
  getState:async()=>({...state}),
  add:async()=>{state.apps=[{label:"Music player",path:"D:\\Example Apps\\Music.exe"}];return {ok:true};},
  remove:async()=>{state.apps=[];state.enabled=false;return {ok:true};},
  setEnabled:async enabled=>{state.enabled=enabled;state.running=enabled;state.state=enabled?"key-connected":"off";return {ok:true};}
}};
createRoot(document.getElementById("root")).render(<main className="page captain-page" style={{padding:24}}><section className="calendar-container" style={{maxWidth:900,margin:"auto"}}><h1>Physical App Access Key</h1><PhysicalAccessKey/></section></main>);
