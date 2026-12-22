import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Database,
  KeyRound,
  Link2,
  ShieldCheck,
  UserX,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { Field } from "./ui";

const DEFAULTS = {
  require_new_device_approval: false,
  device_trust_days: 30,
  meetup_reminder_emails: true,
  unread_activity_emails: true,
};

export default function AccountSecurityCenter({ user }) {
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [identities, setIdentities] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [factor, setFactor] = useState(null);
  const [enrollment, setEnrollment] = useState(null);
  const [mfaCode, setMfaCode] = useState("");
  const [preferences, setPreferences] = useState(DEFAULTS);
  const [blocked, setBlocked] = useState([]);
  const [sessionExpiresAt, setSessionExpiresAt] = useState(null);
  const [deactivateArmed, setDeactivateArmed] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [recoveryCodeCount, setRecoveryCodeCount] = useState(0);
  const [approvedDevices, setApprovedDevices] = useState([]);
  const [identityAction, setIdentityAction] = useState("");

  async function load() {
    setLoading(true);
    const [
      authResult,
      currentSession,
      factors,
      sessionRows,
      preferenceRows,
      blockRows,
      recoveryCount,
      deviceRows,
    ] = await Promise.all([
      supabase.auth.getUser(),
      supabase.auth.getSession(),
      supabase.auth.mfa.listFactors(),
      supabase
        .from("user_sessions")
        .select("id,device,browser,created_at,revoked")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("account_security_preferences")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("user_blocks")
        .select("blocked_id")
        .eq("blocker_id", user.id),
      supabase.rpc("count_account_recovery_codes"),
      supabase
        .from("account_device_approvals")
        .select(
          "id,device_label,requested_at,approved_at,trusted_until,revoked_at,last_seen_at",
        )
        .eq("user_id", user.id)
        .order("requested_at", { ascending: false }),
    ]);
    setSessionExpiresAt(currentSession.data.session?.expires_at || null);
    setIdentities(authResult.data.user?.identities || []);
    setFactor(
      factors.data?.totp?.find((item) => item.status === "verified") || null,
    );
    setSessions((sessionRows.data || []).filter((item) => !item.revoked));
    setPreferences({ ...DEFAULTS, ...(preferenceRows.data || {}) });
    setRecoveryCodeCount(Number(recoveryCount.data?.[0]?.unused_count || 0));
    setApprovedDevices(
      (deviceRows.data || []).filter((item) => !item.revoked_at),
    );
    const ids = (blockRows.data || []).map((item) => item.blocked_id);
    if (ids.length) {
      const profiles = await supabase
        .from("profiles")
        .select("id,username,avatar")
        .in("id", ids);
      setBlocked(profiles.data || []);
    } else setBlocked([]);
    setLoading(false);
  }

  useEffect(() => {
    load().catch((error) => {
      setMessage(error.message);
      setLoading(false);
    });
  }, [user.id]);

  const checklist = useMemo(
    () => [
      [Boolean(user.email_confirmed_at), "Verified recovery email"],
      [Boolean(factor), "Two-factor authentication"],
      [identities.length > 1, "Backup sign-in method"],
      [sessions.length <= 2, "Signed-in devices reviewed"],
    ],
    [user.email_confirmed_at, factor, identities.length, sessions.length],
  );

  async function beginMfa() {
    setMessage("");
    const result = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: "CrewDeck authenticator",
    });
    if (result.error) return setMessage(result.error.message);
    setEnrollment(result.data);
  }

  async function verifyMfa() {
    if (!enrollment || mfaCode.trim().length !== 6)
      return setMessage("Enter the six-digit authenticator code.");
    const result = await supabase.auth.mfa.challengeAndVerify({
      factorId: enrollment.id,
      code: mfaCode.trim(),
    });
    if (result.error) return setMessage(result.error.message);
    setEnrollment(null);
    setMfaCode("");
    setMessage("Two-factor authentication is enabled.");
    await load();
  }

  async function disableMfa() {
    if (!factor) return;
    const result = await supabase.auth.mfa.unenroll({ factorId: factor.id });
    if (result.error) return setMessage(result.error.message);
    setMessage("Two-factor authentication is disabled.");
    await load();
  }

  async function savePreferences(event) {
    event.preventDefault();
    const result = await supabase.from("account_security_preferences").upsert({
      ...preferences,
      user_id: user.id,
      updated_at: new Date().toISOString(),
    });
    setMessage(
      result.error?.message || "Security and email preferences saved.",
    );
  }

  async function signOutOthers() {
    const result = await supabase.auth.signOut({ scope: "others" });
    setMessage(
      result.error?.message || "All other sign-in sessions were revoked.",
    );
  }

  async function requestExport() {
    setMessage("Preparing your private export…");
    const result = await supabase.functions.invoke("request-account-export", {
      body: {},
    });
    if (result.error || !result.data?.download_url) {
      setMessage(
        result.error?.message ||
          result.data?.error ||
          "Your export could not be prepared.",
      );
      return;
    }
    window.desktop?.openExternal?.(result.data.download_url);
    setMessage(
      `Your export is ready. The private link expires at ${new Date(result.data.expires_at).toLocaleTimeString()}.`,
    );
  }

  async function toggleDeactivation() {
    const shouldDeactivate = !preferences.account_deactivated_at;
    if (shouldDeactivate && !deactivateArmed) {
      setDeactivateArmed(true);
      setMessage(
        "Select Confirm pause to hide your profile and pause CrewDeck activity.",
      );
      window.setTimeout(() => setDeactivateArmed(false), 10000);
      return;
    }
    const result = await supabase.rpc("set_account_deactivated", {
      should_deactivate: shouldDeactivate,
    });
    if (result.error) return setMessage(result.error.message);
    setDeactivateArmed(false);
    setMessage(
      shouldDeactivate
        ? "Your account is paused. You can restore it from Security."
        : "Your CrewDeck account is active again.",
    );
    await load();
  }

  async function generateRecoveryCodes() {
    if (recoveryCodeCount > 0 && recoveryCodes[0] !== "confirm") {
      setRecoveryCodes(["confirm"]);
      setMessage(
        "Select Replace recovery codes again to invalidate the old set and create a new one.",
      );
      window.setTimeout(
        () =>
          setRecoveryCodes((current) =>
            current[0] === "confirm" ? [] : current,
          ),
        10000,
      );
      return;
    }
    const result = await supabase.rpc("generate_account_recovery_codes");
    if (result.error) return setMessage(result.error.message);
    const codes = (result.data || []).map((item) => item.code);
    setRecoveryCodes(codes);
    setRecoveryCodeCount(codes.length);
    setMessage(
      "Save these recovery codes now. CrewDeck stores only secure hashes and cannot show them again.",
    );
  }

  async function reviewDevice(deviceId, approve) {
    const result = await supabase.rpc("review_account_device", {
      device_id: deviceId,
      approve,
    });
    setMessage(
      result.error?.message ||
        (approve ? "Device approved." : "Device access removed."),
    );
    if (!result.error) await load();
  }

  async function linkGoogle() {
    if (identityAction !== "link-google") {
      setIdentityAction("link-google");
      setMessage(
        "Only continue with the Google account you intend to attach. Linking stops if it already belongs to another CrewDeck account.",
      );
      window.setTimeout(
        () =>
          setIdentityAction((current) =>
            current === "link-google" ? "" : current,
          ),
        10000,
      );
      return;
    }
    const result = await supabase.auth.linkIdentity({
      provider: "google",
      options: { redirectTo: "crewdeck://auth-callback" },
    });
    if (result.error) setMessage(result.error.message);
  }

  async function unlinkGoogle(identity) {
    if (identityAction !== identity.id) {
      setIdentityAction(identity.id);
      setMessage(
        "Disconnecting Google removes that sign-in method but does not delete your CrewDeck account.",
      );
      window.setTimeout(
        () =>
          setIdentityAction((current) =>
            current === identity.id ? "" : current,
          ),
        10000,
      );
      return;
    }
    const result = await supabase.auth.unlinkIdentity(identity);
    setMessage(result.error?.message || "Google sign-in was disconnected.");
    if (!result.error) {
      setIdentityAction("");
      await load();
    }
  }

  if (loading)
    return (
      <section className="panel settings-panel settings-panel-wide">
        <p>Loading account security…</p>
      </section>
    );

  return (
    <section className="panel settings-panel settings-panel-wide account-security-panel">
      <div className="section-icon">
        <ShieldCheck />
      </div>
      <h2>Account security center</h2>
      <p>
        Review sign-in protection, connected providers, privacy boundaries, and
        optional account email.
      </p>

      <div className="account-security-checklist">
        {checklist.map(([ready, label]) => (
          <div className={ready ? "ready" : ""} key={label}>
            <CheckCircle2 />
            <span>
              <strong>{label}</strong>
              <small>{ready ? "Ready" : "Recommended"}</small>
            </span>
          </div>
        ))}
      </div>

      <div className="account-security-grid">
        <article className="account-security-card">
          <header>
            <Link2 />
            <div>
              <h3>Sign-in methods</h3>
              <p>Provider passwords stay with their provider.</p>
            </div>
          </header>
          <div className="account-provider-list">
            {identities.map((identity) => (
              <div key={identity.id}>
                <span>
                  <strong>
                    {identity.provider === "email"
                      ? "Email and password"
                      : identity.provider}
                  </strong>
                  <small>{identity.identity_data?.email || "Connected"}</small>
                </span>
                <b>Connected</b>
                {identity.provider === "google" && identities.length > 1 && (
                  <button
                    className="button ghost"
                    type="button"
                    onClick={() => unlinkGoogle(identity)}
                  >
                    {identityAction === identity.id
                      ? "Confirm disconnect"
                      : "Disconnect"}
                  </button>
                )}
              </div>
            ))}
            {!identities.some((identity) => identity.provider === "google") && (
              <div>
                <span>
                  <strong>Google</strong>
                  <small>Add another way to sign in</small>
                </span>
                <button
                  className="button secondary"
                  type="button"
                  onClick={linkGoogle}
                >
                  {identityAction === "link-google"
                    ? "Continue to Google"
                    : "Link Google"}
                </button>
              </div>
            )}
            <div className="account-provider-limited">
              <span>
                <strong>VRChat</strong>
                <small>
                  VRChat does not offer an approved third-party OAuth
                  connection. CrewDeck will never ask for your VRChat password,
                  token, or session data. You can still save a public VRChat
                  profile link from your Profile page.
                </small>
              </span>
              <b>Manual profile only</b>
            </div>
          </div>
        </article>

        <article className="account-security-card">
          <header>
            <KeyRound />
            <div>
              <h3>Recovery codes</h3>
              <p>
                {recoveryCodeCount
                  ? `${recoveryCodeCount} unused one-time codes are ready.`
                  : "Create one-time codes for authenticator recovery."}
              </p>
            </div>
          </header>
          {recoveryCodes.length > 0 && recoveryCodes[0] !== "confirm" && (
            <div className="account-recovery-code-grid">
              {recoveryCodes.map((code) => (
                <code key={code}>{code}</code>
              ))}
            </div>
          )}
          <button
            className="button secondary"
            type="button"
            onClick={generateRecoveryCodes}
          >
            {recoveryCodes[0] === "confirm"
              ? "Confirm replacement"
              : recoveryCodeCount
                ? "Replace recovery codes"
                : "Generate recovery codes"}
          </button>
        </article>

        <article className="account-security-card">
          <header>
            <KeyRound />
            <div>
              <h3>Two-factor authentication</h3>
              <p>Use an authenticator for a second sign-in check.</p>
            </div>
          </header>
          {factor ? (
            <button
              className="button danger"
              type="button"
              onClick={disableMfa}
            >
              Disable authenticator
            </button>
          ) : enrollment ? (
            <div className="mfa-enrollment">
              <img src={enrollment.totp.qr_code} alt="Authenticator QR code" />
              <code>{enrollment.totp.secret}</code>
              <Field label="6-digit code">
                <input
                  inputMode="numeric"
                  maxLength="6"
                  value={mfaCode}
                  onChange={(event) =>
                    setMfaCode(event.target.value.replace(/\D/g, ""))
                  }
                />
              </Field>
              <button
                className="button primary"
                type="button"
                onClick={verifyMfa}
              >
                Verify and enable
              </button>
            </div>
          ) : (
            <button
              className="button secondary"
              type="button"
              onClick={beginMfa}
            >
              Set up authenticator
            </button>
          )}
        </article>
      </div>

      <article className="account-security-card account-session-card">
        <header>
          <ShieldCheck />
          <div>
            <h3>Signed-in devices</h3>
            <p>
              {sessions.length} CrewDeck session
              {sessions.length === 1 ? "" : "s"} recorded. Supabase can securely
              revoke every other refresh session at once.
            </p>
            {sessionExpiresAt && (
              <p>
                This session is expected to renew by{" "}
                {new Date(sessionExpiresAt * 1000).toLocaleString()}.
              </p>
            )}
          </div>
        </header>
        <div className="account-session-list">
          {sessions.slice(0, 5).map((session) => (
            <div key={session.id}>
              <strong>{session.device || "CrewDeck device"}</strong>
              <small>
                {session.browser || "Unknown browser"} ·{" "}
                {new Date(session.created_at).toLocaleString()}
              </small>
            </div>
          ))}
        </div>
        <div className="account-session-list">
          {approvedDevices.map((device) => (
            <div key={device.id}>
              <span>
                <strong>{device.device_label || "CrewDeck device"}</strong>
                <small>
                  {device.approved_at
                    ? `Trusted until ${new Date(device.trusted_until).toLocaleString()}`
                    : `Waiting since ${new Date(device.requested_at).toLocaleString()}`}
                </small>
              </span>
              <div className="button-row">
                {!device.approved_at && (
                  <button
                    className="button secondary"
                    type="button"
                    onClick={() => reviewDevice(device.id, true)}
                  >
                    Approve
                  </button>
                )}
                <button
                  className="button ghost"
                  type="button"
                  onClick={() => reviewDevice(device.id, false)}
                >
                  {device.approved_at ? "Remove trust" : "Reject"}
                </button>
              </div>
            </div>
          ))}
        </div>
        <button
          className="button secondary"
          type="button"
          onClick={signOutOthers}
        >
          Sign out all other devices
        </button>
      </article>

      <form className="account-security-card" onSubmit={savePreferences}>
        <header>
          <ShieldCheck />
          <div>
            <h3>Approval and email preferences</h3>
            <p>
              Security emails remain enabled; these reminder emails are
              optional.
            </p>
          </div>
        </header>
        <label className="check-field">
          <input
            type="checkbox"
            checked={preferences.require_new_device_approval}
            onChange={(event) =>
              setPreferences((current) => ({
                ...current,
                require_new_device_approval: event.target.checked,
              }))
            }
          />
          <span>Require approval for unfamiliar devices</span>
        </label>
        <Field label="Device trust expires after">
          <select
            value={preferences.device_trust_days}
            onChange={(event) =>
              setPreferences((current) => ({
                ...current,
                device_trust_days: Number(event.target.value),
              }))
            }
          >
            <option value="7">7 days</option>
            <option value="30">30 days</option>
            <option value="90">90 days</option>
            <option value="365">1 year</option>
          </select>
        </Field>
        <label className="check-field">
          <input
            type="checkbox"
            checked={preferences.meetup_reminder_emails}
            onChange={(event) =>
              setPreferences((current) => ({
                ...current,
                meetup_reminder_emails: event.target.checked,
              }))
            }
          />
          <span>Optional meetup reminder emails</span>
        </label>
        <label className="check-field">
          <input
            type="checkbox"
            checked={preferences.unread_activity_emails}
            onChange={(event) =>
              setPreferences((current) => ({
                ...current,
                unread_activity_emails: event.target.checked,
              }))
            }
          />
          <span>Optional unread activity emails</span>
        </label>
        <button className="button primary">Save security preferences</button>
      </form>

      <article className="account-security-card">
        <header>
          <UserX />
          <div>
            <h3>Blocked accounts</h3>
            <p>
              Unblocking restores the ability to interact where other
              permissions allow.
            </p>
          </div>
        </header>
        {blocked.length ? (
          <div className="account-block-list">
            {blocked.map((profile) => (
              <div key={profile.id}>
                <strong>{profile.username}</strong>
                <button
                  className="button secondary"
                  type="button"
                  onClick={async () => {
                    const result = await supabase
                      .from("user_blocks")
                      .delete()
                      .eq("blocker_id", user.id)
                      .eq("blocked_id", profile.id);
                    if (result.error) setMessage(result.error.message);
                    else {
                      setBlocked((items) =>
                        items.filter((item) => item.id !== profile.id),
                      );
                      setMessage(`${profile.username} is unblocked.`);
                    }
                  }}
                >
                  Unblock
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p>No blocked accounts.</p>
        )}
      </article>

      <article className="account-security-card">
        <header>
          <Database />
          <div>
            <h3>Personal data export</h3>
            <p>
              Prepare a private JSON export with a download link that expires
              after 15 minutes.
            </p>
          </div>
        </header>
        <button
          className="button secondary"
          type="button"
          onClick={requestExport}
        >
          Prepare my data
        </button>
      </article>
      <article className="account-security-card">
        <header>
          <UserX />
          <div>
            <h3>Pause this account</h3>
            <p>
              Temporarily hide your profile and pause CrewDeck activity without
              deleting your account. You can restore it here after signing in.
            </p>
          </div>
        </header>
        <button
          className={
            preferences.account_deactivated_at
              ? "button secondary"
              : "button danger"
          }
          type="button"
          onClick={toggleDeactivation}
        >
          {preferences.account_deactivated_at
            ? "Restore account"
            : deactivateArmed
              ? "Confirm pause"
              : "Pause account"}
        </button>
      </article>
      {message && (
        <p className="form-message" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
