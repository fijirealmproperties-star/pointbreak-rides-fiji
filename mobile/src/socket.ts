import { io, Socket } from "socket.io-client";
import { getApiUrl, getValidToken, refreshAccessToken, handleSessionReset } from "./api";

let socket: Socket | null = null;

let wakeLock: any = null;

// Keeps the screen awake while the app is open, and reconnects after the phone was locked.
async function holdAwake() {
  const nav: any = typeof navigator === "undefined" ? null : navigator;
  if (!nav || !nav.wakeLock || wakeLock || !socket) return;
  try {
    wakeLock = await nav.wakeLock.request("screen");
    wakeLock.addEventListener("release", () => { wakeLock = null; });
  } catch {
    wakeLock = null;
  }
}

function releaseAwake() {
  if (wakeLock) {
    try { wakeLock.release(); } catch {}
    wakeLock = null;
  }
}

let visibilityHooked = false;
function hookVisibility() {
  if (visibilityHooked || typeof document === "undefined") return;
  visibilityHooked = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !socket) return;
    if (!socket.connected) socket.connect();
    holdAwake();
  });
}

export function connectSocket(_token?: string): Socket {
  if (socket) {
    if (socket.connected) return socket;
    socket.disconnect();
    socket = null;
  }
  const url = getApiUrl();
  socket = io(url, {
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    // Always hand the server a token that is fresh, including on reconnect.
    auth: (cb: (data: Record<string, unknown>) => void) => {
      getValidToken().then((token) => {
        cb({ token: token || "" });
      }).catch((error) => {
        console.error("Could not prepare socket authentication", error);
        cb({ token: "" });
      });
    },
  });
  hookVisibility();
  holdAwake();
  socket.on("connect", () => {
    getValidToken().then((token) => {
      if (socket && socket.connected) socket.emit("identify", { token: token || "" });
    }).catch((error) => {
      console.error("Could not identify this session to the ride service", error);
    });
  });
  socket.on("identified", (ev: any) => {
    if (ev && ev.ok === false) {
      if (ev.code === "SESSION_RESET") {
        handleSessionReset(ev.error).catch((error) => {
          console.error("Could not end the replaced session", error);
        });
        return;
      }
      refreshAccessToken().then((token) => {
        if (token && socket && socket.connected) socket.emit("identify", { token });
      }).catch((error) => {
        console.error("Could not refresh socket authentication", error);
      });
    }
  });
  socket.on("session_reset", (event: any) => {
    handleSessionReset(event && event.message).catch((error) => {
      console.error("Could not end the replaced session", error);
    });
  });
  return socket;
}

export function getSocket(): Socket | null {
  return socket;
}

export function disconnectSocket() {
  releaseAwake();
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}