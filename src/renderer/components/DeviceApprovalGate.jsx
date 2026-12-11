import { useEffect, useState } from "react";
import { Laptop, LogOut, RefreshCw, ShieldCheck } from "lucide-react";
import { supabase } from "../lib/supabase";

export default function DeviceApprovalGate({ user, children }) {
  const [state, setState] = useState({
    checking: true,
    approved: false,
    pending: false,
    error: "",
  });

  useEffect(() => {
    let active = true;
    let timer;
    const check = async () => {
      const result = await supabase.rpc("request_current_device_approval", {
        device_name: `CrewDeck desktop · ${navigator.platform || "Windows"}`,
      });
      if (!active) return;
      if (result.error) {
        setState({
          checking: false,
          approved: false,
          pending: false,
          error: result.error.message,
        });
        return;
      }
      if (result.data?.approved) {
        if (state.pending) window.location.reload();
        else
          setState({
            checking: false,
            approved: true,
            pending: false,
            error: "",
          });
        return;
      }
      setState({ checking: false, approved: false, pending: true, error: "" });
      timer = window.setTimeout(check, 5000);
    };
    check();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [user.id, state.pending]);

  if (state.approved) return children;
  return (
    <main className="device-approval-gate">
      <section>
        <div className="device-approval-icon">
          {state.checking ? (
            <RefreshCw className="spin" />
          ) : state.error ? (
            <Laptop />
          ) : (
            <ShieldCheck />
          )}
        </div>
        <span>ACCOUNT PROTECTION</span>
        <h1>
          {state.checking
            ? "Checking this device"
            : state.error
              ? "Approval could not be checked"
              : "Approve this device"}
        </h1>
        <p>
          {state.checking
            ? "CrewDeck is confirming whether this Windows session is trusted."
            : state.error
              ? state.error
              : "This session is waiting for approval from another device already connected to your account. Keep this window open after approving it in Security."}
        </p>
        <div className="button-row">
          <button
            className="button secondary"
            type="button"
            onClick={() => window.location.reload()}
          >
            <RefreshCw /> Check again
          </button>
          <button
            className="button ghost"
            type="button"
            onClick={() => supabase.auth.signOut()}
          >
            <LogOut /> Sign out
          </button>
        </div>
      </section>
    </main>
  );
}
