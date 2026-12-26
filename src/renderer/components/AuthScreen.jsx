import { useEffect, useRef, useState } from "react";
import HCaptcha from "@hcaptcha/react-hcaptcha";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  ShieldCheck,
  Sparkles,
  UserPlus,
} from "lucide-react";
import { HCAPTCHA_HOST, HCAPTCHA_SITE_KEY, supabase } from "../lib/supabase";
import BrandMark from "./BrandMark";
import { rememberOAuthReturn, requestedReturn, withReturnTo } from "../lib/returnNavigation";

export default function AuthScreen({
  initialMode = "login",
  onModeChange,
  onMfaVerified,
  web = false,
}) {
  const [mode, setModeState] = useState(
    ["mfa", "signup", "reset"].includes(initialMode) ? initialMode : "login",
  );
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [mfaChallenge, setMfaChallenge] = useState(null);
  const captchaRef = useRef(null);

  useEffect(() => {
    if (mode !== "mfa") return;
    (async () => {
      const { data, error } = await supabase.auth.mfa.listFactors();
      const factor = data?.totp?.find((item) => item.status === "verified");
      if (error || !factor) {
        setMessage(error?.message || "No verified authenticator was found.");
        return;
      }
      const result = await supabase.auth.mfa.challenge({ factorId: factor.id });
      if (result.error) setMessage(result.error.message);
      else
        setMfaChallenge({ factorId: factor.id, challengeId: result.data.id });
    })();
  }, [mode]);

  function setMode(next) {
    setModeState(next);
    setMessage("");
    setCaptchaToken("");
    captchaRef.current?.resetCaptcha();
    onModeChange?.(next);
  }

  async function submit(event) {
    event.preventDefault();
    setMessage("");
    if (mode === "mfa") {
      if (useRecoveryCode) {
        if (!/^[A-F0-9]{4}(?:-[A-F0-9]{4}){3}$/i.test(mfaCode.trim())) {
          return setMessage("Enter a complete CrewDeck recovery code.");
        }
        setBusy(true);
        const result = await supabase.functions.invoke("recover-account", {
          body: { backup_code: mfaCode.trim().toUpperCase() },
        });
        setBusy(false);
        if (result.error || !result.data?.success) {
          setMessage(
            result.error?.message ||
              result.data?.error ||
              "That recovery code could not be used.",
          );
          return;
        }
        await supabase.auth.signOut({ scope: "local" });
        setUseRecoveryCode(false);
        setMfaCode("");
        setMode("login");
        setMessage(
          "Recovery accepted. Sign in again and set up your authenticator in Security.",
        );
        return;
      }
      if (!mfaChallenge || mfaCode.trim().length !== 6)
        return setMessage(
          "Enter the 6-digit code from your authenticator app.",
        );
      setBusy(true);
      const { error } = await supabase.auth.mfa.verify({
        ...mfaChallenge,
        code: mfaCode.trim(),
      });
      setBusy(false);
      if (error) setMessage("Invalid MFA code.");
      else onMfaVerified?.();
      return;
    }
    if (mode === "reset") {
      setBusy(true);
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: web
          ? withReturnTo("/CrewDeck.html?provider=recovery", requestedReturn() || window.location.href)
          : "crewdeck://reset-password",
      });
      setBusy(false);
      setMessage(
        error
          ? error.message
          : "Password reset email sent. Open its link on this computer.",
      );
      return;
    }
    if (!captchaToken) return setMessage("Complete the captcha to continue.");
    if (mode === "signup") {
      const cleanUsername = username.trim();
      if (cleanUsername.length < 3)
        return setMessage("Choose a username with at least 3 characters.");
      if (password !== confirmPassword)
        return setMessage("The two passwords do not match.");
      setBusy(true);
      const allowed = await supabase.rpc("signup_identity_allowed", {
        candidate_email: email.trim(),
        candidate_username: cleanUsername,
      });
      if (allowed.error || allowed.data === false) {
        setBusy(false);
        return setMessage("That email or username cannot be used.");
      }
      const result = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { captchaToken, data: { username: cleanUsername } },
      });
      setBusy(false);
      captchaRef.current?.resetCaptcha();
      setCaptchaToken("");
      if (result.error) return setMessage(result.error.message);
      setMessage(
        result.data.session
          ? "Account created. Loading your crew profile…"
          : "Account created. Check your email to confirm it, then sign in.",
      );
      return;
    }
    setBusy(true);
    let result;
    {
      try {
        const response = await fetch(
          "https://houyownfnnqgvhiokwow.supabase.co/functions/v1/log-login-attempt",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: email.trim() }),
          },
        );
        const attempt = await response.json();
        if (attempt.blocked) {
          setBusy(false);
          return setMessage(
            "Too many failed attempts. Please wait a few minutes.",
          );
        }
      } catch {}
      result = await supabase.auth.signInWithPassword({
        email,
        password,
        options: { captchaToken },
      });
      if (!result.error && result.data.session) {
        try {
          await fetch(
            "https://houyownfnnqgvhiokwow.supabase.co/functions/v1/log-login-attempt",
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${result.data.session.access_token}`,
              },
              body: JSON.stringify({
                email: result.data.user.email,
                success: true,
                user_id: result.data.user.id,
                send_login_alert: true,
              }),
            },
          );
        } catch {}
        await supabase.from("user_sessions").insert({
          user_id: result.data.user.id,
          session_id: crypto.randomUUID(),
          device: `${web ? "Web browser" : "Desktop app"} (${navigator.platform})`,
          browser: navigator.userAgent,
        });
      }
    }
    setBusy(false);
    captchaRef.current?.resetCaptcha();
    setCaptchaToken("");
    if (result.error) setMessage(result.error.message);
  }

  async function continueWithGoogle() {
    setBusy(true);
    setMessage("Opening Google’s secure sign-in…");
    if (web) rememberOAuthReturn(requestedReturn() || window.location.href);
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: web
          ? new URL("/CrewDeck.html?provider=google", window.location.origin).href
          : "crewdeck://auth-callback",
        skipBrowserRedirect: true,
      },
    });
    if (error || !data?.url) {
      if (web) rememberOAuthReturn(null);
      setBusy(false);
      setMessage(error?.message || "Google sign-in could not be started.");
      return;
    }
    if (web) {
      window.location.assign(data.url);
      return;
    }
    window.desktop.openExternal(data.url);
    setMessage(
      "Finish signing in in your browser. CrewDeck will reopen automatically.",
    );
    setBusy(false);
  }

  const modeDetails = {
    login: {
      eyebrow: "Welcome back",
      title: "Sign in to CrewDeck",
      copy: "Your messages, meetups, and community are right where you left them.",
      icon: Mail,
    },
    reset: {
      eyebrow: "Account recovery",
      title: "Reset your password",
      copy: "Enter your account email and we’ll send a secure link back to CrewDeck.",
      icon: KeyRound,
    },
    signup: {
      eyebrow: "Join the crew",
      title: "Create your CrewDeck account",
      copy: "Choose a unique crew name and secure your account.",
      icon: UserPlus,
    },
    mfa: {
      eyebrow: "Two-factor verification",
      title: "One more security check",
      copy: "Enter the current six-digit code from your authenticator app.",
      icon: KeyRound,
    },
  };
  const details = modeDetails[mode] || modeDetails.login;
  const ModeIcon = details.icon;

  return (
    <main className="auth-layout">
      <section className="auth-story">
        <div className="brand-lockup">
          <span className="brand-orbit">
            <BrandMark />
          </span>
          <div>
            <strong>CrewDeck</strong>
            <small>Private community</small>
          </div>
        </div>
        <div className="auth-copy">
          <span className="eyebrow">Your crew, one place</span>
          <h1>
            Everything your crew needs,
            <br />
            <em>together in one place.</em>
          </h1>
          <p>
            Connect with your community, plan meetups, collaborate on ideas, and
            keep important conversations within easy reach.
          </p>
        </div>
      </section>
      <section className="auth-panel">
        <div className={`auth-card auth-card-${mode}`}>
          {(mode === "reset" || mode === "mfa") && (
            <button
              className="auth-back-button"
              type="button"
              onClick={() => setMode("login")}
            >
              <ArrowLeft />
              Back to sign in
            </button>
          )}
          <header className="auth-heading">
            <div className="auth-icon">
              <ModeIcon />
            </div>
            <div>
              <span className="eyebrow">{details.eyebrow}</span>
              <h2>{details.title}</h2>
              <p className="auth-mode-copy">{details.copy}</p>
            </div>
          </header>
          {(mode === "login" || mode === "signup") && (
            <div className="auth-account-note">
              <ShieldCheck />
              <span>
                <strong>
                  {mode === "signup"
                    ? "Create one account for CrewDeck"
                    : "Use your CptSpaceDust account"}
                </strong>
                <small>
                  {mode === "signup"
                    ? "Your account works in both the desktop app and integrated website."
                    : "Sign in with the same email and password you use on the CptSpaceDust website."}
                </small>
              </span>
            </div>
          )}
          {mode === "reset" && (
            <div className="auth-recovery-note">
              <Sparkles />
              <span>
                <strong>What happens next?</strong>
                <small>
                  The email link opens CrewDeck so you can choose a new password
                  securely.
                </small>
              </span>
            </div>
          )}
          <form className="auth-form" onSubmit={submit}>
            {mode === "mfa" ? (
              <>
                <label className="field">
                  <span>
                    {useRecoveryCode ? "Recovery code" : "6-digit code"}
                  </span>
                  <input
                    inputMode={useRecoveryCode ? "text" : "numeric"}
                    pattern={useRecoveryCode ? "[A-Fa-f0-9-]{19}" : "[0-9]{6}"}
                    maxLength={useRecoveryCode ? 19 : 6}
                    placeholder={
                      useRecoveryCode ? "AB12-CD34-EF56-7890" : "000000"
                    }
                    autoComplete="one-time-code"
                    value={mfaCode}
                    onChange={(e) =>
                      setMfaCode(
                        useRecoveryCode
                          ? e.target.value
                              .toUpperCase()
                              .replace(/[^A-F0-9-]/g, "")
                          : e.target.value.replace(/\D/g, ""),
                      )
                    }
                    autoFocus
                    required
                  />
                </label>
                <button
                  className="button ghost"
                  type="button"
                  onClick={() => {
                    setUseRecoveryCode((current) => !current);
                    setMfaCode("");
                    setMessage("");
                  }}
                >
                  {useRecoveryCode
                    ? "Use authenticator code"
                    : "Use a recovery code"}
                </button>
              </>
            ) : (
              <>
                {mode === "signup" && (
                  <label className="field">
                    <span>Username</span>
                    <input
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      minLength="3"
                      maxLength="36"
                      placeholder="Your unique crew name"
                      autoComplete="username"
                      required
                    />
                  </label>
                )}
                <label className="field">
                  <span>Email</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    required
                  />
                </label>
                {mode !== "reset" && (
                  <>
                    <div className="field">
                      <div className="field-label-row">
                        <label htmlFor="auth-password">Password</label>
                        {mode === "login" && (
                          <button
                            type="button"
                            onClick={() => setMode("reset")}
                          >
                            Forgot password?
                          </button>
                        )}
                      </div>
                      <div className="password-field">
                        <input
                          id="auth-password"
                          type={showPassword ? "text" : "password"}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          minLength="6"
                          placeholder="At least 6 characters"
                          autoComplete={
                            mode === "signup"
                              ? "new-password"
                              : "current-password"
                          }
                          required
                        />
                        <button
                          type="button"
                          aria-label={
                            showPassword ? "Hide password" : "Show password"
                          }
                          onClick={() => setShowPassword((v) => !v)}
                        >
                          {showPassword ? <EyeOff /> : <Eye />}
                        </button>
                      </div>
                    </div>
                    {mode === "signup" && (
                      <label className="field">
                        <span>Confirm password</span>
                        <input
                          type={showPassword ? "text" : "password"}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          minLength="6"
                          placeholder="Enter the same password again"
                          autoComplete="new-password"
                          required
                        />
                      </label>
                    )}
                    <div className="captcha-wrap">
                      <div className="captcha-label">
                        <ShieldCheck />
                        <span>
                          <strong>Security check</strong>
                          <small>Complete this once to continue.</small>
                        </span>
                      </div>
                      <HCaptcha
                        ref={captchaRef}
                        sitekey={HCAPTCHA_SITE_KEY}
                        host={web ? window.location.hostname : HCAPTCHA_HOST}
                        theme="dark"
                        onVerify={setCaptchaToken}
                        onExpire={() => setCaptchaToken("")}
                        onError={() => {
                          setCaptchaToken("");
                          setMessage(
                            "Captcha could not load. Check your connection, then try again.",
                          );
                        }}
                      />
                    </div>
                  </>
                )}
              </>
            )}
            {message && (
              <p className="form-message" role="status">
                {message}
              </p>
            )}
            <button className="button primary wide" disabled={busy}>
              {busy
                ? "Connecting…"
                : mode === "reset"
                  ? "Send reset email"
                  : mode === "mfa"
                    ? "Verify code"
                    : mode === "signup"
                      ? "Create account"
                      : "Sign in"}
            </button>
          </form>
          {(mode === "login" || mode === "signup") && (
            <div className="auth-provider-block">
              <div className="auth-provider-divider">
                <span>or continue securely</span>
              </div>
              <button
                className="button auth-google-button wide"
                type="button"
                disabled={busy}
                onClick={continueWithGoogle}
              >
                <span aria-hidden="true">G</span>
                Continue with Google
              </button>
              <small>
                Google handles its own sign-in. CrewDeck never receives your
                Google password.
              </small>
            </div>
          )}
          {(mode === "login" || mode === "signup") && (
            <div className="auth-links">
              <span>
                {mode === "signup"
                  ? "Already have an account? "
                  : "New to CrewDeck? "}
                <button
                  onClick={() =>
                    setMode(mode === "signup" ? "login" : "signup")
                  }
                >
                  {mode === "signup" ? "Sign in" : "Create account"}
                </button>
              </span>
            </div>
          )}
          {mode === "reset" && (
            <div className="auth-links">
              <span>
                Remembered your password?{" "}
                <button onClick={() => setMode("login")}>Sign in</button>
              </span>
            </div>
          )}
          {web ? (
            <footer className="auth-web-footer">
              <nav aria-label="Website">
                <a href="/Home.html"><ArrowLeft aria-hidden="true" /> Website</a>
                <a href="/CrewDeckDownload.html">Download CrewDeck</a>
                <a href="/Privacy.html" target="_blank" rel="noopener noreferrer">
                  Privacy Policy
                </a>
              </nav>
            </footer>
          ) : (
            <div className="auth-links auth-policy-link">
              <span>
                By using CrewDeck, you can review how your information is handled
                in the{" "}
                <button
                  type="button"
                  onClick={() => window.desktop.openExternal("https://cptspacedust.com/Privacy.html")}
                >
                  Privacy Policy
                </button>
                .
              </span>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
