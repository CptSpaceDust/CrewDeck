import { useCallback, useEffect, useState } from "react";
import { HardDrive, KeyRound, RefreshCw, ShieldCheck, Usb } from "lucide-react";

const formatBytes = (value) => {
  const size = Number(value || 0);
  if (!size) return "Size unavailable";
  const gib = size / 1024 ** 3;
  return `${gib >= 10 ? Math.round(gib) : gib.toFixed(1)} GB`;
};

function ProtectedApps({keyPresent}) {
  const [guard,setGuard]=useState({available:false,apps:[],enabled:false});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(""); const [running,setRunning]=useState(null);const [chosen,setChosen]=useState("");
  async function read(){if(window.desktop?.appGuard)setGuard(await window.desktop.appGuard.getState());}
  useEffect(()=>{
    if(!window.desktop?.appGuard)return;
    read().catch(()=>{});
    const t=setInterval(()=>read().catch(()=>{}),2000);return()=>clearInterval(t);
  },[]);
  async function action(fn){
    setBusy(true);setError("");
    try{const r=await fn();if(!r.ok)setError(r.error||"Couldn't change protected apps.");await read();}
    catch{setError("Couldn't change protected apps.");}
    finally{setBusy(false);}
  }
  if(!window.desktop?.appGuard)return null;
  return <section className="protected-app-card" aria-label="Protected Windows apps" style={{marginTop:16,padding:16,border:"1px solid rgba(117,216,255,.24)",borderRadius:14,background:"rgba(5,23,41,.45)"}}>
    <h3 style={{margin:"0 0 5px"}}>Protected Windows apps</h3>
    <p>Cover selected app windows in black and block normal mouse and keyboard interaction while your key is removed. The cover disappears when the key returns. Open CrewDeck once after Windows sign-in; the helper stays active after quitting it.</p>
    {!keyPresent&&<p>Connect or create your physical access key above to configure these controls.</p>}<p role="status"><strong>{!guard.available?"Helper unavailable":guard.state==="upgrading"?"Updating protection helper…":guard.state==="key-absent"?"Locked • "+guard.covered+" black cover(s), "+guard.blocked+" window(s)":guard.state==="waiting-app"?"Key absent — waiting for selected apps to open":guard.state==="partial"?"Some windows could not be fully locked":guard.state==="key-connected"?"Key connected — unlocked":guard.state==="unsupported-key"?"Unsupported volume ID — protection paused":guard.state==="restoring"?"Restoring window interaction…":guard.state==="error"?"Helper could not read settings — protection paused":guard.enabled?"Starting protection…":"Protection off"}</strong></p>
    <div style={{display:"flex",gap:10,flexWrap:"wrap",alignItems:"center"}}>
      <button type="button" className="button primary" disabled={busy||!keyPresent||!guard.available||guard.migrating} onClick={()=>action(()=>window.desktop.appGuard.add())}>Add applications / shortcuts</button>
      {window.desktop.appGuard.listRunning&&<button type="button" className="button" disabled={busy||!keyPresent||!guard.available||guard.migrating} onClick={async()=>{setBusy(true);setError("");try{const apps=await window.desktop.appGuard.listRunning();setRunning(apps);setChosen(String(apps[0]?.pid||""));}catch{setError("Could not list running apps.");}finally{setBusy(false);}}}>Choose a running app</button>}
      <label style={{display:"flex",gap:8,alignItems:"center"}}><input type="checkbox" checked={guard.enabled} disabled={busy||!keyPresent||!guard.available||guard.migrating||guard.apps.length===0} onChange={e=>action(()=>window.desktop.appGuard.setEnabled(e.target.checked))}/> Require USB key for selected apps</label>
    </div>
    {running&&<div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:12}}>
      <select aria-label="Running application" value={chosen} onChange={e=>setChosen(e.target.value)} style={{maxWidth:"100%",flex:"1 1 240px"}}>{!running.length&&<option value="">No eligible apps open</option>}{running.map(a=><option key={a.pid} value={a.pid}>{a.label} — {a.path}</option>)}</select>
      <button type="button" className="button primary" disabled={busy||!keyPresent||!chosen} onClick={()=>{const a=running.find(x=>String(x.pid)===chosen);if(a)action(()=>window.desktop.appGuard.addRunning(a.pid,a.path));}}>Add selected app</button>
      <button type="button" className="button" onClick={()=>setRunning(null)}>Cancel</button>
    </div>}
    <ul style={{listStyle:"none",padding:0,display:"grid",gap:8,margin:"12px 0"}}>
      {guard.apps.map(a=><li key={a.path} style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,padding:"9px 12px",border:"1px solid rgba(117,216,255,.15)",borderRadius:8}}><span style={{minWidth:0}}><strong>{a.label}</strong><small title={a.path} style={{display:"block",overflowWrap:"anywhere"}}>{a.path}</small></span><button type="button" className="button" disabled={busy||!keyPresent||guard.migrating} onClick={()=>action(()=>window.desktop.appGuard.remove(a.path))}>Remove</button></li>)}
      {!guard.apps.length&&<li>No apps selected yet. Select a running app, shortcut, or executable.</li>}
    </ul>
    <small>This is a local privacy lock, not Windows account security. Apps continue running. It does not block global shortcuts, encrypt files, or prevent someone with local administrator access from bypassing it. Recover with your existing CrewDeck recovery PIN if the key is lost.</small>
    {error&&<p className="form-message" role="alert">{error}</p>}
  </section>;
}

export default function PhysicalAccessKey() {
  const [state, setState] = useState({ loading: true, enabled: false });
  const [drives, setDrives] = useState([]);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const refresh = useCallback(async () => {
    setMessage("");
    const [nextState, nextDrives] = await Promise.all([
      window.desktop.accessKey.getState(),
      window.desktop.accessKey.listDrives(),
    ]);
    setState({ loading: false, ...nextState });
    setDrives(nextDrives);
    setSelected((current) =>
      nextDrives.some((drive) => drive.root === current)
        ? current
        : nextDrives[0]?.root || "",
    );
  }, []);
  useEffect(() => {
    refresh().catch((error) =>
      setMessage(error?.message || "Removable drives could not be checked."),
    );
  }, [refresh]);
  async function provision() {
    if (!selected || busy) return;
    setBusy(true);
    setMessage("");
    const result = await window.desktop.accessKey.provision(selected);
    setBusy(false);
    if (!result.ok) return setMessage(result.error);
    setState({ loading: false, ...result.settings });
    setMessage(
      "Access key created. Removing this drive will immediately open the privacy cover.",
    );
  }
  async function disable() {
    if (busy) return;
    setBusy(true);
    setMessage("");
    const result = await window.desktop.accessKey.disable();
    setBusy(false);
    if (!result.ok) return setMessage(result.error);
    await refresh();
    setMessage(
      "Physical access key disabled. Your recovery PIN is active again.",
    );
  }
  if (state.loading) return <p>Checking removable drives…</p>;
  return (
    <div className="physical-key-panel">
      <div
        className={`physical-key-status ${state.enabled && state.present ? "connected" : state.enabled ? "waiting" : "inactive"}`}
      >
        <span>
          <ShieldCheck />
        </span>
        <div>
          <small>
            {state.enabled ? "Physical access key" : "Optional local security"}
          </small>
          <strong>
            {state.enabled
              ? state.present
                ? "Key connected — CrewDeck unlocked"
                : "Waiting for your key"
              : "Use one USB drive or SD card as your key"}
          </strong>
          <p>
            {state.enabled
              ? `${state.driveLabel || "Removable drive"}${state.rootHint ? ` · originally ${state.rootHint}` : ""}`
              : "The drive keeps all of its storage. CrewDeck adds one tiny hidden cryptographic key file and binds it to that device."}
          </p>
        </div>
      </div>
      {state.enabled ? (
        <div className="physical-key-active-grid">
          <article>
            <KeyRound />
            <span>
              <strong>Automatic privacy</strong>
              <small>
                Removal switches the open app to Daily Focus within about one
                second.
              </small>
            </span>
          </article>
          <article>
            <ShieldCheck />
            <span>
              <strong>Owner recovery</strong>
              <small>
                If the key is lost, press Ctrl + Shift + U in Daily Focus and
                enter your local PIN.
              </small>
            </span>
          </article>
          <button
            type="button"
            className="button danger"
            disabled={busy}
            onClick={disable}
          >
            {busy ? "Disabling…" : "Disable this access key"}
          </button>
        </div>
      ) : (
        <div className="physical-key-setup">
          <div className="physical-key-setup-heading">
            <span>
              <Usb />
            </span>
            <div>
              <strong>Choose a removable drive</strong>
              <p>
                Only drives Windows identifies as USB, SD, MMC, or removable are
                listed.
              </p>
            </div>
            <button
              type="button"
              className="captain-button physical-key-refresh"
              onClick={refresh}
              aria-label="Refresh removable drives"
            >
              <RefreshCw /> Refresh
            </button>
          </div>
          {drives.length ? (
            <div
              className="physical-key-drive-list"
              role="radiogroup"
              aria-label="Removable drives"
            >
              {drives.map((drive) => (
                <label
                  className={selected === drive.root ? "selected" : ""}
                  key={`${drive.serial}:${drive.root}`}
                >
                  <input
                    type="radio"
                    name="physical-key-drive"
                    value={drive.root}
                    checked={selected === drive.root}
                    onChange={() => setSelected(drive.root)}
                  />
                  <span className="physical-key-drive-icon">
                    <HardDrive />
                  </span>
                  <span>
                    <strong>{drive.label || "Removable drive"}</strong>
                    <small>
                      {drive.root} · {drive.bus} · {formatBytes(drive.size)}{" "}
                      total · {formatBytes(drive.free)} free
                    </small>
                  </span>
                  <b>{selected === drive.root ? "Selected" : "Choose"}</b>
                </label>
              ))}
            </div>
          ) : (
            <div className="physical-key-empty">
              <Usb />
              <span>
                <strong>No removable drive detected</strong>
                <small>
                  Insert a USB drive or SD card, then refresh this list.
                </small>
              </span>
            </div>
          )}
          <div className="physical-key-safety-note">
            <ShieldCheck />
            <span>
              <strong>No formatting or storage erasure</strong>
              <small>
                Partitioning a removable drive could destroy the wrong data and
                does not make the key safer. Your files and available space
                remain intact.
              </small>
            </span>
          </div>
          <button
            type="button"
            className="button primary physical-key-create"
            disabled={!selected || busy}
            onClick={provision}
          >
            <KeyRound /> {busy ? "Creating key…" : "Create physical access key"}
          </button>
        </div>
      )}
      <ProtectedApps keyPresent={state.enabled && state.present} />
      {message && (
        <p className="form-message" role="status">
          {message}
        </p>
      )}
    </div>
  );
}
