// Read-only presentation helpers. A mixed or incomplete report is never online.
export function inventoryForHubStatus(devices) {
  return (devices || []).map(device => ({
    device_id: String(device.id),
    provider: String(device.provider || "").toLowerCase(),
  })).filter(row => row.device_id);
}

export function completeHubSnapshot(inventory, snapshot) {
  const byId = new Map((snapshot || []).filter(row => row?.device_id && row?.hub_key)
    .map(row => [row.device_id, row]));
  return inventory.map(item => {
    const row = byId.get(item.device_id);
    return row ? { ...row, provider: row.provider || item.provider } :
      { ...item, hub_key: "unverified:" + item.provider, state: "unknown" };
  });
}

export function groupHubStatus(inventory, snapshot) {
  const groups = new Map();
  for (const row of completeHubSnapshot(inventory, snapshot)) {
    const group = groups.get(row.hub_key) || { key: row.hub_key, provider: row.provider, rows: [] };
    group.rows.push(row);
    groups.set(row.hub_key, group);
  }
  return [...groups.values()].map(group => ({
    ...group, state: group.rows.every(row => row.state === "offline") ? "offline" :
      group.rows.every(row => row.state === "online") ? "online" : "unknown",
  }));
}

export function mergeHubSnapshot(previous, requestedIds, received) {
  const wanted = new Set(requestedIds);
  const prior = new Map((previous || []).map(row => [row.device_id, row]));
  const next = new Map((received || []).filter(row => wanted.has(row?.device_id) && row.hub_key)
    .map(row => [row.device_id, row]));
  return [...(previous || []).filter(row => !wanted.has(row.device_id)),
    ...requestedIds.flatMap(id => next.has(id) ? [next.get(id)] :
      prior.has(id) ? [{ ...prior.get(id), state: "unknown" }] : [])];
}

export function onlineDeviceIds(groups) {
  return new Set(groups.filter(group => group.state === "online").flatMap(group => group.rows.map(row => row.device_id)));
}

export function providerLabel(provider) {
  return provider === "pishock" ? "PiShock" : provider === "openshock" ? "OpenShock" : "Device";
}


export function hubWarningCopy(isOwner, checking = false) {
  return isOwner ? {
    warning:"Before operating, please make sure your hub is plugged in and online",
    button:checking ? "PINGING…" : "PING",
  } : {
    warning:"Have the owner of this hub turn it on before operating!",
    button:checking ? "REFRESHING…" : "REFRESH",
  };
}
