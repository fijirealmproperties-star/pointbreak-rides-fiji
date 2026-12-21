type Listener = (active: boolean) => void;

let active = false;
const listeners = new Set<Listener>();

export function isMeterActive() {
  return active;
}

export function setMeterActive(next: boolean) {
  if (active === next) return;
  active = next;
  listeners.forEach((listener) => listener(active));
}

export function subscribeMeterActivity(listener: Listener) {
  listeners.add(listener);
  listener(active);
  return () => {
    listeners.delete(listener);
  };
}
