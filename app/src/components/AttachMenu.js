import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef } from 'react';
import { AccessibilityInfo, Animated, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { font, useColors } from '../theme';

const OPTIONS = [
  { id: 'stickers', label: 'Stickers', icon: 'happy-outline', color: '#E8A838' },
  { id: 'gifs', label: 'GIFs', icon: 'film-outline', color: '#6C8CFF' },
  { id: 'photos', label: 'Photos', icon: 'images-outline', color: '#2E9B6C' },
  { id: 'camera', label: 'Camera', icon: 'camera-outline', color: '#C4536A' },
];

export function AttachMenu({ visible, onClose, onSelect }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.92)).current;
  const reduceMotion = useRef(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled?.().then((value) => {
      reduceMotion.current = Boolean(value);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!visible) return;
    if (reduceMotion.current) {
      opacity.setValue(1);
      scale.setValue(1);
      return;
    }
    opacity.setValue(0);
    scale.setValue(0.92);
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 6 }),
    ]).start();
  }, [visible, opacity, scale]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close attach menu">
        <Animated.View style={[styles.sheet, { opacity, transform: [{ scale }] }]}>
          <Pressable onPress={() => {}} accessibilityRole="menu">
            <View style={styles.grid}>
              {OPTIONS.map((item) => (
                <Pressable
                  key={item.id}
                  style={styles.option}
                  onPress={() => {
                    onClose?.();
                    onSelect?.(item.id);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={item.label}
                  hitSlop={8}
                >
                  <View style={[styles.iconWrap, { backgroundColor: `${item.color}22` }]}>
                    <Ionicons name={item.icon} size={24} color={item.color} />
                  </View>
                  <Text style={styles.label}>{item.label}</Text>
                </Pressable>
              ))}
            </View>
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: 'flex-end',
      paddingHorizontal: 16,
      paddingBottom: 88,
    },
    sheet: {
      backgroundColor: colors.surface,
      borderRadius: 20,
      paddingVertical: 18,
      paddingHorizontal: 12,
      elevation: 8,
      shadowColor: '#000',
      shadowOpacity: 0.18,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 6 },
    },
    grid: {
      flexDirection: 'row',
      justifyContent: 'space-around',
    },
    option: {
      alignItems: 'center',
      minWidth: 72,
      minHeight: 72,
      justifyContent: 'center',
      gap: 8,
    },
    iconWrap: {
      width: 52,
      height: 52,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
    },
    label: {
      color: colors.text,
      fontFamily: font.semibold,
      fontSize: 12,
    },
  });
}
