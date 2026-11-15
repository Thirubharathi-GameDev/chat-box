import { StyleSheet, Text, View } from 'react-native';
import { font, useColors } from '../theme';

export function OfflineBanner({ connected }) {
  const colors = useColors();
  if (connected) return null;
  return (
    <View style={[styles.banner, { backgroundColor: colors.header }]} accessibilityLiveRegion="polite">
      <Text style={[styles.text, { color: colors.onHeader }]}>Reconnecting…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    paddingVertical: 6,
    alignItems: 'center',
  },
  text: {
    fontFamily: font.medium,
    fontSize: 13,
  },
});
