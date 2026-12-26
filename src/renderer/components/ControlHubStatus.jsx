import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { groupHubStatus, inventoryForHubStatus, mergeHubSnapshot, onlineDeviceIds, providerLabel, hubWarningCopy } from "../lib/controlHubStatus.mjs";
import openShockIcon from "../assets/provider-openshock.png";
import piShockIcon from "../assets/provider-pishock.png";
import "./control-hub-status.css";

// One verified read-only status route; no device operations or credentials in this component.
export function useControlHubStatus(devices, ownerId, enabled, supabase, guestSession = "") {
  const inventory = inventoryForHubStatus(devices);
  const signature = enabled && ownerId && inventory.length
    ? JSON.stringify([ownerId, inventory.sort((a, b) => a.device_id.localeCompare(b.device_id)), guestSession ? "guest" : "signed-in"]) : "";
  const [status, setStatus] = useState({ signature: "", rows: [], pending: [] });
  const requestRef = useRef(null);

  useEffect(() => {
    const [, items] = signature ? JSON.parse(signature) : [null, []];
    const ids = items.map(row => row.device_id);
    let cancelled = false;
    let pending = false;
    let rows = [];
    const refresh = async (scope = ids) => {
      if (cancelled || pending || !ids.length || document.visibilityState === "hidden") return;
      const requested = [...new Set(scope.filter(id => ids.includes(id)))];
      if (!requested.length) return;
      pending = true;
      setStatus({ signature, rows, pending: requested });
      try {
        const { data, error } = await supabase.functions.invoke(
          guestSession ? "control-guest-hub-status" : "control-hub-status",
          { body: guestSession ? { session_token: guestSession, device_ids: requested } : { device_ids: requested } },
        );
        if (cancelled) return;
        rows = mergeHubSnapshot(rows, requested,
          !error && data?.success && Array.isArray(data.devices) ? data.devices : []);
      } catch {
        if (cancelled) return;
        rows = mergeHubSnapshot(rows, requested, []);
      } finally {
        pending = false;
        if (!cancelled) setStatus({ signature, rows, pending: [] });
      }
    };

    setStatus({ signature, rows: [], pending: [] });
    requestRef.current = { signature, refresh };
    if (!signature) {
      return () => { cancelled = true; requestRef.current = null; };
    }
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 45000);
    const onVisible = () => {
      if (document.visibilityState !== "hidden") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      cancelled = true;
      requestRef.current = null;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [signature, supabase, guestSession]);

  const rows = status.signature === signature ? status.rows : [];
  const groups = groupHubStatus(inventory, rows);
  return {
    groups,
    onlineIds: onlineDeviceIds(groups),
    providerById: new Map(groups.flatMap(group => group.rows.map(row => [row.device_id, group.provider]))),
    refreshingIds: status.signature === signature ? status.pending : [],
    refreshHub: (group) => {
      if (requestRef.current?.signature === signature)
        void requestRef.current.refresh(group.rows.map(row => row.device_id));
    },
  };
}

export function ProviderIcon({ provider }) {
  const normalized = String(provider || "").toLowerCase();
  const icon = normalized === "pishock" ? piShockIcon : normalized === "openshock" ? openShockIcon : null;
  return icon && <img className="control-provider-mark" alt={providerLabel(normalized)} src={icon} />;
}

export function PiShockWipButton() {
  return <button type="button" className="control-provider-wip" disabled aria-label="PiShock Shock – work in progress">W.I.P.</button>;
}

export function HubIllustration() {
  return <svg viewBox="0 0 320 168" width="240" height="126" aria-hidden="true" fill="none">
    <defs>
      <linearGradient id="hub-surface" x1="0" x2="1" y1="0" y2="1"><stop stopColor="#353638"/><stop offset="1" stopColor="#171819"/></linearGradient>
      <linearGradient id="hub-side" x1="0" x2="1"><stop stopColor="#121415"/><stop offset="1" stopColor="#242729"/></linearGradient>
    </defs>
    <path d="M28 60L107 30 223 74 144 117Z" fill="#1c8a90" opacity=".8" transform="translate(0 20)"/>
    <path d="M28 60L144 111 144 135 28 83Z" fill="#101212" stroke="#353b40" strokeWidth="2" strokeLinejoin="round"/>
    <path d="M144 111L239 65 239 88 144 135Z" fill="url(#hub-side)" stroke="#353b40" strokeWidth="2" strokeLinejoin="round"/>
    <path d="M28 60L123 14 239 65 144 111Z" fill="url(#hub-surface)" stroke="#55595d" strokeWidth="2" strokeLinejoin="round"/>
    <path d="M30 84L144 135 238 89" stroke="#36b4b9" opacity=".75" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
    <path d="M190 100L215 88 215 99 190 112Z" fill="#369aa4" stroke="#10252c" strokeWidth="2" strokeLinejoin="round"/>
    <path d="M195 100L210 93 210 97 195 105Z" fill="#080b0e" stroke="#11181c" strokeWidth="2" strokeLinejoin="round"/>
    <path d="M70 91l6 3m5 2 5 2" stroke="#343b40" strokeWidth="3" strokeLinecap="round"/>
    <path d="M130 40l-19 23 16-2-4 19 25-26-16 3z" stroke="#101315" strokeWidth="2.5" strokeLinejoin="round" opacity=".6"/>
    <path d="M257 100c26-12 41 6 33 22s-34 17-33 36" stroke="#90a6ba" strokeWidth="5" strokeLinecap="round"/>
    <path d="M241 100l14-7 10 18-14 7z" fill="#344b5e" stroke="#bbc9d5" strokeWidth="1.5" strokeLinejoin="round"/>
    <path d="M234 102l8-4 7 12-8 4z" fill="#a5b2bf" stroke="#dce5ec" strokeWidth="1.5" strokeLinejoin="round"/>
    <rect x="250" y="147" width="14" height="12" rx="3" fill="#344b5e" stroke="#bbc9d5" strokeWidth="1.5"/>
    <rect x="252" y="159" width="10" height="7" rx="1.5" fill="#a5b2bf"/>
  </svg>;
}

export function HubWarningCard({ group, pendingIds, onRefresh, isOwner = false }) {
  const checking = group.rows.some(row => pendingIds.includes(row.device_id));
  const copy = hubWarningCopy(isOwner, checking);
  return <article className="panel control-hub-warning" aria-label={providerLabel(group.provider) + " hub"}>
    {group.state === "offline" && !checking && <span className="control-hub-offline-badge">Hub offline</span>}
    <HubIllustration />
    <h3><ProviderIcon provider={group.provider}/> {providerLabel(group.provider)} hub</h3>
    <p>{copy.warning}</p>
    <button type="button" className="button secondary control-hub-ping" disabled={pendingIds.length > 0} onClick={() => onRefresh(group)} aria-busy={checking}>
      <RefreshCw size={15} className={checking ? "control-hub-pinging" : ""}/> {copy.button}
    </button>
  </article>;
}
