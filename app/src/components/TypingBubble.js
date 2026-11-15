import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, View } from 'react-native';
import { useColors } from '../theme';

function Dot({ delay, reduceMotion }) {
  const colors = useColors();
  const bounce = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduceMotion) {
      bounce.setValue(0);
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(bounce, { toValue: -5, duration: 220, useNativeDriver: true }),
        Animated.timing(bounce, { toValue: 0, duration: 220, useNativeDriver: true }),
        Animated.delay(280),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [bounce, delay, reduceMotion]);

  return (
    <Animated.View
      style={[
        styles.dot,
        { backgroundColor: colors.muted, transform: [{ translateY: bounce }] },
      ]}
    />
  );
}

export function TypingBubble({ activity }) {
  const colors = useColors();
  const stylesMemo = useMemo(() => makeStyles(colors), [colors]);
  const opacity = useRef(new Animated.Value(0)).current;
  const [reduceMotion, setReduceMotion] = useState(false);
  const visible = activity === 'typing' || activity === 'recording';

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled?.().then((value) => setReduceMotion(Boolean(value))).catch(() => {});
  }, []);

  useEffect(() => {
    Animated.timing(opacity, {
      toValue: visible ? 1 : 0,
      duration: reduceMotion ? 0 : 180,
      useNativeDriver: true,
    }).start();
  }, [visible, opacity, reduceMotion]);

  if (!visible) return null;

  return (
    <Animated.View
      style={[stylesMemo.row, { opacity }]}
      accessibilityLiveRegion="polite"
      accessibilityLabel={activity === 'recording' ? 'Recording a voice message' : 'Typing'}
    >
      <View style={stylesMemo.bubble}>
        {activity === 'recording' ? (
          <View style={stylesMemo.recording}>
            <Ionicons name="mic" size={16} color={colors.danger} />
            <View style={stylesMemo.waves}>
              {[0.4, 0.75, 0.55, 0.9, 0.5].map((level, index) => (
                <View
                  key={index}
                  style={[
                    stylesMemo.wave,
                    {
                      height: 6 + level * 12,
                      backgroundColor: colors.danger,
                      opacity: 0.55 + level * 0.4,
                    },
                  ]}
                />
              ))}
            </View>
          </View>
        ) : (
          <View style={stylesMemo.dots}>
            <Dot delay={0} reduceMotion={reduceMotion} />
            <Dot delay={120} reduceMotion={reduceMotion} />
            <Dot delay={240} reduceMotion={reduceMotion} />
          </View>
        )}
      </View>
    </Animated.View>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    row: {
      paddingHorizontal: 10,
      marginVertical: 4,
      alignItems: 'flex-start',
    },
    bubble: {
      backgroundColor: colors.incoming,
      borderRadius: 14,
      borderTopLeftRadius: 4,
      paddingHorizontal: 14,
      paddingVertical: 12,
      minWidth: 64,
    },
    dots: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      height: 14,
    },
    recording: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    waves: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      height: 18,
    },
    wave: {
      width: 3,
      borderRadius: 2,
    },
  });
}

const styles = StyleSheet.create({
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
});
