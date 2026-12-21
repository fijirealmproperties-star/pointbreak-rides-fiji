import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppearanceMode, applyAppearance } from "./theme";

const APPEARANCE_KEY = "pb_appearance";

export async function loadAppearance(): Promise<AppearanceMode> {
  const saved = await AsyncStorage.getItem(APPEARANCE_KEY);
  return saved === "light" ? "light" : "dark";
}

export async function saveAppearance(mode: AppearanceMode): Promise<void> {
  await AsyncStorage.setItem(APPEARANCE_KEY, mode);
  applyAppearance(mode);
}
