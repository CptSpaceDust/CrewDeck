import { useEffect, useState } from "react";
import { Laptop, LogOut, RefreshCw, ShieldCheck } from "lucide-react";
import { supabase } from "../lib/supabase";

// Exactly one approval poll per workspace, regardless of the active route.
// Keep account identity in the approval state so no previous-account UI leaks.
export default function DeviceApprovalGate({user,children,onApproval,web=false}){
 const [state,setState]=useState({userId:null,checking:true,approved:false,error:""});
 const [retry,setRetry]=useState(0);
 useEffect(()=>{
  let alive=true,timer=null;
  const userId=user.id;
  setState({userId,checking:true,approved:false,error:""});
  onApproval?.(userId,false);
  async function check(){
   try{
    const result=await supabase.rpc("request_current_device_approval",{device_name:`CrewDeck ${web?"web":"desktop"} — ${navigator.platform||"browser"}`});
    if(!alive)return;
    if(result.error)throw result.error;
    const approved=result.data?.approved===true;
    setState({userId,checking:false,approved,error:""});
    onApproval?.(userId,approved);
    // Approved sessions check periodically; pending users get timely updates without iframe polling.
    timer=window.setTimeout(check,approved?60000:5000);
   }catch(error){
    if(!alive)return;
    setState({userId,checking:false,approved:false,error:"Could not confirm device approval. Check your connection and retry."});
    onApproval?.(userId,false);
    timer=window.setTimeout(check,15000);
   }
  }
  check();
  return()=>{alive=false;window.clearTimeout(timer);};
 },[user.id,retry,web,onApproval]);
 if(state.userId===user.id&&state.approved)return children;
 const checking=state.userId!==user.id||state.checking;
 return <main className="device-approval-gate"><section>
  <div className="device-approval-icon">{checking?<RefreshCw className="spin"/>:state.error?<Laptop/>:<ShieldCheck/>}</div>
  <span>ACCOUNT PROTECTION</span><h1>{checking?"Checking this device":state.error?"Approval could not be checked":"Approve this device"}</h1>
  <p>{checking?`CrewDeck is confirming whether this ${web?"browser":"Windows"} session is trusted.`:state.error||"This session is waiting for approval from another device already connected to your account. Keep this window open after approving it in Security."}</p>
  <div className="button-row"><button className="button secondary" type="button" onClick={()=>setRetry(x=>x+1)}><RefreshCw/> Check again</button><button className="button ghost" type="button" onClick={()=>supabase.auth.signOut()}><LogOut/> Sign out</button></div>
 </section></main>
}
