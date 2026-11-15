import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { api } from '../api';
import { useAuth } from '../auth/AuthContext';
import { loadMessagesAround, saveMessages, searchCachedMessages } from '../cache';
import { Header } from '../components/Header';
import { dayLabel, timeLabel } from '../format';
import { useChat } from '../state/ChatContext';
import { font, useColors } from '../theme';

export function SearchScreen({ navigation }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { token, user } = useAuth();
  const { conversation } = useChat();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [openingId, setOpeningId] = useState('');

  useEffect(() => {
    if (!conversation?.id || !user?.id) return undefined;
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return undefined;
    }
    let cancel = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const local = await searchCachedMessages(user.id, conversation.id, q);
        if (!cancel && local.length) setResults(local);
        const remote = await api(
          `/api/conversation/${conversation.id}/search?q=${encodeURIComponent(q)}`,
          { token }
        );
        if (!cancel) setResults(remote.messages || local);
      } catch {
        if (!cancel) {
          const local = await searchCachedMessages(user.id, conversation.id, q);
          setResults(local);
        }
      } finally {
        if (!cancel) setLoading(false);
      }
    }, 280);
    return () => {
      cancel = true;
      clearTimeout(timer);
    };
  }, [query, conversation?.id, token, user?.id]);

  async function openInChat(item) {
    if (!item?.id || !conversation?.id || !user?.id || openingId) return;
    setOpeningId(item.id);
    try {
      let around = await loadMessagesAround(user.id, conversation.id, item.id, { radius: 40 });
      if (!around.some((row) => row.id === item.id)) {
        const data = await api(
          `/api/conversation/${conversation.id}/messages?around=${encodeURIComponent(item.id)}&limit=80`,
          { token }
        );
        around = data.messages || [item];
        await saveMessages(user.id, conversation.id, around);
      }
    } catch {
      // Chat will retry the around fetch.
    } finally {
      setOpeningId('');
      navigation.navigate('Chat', {
        focusId: item.id,
        seedMessage: item,
        highlightQuery: query.trim(),
      });
    }
  }

  return (
    <View style={styles.screen}>
      <Header title="Search" onBack={() => navigation.goBack()} />
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search messages"
        placeholderTextColor={colors.muted}
        style={styles.input}
        autoFocus
        accessibilityLabel="Search messages"
      />
      {loading ? <ActivityIndicator color={colors.teal} style={{ marginTop: 20 }} /> : null}
      <FlatList
        data={results}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <Pressable style={styles.row} onPress={() => openInChat(item)} disabled={Boolean(openingId)}>
            <Text style={styles.meta}>
              {dayLabel(item.createdAt)} · {timeLabel(item.createdAt)}
              {openingId === item.id ? ' · Opening…' : ''}
            </Text>
            <Text style={styles.text} numberOfLines={3}>
              {item.text}
            </Text>
          </Pressable>
        )}
        ListEmptyComponent={
          query.trim().length >= 2 && !loading ? <Text style={styles.empty}>No matches.</Text> : null
        }
      />
    </View>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    input: {
      margin: 16,
      borderRadius: 12,
      backgroundColor: colors.surface,
      paddingHorizontal: 14,
      paddingVertical: 12,
      color: colors.text,
      fontFamily: font.medium,
      fontSize: 16,
    },
    list: { paddingHorizontal: 16, paddingBottom: 40, gap: 10 },
    row: {
      backgroundColor: colors.surface,
      borderRadius: 12,
      padding: 14,
      gap: 6,
    },
    meta: { color: colors.muted, fontFamily: font.medium, fontSize: 12 },
    text: { color: colors.text, fontFamily: font.medium, fontSize: 15, lineHeight: 21 },
    empty: { color: colors.muted, textAlign: 'center', marginTop: 24, fontFamily: font.medium },
  });
}
