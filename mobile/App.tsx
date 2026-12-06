import { Platform } from "react-native";
import AppCore from "./AppCore";
import PublicLanding from "./src/screens/PublicLanding";

export default function App() {
  return <AppCore Landing={Platform.OS === "web" ? PublicLanding : undefined} />;
}
