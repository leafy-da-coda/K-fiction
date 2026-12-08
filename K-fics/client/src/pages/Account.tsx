import { FormEvent, useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowLeft, ArrowRight, LockKeyhole, Mail } from "lucide-react";
import { SiteShell } from "@/components/SiteShell";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { useAuth } from "@/_core/hooks/useAuth";

type Mode = "signin" | "signup" | "forgot" | "reset";

export default function AccountPage() {
  const auth = useAuth();
  const [, navigate] = useLocation();
  const [mode, setMode] = useState<Mode>(new URLSearchParams(window.location.search).get("reset") === "1" ? "reset" : "signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (auth.isAuthenticated && mode === "signin") {
      const target = sessionStorage.getItem("kfics-after-login") || "/";
      sessionStorage.removeItem("kfics-after-login");
      navigate(target);
    }
  }, [auth.isAuthenticated, mode, navigate]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true); setMessage(""); setError("");
    try {
      if (mode === "signup") {
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim(), password,
          options: { data: { display_name: name.trim() || email.split("@")[0] }, emailRedirectTo: `${window.location.origin}/account` },
        });
        if (authError) throw authError;
        if (data.session) {
          const target = sessionStorage.getItem("kfics-after-login") || "/";
          sessionStorage.removeItem("kfics-after-login"); navigate(target);
        } else {
          setMessage("Account started. If email confirmation is enabled, check your inbox to confirm your address before signing in.");
          setMode("signin");
        }
      } else if (mode === "signin") {
        const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (authError) throw authError;
        const target = sessionStorage.getItem("kfics-after-login") || "/";
        sessionStorage.removeItem("kfics-after-login"); navigate(target);
      } else if (mode === "forgot") {
        const { error: authError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/account?reset=1`,
        });
        if (authError) throw authError;
        setMessage("If that email has a K-fics account, a password reset link is on its way.");
      } else {
        const { error: authError } = await supabase.auth.updateUser({ password });
        if (authError) throw authError;
        setMessage("Your password has been updated."); setPassword(""); setMode("signin");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong. Please try again.");
    } finally { setBusy(false); }
  };

  const title = mode === "signup" ? "Join K-fics." : mode === "forgot" ? "Reset your password." : mode === "reset" ? "Choose a new password." : "Good to have you back.";
  const submitLabel = mode === "signup" ? "Create account" : mode === "forgot" ? "Send reset link" : mode === "reset" ? "Save new password" : "Sign in";

  return <SiteShell><div className="auth-wall account-card">
    <div className="auth-wall-icon"><LockKeyhole size={24}/></div>
    <span className="section-kicker">YOUR K-FICS ACCOUNT</span>
    <h1>{title}</h1>
    {!supabaseConfigured ? <p>Supabase connection settings are missing. Add the project URL and publishable key in the app's environment settings.</p> : <>
      <p>{mode === "signup" ? "Create a free account to write, publish, and save stories." : mode === "forgot" ? "Enter the email address on your account." : mode === "reset" ? "Use at least 8 characters for your new password." : "Sign in to write stories and keep your library saved."}</p>
      <form onSubmit={submit} className="account-form">
        {mode === "signup" && <label className="field-label">Display name<input autoComplete="nickname" maxLength={60} value={name} onChange={e=>setName(e.target.value)} placeholder="How readers will know you"/></label>}
        {mode !== "reset" && <label className="field-label">Email address<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com"/></label>}
        {mode !== "forgot" && <label className="field-label">{mode === "reset" ? "New password" : "Password"}<input type="password" autoComplete={mode === "signup" || mode === "reset" ? "new-password" : "current-password"} minLength={8} required value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 8 characters"/></label>}
        {error && <p className="account-error" role="alert">{error}</p>}
        {message && <p className="account-message" role="status">{message}</p>}
        <button className="button button-coral account-submit" disabled={busy} type="submit"><Mail size={16}/>{busy ? "Please wait…" : submitLabel}<ArrowRight size={16}/></button>
      </form>
      <div className="account-links">
        {mode === "signin" && <><button onClick={()=>{setMode("signup");setError("");setMessage("");}}>Create a new account</button><button onClick={()=>{setMode("forgot");setError("");setMessage("");}}>Forgot password?</button></>}
        {mode === "signup" && <button onClick={()=>{setMode("signin");setError("");setMessage("");}}>Already have an account? Sign in</button>}
        {mode === "forgot" && <button onClick={()=>{setMode("signin");setError("");setMessage("");}}>Back to sign in</button>}
        {mode === "reset" && <button onClick={()=>{setMode("signin");setError("");setMessage("");}}>Back to sign in</button>}
      </div>
    </>}
    <Link className="text-link" href="/"><ArrowLeft size={14}/> Back to K-fics</Link>
  </div></SiteShell>;
}
