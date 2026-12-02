import React, { useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { registerRootComponent } from "expo";
import { initializeAppTheme, colors, typography } from "./src/theme";

function Bootstrap() {
  const [AppComponent, setAppComponent] = useState<React.ComponentType | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let mounted = true;
    (async () => {
      await initializeAppTheme();
      const appModule = await import("./App");
      if (mounted) setAppComponent(() => appModule.default);
    })().catch((reason) => {
      console.error("Could not start Pointbreak Fiji Rides.", reason);
      if (mounted) setError("Could not start the app. Please reload.");
    });
    return () => {
      mounted = false;
    };
  }, []);

  if (AppComponent) {
    const App = AppComponent;
    return React.createElement(App);
  }

  return React.createElement(
    View,
    { style: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.deep } },
    React.createElement(ActivityIndicator, { color: colors.ocean }),
    React.createElement(
      Text,
      { style: { color: colors.textMuted, fontSize: typography.small, marginTop: 10 } },
      error || "Preparing your island ride…"
    )
  );
}

registerRootComponent(Bootstrap);
