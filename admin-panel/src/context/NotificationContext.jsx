/* @refresh reload */
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
} from "react";
import { adminToolRequest } from "../services/api";
import { useAuth } from "./AuthContext";
const NotificationContext = createContext();
export const useNotifications = () => useContext(NotificationContext);
export function NotificationProvider({ children }) {
  const { user, isAuthenticated, pinSession } = useAuth(),
    unlocked = pinSession?.state === "unlocked",
    owner = isAuthenticated && unlocked && user ? `staff:${user.id}:${user.role}` : null;
  const [snapshot, setSnapshot] = useState({
      owner: null,
      items: [],
      unread: 0,
    }),
    [toasts, setToasts] = useState([]),
    [error, setError] = useState("");
  const ownerRef = useRef(owner),
    generation = useRef(0);
  ownerRef.current = owner;
  const notifications = useMemo(
    () => (snapshot.owner === owner ? snapshot.items : []),
    [snapshot, owner],
  );
  const removeToast = useCallback(
    (id) => setToasts((list) => list.filter((x) => x.id !== id)),
    [],
  );
  const addToast = useCallback(
    (text, type = "info") => {
      const id = crypto.randomUUID();
      setToasts((list) => [...list.slice(-3), { id, text, type }]);
      setTimeout(() => removeToast(id), 4500);
    },
    [removeToast],
  );
  const refresh = useCallback(async () => {
    if (!owner || !isAuthenticated || !unlocked) return;
    const run = ++generation.current;
    try {
      const result = await adminToolRequest(
        "/get_notifications.php?admin=true",
      );
      if (run !== generation.current || ownerRef.current !== owner) return;
      setSnapshot({
        owner,
        items: result.data.map((n) => ({
          id: n.id,
          text: n.message,
          title: n.title,
          time: n.created_at,
          read: Boolean(Number(n.is_read)),
          type: n.type,
        })),
        unread:
          result.meta?.unread_count ??
          result.data.filter((n) => !Number(n.is_read)).length,
      });
      setError("");
    } catch (e) {
      if (run === generation.current && ownerRef.current === owner) {
        setSnapshot({owner,items:[],unread:0});setError(e.message);
      }
    }
  }, [owner, isAuthenticated, unlocked]);
  useEffect(() => {
    const token = generation;
    token.current++;
    if (!isAuthenticated || !unlocked) return;
    Promise.resolve().then(refresh);
    const timer = setInterval(refresh, 30000);
    const focus = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", focus);
    window.addEventListener("online", focus);
    return () => {
      token.current++;
      clearInterval(timer);
      window.removeEventListener("focus", focus);
      window.removeEventListener("online", focus);
    };
  }, [refresh, isAuthenticated, unlocked]);
  const act = useCallback(
    async (action, body) => {
      try {
        await adminToolRequest("/get_notifications.php?action=" + action, body);
        await refresh();
        return true;
      } catch (e) {
        addToast(e.message, "error");
        return false;
      }
    },
    [refresh, addToast],
  );
  const markAsRead = useCallback(
    (id) => act("mark_read", { id: Number(id) }),
    [act],
  );
  const markAllAsRead = useCallback(() => {
    const through_id = Math.max(0, ...notifications.map((n) => Number(n.id)));
    return through_id
      ? act("mark_all_read", { through_id })
      : Promise.resolve(true);
  }, [notifications, act]);
  const deleteNotification = useCallback(
    (id) => act("dismiss", { id: Number(id) }),
    [act],
  );
  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount: snapshot.owner === owner ? snapshot.unread : 0,
        error,
        refresh,
        markAsRead,
        markAllAsRead,
        deleteNotification,
        toasts,
        addToast,
        removeToast,
        addNotification: addToast,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}
