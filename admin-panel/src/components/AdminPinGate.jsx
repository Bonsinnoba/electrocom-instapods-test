import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LockKeyhole } from "lucide-react";
export function PinForm({ mode, onSubmit, onCancel }) {
  const [pin, setPin] = useState(""),
    [confirm, setConfirm] = useState(""),
    [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const creating = mode !== "unlock";
  const save = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await onSubmit({
        action: mode,
        pin,
        ...(creating ? { confirm_pin: confirm, password } : {}),
      });
      setPin("");
      setConfirm("");
      setPassword("");
    } catch (e) {
      setError(e.message);
      setPin("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="admin-pin-form" onSubmit={save}>
      {error && (
        <div className="tool-error" role="alert">
          {error}
        </div>
      )}
      {creating && (
        <label>
          Account password
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            disabled={busy}
          />
        </label>
      )}
      <label>
        {creating ? "New six-digit PIN" : "Six-digit PIN"}
        <input
          type="password"
          inputMode="numeric"
          pattern="[0-9]{6}"
          minLength={6}
          maxLength={6}
          autoComplete="off"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ""))}
          required
          disabled={busy}
        />
      </label>
      {creating && (
        <label>
          Confirm six-digit PIN
          <input
            type="password"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            autoComplete="off"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value.replace(/[^0-9]/g, ""))}
            required
            disabled={busy}
          />
        </label>
      )}
      <button
        className="btn btn-primary"
        disabled={
          busy ||
          pin.length !== 6 ||
          (creating && (confirm !== pin || !password))
        }
      >
        {busy
          ? "Verifying..."
          : creating
            ? "Save personal PIN"
            : "Unlock workspace"}
      </button>
      {onCancel && (
        <button
          type="button"
          className="btn"
          onClick={onCancel}
          disabled={busy}
        >
          Cancel
        </button>
      )}
    </form>
  );
}
export default function AdminPinGate({
  state,
  user,
  error,
  onSubmit,
  onRetry,
  onLogout,
}) {
  const [reset, setReset] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    document.body.classList.add("admin-pin-locked");
    const root = document.getElementById("root"),
      previous = root?.inert;
    if (root) root.inert = true;
    box.current?.querySelector("input,button")?.focus();
    return () => {
      document.body.classList.remove("admin-pin-locked");
      if (root) root.inert = previous;
    };
  }, []);
  useEffect(() => setReset(false), [state]);
  useEffect(() => {
    box.current?.querySelector("input,button")?.focus();
  }, [state, reset]);
  const mode =
    state === "setup_required" ? "setup" : reset ? "change" : "unlock";
  return createPortal(
    <div className="admin-pin-gate">
      <section
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pin-heading"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Tab") {
            const els = [
              ...box.current.querySelectorAll("input,button"),
            ].filter((x) => !x.disabled);
            if (e.shiftKey && document.activeElement === els[0]) {
              e.preventDefault();
              els.at(-1)?.focus();
            } else if (!e.shiftKey && document.activeElement === els.at(-1)) {
              e.preventDefault();
              els[0]?.focus();
            }
          }
        }}
      >
        <LockKeyhole size={28} />
        <span className="admin-eyebrow">ElectroCom staff workspace</span>
        <h1 id="pin-heading">
          {state === "checking"
            ? "Verifying your session"
            : state === "setup_required"
              ? "Create your personal PIN"
              : reset
                ? "Reset your PIN"
                : "Workspace locked"}
        </h1>
        <p>
          {user?.name}
          {user?.email ? " / " + user.email : ""}
        </p>
        <p>
          {state === "setup_required"
            ? "Set a six-digit PIN to protect your workspace after 30 minutes of inactivity."
            : reset
              ? "Verify your account password and choose a new PIN. Other sessions will lock."
              : "Enter your personal PIN to resume. Your open work stays in this tab."}
        </p>
        {error && (
          <div className="tool-error" role="alert">
            {error}
          </div>
        )}
        {state === "checking" ? (
          <button className="btn" onClick={onRetry}>
            Retry session check
          </button>
        ) : (
          <PinForm key={mode} mode={mode} onSubmit={onSubmit} />
        )}
        <div className="admin-pin-links">
          {state === "locked" && (
            <button className="btn" onClick={() => setReset((v) => !v)}>
              {reset ? "Use existing PIN" : "Forgot PIN? Verify password"}
            </button>
          )}
          <button className="btn" onClick={onLogout}>
            Sign out
          </button>
        </div>
        <small>
          Password sign-in is required again seven hours after login. PIN
          attempts are limited.
        </small>
      </section>
    </div>,
    document.body,
  );
}
