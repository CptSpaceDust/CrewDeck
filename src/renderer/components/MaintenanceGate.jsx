import { useEffect, useRef, useState } from "react";
import { RefreshCw, Wrench } from "lucide-react";
import mayuUpdateDesk from "../assets/mayu/mayu-update-desk.png";
import { supabase } from "../lib/supabase";

function isActive(state) {
  if (!state) return false;
  const now = Date.now();
  const starts = state.maintenance_starts_at
    ? Date.parse(state.maintenance_starts_at)
    : null;
  const ends = state.maintenance_ends_at
    ? Date.parse(state.maintenance_ends_at)
    : null;
  return Boolean(
    state.maintenance_enabled ||
      (starts && starts <= now && (!ends || ends > now)),
  );
}

export default function MaintenanceGate({ children }) {
  const [gate, setGate] = useState({
    loading: true,
    active: false,
    allowed: false,
    state: null,
  });
  const [finished, setFinished] = useState(false);
  const wasActive = useRef(false);

  useEffect(() => {
    let alive = true;
    async function load() {
      const [stateResult, accessResult] = await Promise.all([
        supabase
          .from("community_system_state")
          .select("*")
          .eq("id", true)
          .maybeSingle(),
        supabase.rpc("maintenance_access_allowed"),
      ]);
      if (!alive) return;
      const active = isActive(stateResult.data);
      if (wasActive.current && !active) setFinished(true);
      wasActive.current = active;
      setGate({
        loading: false,
        active,
        allowed: accessResult.data === true,
        state: stateResult.data,
      });
    }
    load();
    const timer = window.setInterval(load, 15_000);
    const channel = supabase
      .channel("desktop-maintenance-gate")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "community_system_state" },
        load,
      )
      .subscribe();
    return () => {
      alive = false;
      window.clearInterval(timer);
      supabase.removeChannel(channel);
    };
  }, []);

  if (gate.loading || gate.allowed || (!gate.active && !finished))
    return children;
  const state = gate.state || {};
  const progress = Number.isFinite(Number(state.maintenance_progress))
    ? Number(state.maintenance_progress)
    : null;
  return (
    <main className="maintenance-gate" role="status" aria-live="polite">
      <div className="maintenance-stars" aria-hidden="true" />
      <section className="maintenance-card">
        <div className="maintenance-artwork" aria-hidden="true">
          <img src={mayuUpdateDesk} alt="" />
          <span className="maintenance-spark spark-one" />
          <span className="maintenance-spark spark-two" />
        </div>
        <div className="maintenance-copy">
          <span className="maintenance-eyebrow">
            <Wrench /> CREWDECK MAINTENANCE
          </span>
          <h1>
            {finished ? "CrewDeck is ready" : "Mayu is tuning the servers"}
          </h1>
          <p>
            {finished
              ? "Maintenance has finished. Relaunch to reconnect every CrewDeck service cleanly."
              : state.maintenance_status_message ||
                state.maintenance_message ||
                "CrewDeck is temporarily unavailable while scheduled work is completed."}
          </p>
          {!finished && state.maintenance_ends_at && (
            <small>
              Planned end:{" "}
              {new Date(state.maintenance_ends_at).toLocaleString()}
            </small>
          )}
          {!finished && progress !== null && (
            <div className="maintenance-progress">
              <div>
                <span>Official progress</span>
                <strong>{progress}%</strong>
              </div>
              <progress max="100" value={progress} />
            </div>
          )}
          {finished && (
            <button
              className="button primary"
              onClick={() => location.reload()}
            >
              <RefreshCw /> Relaunch CrewDeck
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
