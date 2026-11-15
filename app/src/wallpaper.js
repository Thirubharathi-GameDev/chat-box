import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useColors } from './theme';

const STORAGE_KEY = 'chatbox.wallpaper';

export const wallpapers = [
  { id: 'none', name: 'Plain', line: 'Clean background' },
  { id: 'hearts', name: 'Hearts', line: 'Soft love motif' },
  { id: 'stars', name: 'Stars', line: 'Quiet night sky' },
  { id: 'leaves', name: 'Leaves', line: 'Gentle garden' },
  { id: 'blooms', name: 'Blooms', line: 'Scattered petals' },
  { id: 'sparkles', name: 'Sparkles', line: 'Little glints' },
  { id: 'dots', name: 'Dots', line: 'Calm polka field' },
  { id: 'rain', name: 'Rain', line: 'Soft dashes' },
];

const MOTIFS = {
  hearts: [
    { t: 6, l: 10, s: 16, o: 0.2, n: 'heart' },
    { t: 12, l: 78, s: 12, o: 0.14, n: 'heart' },
    { t: 22, l: 28, s: 10, o: 0.12, n: 'heart' },
    { t: 30, l: 62, s: 14, o: 0.16, n: 'heart' },
    { t: 38, l: 14, s: 11, o: 0.13, n: 'heart' },
    { t: 46, l: 84, s: 15, o: 0.18, n: 'heart' },
    { t: 54, l: 42, s: 12, o: 0.14, n: 'heart' },
    { t: 62, l: 8, s: 10, o: 0.12, n: 'heart' },
    { t: 70, l: 70, s: 16, o: 0.17, n: 'heart' },
    { t: 78, l: 34, s: 11, o: 0.13, n: 'heart' },
    { t: 86, l: 58, s: 13, o: 0.15, n: 'heart' },
    { t: 18, l: 52, s: 9, o: 0.1, n: 'heart' },
    { t: 88, l: 18, s: 14, o: 0.16, n: 'heart' },
    { t: 4, l: 48, s: 11, o: 0.12, n: 'heart' },
  ],
  stars: [
    { t: 5, l: 18, s: 12, o: 0.18, n: 'star' },
    { t: 10, l: 70, s: 9, o: 0.12, n: 'star' },
    { t: 20, l: 40, s: 14, o: 0.16, n: 'star' },
    { t: 28, l: 12, s: 10, o: 0.13, n: 'star' },
    { t: 36, l: 82, s: 12, o: 0.15, n: 'star' },
    { t: 48, l: 55, s: 11, o: 0.14, n: 'star' },
    { t: 58, l: 22, s: 13, o: 0.16, n: 'star' },
    { t: 66, l: 68, s: 9, o: 0.11, n: 'star' },
    { t: 74, l: 8, s: 12, o: 0.14, n: 'star' },
    { t: 82, l: 46, s: 15, o: 0.17, n: 'star' },
    { t: 90, l: 78, s: 10, o: 0.12, n: 'star' },
    { t: 42, l: 34, s: 8, o: 0.1, n: 'star' },
  ],
  leaves: [
    { t: 8, l: 14, s: 15, o: 0.16, n: 'leaf' },
    { t: 16, l: 74, s: 12, o: 0.13, n: 'leaf' },
    { t: 26, l: 36, s: 14, o: 0.15, n: 'leaf' },
    { t: 34, l: 58, s: 11, o: 0.12, n: 'leaf' },
    { t: 44, l: 10, s: 13, o: 0.14, n: 'leaf' },
    { t: 52, l: 80, s: 15, o: 0.16, n: 'leaf' },
    { t: 62, l: 28, s: 12, o: 0.13, n: 'leaf' },
    { t: 70, l: 64, s: 14, o: 0.15, n: 'leaf' },
    { t: 80, l: 18, s: 11, o: 0.12, n: 'leaf' },
    { t: 88, l: 52, s: 13, o: 0.14, n: 'leaf' },
  ],
  blooms: [
    { t: 7, l: 20, s: 14, o: 0.15, n: 'flower' },
    { t: 15, l: 68, s: 12, o: 0.13, n: 'flower' },
    { t: 25, l: 12, s: 11, o: 0.12, n: 'flower' },
    { t: 33, l: 48, s: 15, o: 0.16, n: 'flower' },
    { t: 43, l: 78, s: 12, o: 0.13, n: 'flower' },
    { t: 55, l: 30, s: 14, o: 0.15, n: 'flower' },
    { t: 65, l: 60, s: 11, o: 0.12, n: 'flower' },
    { t: 75, l: 16, s: 13, o: 0.14, n: 'flower' },
    { t: 85, l: 72, s: 15, o: 0.16, n: 'flower' },
    { t: 18, l: 40, s: 10, o: 0.11, n: 'flower' },
  ],
  sparkles: [
    { t: 6, l: 22, s: 12, o: 0.16, n: 'sparkles' },
    { t: 14, l: 76, s: 10, o: 0.13, n: 'sparkles' },
    { t: 24, l: 18, s: 14, o: 0.15, n: 'sparkles' },
    { t: 34, l: 54, s: 11, o: 0.12, n: 'sparkles' },
    { t: 44, l: 8, s: 13, o: 0.14, n: 'sparkles' },
    { t: 54, l: 70, s: 12, o: 0.15, n: 'sparkles' },
    { t: 64, l: 36, s: 10, o: 0.12, n: 'sparkles' },
    { t: 74, l: 82, s: 14, o: 0.16, n: 'sparkles' },
    { t: 84, l: 24, s: 11, o: 0.13, n: 'sparkles' },
    { t: 40, l: 42, s: 9, o: 0.1, n: 'sparkles' },
  ],
};

function buildDots() {
  const items = [];
  for (let row = 0; row < 12; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      items.push({
        t: 4 + row * 8,
        l: 6 + col * 12 + (row % 2) * 4,
        s: 4 + ((row + col) % 3),
        o: 0.08 + ((row + col) % 4) * 0.02,
      });
    }
  }
  return items;
}

function buildRain() {
  const items = [];
  for (let i = 0; i < 28; i += 1) {
    items.push({
      t: (i * 17) % 92,
      l: 4 + ((i * 13) % 90),
      h: 10 + (i % 4) * 4,
      o: 0.08 + (i % 5) * 0.02,
    });
  }
  return items;
}

const DOTS = buildDots();
const RAIN = buildRain();

const WallpaperContext = createContext(null);

export function WallpaperProvider({ children }) {
  const [id, setId] = useState('hearts');

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => {
        if (saved && wallpapers.some((item) => item.id === saved)) setId(saved);
      })
      .catch(() => {});
  }, []);

  const value = useMemo(
    () => ({
      id,
      wallpaper: wallpapers.find((item) => item.id === id) || wallpapers[0],
      setWallpaper(next) {
        setId(next);
        AsyncStorage.setItem(STORAGE_KEY, next).catch(() => {});
      },
    }),
    [id]
  );

  return <WallpaperContext.Provider value={value}>{children}</WallpaperContext.Provider>;
}

export function useWallpaper() {
  const value = useContext(WallpaperContext);
  if (!value) throw new Error('useWallpaper must be used inside WallpaperProvider');
  return value;
}

function MotifField({ items, color }) {
  return items.map((item, index) => (
    <View
      key={`${item.n}-${index}`}
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: `${item.t}%`,
        left: `${item.l}%`,
        opacity: item.o,
      }}
    >
      <Ionicons name={item.n} size={item.s} color={color} />
    </View>
  ));
}

function DotField({ color }) {
  return DOTS.map((item, index) => (
    <View
      key={`dot-${index}`}
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: `${item.t}%`,
        left: `${item.l}%`,
        width: item.s,
        height: item.s,
        borderRadius: item.s,
        backgroundColor: color,
        opacity: item.o,
      }}
    />
  ));
}

function RainField({ color }) {
  return RAIN.map((item, index) => (
    <View
      key={`rain-${index}`}
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: `${item.t}%`,
        left: `${item.l}%`,
        width: 2,
        height: item.h,
        borderRadius: 2,
        backgroundColor: color,
        opacity: item.o,
        transform: [{ rotate: '18deg' }],
      }}
    />
  ));
}

export function ChatWallpaper({ style }) {
  const { id } = useWallpaper();
  const colors = useColors();
  const accent = colors.teal;

  if (id === 'none') return null;

  return (
    <View pointerEvents="none" style={[styles.layer, style]}>
      <View style={[styles.wash, { backgroundColor: colors.teal, opacity: 0.04 }]} />
      {MOTIFS[id] ? <MotifField items={MOTIFS[id]} color={accent} /> : null}
      {id === 'dots' ? <DotField color={accent} /> : null}
      {id === 'rain' ? <RainField color={accent} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
  },
  wash: {
    ...StyleSheet.absoluteFillObject,
  },
});
