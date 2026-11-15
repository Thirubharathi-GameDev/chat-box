import { Image } from 'expo-image';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Dimensions, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { api } from '../api';
import { useAuth } from '../auth/AuthContext';
import { Header } from '../components/Header';
import { useChat } from '../state/ChatContext';
import { font, useColors } from '../theme';

const SIZE = (Dimensions.get('window').width - 8) / 3;

export function GalleryScreen({ navigation }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { token } = useAuth();
  const { conversation } = useChat();
  const [items, setItems] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [viewer, setViewer] = useState(null);

  const load = useCallback(
    async (before) => {
      if (!conversation?.id) return;
      const query = before
        ? `?limit=45&before=${encodeURIComponent(before)}`
        : '?limit=45';
      const data = await api(`/api/conversation/${conversation.id}/media${query}`, { token });
      setItems((prev) => (before ? [...prev, ...(data.messages || [])] : data.messages || []));
      setHasMore(Boolean(data.hasMore));
    },
    [conversation?.id, token]
  );

  useEffect(() => {
    let cancel = false;
    setLoading(true);
    load()
      .catch((err) => {
        if (!cancel) Alert.alert('Gallery', err.message);
      })
      .finally(() => {
        if (!cancel) setLoading(false);
      });
    return () => {
      cancel = true;
    };
  }, [load]);

  async function shareImage(url) {
    try {
      const target = `${FileSystem.cacheDirectory}share-${Date.now()}.jpg`;
      const downloaded = await FileSystem.downloadAsync(url, target);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(downloaded.uri);
      }
    } catch (err) {
      Alert.alert('Share', err.message || 'Could not share that photo.');
    }
  }

  return (
    <View style={styles.screen}>
      <Header title="Shared gallery" onBack={() => navigation.goBack()} />
      {loading ? (
        <ActivityIndicator color={colors.teal} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          numColumns={3}
          onEndReached={() => {
            if (!hasMore || !items.length) return;
            load(items[items.length - 1].createdAt).catch(() => {});
          }}
          renderItem={({ item }) => (
            <Pressable onPress={() => setViewer(item)}>
              <Image
                source={{ uri: item.thumbUrl || item.mediaUrl }}
                style={styles.tile}
                contentFit="cover"
              />
            </Pressable>
          )}
          ListEmptyComponent={<Text style={styles.empty}>No photos yet.</Text>}
        />
      )}
      <Modal visible={Boolean(viewer)} transparent animationType="fade" onRequestClose={() => setViewer(null)}>
        <Pressable style={styles.viewer} onPress={() => setViewer(null)}>
          {viewer ? (
            <>
              <Image source={{ uri: viewer.mediaUrl }} style={styles.full} contentFit="contain" />
              <Pressable style={styles.save} onPress={() => shareImage(viewer.mediaUrl)}>
                <Text style={styles.saveText}>Share / Save</Text>
              </Pressable>
            </>
          ) : null}
        </Pressable>
      </Modal>
    </View>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    tile: { width: SIZE, height: SIZE, margin: 1, backgroundColor: colors.shell },
    empty: { color: colors.muted, textAlign: 'center', marginTop: 40, fontFamily: font.medium },
    viewer: { flex: 1, backgroundColor: '#000', justifyContent: 'center' },
    full: { width: '100%', height: '80%' },
    save: {
      alignSelf: 'center',
      backgroundColor: colors.header,
      paddingHorizontal: 18,
      paddingVertical: 10,
      borderRadius: 20,
      marginTop: 16,
    },
    saveText: { color: colors.onHeader, fontFamily: font.semibold },
  });
}
