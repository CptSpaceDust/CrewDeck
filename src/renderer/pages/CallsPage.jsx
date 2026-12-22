import React, { useEffect, useState } from "react";
import { Phone, MessageCircle, Users, RefreshCw } from "lucide-react";
import { supabase } from "../lib/supabase";
import { loadCallRooms, conversationLink } from "../lib/callsLobbyData.js";
import "./calls.css";

export default function CallsPage({user,onNavigate,activeCall}) {
    const [rooms,setRooms] = useState([]);
    const [loading,setLoading] = useState(true);
    const [error,setError] = useState("");
    const [availability,setAvailability] = useState(false);
    const [revision,setRevision] = useState(0);
    useEffect(()=>{
        let live=true, busy=false;
        async function refresh(){
            if(busy)return;
            busy=true;
            try {
                const result=await loadCallRooms(supabase,user.id);
                if(live){setRooms(result.rooms);setAvailability(result.activeUnavailable);setError("");}
            }catch(e){if(live)setError(e.message || "Could not load conversations.");}
            finally{busy=false;if(live)setLoading(false);}
        }
        refresh();
        const timer=setInterval(refresh,30000);
        return ()=>{live=false;clearInterval(timer);};
    },[user.id,revision]);
    const active=rooms.filter(room=>room.active);
    const recent=rooms.filter(room=>!room.active);
    function renderRoom(room){
        return <article className="calls-room" key={room.kind+room.id}>
            <div className="calls-avatar">{room.kind==="group"?<Users/>:<MessageCircle/>}</div>
            <div className="calls-name"><strong>{room.name}</strong><small>{room.active?"Call in progress":room.locked?"Group • calls locked":room.kind==="group"?"Group conversation":"Direct message"}</small></div>
            <button type="button" className="calls-action" disabled={Boolean(activeCall && room.active && !room.locked)} onClick={()=>onNavigate(conversationLink(room,Boolean(room.active&&!room.locked)))}>
                {room.active&&!room.locked?"Join call":"Open conversation"}
            </button>
        </article>;
    }
    return <div className="page calls-page">
        <header className="calls-heading"><div><h1><Phone/> Calls</h1><p>Join an ongoing voice chat or open a conversation to start a new call.</p></div><button type="button" className="calls-action" onClick={()=>{setLoading(true);setRevision(x=>x+1);}}><RefreshCw size={16}/> Refresh</button></header>
        {loading&&<p role="status">Loading conversations…</p>}
        {error&&<p role="alert">{error}</p>}
        {availability&&<p role="status">Live call availability is temporarily unavailable. You can still open a conversation.</p>}
        {!loading&&!error&&<><section><h2>Active calls</h2>{active.length?active.map(renderRoom):<p className="calls-empty">No active calls found.</p>}</section><section><h2>Recent conversations</h2>{recent.length?recent.map(renderRoom):<p className="calls-empty">No conversations available. <button className="calls-action" onClick={()=>onNavigate("Messages.html")}>Go to Messages</button></p>}</section></>}
    </div>;
}

