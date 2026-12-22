import React, { Component } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import VisualQaScreen from "./components/VisualQaScreen";
import "./styles.css";
import "./space-glass.css";
import "./workspace-web.css";
import { applyPreferences } from "./lib/preferences";

class RootErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="startup-failure" role="alert">
        <div className="startup-failure-card">
          <strong>CrewDeck could not finish starting</strong>
          <p>
            Your account data is safe. Reload the app, or repair its local cache
            if this continues.
          </p>
          <details>
            <summary>Technical details</summary>
            <code>{this.state.error?.message || "Unknown startup error"}</code>
          </details>
          <div>
            <button type="button" onClick={() => location.reload()}>
              Reload CrewDeck
            </button>
            <button
              type="button"
              onClick={async () => {
                await window.desktop?.repair?.();
                location.reload();
              }}
            >
              Repair and reload
            </button>
          </div>
        </div>
      </main>
    );
  }
}

try {
  applyPreferences();
} catch {
  document.documentElement.removeAttribute("style");
}

if (!window.desktop) {
  window.desktop = {
    notify: () => {},
    openExternal: (url) => window.open(url, "_blank", "noopener,noreferrer"),
    onNavigate: () => () => {},
    onDeepLink: () => () => {},
    onTrayPresence: () => () => {},
    notifications: { getStatus: async () => ({supported:false,permission:"unsupported"}), test: async()=>({ok:false,error:"Use the Windows app for system alerts."}) },
    system: { getStartup: async()=>({enabled:false,supported:false}), getInstallInfo: async()=>null, setStartup: async()=>({ok:false,error:"Desktop only"}), getPowerState:async()=>({onBattery:false}), onPowerState:()=>()=>{} },
    globalPtt: { enable: async()=>({ok:false,error:"Global shortcuts require the Windows app."}), onToggle:()=>()=>{} },
    badges: {setUnread:()=>{}},
    repair: async()=>({ok:false,error:"Desktop only"}),
    updater: {
      getState: async () => ({
        status: "unavailable",
        currentVersion: "development",
        message: "Updates are available in packaged builds.",
      }),
      check: async () => ({ status: "unavailable" }),
      install: async () => ({ ok: false }),
      onState: () => () => {},
    },
    appLock: {
      getState: async () => ({
        loading: false,
        locked: false,
        enabled: false,
        timeoutMinutes: 5,
      }),
      setPin: async () => ({
        ok: false,
        error: "App lock is available in the desktop build.",
      }),
      disable: async () => ({
        ok: true,
        settings: { enabled: false, timeoutMinutes: 5 },
      }),
      verify: async () => ({ ok: true }),
      setTimeout: async () => ({ ok: true }),
      lockNow: async () => ({ ok: false }),
      onState: () => () => {},
    },
    accessKey: {
      getState: async () => ({ enabled: false, present: false }),
      listDrives: async () => [],
      provision: async () => ({
        ok: false,
        error: "Physical access keys are available in the desktop build.",
      }),
      disable: async () => ({ ok: true }),
      recover: async () => ({ ok: false }),
    },
  };
}

const visualQa =
  ["127.0.0.1", "localhost"].includes(location.hostname) ||
  location.protocol === "file:"
  ? new URLSearchParams(location.search).get("visual-qa")
  : "";
if (visualQa === "physical-key") {
  window.desktop.accessKey = {
    getState: async () => ({ enabled: false, present: false }),
    listDrives: async () => [
      {
        root: "E:\\",
        label: "Crew Key",
        serial: "VISUAL-QA",
        size: 128849018880,
        free: 96636764160,
        bus: "USB",
      },
    ],
    provision: async () => ({ ok: true }),
    disable: async () => ({ ok: true }),
    recover: async () => ({ ok: false }),
  };
}

const rootNode = document.getElementById("root");
if (!rootNode) throw new Error("CrewDeck root element is missing.");

createRoot(rootNode).render(
  <RootErrorBoundary>
    <React.StrictMode>
      {visualQa ? <VisualQaScreen view={visualQa} /> : <App />}
    </React.StrictMode>
  </RootErrorBoundary>,
);
