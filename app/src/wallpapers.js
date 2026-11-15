import { StyleSheet, View } from 'react-native';

export const WALLPAPERS = [
  { id: 'none', name: 'Default', line: 'Match the theme' },
  { id: 'mist', name: 'Mist', line: 'Soft wash' },
  { id: 'paper', name: 'Paper', line: 'Quiet lines' },
  { id: 'dusk', name: 'Dusk', line: 'Gentle shade' },
  { id: 'bloom', name: 'Bloom', line: 'Soft dots' },
  { id: 'tide', name: 'Tide', line: 'Cool bands' },
  { id: 'meadow', name: 'Meadow', line: 'Light speckles' },
  { id: 'ember', name: 'Ember', line: 'Warm corners' },
];

export const WALLPAPER_IDS = new Set(WALLPAPERS.map((item) => item.id));

export function wallpaperPreview(colors, id) {
  switch (id) {
    case 'mist':
      return [colors.background, colors.outgoing, colors.shell];
    case 'paper':
      return [colors.surface, colors.composer, colors.line];
    case 'dusk':
      return [colors.headerDeep, colors.background, colors.shell];
    case 'bloom':
      return [colors.background, colors.outgoing, colors.teal];
    case 'tide':
      return [colors.background, colors.incoming, colors.teal];
    case 'meadow':
      return [colors.background, colors.outgoing, colors.green];
    case 'ember':
      return [colors.background, colors.composer, colors.teal];
    default:
      return [colors.background, colors.surface, colors.shell];
  }
}

function DotField({ color, size = 5, gap = 22, opacity = 0.14 }) {
  const cols = 14;
  const rows = 28;
  const dots = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      dots.push(
        <View
          key={`${row}-${col}`}
          style={{
            position: 'absolute',
            left: col * gap + (row % 2 ? gap / 2 : 0),
            top: row * gap,
            width: size,
            height: size,
            borderRadius: size,
            backgroundColor: color,
            opacity,
          }}
        />
      );
    }
  }
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>{dots}</View>;
}

function Lines({ color, gap = 18, opacity = 0.1 }) {
  const lines = Array.from({ length: 40 }, (_, index) => (
    <View
      key={index}
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top: index * gap,
        height: StyleSheet.hairlineWidth * 2,
        backgroundColor: color,
        opacity,
      }}
    />
  ));
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>{lines}</View>;
}

function Bands({ color, opacity = 0.08 }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {[0.08, 0.28, 0.48, 0.68, 0.88].map((top, index) => (
        <View
          key={index}
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: `${top * 100}%`,
            height: 54,
            backgroundColor: color,
            opacity: opacity * (index % 2 === 0 ? 1 : 0.65),
          }}
        />
      ))}
    </View>
  );
}

function Vignette({ color, opacity = 0.18 }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 120, backgroundColor: color, opacity }} />
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 160, backgroundColor: color, opacity: opacity * 0.85 }} />
    </View>
  );
}

function Corners({ color, opacity = 0.16 }) {
  const blob = (style) => (
    <View
      style={[
        {
          position: 'absolute',
          width: 180,
          height: 180,
          borderRadius: 90,
          backgroundColor: color,
          opacity,
        },
        style,
      ]}
    />
  );
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {blob({ top: -40, left: -50 })}
      {blob({ bottom: -60, right: -40, opacity: opacity * 0.8 })}
    </View>
  );
}

export function ChatWallpaper({ id, colors }) {
  if (!id || id === 'none') return null;

  let wash = null;
  let pattern = null;

  if (id === 'mist') {
    wash = <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.outgoing, opacity: 0.35 }]} />;
    pattern = <DotField color={colors.teal} size={4} gap={26} opacity={0.1} />;
  } else if (id === 'paper') {
    wash = <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.surface, opacity: 0.55 }]} />;
    pattern = <Lines color={colors.muted} gap={20} opacity={0.12} />;
  } else if (id === 'dusk') {
    wash = <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.headerDeep, opacity: 0.12 }]} />;
    pattern = <Vignette color={colors.header} opacity={0.14} />;
  } else if (id === 'bloom') {
    wash = <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.outgoing, opacity: 0.28 }]} />;
    pattern = <DotField color={colors.teal} size={7} gap={30} opacity={0.13} />;
  } else if (id === 'tide') {
    wash = <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.incoming, opacity: 0.35 }]} />;
    pattern = <Bands color={colors.teal} opacity={0.09} />;
  } else if (id === 'meadow') {
    wash = <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.outgoing, opacity: 0.22 }]} />;
    pattern = <DotField color={colors.green} size={3} gap={18} opacity={0.16} />;
  } else if (id === 'ember') {
    wash = <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.composer, opacity: 0.3 }]} />;
    pattern = <Corners color={colors.teal} opacity={0.15} />;
  }

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {wash}
      {pattern}
    </View>
  );
}
