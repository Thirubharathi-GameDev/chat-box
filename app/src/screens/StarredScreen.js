import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { api } from '../api';
import { useAuth } from '../auth/AuthContext';
import {
  applyMarks,
  displayUri,
  loadMarks,
  loadMessages,
  loadMessagesAround,
  localMediaUri,
  persistMedia,
  saveMessages,
} from '../cache';
import { Header } from '../components/Header';
import { Waveform } from '../components/Waveform';
import { dayLabel, durationLabel, listTime, partnerTitle, previewLabel } from '../format';
import { useChat } from '../state/ChatContext';
import { font, useColors } from '../theme';
import { createVoiceController, stopAllVoicePlayback } from '../voicePlayback';

const FILTERS = [
  { id: 'all', label: 'All', icon: 'star' },
  { id: 'text', label: 'Text', icon: 'chatbubble-outline' },
  { id: 'voice', label: 'Voice', icon: 'mic-outline' },
  { id: 'media', label: 'Media', icon: 'image-outline' },
];

function typeIcon(type) {
  if (type === 'voice') return 'mic';
  if (type === 'image' || type === 'gif') return 'image';
  if (type === 'sticker') return 'happy-outline';
  return 'chatbubble';
}

function dayKey(iso) {
  const date = new Date(iso);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function StarredScreen({ navigation }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { token, user } = useAuth();
  const { conversation } = useChat();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [playingId, setPlayingId] = useState(null);
  const [progress, setProgress] = useState(0);
  const [busyId, setBusyId] = useState('');
  const [openingId, setOpeningId] = useState('');
  const playbackRef = useRef(null);

  const partnerName = partnerTitle(conversation?.partner);

  useEffect(() => {
    if (!conversation?.id || !user?.id) {
      setLoading(false);
      return undefined;
    }
    let cancel = false;
    Promise.all([
      loadMessages(user.id, conversation.id),
      loadMarks(user.id, conversation.id),
      api(`/api/conversation/${conversation.id}/starred`, { token }).catch(() => ({ messages: [] })),
    ]).then(async ([cached, marks, remote]) => {
      if (cancel) return;
      const hidden = new Set(marks.hidden);
      const map = new Map();
      applyMarks(cached, marks)
        .filter((message) => message.starred && message.id)
        .forEach((message) => map.set(message.id, message));
      (remote.messages || []).forEach((message) => {
        if (hidden.has(message.id) || marks.unstarred.includes(message.id)) return;
        map.set(message.id, { ...map.get(message.id), ...message, starred: true });
      });
      let list = [...map.values()].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      list = await Promise.all(
        list.map(async (message) => {
          if (message.type !== 'voice' || localMediaUri(message) || !message.mediaUrl) return message;
          const localPath = await persistMedia(message.mediaUrl, message.id, 'voice');
          return localPath ? { ...message, localPath } : message;
        })
      );
      if (cancel) return;
      setItems(list);
      setLoading(false);
    });
    return () => {
      cancel = true;
      playbackRef.current?.stop();
      playbackRef.current = null;
      stopAllVoicePlayback();
    };
  }, [conversation?.id, token, user?.id]);

  const filtered = useMemo(() => {
    if (filter === 'all') return items;
    if (filter === 'media') return items.filter((item) => item.type === 'image' || item.type === 'gif');
    return items.filter((item) => item.type === filter);
  }, [items, filter]);

  const sections = useMemo(() => {
    const rows = [];
    let last = '';
    filtered.forEach((message) => {
      const key = dayKey(message.createdAt);
      if (key !== last) {
        rows.push({ kind: 'day', key: `day-${key}`, label: dayLabel(message.createdAt) });
        last = key;
      }
      rows.push({ kind: 'message', key: message.id, message });
    });
    return rows;
  }, [filtered]);

  const counts = useMemo(
    () => ({
      all: items.length,
      text: items.filter((item) => item.type === 'text').length,
      voice: items.filter((item) => item.type === 'voice').length,
      media: items.filter((item) => item.type === 'image' || item.type === 'gif').length,
    }),
    [items]
  );

  async function openInChat(message) {
    if (!message?.id || !conversation?.id || !user?.id || openingId) return;
    setOpeningId(message.id);
    playbackRef.current?.stop();
    playbackRef.current = null;
    stopAllVoicePlayback();
    setPlayingId(null);
    try {
      let around = await loadMessagesAround(user.id, conversation.id, message.id, { radius: 40 });
      if (!around.some((item) => item.id === message.id)) {
        const data = await api(
          `/api/conversation/${conversation.id}/messages?around=${encodeURIComponent(message.id)}&limit=80`,
          { token }
        );
        around = data.messages || [];
        if (!around.some((item) => item.id === message.id)) {
          around = [...around, { ...message, starred: true }];
        }
      }
      if (around.length) {
        const existing = await loadMessages(user.id, conversation.id);
        await saveMessages(user.id, conversation.id, [...existing, ...around]);
      }
    } catch {
      // Chat screen will still try to load around the message.
    } finally {
      setOpeningId('');
      navigation.navigate('Chat', { focusId: message.id, seedMessage: message });
    }
  }

  async function toggleVoice(message) {
    const id = message.id;
    if (playingId === id) {
      playbackRef.current?.pause();
      setPlayingId(null);
      return;
    }
    let uri = localMediaUri(message);
    if (!uri && message.mediaUrl) {
      setBusyId(id);
      uri = await persistMedia(message.mediaUrl, message.id, 'voice');
      if (uri) {
        setItems((prev) => prev.map((item) => (item.id === id ? { ...item, localPath: uri } : item)));
      }
      setBusyId('');
    }
    if (!uri) {
      Alert.alert('Voice message', 'Connect to download this voice note.');
      return;
    }
    try {
      playbackRef.current?.stop();
      stopAllVoicePlayback();
      const controller = createVoiceController({
        uri,
        onUpdate: (status) => {
          if (status.didFinish) {
            setPlayingId(null);
            setProgress(0);
            return;
          }
          const duration = status.duration || (message.durationMs || 0) / 1000;
          if (duration > 0) setProgress(Math.max(0, Math.min(1, status.position / duration)));
        },
      });
      playbackRef.current = controller;
      await controller.play(false, 0);
      setPlayingId(id);
      setProgress(0);
    } catch {
      playbackRef.current?.stop();
      playbackRef.current = null;
      Alert.alert('Voice message', 'Could not play that recording.');
    }
  }

  function renderMessage(message) {
    const mine = message.senderId === user.id;
    const who = mine ? 'You' : partnerName;
    const imageUri = message.type === 'image' || message.type === 'gif' ? displayUri(message) : '';
    const opening = openingId === message.id;
    const playing = playingId === message.id;

    return (
      <Pressable
        onPress={() => openInChat(message)}
        disabled={Boolean(openingId)}
        style={({ pressed }) => [styles.card, pressed && styles.cardPressed, opening && styles.cardOpening]}
      >
        <View style={styles.cardTop}>
          <View style={[styles.typeBadge, mine ? styles.typeBadgeMine : styles.typeBadgeTheirs]}>
            <Ionicons name={typeIcon(message.type)} size={14} color={mine ? colors.header : colors.teal} />
          </View>
          <View style={styles.metaCol}>
            <Text style={styles.who} numberOfLines={1}>
              {who}
            </Text>
            <Text style={styles.time}>{listTime(message.createdAt)}</Text>
          </View>
          <Ionicons name="star" size={16} color={colors.teal} />
        </View>

        {message.type === 'voice' ? (
          <View style={styles.voice}>
            {busyId === message.id ? (
              <View style={styles.playBtn}>
                <ActivityIndicator size="small" color={colors.audioPlayIcon} />
              </View>
            ) : (
              <Pressable
                onPress={() => toggleVoice(message)}
                hitSlop={8}
                style={[styles.playBtn, playing && styles.playBtnActive]}
                accessibilityRole="button"
                accessibilityLabel={playing ? 'Pause voice message' : 'Play voice message'}
              >
                <Ionicons
                  name={playing ? 'pause' : 'play'}
                  size={18}
                  color={playing ? colors.onAccent : colors.audioPlayIcon}
                />
              </Pressable>
            )}
            <View style={styles.waveSlot}>
              <Waveform
                levels={message.waveform}
                progress={playing ? progress : 0}
                color={colors.audioWave}
                dim={colors.audioWaveDim}
                heard={!playing}
                showThumb={playing}
              />
            </View>
            <Text style={styles.duration}>{durationLabel(message.durationMs)}</Text>
          </View>
        ) : imageUri ? (
          <View style={styles.mediaRow}>
            <Image source={{ uri: imageUri }} style={styles.thumb} contentFit="cover" recyclingKey={message.id} />
            <Text style={styles.text}>{message.type === 'gif' ? 'GIF' : 'Photo'}</Text>
          </View>
        ) : (
          <Text style={styles.text} numberOfLines={4}>
            {message.text || previewLabel(message)}
          </Text>
        )}

        <View style={styles.cardBottom}>
          <Text style={styles.openHint}>{opening ? 'Opening…' : 'Open in chat'}</Text>
          {opening ? (
            <ActivityIndicator size="small" color={colors.teal} />
          ) : (
            <Ionicons name="chevron-forward" size={16} color={colors.muted} />
          )}
        </View>
      </Pressable>
    );
  }

  return (
    <View style={styles.screen}>
      <Header
        title="Starred"
        subtitle={loading ? undefined : items.length ? `${items.length} saved` : 'None yet'}
        onBack={() => navigation.goBack()}
      />

      {!loading && items.length > 0 ? (
        <View style={styles.filters}>
          {FILTERS.map((item) => {
            const selected = filter === item.id;
            const count = counts[item.id] || 0;
            if (item.id !== 'all' && count === 0) return null;
            return (
              <Pressable
                key={item.id}
                onPress={() => setFilter(item.id)}
                style={[styles.chip, selected && styles.chipOn]}
                accessibilityRole="button"
                accessibilityState={{ selected }}
              >
                <Ionicons name={item.icon} size={14} color={selected ? colors.onAccent : colors.muted} />
                <Text style={[styles.chipText, selected && styles.chipTextOn]}>
                  {item.label}
                  {item.id !== 'all' ? ` · ${count}` : ''}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.teal} />
        </View>
      ) : items.length === 0 ? (
        <View style={styles.center}>
          <View style={styles.emptyIcon}>
            <Ionicons name="star" size={28} color={colors.teal} />
          </View>
          <Text style={styles.emptyTitle}>Nothing starred</Text>
          <Text style={styles.emptyCopy}>Long-press a message in chat and tap Star to save it here.</Text>
        </View>
      ) : filtered.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.emptyTitle}>No {filter} yet</Text>
          <Pressable onPress={() => setFilter('all')} style={styles.resetChip}>
            <Text style={styles.resetText}>Show all</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={sections}
          keyExtractor={(item) => item.key}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) =>
            item.kind === 'day' ? (
              <Text style={styles.day}>{item.label}</Text>
            ) : (
              renderMessage(item.message)
            )
          }
        />
      )}
    </View>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.background,
    },
    filters: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      paddingHorizontal: 16,
      paddingTop: 14,
      paddingBottom: 4,
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 999,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.line,
    },
    chipOn: {
      backgroundColor: colors.teal,
      borderColor: colors.teal,
    },
    chipText: {
      color: colors.muted,
      fontFamily: font.semibold,
      fontSize: 13,
    },
    chipTextOn: {
      color: colors.onAccent,
    },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 36,
    },
    emptyIcon: {
      width: 72,
      height: 72,
      borderRadius: 24,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 16,
      borderWidth: 1,
      borderColor: colors.line,
    },
    emptyTitle: {
      color: colors.text,
      fontFamily: font.bold,
      fontSize: 20,
      textAlign: 'center',
    },
    emptyCopy: {
      marginTop: 8,
      color: colors.muted,
      fontFamily: font.medium,
      fontSize: 15,
      lineHeight: 22,
      textAlign: 'center',
    },
    resetChip: {
      marginTop: 16,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 999,
      backgroundColor: colors.surface,
    },
    resetText: {
      color: colors.teal,
      fontFamily: font.semibold,
    },
    list: {
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 28,
      gap: 10,
    },
    day: {
      alignSelf: 'center',
      marginTop: 8,
      marginBottom: 2,
      paddingHorizontal: 12,
      paddingVertical: 5,
      borderRadius: 999,
      overflow: 'hidden',
      backgroundColor: colors.day,
      color: colors.muted,
      fontFamily: font.semibold,
      fontSize: 12,
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 20,
      paddingHorizontal: 14,
      paddingTop: 12,
      paddingBottom: 12,
      borderWidth: 1,
      borderColor: colors.line,
    },
    cardPressed: {
      opacity: 0.92,
      transform: [{ scale: 0.99 }],
    },
    cardOpening: {
      borderColor: colors.teal,
    },
    cardTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginBottom: 10,
    },
    typeBadge: {
      width: 32,
      height: 32,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    typeBadgeMine: {
      backgroundColor: colors.outgoing,
    },
    typeBadgeTheirs: {
      backgroundColor: colors.shell,
    },
    metaCol: {
      flex: 1,
      minWidth: 0,
    },
    who: {
      color: colors.text,
      fontFamily: font.bold,
      fontSize: 14,
    },
    time: {
      marginTop: 1,
      color: colors.muted,
      fontFamily: font.medium,
      fontSize: 12,
    },
    text: {
      color: colors.text,
      fontFamily: font.medium,
      fontSize: 15,
      lineHeight: 22,
    },
    mediaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    thumb: {
      width: 64,
      height: 64,
      borderRadius: 14,
      backgroundColor: colors.shell,
    },
    voice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      minHeight: 40,
      backgroundColor: colors.background,
      borderRadius: 14,
      paddingHorizontal: 8,
      paddingVertical: 6,
    },
    playBtn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.audioPlayBg,
    },
    playBtnActive: {
      backgroundColor: colors.audioPlayBgUnplayed,
    },
    waveSlot: {
      flex: 1,
      minWidth: 0,
      height: 28,
      justifyContent: 'center',
    },
    duration: {
      color: colors.audioDuration,
      fontSize: 12,
      minWidth: 32,
      fontFamily: font.medium,
    },
    cardBottom: {
      marginTop: 12,
      paddingTop: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.line,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    openHint: {
      color: colors.muted,
      fontFamily: font.semibold,
      fontSize: 13,
    },
  });
}
