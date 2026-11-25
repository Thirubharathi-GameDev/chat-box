import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  FlatList,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { font, useColors } from '../theme';

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');

function ViewerPage({ uri, onClose }) {
  const translateY = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  const scale = useRef(new Animated.Value(1)).current;
  const scaleRef = useRef(1);

  useEffect(() => {
    translateY.setValue(0);
    opacity.setValue(1);
    scale.setValue(1);
    scaleRef.current = 1;
  }, [uri, translateY, opacity, scale]);

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) =>
        scaleRef.current <= 1.05 && Math.abs(gesture.dy) > 8 && Math.abs(gesture.dy) > Math.abs(gesture.dx) * 1.2,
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
    <Animated.View style={[styles.page, { opacity }]} {...pan.panHandlers}>
      <Animated.View style={[styles.imageWrap, { transform: [{ translateY }, { scale }] }]}>
        <Pressable onPress={toggleZoom} accessibilityRole="image" accessibilityLabel="Full screen image">
          {uri ? (
            <Image
              source={{ uri }}
              style={styles.image}
              contentFit="contain"
              transition={120}
              cachePolicy="memory-disk"
            />
          ) : null}
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

/**
 * Full-screen image viewer with horizontal paging across chat/gallery photos.
 * @param {string[]} uris - full-resolution image URLs
 * @param {number} index - starting index
 * @param {() => void} onClose
 * @param {(uri: string) => void} [onShare]
 */
export function MediaViewer({ uris, index = 0, onClose, onShare }) {
  const colors = useColors();
  const list = Array.isArray(uris) ? uris.filter(Boolean) : [];
  const visible = list.length > 0;
  const safeIndex = Math.max(0, Math.min(index || 0, Math.max(0, list.length - 1)));
  const [current, setCurrent] = useState(safeIndex);
  const listRef = useRef(null);
  const stylesThemed = useMemo(() => makeChromeStyles(colors), [colors]);

  useEffect(() => {
    if (!visible) return;
    setCurrent(safeIndex);
    requestAnimationFrame(() => {
      listRef.current?.scrollToIndex?.({ index: safeIndex, animated: false });
    });
  }, [visible, safeIndex, list.length]);

  const onViewableItemsChanged = useRef(({ viewableItems }) => {
    const first = viewableItems?.[0];
    if (first?.index != null) setCurrent(first.index);
  }).current;

  const viewabilityConfig = useRef({ viewAreaCoveragePercentThreshold: 60 }).current;

  const getItemLayout = useCallback((_, i) => ({ length: SCREEN_W, offset: SCREEN_W * i, index: i }), []);

  const renderItem = useCallback(
    ({ item }) => <ViewerPage uri={item} onClose={onClose} />,
    [onClose]
  );

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={styles.backdrop} />
        <Pressable
          style={stylesThemed.close}
          onPress={onClose}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Close image"
        >
          <Ionicons name="close" size={26} color="#fff" />
        </Pressable>
        {list.length > 1 ? (
          <View style={stylesThemed.counter} pointerEvents="none">
            <Text style={stylesThemed.counterText}>
              {current + 1} / {list.length}
            </Text>
          </View>
        ) : null}
        {visible ? (
          <FlatList
            ref={listRef}
            data={list}
            keyExtractor={(item, i) => `${i}-${item}`}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            initialScrollIndex={safeIndex}
            getItemLayout={getItemLayout}
            onScrollToIndexFailed={({ index: failed }) => {
              listRef.current?.scrollToOffset?.({ offset: failed * SCREEN_W, animated: false });
            }}
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={viewabilityConfig}
            renderItem={renderItem}
            windowSize={3}
            maxToRenderPerBatch={3}
            removeClippedSubviews
          />
        ) : null}
        {onShare && list[current] ? (
          <Pressable
            style={stylesThemed.share}
            onPress={() => onShare(list[current])}
            accessibilityRole="button"
            accessibilityLabel="Share or save photo"
          >
            <Text style={stylesThemed.shareText}>Share / Save</Text>
          </Pressable>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.94)',
  },
  page: {
    width: SCREEN_W,
    height: SCREEN_H,
    justifyContent: 'center',
    alignItems: 'center',
  },
  imageWrap: {
    width: SCREEN_W,
    height: SCREEN_H * 0.88,
  },
  image: {
    width: SCREEN_W,
    height: SCREEN_H * 0.88,
  },
});

function makeChromeStyles(colors) {
  return StyleSheet.create({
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
    counter: {
      position: 'absolute',
      top: 58,
      alignSelf: 'center',
      zIndex: 2,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 14,
      backgroundColor: 'rgba(0,0,0,0.45)',
    },
    counterText: {
      color: '#fff',
      fontFamily: font.semibold,
      fontSize: 14,
    },
    share: {
      position: 'absolute',
      bottom: 48,
      alignSelf: 'center',
      zIndex: 2,
      backgroundColor: colors.header,
      paddingHorizontal: 18,
      paddingVertical: 10,
      borderRadius: 20,
    },
    shareText: {
      color: colors.onHeader,
      fontFamily: font.semibold,
    },
  });
}
