import React, { useState, useEffect, Suspense, lazy } from "react";
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
} from "react-router-dom";
import Sidebar from "./components/Sidebar";
import AdminHeader from "./components/AdminHeader";
import { API_BASE_URL, fetchSuperSettings } from "./services/api";

import { AuthProvider, useAuth } from "./context/AuthContext";
import {
  NotificationProvider,
  useNotifications,
} from "./context/NotificationContext";
import { ConfirmProvider } from "./context/ConfirmContext";
import {
  AdminSettingsProvider,
  useAdminSettings,
} from "./context/AdminSettingsContext";
import { X } from "lucide-react";

const Dashboard = lazy(() => import("./pages/Dashboard"));
const Login = lazy(() => import("./pages/Login"));
const CustomerManager = lazy(() => import("./pages/CustomerManager"));
const Settings = lazy(() => import("./pages/Settings"));
const SystemNotifications = lazy(() => import("./pages/SystemNotifications"));
const POSInterface = lazy(() => import("./pages/POSInterface"));
const InventoryHub = lazy(() => import("./pages/InventoryHub"));
const SalesHub = lazy(() => import("./pages/SalesHub"));
const MarketingHub = lazy(() => import("./pages/MarketingHub"));
const SuperDashboard = lazy(() => import("./pages/super-user/SuperDashboard"));
const AdminControl = lazy(() => import("./pages/super-user/AdminControl"));
const SystemLogs = lazy(() => import("./pages/super-user/SystemLogs"));
const StaffChat = lazy(() => import("./pages/StaffChat"));
const AccountantDashboard = lazy(() => import("./pages/AccountantDashboard"));
const GlobalSettings = lazy(() => import("./pages/super-user/GlobalSettings"));
const PickupLocationManager = lazy(
  () => import("./pages/super-user/PickupLocationManager"),
);
const PickingWorkspace = lazy(() => import("./pages/PickingWorkspace"));
const PickerDashboard = lazy(() => import("./pages/PickerDashboard"));
const HelpCenter = lazy(() => import("./pages/HelpCenter"));
const CMSManager = lazy(() => import("./pages/CMSManager"));
const CategoryManager = lazy(() => import("./pages/CategoryManager"));
const SliderManager = lazy(() => import("./pages/SliderManager"));
const BroadcastHub = lazy(() => import("./pages/BroadcastHub"));

// ─── Toast Overlay ────────────────────────────────────────────────────────────
const AdminToasts = () => {
  const { toasts, removeToast } = useNotifications();
  return (
    <div className="admin-toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={"admin-toast tone-" + toast.type}>
          <span>{toast.text}</span>
          <button
            aria-label="Dismiss message"
            onClick={() => removeToast(toast.id)}
          >
            <X size={16} />
          </button>
        </div>
      ))}
    </div>
  );
};

// ─── Protected Layout (defined OUTSIDE App to stay stable across renders) ─────
const ProtectedLayout = ({ children, requireSuper = false }) => {
  const { isAuthenticated, user, logout, loading } = useAuth();
  const [isMaintenance, setIsMaintenance] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => {
    if (!navOpen) return;
    const previous = document.activeElement,
      panel = document.getElementById("admin-navigation"),
      workspace = document.querySelector(".admin-workspace");
    const overflow = document.body.style.overflow;
    if (workspace) workspace.inert = true;
    document.body.style.overflow = "hidden";
    panel?.querySelector("button,input,a")?.focus();
    const close = (e) => {
      if (e.key === "Escape") setNavOpen(false);
      if (e.key === "Tab") {
        const focusable = [...panel.querySelectorAll("a,button,input")].filter(
          (el) => el.getClientRects().length && !el.disabled,
        );
        const first = focusable[0],
          last = focusable.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    const resize = () => {
      if (innerWidth > 900) setNavOpen(false);
    };
    window.addEventListener("keydown", close);
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("keydown", close);
      window.removeEventListener("resize", resize);
      if (workspace) workspace.inert = false;
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, [navOpen]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const check = async () => {
      try {
        const data = await fetchSuperSettings();
        if (data && data.success) {
          if (data.data?.maintenanceMode && user?.role !== "super") {
            setIsMaintenance(true);
          }
        }
      } catch {
        /* Keep the current view during transient settings failures. */
      }
    };
    check();
  }, [isAuthenticated, user, logout]);

  // While auth context is loading from localStorage, show nothing (prevents flash)
  if (loading) return null;

  if (!isAuthenticated) return <Navigate to="/login" replace />;

  if (isMaintenance) {
    return (
      <div
        style={{
          height: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
          padding: "20px",
          background: "var(--bg-main)",
          color: "var(--text-main)",
        }}
      >
        <div style={{ fontSize: "64px", marginBottom: "24px" }}>🛠️</div>
        <h1 style={{ fontSize: "32px", fontWeight: 900, marginBottom: "16px" }}>
          System Maintenance
        </h1>
        <p
          style={{
            color: "var(--text-muted)",
            maxWidth: "500px",
            lineHeight: "1.6",
          }}
        >
          The administration panel is currently undergoing scheduled
          maintenance. Only Super Admins can access the dashboard at this time.
        </p>
        <button
          onClick={() => window.location.reload()}
          className="btn-primary"
          style={{ marginTop: "32px", padding: "12px 24px" }}
        >
          Retry Connection
        </button>
      </div>
    );
  }

  if (requireSuper && user?.role !== "super") {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="admin-layout">
      <a className="admin-skip-link" href="#admin-content">
        Skip to content
      </a>
      <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />
      <div className="admin-workspace">
        <AdminHeader
          navOpen={navOpen}
          onToggleNav={() => setNavOpen((v) => !v)}
        />
        <main id="admin-content" className="admin-main" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
};

const DashboardSwitcher = () => {
  const { user } = useAuth();
  if (user?.role === "picker") return <PickerDashboard />;
  if (user?.role === "accountant") return <AccountantDashboard />;
  return <Dashboard />;
};

const RouteLoader = ({ children }) => (
  <Suspense fallback={<div className="loading-state">Loading module...</div>}>
    {children}
  </Suspense>
);

// ─── App Content ─────────────────────────────────────────────────────────────
function AppContent() {
  const { siteName, primaryColor, fontFamily } = useAdminSettings();

  const [isDarkMode, setIsDarkMode] = useState(() => {
    const saved = localStorage.getItem("darkMode");
    return saved === "true";
  });

  // Apply the theme to the viewport and every nested scroll container.
  useEffect(() => {
    document.documentElement.classList.toggle("dark-mode", isDarkMode);
    if (isDarkMode) {
      document.body.classList.add("dark-mode");
    } else {
      document.body.classList.remove("dark-mode");
    }
  }, [isDarkMode]);

  // Apply site branding (Primary Color and Font)
  useEffect(() => {
    if (primaryColor) {
      document.documentElement.style.setProperty(
        "--primary-blue",
        primaryColor,
      );
      document.documentElement.style.setProperty(
        "--primary-blue-hover",
        `${primaryColor}CC`,
      );

      const hexToRgb = (hex) => {
        const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
        return result
          ? `${parseInt(result[1], 16)}, ${parseInt(result[2], 16)}, ${parseInt(result[3], 16)}`
          : "30, 58, 138";
      };
      document.documentElement.style.setProperty(
        "--primary-blue-rgb",
        hexToRgb(primaryColor),
      );
    }

    if (fontFamily) {
      document.documentElement.style.setProperty("--font-main", fontFamily);
      document.body.style.fontFamily = `'${fontFamily}', sans-serif`;
    }

    if (siteName) {
      document.title = `${siteName} | Admin Panel`;
    }
  }, [primaryColor, fontFamily, siteName]);

  // Remove local legacy theme sync
  useEffect(() => {
    document.body.classList.add("admin-refresh");
    document.body.classList.remove(
      "theme-yellow",
      "theme-green",
      "theme-purple",
    );
  }, []);

  // Storage change listener only needs to care about Dark Mode now
  useEffect(() => {
    const handleStorageChange = () => {
      const saved = localStorage.getItem("darkMode");
      if (saved !== null) setIsDarkMode(saved === "true");
    };
    window.addEventListener("storage", handleStorageChange);
    window.addEventListener("themeChange", handleStorageChange);
    return () => {
      window.removeEventListener("storage", handleStorageChange);
      window.removeEventListener("themeChange", handleStorageChange);
    };
  }, []);

  const { logout, isAuthenticated } = useAuth();
  const { addToast } = useNotifications();

  // passive session expiry listener (401 from API)
  useEffect(() => {
    const handleUnauthorized = () => {
      // Only trigger session expiry if we were actually logged in
      // and NOT already on the login page
      if (isAuthenticated && window.location.pathname !== "/login") {
        logout();
        addToast("Session expired. Please log in again.", "warning");
      }
    };
    window.addEventListener("auth_unauthorized", handleUnauthorized);
    return () =>
      window.removeEventListener("auth_unauthorized", handleUnauthorized);
  }, [isAuthenticated, logout, addToast]);

  return (
    <Router basename="/admin">
      <Routes>
        <Route
          path="/login"
          element={
            <RouteLoader>
              <Login />
            </RouteLoader>
          }
        />

        <Route
          path="/"
          element={
            <ProtectedLayout>
              <RouteLoader>
                <DashboardSwitcher />
              </RouteLoader>
            </ProtectedLayout>
          }
        />

        <Route
          path="/catalog"
          element={
            <ProtectedLayout>
              <RouteLoader>
                <InventoryHub />
              </RouteLoader>
            </ProtectedLayout>
          }
        />
        <Route
          path="/categories"
          element={
            <ProtectedLayout>
              <RouteLoader>
                <CategoryManager />
              </RouteLoader>
            </ProtectedLayout>
          }
        />
        <Route
          path="/sales"
          element={
            <ProtectedLayout>
              <RouteLoader>
                <SalesHub />
              </RouteLoader>
            </ProtectedLayout>
          }
        />
        <Route
          path="/marketing"
          element={
            <ProtectedLayout>
              <RouteLoader>
                <MarketingHub />
              </RouteLoader>
            </ProtectedLayout>
          }
        />
        <Route
          path="/sliders"
          element={
            <ProtectedLayout>
              <RouteLoader>
                <SliderManager />
              </RouteLoader>
            </ProtectedLayout>
          }
        />
        <Route
          path="/broadcast"
          element={
            <ProtectedLayout>
              <RouteLoader>
                <BroadcastHub />
              </RouteLoader>
            </ProtectedLayout>
          }
        />

        <Route
          path="/pos"
          element={
            <ProtectedLayout>
              <RouteLoader>
                <POSInterface />
              </RouteLoader>
            </ProtectedLayout>
          }
        />
        <Route
          path="/customers"
          element={
            <ProtectedLayout>
              <RouteLoader>
                <CustomerManager />
              </RouteLoader>
            </ProtectedLayout>
          }
        />
        <Route path="/picking" element={<ProtectedLayout><RouteLoader><PickingWorkspace/></RouteLoader></ProtectedLayout>}/>
        <Route
          path="/reports"
          element={
            <ProtectedLayout>
              <RouteLoader>
                <AccountantDashboard />
              </RouteLoader>
            </ProtectedLayout>
          }
        />
        <Route
          path="/notifications"
          element={
            <ProtectedLayout>
              <RouteLoader>
                <SystemNotifications />
              </RouteLoader>
            </ProtectedLayout>
          }
        />
        <Route
          path="/help"
          element={
            <ProtectedLayout>
              <RouteLoader>
                <HelpCenter />
              </RouteLoader>
            </ProtectedLayout>
          }
        />
        <Route
          path="/cms"
          element={
            <ProtectedLayout>
              <RouteLoader>
                <CMSManager />
              </RouteLoader>
            </ProtectedLayout>
          }
        />
        <Route
          path="/settings"
          element={
            <ProtectedLayout>
              <RouteLoader>
                <Settings />
              </RouteLoader>
            </ProtectedLayout>
          }
        />

        <Route
          path="/super/dashboard"
          element={
            <ProtectedLayout requireSuper>
              <RouteLoader>
                <SuperDashboard />
              </RouteLoader>
            </ProtectedLayout>
          }
        />
        <Route
          path="/super/admins"
          element={
            <ProtectedLayout requireSuper>
              <RouteLoader>
                <AdminControl />
              </RouteLoader>
            </ProtectedLayout>
          }
        />

        <Route
          path="/super/logs"
          element={
            <ProtectedLayout requireSuper>
              <RouteLoader>
                <SystemLogs />
              </RouteLoader>
            </ProtectedLayout>
          }
        />
        <Route
          path="/super/settings"
          element={
            <ProtectedLayout requireSuper>
              <RouteLoader>
                <GlobalSettings />
              </RouteLoader>
            </ProtectedLayout>
          }
        />
        <Route
          path="/super/pickup-locations"
          element={
            <ProtectedLayout requireSuper>
              <RouteLoader>
                <PickupLocationManager />
              </RouteLoader>
            </ProtectedLayout>
          }
        />

        <Route
          path="/staff-chat"
          element={
            <ProtectedLayout>
              <RouteLoader>
                <StaffChat />
              </RouteLoader>
            </ProtectedLayout>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Router>
  );
}

// ─── App ──────────────────────────────────────────────────────────────────────
function App() {
  return (
    <AuthProvider>
      <AdminSettingsProvider>
        <NotificationProvider>
          <ConfirmProvider>
            <AdminToasts />
            <AppContent />
          </ConfirmProvider>
        </NotificationProvider>
      </AdminSettingsProvider>
    </AuthProvider>
  );
}

export default App;
