export type Screen =
  | { name: "login" }
  | { name: "rider-home" }
  | { name: "rider-active-ride"; rideId: string }
  | { name: "rider-trips" }
  | { name: "driver-home" }
  | { name: "driver-active-ride"; rideId: string }
  | { name: "driver-trips" }
  | { name: "driver-meter" }
  | { name: "profile" };

export function shouldKeepDriverHomeMounted(screen: Screen, isDriver: boolean): boolean {
  return isDriver && (
    screen.name === "driver-home" ||
    screen.name === "driver-trips" ||
    screen.name === "profile"
  );
}