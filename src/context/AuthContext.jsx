/**
 * Login / logout state shared by every page, using the API's sign-in routes (M3).
 *   const { currentUser, authChecking, login, logout, register } = useAuth();
 *
 * - login(email, password) resolves to the user, or null if the email or password
 *   is wrong. Other problems (server down, ...) throw an ApiError.
 * - register(form) resolves to the new user (already signed in), or throws an
 *   ApiError (status 409 when the email is already used).
 * - The token and the signed-in user are saved in localStorage, so a page refresh
 *   keeps you signed in until the token expires (the API's tokens last 1 hour).
 *
 * API used:
 *   POST /api/auth/register  { name, email, password }  -> 201 { data: { token, user } }
 *   POST /api/auth/login     { email, password }        -> 200 { data: { token, user } }
 *   GET  /api/auth/me        (optional) refreshes the saved user's details if the API has it
 */
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, getToken, setToken, setUnauthorizedHandler } from "../api/client";
import { useData } from "./DataContext";

const AuthContext = createContext(null);
const USER_KEY = "mars-user";

// Accept { data: { token, user } } and also { token, user }
function readSession(payload) {
  const body = payload?.data ?? payload ?? {};
  return { token: body.token, user: body.user };
}

/* ---------- Saved user (never includes the password) ---------- */
function getSavedUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) ?? "null");
  } catch {
    return null;
  }
}

function saveUser(user) {
  try {
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_KEY);
  } catch {
    // storage blocked: the user stays signed in until the tab closes
  }
}

/* ---------- Token expiry ----------
 * A JWT's middle part holds its expiry time ("exp", in seconds). Reading it lets
 * the app sign the user out on time instead of waiting for a failed request. */
function getTokenExpiry(token) {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { exp } = JSON.parse(atob(part));
    return typeof exp === "number" ? exp * 1000 : null;
  } catch {
    return null;
  }
}

const isExpired = (token) => {
  const expiry = getTokenExpiry(token);
  return expiry !== null && expiry <= Date.now();
};

// The session saved before a page refresh, or null if there is none / it expired
function loadSavedSession() {
  const token = getToken();
  const user = getSavedUser();
  if (token && user && !isExpired(token)) return user;
  setToken(null);
  saveUser(null);
  return null;
}

export function AuthProvider({ children }) {
  const { rememberUser } = useData();
  const [currentUser, setCurrentUser] = useState(loadSavedSession);
  const [sessionEnded, setSessionEnded] = useState(false);

  const signIn = useCallback(
    (token, user) => {
      setToken(token);
      saveUser(user);
      setCurrentUser(user);
      setSessionEnded(false);
    },
    [],
  );

  const logout = useCallback(() => {
    setToken(null);
    saveUser(null);
    setCurrentUser(null);
  }, []);

  const endSession = useCallback(() => {
    logout();
    setSessionEnded(true);
  }, [logout]);

  // So "Posted by" shows the signed-in user's name right away
  useEffect(() => {
    if (currentUser) rememberUser(currentUser);
  }, [currentUser, rememberUser]);

  // A 401 on any request means the saved token is no longer valid
  useEffect(() => {
    setUnauthorizedHandler(endSession);
    return () => setUnauthorizedHandler(null);
  }, [endSession]);

  // Sign out automatically when the token expires
  const signedIn = Boolean(currentUser);
  useEffect(() => {
    const expiry = signedIn ? getTokenExpiry(getToken() ?? "") : null;
    if (!expiry) return undefined;
    const timer = setTimeout(endSession, Math.max(0, expiry - Date.now()));
    return () => clearTimeout(timer);
  }, [signedIn, endSession]);

  // After a refresh, update the saved user's details if the API offers /api/auth/me.
  // If that route doesn't exist (404) or the server is unreachable, keep the saved user.
  // A 401 (bad token) signs the user out through the handler above.
  useEffect(() => {
    if (!getToken()) return undefined;
    let cancelled = false;
    api
      .get("/api/auth/me")
      .then(({ data }) => {
        if (cancelled || !data?.id) return;
        saveUser(data);
        setCurrentUser(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const login = async (email, password) => {
    try {
      const { token, user } = readSession(await api.post("/api/auth/login", { email: email.trim(), password }));
      signIn(token, user);
      return user;
    } catch (error) {
      if (error.status === 401) return null; // wrong email or password
      throw error;
    }
  };

  const register = async ({ name, email, password, role }) => {
    const body = { name: name.trim(), email: email.trim().toLowerCase(), password };
    if (role) body.role = role;
    const { token, user } = readSession(await api.post("/api/auth/register", body));
    signIn(token, user);
    return user;
  };

  const value = {
    currentUser,
    authChecking: false, // the saved session is read instantly, nothing to wait for
    sessionEnded,
    clearSessionEnded: () => setSessionEnded(false),
    login,
    logout,
    register,
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside <AuthProvider>");
  return context;
}
