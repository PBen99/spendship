import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, ApiError, clearApiCache, isNetworkFailure, openDeviceCopy, type User } from "./api";
import { deviceDelete, deviceGet, deviceSet } from "./device";
import { forgetUser, openPending, syncNow } from "./sync";
import { disablePush } from "./notifications";

type AuthState = {
  user: User | null;
  loading: boolean;
  setUser: (user: User | null) => void;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

/**
 * Spec 004: the device keeps the signed-in user's data. Another user's data is deleted before a new
 * user's is opened, so nobody sees what the previous user left on the device.
 */
async function openDevice(user: User) {
  const previous = await deviceGet<User>("user");
  if (previous && previous.id !== user.id) await forgetUser(previous.id);
  if (JSON.stringify(previous) !== JSON.stringify(user)) await deviceSet("user", user);
  await Promise.all([openDeviceCopy(user.id), openPending(user.id)]);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const res = await api<{ user: User }>("/api/me");
        await openDevice(res.user);
        setUserState(res.user);
        void syncNow();
      } catch (err) {
        // Offline: the user signed in last on this device opens the app from what the device keeps.
        const stored = isNetworkFailure(err) ? await deviceGet<User>("user") : undefined;
        if (stored) {
          await openDevice(stored);
          setUserState(stored);
        } else {
          if (!(err instanceof ApiError)) console.error(err);
          setUserState(null);
        }
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // Signing in shows Home at once; the device copy opens alongside. A session that ended (null) keeps
  // what the device has, so pending expenses sync after the same user signs in again.
  const setUser = useCallback((next: User | null) => {
    setUserState(next);
    if (next) void openDevice(next).then(() => syncNow());
  }, []);

  const signOut = useCallback(async () => {
    // Spec 010: this device stops getting the user's pushes.
    await disablePush().catch(() => {});
    await api("/api/auth/signout", { method: "POST" });
    const stored = await deviceGet<User>("user");
    clearApiCache();
    if (stored) await forgetUser(stored.id);
    await deviceDelete("user");
    setUserState(null);
  }, []);

  return <AuthContext.Provider value={{ user, loading, setUser, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
