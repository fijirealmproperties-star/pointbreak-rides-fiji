import { Image, Text, View, StyleSheet } from "react-native";
import { appThemeDecoration, appThemeGreeting, appThemeStickerId, colors } from "../theme";

const themeStickerImages: Record<string, number> = {
  christmas: require("../../assets/theme-stickers/christmas.png"),
  festive: require("../../assets/theme-stickers/festive.png"),
  newYear: require("../../assets/theme-stickers/newYear.png"),
  easter: require("../../assets/theme-stickers/easter.png"),
  halloween: require("../../assets/theme-stickers/halloween.png"),
  fijiDay: require("../../assets/theme-stickers/fijiDay.png"),
  diwali: require("../../assets/theme-stickers/diwali.png"),
  eid: require("../../assets/theme-stickers/eid.png"),
};

export default function ThemeStickerStrip({
  showGreeting = false,
  compact = false,
}: {
  showGreeting?: boolean;
  compact?: boolean;
}) {
  const stickers = appThemeDecoration.split("·").map((sticker) => sticker.trim()).filter(Boolean);
  const stickerImage = themeStickerImages[appThemeStickerId];

  return (
    <View style={styles.container}>
      {showGreeting && !compact && appThemeGreeting ? (
        <View style={[styles.greetingBadge, { backgroundColor: colors.ocean, borderColor: colors.amber }]}>
          <Text style={[styles.greetingText, { color: colors.foam }]}>
            🎄 {appThemeGreeting} 🎁
          </Text>
        </View>
      ) : null}
      {!compact && stickerImage ? (
        <Image
          source={stickerImage}
          style={styles.themeIllustration}
          resizeMode="contain"
          accessible
          accessibilityLabel={appThemeGreeting || "Holiday mascot holding a greeting sign"}
        />
      ) : null}
      <View
        style={[styles.row, compact ? styles.compactRow : null]}
        accessible
        accessibilityLabel={`Current island theme stickers: ${stickers.join(" ")}`}
      >
        {stickers.map((sticker, index) => (
          <View
            key={`${sticker}-${index}`}
            style={[
              styles.sticker,
              compact ? styles.compactSticker : null,
              index % 2 ? styles.tilted : null,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.emoji, compact ? styles.compactEmoji : null]}>{sticker}</Text>
          </View>
        ))}
        {!compact ? <Text style={[styles.caption, { color: colors.textMuted }]}>FIJI MOOD</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: "center" },
  greetingBadge: {
    borderWidth: 2,
    borderRadius: 18,
    paddingHorizontal: 13,
    paddingVertical: 6,
    marginBottom: 3,
    shadowColor: "#000",
    shadowOpacity: 0.24,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  greetingText: { fontSize: 11, fontWeight: "900", letterSpacing: 0.4, textAlign: "center" },
  themeIllustration: { width: 148, height: 148, marginVertical: 2 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingVertical: 5 },
  sticker: {
    width: 27,
    height: 27,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  compactRow: { gap: 4, paddingVertical: 2 },
  compactSticker: { width: 23, height: 23, borderRadius: 12 },
  compactEmoji: { fontSize: 12 },
  tilted: { transform: [{ rotate: "7deg" }] },
  emoji: { fontSize: 15 },
  caption: { color: colors.textMuted, fontSize: 9, fontWeight: "800", letterSpacing: 1 },
});
