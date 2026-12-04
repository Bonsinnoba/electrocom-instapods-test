import React, {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  createContext,
} from "react";
import { API_BASE_URL, setGlobalAccessToken } from "../services/api";
import AdminPinGate from "../components/AdminPinGate";
const AuthContext = createContext();
export const useAuth = () => useContext(AuthContext);
const SAVED_USER = "ehub_user";
export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null),
    [accessToken, setAccessToken] = useState(null),
    [loading, setLoading] = useState(true),
    [session, setSession] = useState(null),
    [sessionError, setSessionError] = useState(""),
    [isRefreshing, setIsRefreshing] = useState(false);
  const authEpoch = useRef(0);
  const tokenRef = useRef(null),
    sessionRef = useRef(null),
    refreshRef = useRef(null),
    lastInput = useRef(0),
    lastPing = useRef(0),
    localIdle = useRef(Date.now());
  const applySession = useCallback((value) => {
    if (
      !value ||
      !["unlocked", "locked", "setup_required"].includes(value.state)
    )
      return;
    const skew = Number(value.server_time) - Date.now();
    const normalized = {
      ...value,
      expires_at: Number(value.expires_at) - skew,
      lock_at: Number(value.lock_at) - skew,
    };
    sessionRef.current = normalized;
    setSession(normalized);
  }, []);
  const applyToken = useCallback((value) => {
    tokenRef.current = value;
    setAccessToken(value);
    setGlobalAccessToken(value);
  }, []);
  const clear = useCallback(() => {
    authEpoch.current++;
    applyToken(null);
    setUser(null);
    setSession(null);
    sessionRef.current = null;
    localStorage.removeItem(SAVED_USER);
  }, [applyToken]);
  const refreshAccessToken = useCallback(async () => {
    if (refreshRef.current) return refreshRef.current;
    const epoch = authEpoch.current;
    const renew = async () => {
      if (epoch !== authEpoch.current) {
        refreshRef.current = null;
        return null;
      }
      setIsRefreshing(true);
      try {
        const r = await fetch(API_BASE_URL + "/refresh.php", {
          method: "POST",
          credentials: "include",
          headers: { "X-App-ID": "admin" },
        });
        if (epoch !== authEpoch.current) return null;
        if (r.status === 401 || r.status === 403) {
          clear();
          return null;
        }
        const data = await r.json();
        if (!r.ok || !data.success)
          throw Error(data.message || "Session renewal failed.");
        if (epoch !== authEpoch.current) return null;
        applyToken(data.data.access_token);
        applySession(data.data.admin_session);
        if (data.data.user)
          setUser((previous) => {
            const current = { ...previous, ...data.data.user };
            try {
              localStorage.setItem(SAVED_USER, JSON.stringify(current));
            } catch {
              /* Session identity remains in memory. */
            }
            return current;
          });
        return data.data.access_token;
      } catch {
        setSessionError(
          "Unable to verify your session. Check your connection and retry.",
        );
        return null;
      } finally {
        setIsRefreshing(false);
        refreshRef.current = null;
      }
    };
    refreshRef.current = navigator.locks
      ? navigator.locks.request("electrocom-admin-refresh", renew)
      : renew();
    return refreshRef.current;
  }, [applySession, applyToken, clear]);
  const pinRequest = useCallback(
    async (body) => {
      const epoch = authEpoch.current;
      const request = () =>
        fetch(API_BASE_URL + "/admin_pin.php", {
          method: body ? "POST" : "GET",
          credentials: "include",
          headers: {
            "X-App-ID": "admin",
            Authorization: "Bearer " + tokenRef.current,
            "Content-Type": "application/json",
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
      let r = await request();
      if (epoch !== authEpoch.current) throw Error("Session changed.");
      if (r.status === 401) {
        if (!(await refreshAccessToken()))
          throw Error("Sign in again to continue.");
        r = await request();
      }
      const data = await r.json();
      if (r.status === 401 || r.status === 403) {
        clear();
        throw Error(data.message || "Sign in again.");
      }
      if (
        data.code === "ADMIN_PIN_LOCKED" ||
        data.code === "ADMIN_PIN_SETUP_REQUIRED"
      ) {
        const state =
          data.code === "ADMIN_PIN_SETUP_REQUIRED"
            ? "setup_required"
            : "locked";
        sessionRef.current = { ...sessionRef.current, state };
        setSession(sessionRef.current);
      }
      if (!r.ok || !data.success)
        throw Error(data.message || "Unable to verify your PIN.");
      if (epoch !== authEpoch.current)
        throw Error("Session changed. Sign in again.");
      applySession(data.data);
      setSessionError("");
      return data.data;
    },
    [applySession, clear, refreshAccessToken],
  );
  const checkSession = useCallback(async () => {
    try {
      await pinRequest();
    } catch (e) {
      setSessionError(e.message);
    }
  }, [pinRequest]);
  const logout = useCallback(async () => {
    const token = tokenRef.current;
    clear();
    localStorage.setItem("ehub_admin_signout", String(Date.now()));
    try {
      await fetch(API_BASE_URL + "/logout.php", {
        method: "POST",
        credentials: "include",
        headers: {
          "X-App-ID": "admin",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
      });
    } catch {
      /* Cookie/session still expire at the server's fixed deadline. */
    }
  }, [clear]);
  const login = useCallback(
    (token, nextUser, metadata) => {
      applyToken(token);
      setUser(nextUser);
      setSessionError("");
      localStorage.setItem(SAVED_USER, JSON.stringify(nextUser));
      localIdle.current = Date.now();
      lastPing.current = 0;
      if (metadata) applySession(metadata);
      else {
        sessionRef.current = null;
        setSession(null);
        checkSession();
      }
    },
    [applyToken, applySession, checkSession],
  );
  useEffect(() => {
    let active = true;
    (async () => {
      const saved = localStorage.getItem(SAVED_USER);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          setUser(parsed);
          const token = await refreshAccessToken();
          if (token && active) await checkSession();
        } catch {
          clear();
        }
      }
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [refreshAccessToken, checkSession, clear]);
  // Input-triggered heartbeats only. Polling and refresh never call the activity action.
  useEffect(() => {
    if (!accessToken) return;
    const input = (e) => {
      if (
        !e.isTrusted ||
        document.visibilityState !== "visible" ||
        sessionRef.current?.state !== "unlocked"
      )
        return;
      const now = Date.now();
      if (now - localIdle.current >= 1800000) {
        sessionRef.current = { ...sessionRef.current, state: "locked" };
        setSession(sessionRef.current);
        return;
      }
      localIdle.current = now;
      lastInput.current = now;
      try {
        localStorage.setItem("ehub_admin_input", String(now));
      } catch {
        /* In-tab tracking remains active. */
      }
      if (now - lastPing.current >= 60000) {
        lastPing.current = now;
        pinRequest({ action: "activity" }).catch(() => checkSession());
      }
    };
    const events = ["pointerdown", "keydown", "wheel", "touchstart"];
    events.forEach((name) =>
      window.addEventListener(name, input, { passive: true }),
    );
    const storage = (e) => {
      if (e.key === "ehub_admin_signout") clear();
      if (
        e.key === "ehub_admin_input" &&
        Number(e.newValue) > localIdle.current
      )
        localIdle.current = Number(e.newValue);
      if (e.key === "ehub_admin_pin_changed") checkSession();
    };
    window.addEventListener("storage", storage);
    const timer = setInterval(() => {
      const current = sessionRef.current;
      if (!current) return;
      const now = Date.now();
      if (now >= current.expires_at) {
        logout();
        return;
      }
      if (
        current.state === "unlocked" &&
        (now - localIdle.current >= 1800000 || now >= current.lock_at)
      ) {
        sessionRef.current = { ...current, state: "locked" };
        setSession(sessionRef.current);
        pinRequest({ action: "lock" }).catch(() => {});
      }
    }, 1000);
    const poll = setInterval(checkSession, 60000);
    const visible = () => {
      if (document.visibilityState === "visible") checkSession();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      events.forEach((name) => window.removeEventListener(name, input));
      window.removeEventListener("storage", storage);
      clearInterval(timer);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [accessToken, pinRequest, checkSession, clear, logout]);
  useEffect(() => {
    if (!accessToken) return;
    let exp;
    try {
      exp = JSON.parse(
        atob(accessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
      ).exp;
    } catch {
      return;
    }
    const timer = setTimeout(
      refreshAccessToken,
      Math.max(1000, exp * 1000 - Date.now() - 90000),
    );
    return () => clearTimeout(timer);
  }, [accessToken, refreshAccessToken]);
  useEffect(() => {
    const unauthorized = () => refreshAccessToken();
    const closed=e=>{if(e.detail?.authorization===`Bearer ${tokenRef.current}`)clear();};
    const locked = (e) => {
      const state =
        e.detail?.code === "ADMIN_PIN_SETUP_REQUIRED"
          ? "setup_required"
          : "locked";
      sessionRef.current = { ...sessionRef.current, state };
      setSession(sessionRef.current);
    };
    window.addEventListener("auth_unauthorized", unauthorized);
    window.addEventListener("staff_access_closed",closed);
    window.addEventListener("admin_pin_required", locked);
    return () => {
      window.removeEventListener("auth_unauthorized", unauthorized);
      window.removeEventListener("staff_access_closed",closed);
      window.removeEventListener("admin_pin_required", locked);
    };
  }, [refreshAccessToken,clear]);
  const completePin = async (body) => {
    const data = await pinRequest(body);
    localIdle.current = Date.now();
    lastPing.current = Date.now();
    localStorage.setItem("ehub_admin_pin_changed", String(Date.now()));
    return data;
  };
  const locked = !!accessToken && (!session || session.state !== "unlocked");
  return (
    <AuthContext.Provider
      value={{
        user,
        accessToken,
        isAuthenticated: !!accessToken,
        loading,
        isRefreshing,
        login,
        logout,
        refreshAccessToken,
        checkAuth: checkSession,
        pinSession: session,
        pinRequest: completePin,
        lockWorkspace: () => pinRequest({ action: "lock" }),
      }}
    >
      {children}
      {locked && (
        <AdminPinGate
          state={session?.state || "checking"}
          user={user}
          error={sessionError}
          onSubmit={completePin}
          onRetry={checkSession}
          onLogout={logout}
        />
      )}
    </AuthContext.Provider>
  );
};
