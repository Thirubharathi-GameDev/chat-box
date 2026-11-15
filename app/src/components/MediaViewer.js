import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useEffect, useMemo, useRef } from 'react';
import { Animated, Dimensions, Modal, PanResponder, Pressable, StyleSheet, View } from 'react-native';
import { useColors } from '../theme';

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');

export function MediaViewer({ uri, onClose }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const translateY = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  const scale = useRef(new Animated.Value(1)).current;
  const scaleRef = useRef(1);

  useEffect(() => {
    if (!uri) return;
    translateY.setValue(0);
    opacity.setValue(1);
    scale.setValue(1);
    scaleRef.current = 1;
  }, [uri, translateY, opacity, scale]);

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 8 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderMove: (_, gesture) => {
        translateY.setValue(gesture.dy);
        opacity.setValue(Math.max(0.3, 1 - Math.abs(gesture.dy) / 320));
      },
      onPanResponderRelease: (_, gesture) => {
        if (Math.abs(gesture.dy) > 120 || Math.abs(gesture.vy) > 1.2) {
          Animated.parallel([
            Animated.timing(translateY, {
              toValue: gesture.dy > 0 ? SCREEN_H : -SCREEN_H,
              duration: 160,
              useNativeDriver: true,
            }),
            Animated.timing(opacity, { toValue: 0, duration: 140, useNativeDriver: true }),
          ]).start(() => onClose?.());
          return;
        }
        Animated.parallel([
          Animated.spring(translateY, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 0 }),
          Animated.timing(opacity, { toValue: 1, duration: 120, useNativeDriver: true }),
        ]).start();
      },
    })
  ).current;

  function toggleZoom() {
    const next = scaleRef.current > 1.1 ? 1 : 2;
    scaleRef.current = next;
    Animated.spring(scale, { toValue: next, useNativeDriver: true, speed: 18, bounciness: 4 }).start();
  }

  return (
    <Modal visible={Boolean(uri)} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        <Animated.View style={[styles.backdrop, { opacity }]} />
        <Pressable
          style={styles.close}
          onPress={onClose}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Close image"
        >
          <Ionicons name="close" size={26} color="#fff" />
        </Pressable>
        <Animated.View
          style={[styles.imageWrap, { transform: [{ translateY }, { scale }] }]}
          {...pan.panHandlers}
        >
          <Pressable onPress={toggleZoom} accessibilityRole="image" accessibilityLabel="Full screen image">
            {uri ? <Image source={{ uri }} style={styles.image} contentFit="contain" transition={120} /> : null}
          </Pressable>
        </Animated.View>
      </View>
    </Modal>
  );
}

function makeStyles() {
  return StyleSheet.create({
    root: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
    },
    backdrop: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: 'rgba(0,0,0,0.94)',
    },
    close: {
      position: 'absolute',
      top: 52,
      right: 18,
      zIndex: 2,
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(255,255,255,0.12)',
    },
    imageWrap: {
      width: SCREEN_W,
      height: SCREEN_H * 0.82,
    },
    image: {
      width: SCREEN_W,
      height: SCREEN_H * 0.82,
    },
  });
}
