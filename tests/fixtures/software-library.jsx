import React from "react";
import {createRoot} from "react-dom/client";
import SoftwareLibrary from "../../src/renderer/pages/SoftwareLibrary.jsx";
import "../../src/renderer/styles.css";
import "../../src/renderer/space-glass.css";
const state={"wristwatch-vr":{owned:true,kind:"external",version:"2.1.1",latest:"2.1.1"},spacescout:{owned:true,kind:"managed",version:"0.2.0",latest:"0.2.1"}};
window.testLog=[];
window.desktop={softwareLibrary:{state:async id=>({...state[id]}),install:async(id,jwt)=>{window.testLog.push(["install",id]);state[id].kind="managed";state[id].version=state[id].latest;return {ok:true};},run:async(id,jwt)=>{window.testLog.push(["run",id]);return {ok:true};},folder:async id=>{window.testLog.push(["folder",id]);return {ok:true};}},openExternal:url=>window.testLog.push(["open",url])};
createRoot(document.getElementById("root")).render(<main style={{padding:24}}><p style={{fontSize:12,color:"#83c8f0"}}>SYNTHETIC SOFTWARE LIBRARY PREVIEW</p><SoftwareLibrary user={{id:"fixture"}} web={false}/></main>);
