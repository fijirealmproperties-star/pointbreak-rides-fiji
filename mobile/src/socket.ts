import { io, Socket } from "socket.io-client";
import { getApiUrl, getValidToken, refreshAccessToken } from "./api";
import { getDeviceId } from "./deviceIdentity";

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
      Promise.all([getValidToken(), getDeviceId()]).then(([token, deviceId]) => {
        cb({ token: token || "", deviceId });
      }).catch((error) => {
        console.error("Could not prepare device-linked socket authentication", error);
        cb({ token: "" });
      });
    },
  });
  hookVisibility();
  holdAwake();
  socket.on("connect", () => {
    Promise.all([getValidToken(), getDeviceId()]).then(([token, deviceId]) => {
      if (socket && socket.connected) socket.emit("identify", { token: token || "", deviceId });
    }).catch((error) => {
      console.error("Could not identify this device to the ride service", error);
    });
  });
  socket.on("identified", (ev: any) => {
    if (ev && ev.ok === false) {
      Promise.all([refreshAccessToken(), getDeviceId()]).then(([token, deviceId]) => {
        if (token && socket && socket.connected) socket.emit("identify", { token, deviceId });
      }).catch((error) => {
        console.error("Could not refresh device-linked socket authentication", error);
      });
    }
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