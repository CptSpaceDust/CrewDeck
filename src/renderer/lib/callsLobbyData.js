export function rankCallRooms(direct, groups, active, now = Date.now()) {
    const fresh = new Map((active || [])
        .filter(row => row.call_id && now - Date.parse(row.last_active_at) < 90000)
        .map(row => [row.dm_conversation_id ? "id:" + row.dm_conversation_id : "group:" + row.group_conversation_id, row]));
    return [
        ...direct.map(row => ({ id: row.id, kind: "id", name: row.person?.username || "Direct message", updated: row.updated_at })),
        ...groups.map(row => ({ id: row.id, kind: "group", name: row.name || "Group conversation", updated: row.updated_at, locked: Boolean(row.call_locked) }))
    ].map(item => ({ ...item, active: fresh.get(item.kind + ":" + item.id) || null }))
        .sort((a,b) => Number(Boolean(b.active)) - Number(Boolean(a.active)) || (Date.parse(b.updated) || 0) - (Date.parse(a.updated) || 0));
}

export async function loadCallRooms(supabase, userId) {
    const required = result => { if (result.error) throw result.error; return result.data || []; };
    const [dmResult, membershipResult, activeResult] = await Promise.all([
        supabase.from("dm_conversations").select("id,user_one,user_two,updated_at").or(`user_one.eq.${userId},user_two.eq.${userId}`),
        supabase.from("group_members").select("group_id").eq("user_id", userId),
        supabase.from("active_voice_calls").select("call_id,dm_conversation_id,group_conversation_id,last_active_at").gt("last_active_at", new Date(Date.now()-90000).toISOString())
    ]);
    const direct = required(dmResult);
    const groupIds = required(membershipResult).map(row => row.group_id);
    const peopleIds = [...new Set(direct.map(row => row.user_one === userId ? row.user_two : row.user_one))];
    const [people, groups] = await Promise.all([
        peopleIds.length ? supabase.from("profiles").select("id,username").in("id", peopleIds).then(required) : [],
        groupIds.length ? supabase.from("group_conversations").select("id,name,call_locked,updated_at").in("id", groupIds).then(required) : []
    ]);
    const byId = new Map(people.map(item=>[item.id,item]));
    return { rooms: rankCallRooms(direct.map(row=>({...row,person:byId.get(row.user_one===userId?row.user_two:row.user_one)})), groups, activeResult.data || []), activeUnavailable: Boolean(activeResult.error) };
}

export function conversationLink(room, join = false) {
    const query = new URLSearchParams({ [room.kind]: room.id });
    if (join && room.active && !room.locked) query.set("call",room.active.call_id);
    return "Conversation.html?" + query;
}

