import { useRef } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';

export function normalizeMeter(value) {
  if (typeof value !== 'number' || Number.isNaN(value)) return 0.08;
  if (value < 0) {
    const db = Math.max(-50, Math.min(0, value));
    return (db + 50) / 50;
  }
  if (value <= 1) return value;
  return Math.max(0, Math.min(1, value / 100));
}

export function downsampleLevels(samples, count = 36) {
  if (!samples.length) return [];
  if (samples.length <= count) return samples.map((level) => Math.max(0.06, Math.min(1, level)));
  const bars = [];
  const size = samples.length / count;
  for (let index = 0; index < count; index += 1) {
    const start = Math.floor(index * size);
    const end = Math.max(start + 1, Math.floor((index + 1) * size));
    let peak = 0;
    for (let cursor = start; cursor < end; cursor += 1) peak = Math.max(peak, samples[cursor] || 0);
    bars.push(Math.max(0.06, Math.min(1, peak)));
  }
  return bars;
}

/**
 * color  = already listened / played portion
 * dim    = not yet listened / remaining portion
 * At rest (progress 0), all bars use `dim` when heard=true, otherwise `color`
 * so unplayed notes stay vivid and played notes look quieter — both always visible.
 */
export function Waveform({
  levels,
  progress = 0,
  color = '#1F6F62',
  dim = '#6A756F',
  heard = false,
  onSeek,
  onLongPress,
  showThumb = false,
}) {
  const bars = levels?.length ? levels : [0.18, 0.28, 0.16, 0.34, 0.2, 0.3, 0.14, 0.26];
  const seekRef = useRef(onSeek);
  const holdRef = useRef(onLongPress);
  const widthRef = useRef(1);
  const holdTimer = useRef(null);
  const held = useRef(false);
  const moved = useRef(false);
  seekRef.current = onSeek;
  holdRef.current = onLongPress;

  function clearHold() {
    if (holdTimer.current) {
      clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
  }

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => Boolean(seekRef.current || holdRef.current),
      onMoveShouldSetPanResponder: (_, gesture) =>
        Boolean(seekRef.current) && (Math.abs(gesture.dx) > 4 || Math.abs(gesture.dy) > 4),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        held.current = false;
        moved.current = false;
        clearHold();
        holdTimer.current = setTimeout(() => {
          held.current = true;
          holdRef.current?.();
        }, 250);
        if (!seekRef.current) return;
        const ratio = event.nativeEvent.locationX / widthRef.current;
        seekRef.current?.(Math.max(0, Math.min(1, ratio)));
      },
      onPanResponderMove: (event, gesture) => {
        if (Math.abs(gesture.dx) > 6 || Math.abs(gesture.dy) > 6) {
          moved.current = true;
          clearHold();
        }
        if (held.current || !seekRef.current) return;
        const ratio = event.nativeEvent.locationX / widthRef.current;
        seekRef.current?.(Math.max(0, Math.min(1, ratio)));
      },
      onPanResponderRelease: () => {
        clearHold();
      },
      onPanResponderTerminate: () => {
        clearHold();
      },
    })
  ).current;

  const ratio = Math.max(0, Math.min(1, progress));
  const thumbLeft = ratio * 100;
  const scrubbing = ratio > 0;

  return (
    <View
      style={styles.row}
      onLayout={(event) => {
        widthRef.current = event.nativeEvent.layout.width || 1;
      }}
      {...pan.panHandlers}
      accessibilityRole={onSeek ? 'adjustable' : undefined}
      accessibilityLabel={onSeek ? 'Voice waveform scrubber' : undefined}
    >
      {bars.map((level, index) => {
        const amount = typeof level === 'number' && level > 1 ? level / 100 : level;
        let barColor;
        if (scrubbing) {
          const listened = (index + 0.5) / bars.length <= ratio;
          barColor = listened ? color : dim;
        } else {
          barColor = heard ? dim : color;
        }
        return (
          <View
            key={index}
            style={[
              styles.bar,
              {
                height: 4 + Math.max(0, Math.min(1, amount)) * 18,
                backgroundColor: barColor,
                opacity: scrubbing ? 1 : heard ? 0.72 : 1,
              },
            ]}
          />
        );
      })}
      {showThumb && scrubbing ? (
        <View pointerEvents="none" style={[styles.thumb, { left: `${thumbLeft}%`, backgroundColor: color }]} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    height: 26,
    position: 'relative',
  },
  bar: {
    flex: 1,
    maxWidth: 4,
    borderRadius: 2,
  },
  thumb: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
    marginLeft: -5,
    top: 8,
    elevation: 2,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
  },
});
