import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useColors } from '../theme';

export function ChatSkeleton() {
  const colors = useColors();
  const pulse = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.8, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.35, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <View style={styles.wrap}>
      {[1, 0, 1, 0, 1].map((mine, index) => (
        <Animated.View
          key={index}
          style={[
            styles.bubble,
            mine ? styles.mine : styles.theirs,
            {
              opacity: pulse,
              backgroundColor: mine ? colors.outgoing : colors.incoming,
              width: mine ? 180 : 140 + (index % 2) * 40,
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    padding: 16,
    justifyContent: 'flex-end',
    gap: 10,
  },
  bubble: {
    height: 42,
    borderRadius: 10,
  },
  mine: {
    alignSelf: 'flex-end',
  },
  theirs: {
    alignSelf: 'flex-start',
  },
});
