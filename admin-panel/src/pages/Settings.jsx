import React, { useEffect, useState } from "react";
import { Moon, User, Lock, ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import { PinForm } from "../components/AdminPinGate";
import { useAuth } from "../context/AuthContext";
export default function Settings() {
  const { user, pinRequest, lockWorkspace, pinSession } = useAuth();
  const [devicePassword,setDevicePassword]=useState(''),[deviceBusy,setDeviceBusy]=useState(false);
  const [pinEditor, setPinEditor] = useState(false),
    [pinNotice, setPinNotice] = useState("");
  const [dark, setDark] = useState(
    () => localStorage.getItem("darkMode") === "true",
  );
  useEffect(() => {
    const sync = () => setDark(localStorage.getItem("darkMode") === "true");
    window.addEventListener("themeChange", sync);
    return () => window.removeEventListener("themeChange", sync);
  }, []);
  const toggle = () => {
    const next = !dark;
    setDark(next);
    localStorage.setItem("darkMode", JSON.stringify(next));
    window.dispatchEvent(new Event("themeChange"));
  };
  return (
    <div style={{ maxWidth: 820 }}>
      <header className="admin-page-heading">
        <div>
          <span className="admin-eyebrow">Your workspace</span>
          <h1>Preferences</h1>
          <p>Account details and the way you like to work.</p>
        </div>
      </header>
      <section className="admin-settings-section">
        <header>
          <h2>
            <User size={17} /> Your account
          </h2>
          <p>Your staff access is managed by your store administrator.</p>
        </header>
        <div className="admin-policy-grid">
          <div>
            <span>Name</span>
            <strong>{user?.name || "—"}</strong>
          </div>
          <div>
            <span>Email</span>
            <strong>{user?.email || "—"}</strong>
          </div>
          <div>
            <span>Role</span>
            <strong style={{ textTransform: "capitalize" }}>
              {user?.role?.replaceAll("_", " ") || "—"}
            </strong>
          </div>
        </div>
      </section>
      <section className="admin-settings-section">
        <header>
          <h2>
            <Moon size={17} /> Appearance
          </h2>
          <p>Saved immediately on this device.</p>
        </header>
        <label className="admin-setting-toggle">
          <span>
            <strong>Dark mode</strong>
            <small>Use a darker workspace when it’s more comfortable.</small>
          </span>
          <input
            aria-label="Dark mode"
            role="switch"
            type="checkbox"
            checked={dark}
            onChange={toggle}
          />
        </label>
        <p className="admin-setting-note">
          Store branding and typography stay consistent across the application.
        </p>
      </section>
      <section className="admin-settings-section">
        <header>
          <h2>
            <Lock size={17} /> Account security
          </h2>
          <p>Password and session policies are enforced by the server.</p>
        </header>
        <p>
          Seven-hour sessions. Your personal PIN is required after {pinSession?.shared_device?'5':'30'} minutes of inactivity.
        </p>
        <div className="tool-inline-actions">
          <button className="btn" onClick={() => setPinEditor((v) => !v)}>
            Change personal PIN
          </button>
          <button
            className="btn"
            onClick={() =>
              lockWorkspace().catch((e) => setPinNotice(e.message))
            }
          >
            Lock workspace now
          </button>
        </div>
        <div className="tool-note"><h3>Shared workstation protection</h3><p>Use a five-minute inactivity lock on shared devices. Configure the operating system to lock the screen too.</p><label>Current password<input type="password" autoComplete="current-password" value={devicePassword} disabled={deviceBusy} onChange={e=>setDevicePassword(e.target.value)}/></label><button className="btn" disabled={!devicePassword||deviceBusy} onClick={async()=>{setDeviceBusy(true);try{await pinRequest({action:'shared_device',shared:!pinSession?.shared_device,password:devicePassword});setDevicePassword('');setPinNotice('Device inactivity lock updated.');}catch(e){setPinNotice(e.message);}finally{setDeviceBusy(false);}}}>{pinSession?.shared_device?'Use standard 30-minute lock':'Enable five-minute shared-device lock'}</button></div>
        {pinEditor && (
          <PinForm
            mode="change"
            onCancel={() => setPinEditor(false)}
            onSubmit={async (body) => {
              await pinRequest(body);
              setPinEditor(false);
              setPinNotice("Personal PIN changed. Other sessions will lock.");
            }}
          />
        )}
        {pinNotice && <p role="status">{pinNotice}</p>}
        <p
          className="admin-setting-note"
          style={{ marginTop: 0, paddingTop: 0, border: 0 }}
        >
          Contact your administrator if you need help restoring account access
          or changing staff permissions.
        </p>
        {user?.role === "super" && (
          <Link className="admin-text-link" to="/super/admins">
            Manage staff access <ArrowUpRight size={14} />
          </Link>
        )}
      </section>
    </div>
  );
}
