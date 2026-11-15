import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '../api';
import { STICKER_PACK } from '../stickers';
import { font, useColors } from '../theme';

const RECENT_KEY = 'chatbox.recentStickers';

async function loadRecentStickers() {
  try {
    const raw = await AsyncStorage.getItem(RECENT_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id) => STICKER_PACK.some((item) => item.id === id)) : [];
  } catch {
    return [];
  }
}

async function rememberSticker(id) {
  const current = await loadRecentStickers();
  const next = [id, ...current.filter((item) => item !== id)].slice(0, 8);
  try {
    await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Fine if storage is unavailable.
  }
  return next;
}

export function GifPicker({ token, visible, onClose, onPickGif, onPickSticker, initialTab = 'stickers' }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [tab, setTab] = useState(initialTab);
  const [query, setQuery] = useState('love');
  const [debounced, setDebounced] = useState('love');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [recentIds, setRecentIds] = useState([]);

  useEffect(() => {
    if (!visible) return;
    setTab(initialTab === 'gifs' ? 'gifs' : 'stickers');
    loadRecentStickers().then(setRecentIds);
  }, [visible, initialTab]);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim() || 'love'), 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!visible || tab !== 'gifs') return undefined;
    let cancel = false;
    setLoading(true);
    api(`/api/shared/gifs?q=${encodeURIComponent(debounced)}`, { token })
      .then((data) => {
        if (!cancel) setResults(data.results || []);
      })
      .catch(() => {
        if (!cancel) setResults([]);
      })
      .finally(() => {
        if (!cancel) setLoading(false);
      });
    return () => {
      cancel = true;
    };
  }, [visible, tab, debounced, token]);

  const recentStickers = recentIds
    .map((id) => STICKER_PACK.find((item) => item.id === id))
    .filter(Boolean);

  async function pickSticker(item) {
    const next = await rememberSticker(item.id);
    setRecentIds(next);
    onPickSticker?.(item);
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close sticker and GIF picker">
        <Pressable style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) }]} onPress={() => {}}>
          <View style={styles.handle} accessibilityElementsHidden />
          <View style={styles.tabs} accessibilityRole="tablist">
            <Pressable
              onPress={() => setTab('stickers')}
              style={[styles.tab, tab === 'stickers' && styles.tabOn]}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === 'stickers' }}
              accessibilityLabel="Stickers"
            >
              <Text style={[styles.tabText, tab === 'stickers' && styles.tabTextOn]}>Stickers</Text>
            </Pressable>
            <Pressable
              onPress={() => setTab('gifs')}
              style={[styles.tab, tab === 'gifs' && styles.tabOn]}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === 'gifs' }}
              accessibilityLabel="GIFs"
            >
              <Text style={[styles.tabText, tab === 'gifs' && styles.tabTextOn]}>GIFs</Text>
            </Pressable>
          </View>
          {tab === 'stickers' ? (
            <View>
              {recentStickers.length ? (
                <View style={styles.section}>
                  <Text style={styles.sectionLabel}>Recent</Text>
                  <View style={styles.stickers}>
                    {recentStickers.map((item) => (
                      <Pressable
                        key={`recent-${item.id}`}
                        style={styles.sticker}
                        onPress={() => pickSticker(item)}
                        accessibilityRole="button"
                        accessibilityLabel={item.label || item.emoji}
                      >
                        <Text style={styles.emoji}>{item.emoji}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}
              <Text style={styles.sectionLabel}>All stickers</Text>
              <View style={styles.stickers}>
                {STICKER_PACK.map((item) => (
                  <Pressable
                    key={item.id}
                    style={styles.sticker}
                    onPress={() => pickSticker(item)}
                    accessibilityRole="button"
                    accessibilityLabel={item.label || item.emoji}
                  >
                    <Text style={styles.emoji}>{item.emoji}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : (
            <>
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search GIFs"
                placeholderTextColor={colors.muted}
                style={styles.input}
                accessibilityLabel="Search GIFs"
              />
              {loading ? <ActivityIndicator color={colors.teal} style={{ marginVertical: 8 }} /> : null}
              <FlatList
                data={results}
                keyExtractor={(item) => item.id}
                numColumns={2}
                style={{ maxHeight: 320 }}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item }) => (
                  <Pressable
                    style={styles.gif}
                    onPress={() => onPickGif(item)}
                    accessibilityRole="button"
                    accessibilityLabel="Send GIF"
                  >
                    <Image
                      source={{ uri: item.preview || item.url }}
                      style={styles.gifImage}
                      contentFit="cover"
                      transition={120}
                      placeholder={{ blurhash: 'L6PZfSi_.AyE_3t7t7R**0o#DgR4' }}
                    />
                  </Pressable>
                )}
                ListEmptyComponent={
                  !loading ? (
                    <Text style={styles.empty}>No GIFs. Add a Tenor/Giphy key on the server.</Text>
                  ) : null
                }
              />
            </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: 18,
      borderTopRightRadius: 18,
      padding: 16,
      gap: 12,
    },
    handle: {
      alignSelf: 'center',
      width: 42,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.shell,
      marginBottom: 4,
    },
    tabs: { flexDirection: 'row', gap: 8 },
    tab: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 10,
      borderRadius: 12,
      backgroundColor: colors.shell,
      minHeight: 44,
      justifyContent: 'center',
    },
    tabOn: { backgroundColor: colors.outgoing },
    tabText: { fontFamily: font.semibold, color: colors.muted },
    tabTextOn: { color: colors.text },
    section: { marginBottom: 8 },
    sectionLabel: {
      color: colors.muted,
      fontFamily: font.semibold,
      fontSize: 12,
      marginBottom: 8,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    stickers: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    sticker: {
      width: 72,
      height: 72,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.shell,
    },
    emoji: { fontSize: 36 },
    input: {
      borderRadius: 12,
      backgroundColor: colors.shell,
      paddingHorizontal: 12,
      paddingVertical: 12,
      minHeight: 44,
      color: colors.text,
      fontFamily: font.medium,
    },
    gif: { flex: 1, margin: 4, height: 118, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.shell },
    gifImage: { width: '100%', height: '100%' },
    empty: { color: colors.muted, textAlign: 'center', fontFamily: font.medium, marginTop: 12 },
  });
}
