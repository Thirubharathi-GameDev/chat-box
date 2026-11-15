import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { memo, useMemo, useRef } from 'react';
import { ActivityIndicator, Animated, Linking, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { displayUri } from '../cache';
import { durationLabel, timeLabel } from '../format';
import { useSpeaker } from '../speaker';
import { font, useColors } from '../theme';
import { EmojiMoment, emojiMoment } from './EmojiMoment';
import { Waveform } from './Waveform';

const URL_RE = /(https?:\/\/[^\s]+)/gi;

function Receipt({ status, pending, failed }) {
  const colors = useColors();
  if (pending || failed) return null;
  if (status === 'read') return <Ionicons name="checkmark-done" size={16} color="#53BDEB" />;
  if (status === 'delivered') return <Ionicons name="checkmark-done" size={16} color={colors.muted} />;
  return <Ionicons name="checkmark" size={16} color={colors.muted} />;
}

function Quote({ reply, mine, partnerName, onPress }) {
  const colors = useColors();
  if (!reply?.messageId) return null;
  const name = reply.senderId && reply.senderName ? reply.senderName : partnerName;
  const voice = reply.type === 'voice';
  const label =
    reply.type === 'image'
      ? 'Photo'
      : reply.type === 'gif'
        ? 'GIF'
        : reply.type === 'sticker'
          ? 'Sticker'
          : voice
            ? reply.text || 'Voice message'
            : reply.text;
  return (
    <Pressable
      onPress={() => onPress?.(reply.messageId)}
      accessibilityRole="button"
      accessibilityLabel="Jump to replied message"
      style={{
        backgroundColor: colors.quote,
        borderLeftColor: mine ? colors.header : colors.teal,
        borderLeftWidth: 3,
        borderRadius: 8,
        paddingHorizontal: 8,
        paddingVertical: 4,
        marginBottom: 4,
      }}
    >
      <Text style={{ color: colors.link, fontFamily: font.bold, fontSize: 13 }} numberOfLines={1}>
        {name || 'Message'}
      </Text>
      {voice ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Ionicons name="mic" size={14} color={colors.muted} />
          <Text style={{ color: colors.muted, fontFamily: font.medium, fontSize: 13 }} numberOfLines={1}>
            {label}
          </Text>
        </View>
      ) : (
        <Text style={{ color: colors.muted, fontFamily: font.medium, fontSize: 13 }} numberOfLines={2}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

function LinkCard({ preview, colors, styles }) {
  if (!preview?.url) return null;
  return (
    <Pressable
      onPress={() => Linking.openURL(preview.url).catch(() => {})}
      style={styles.linkCard}
      accessibilityRole="link"
      accessibilityLabel={preview.title || preview.url}
    >
      {preview.image ? <Image source={{ uri: preview.image }} style={styles.linkImage} contentFit="cover" /> : null}
      <View style={styles.linkBody}>
        <Text style={[styles.linkTitle, { color: colors.text }]} numberOfLines={2}>
          {preview.title || preview.url}
        </Text>
        {preview.description ? (
          <Text style={[styles.linkDesc, { color: colors.muted }]} numberOfLines={2}>
            {preview.description}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

function RichText({ text, styles, colors, highlightQuery, mine }) {
  const textColor = mine ? colors.bubbleTextOut : colors.bubbleTextIn;
  const parts = String(text || '').split(URL_RE);
  if (parts.length === 1 && !highlightQuery) {
    return (
      <Text style={[styles.text, { color: textColor }]} selectable>
        {text}
      </Text>
    );
  }
  const query = highlightQuery?.trim();
  return (
    <Text style={[styles.text, { color: textColor }]} selectable>
      {parts.map((part, index) => {
        if (/^https?:\/\//i.test(part)) {
          return (
            <Text
              key={`url-${index}`}
              style={styles.linkInline}
              onPress={() => Linking.openURL(part).catch(() => {})}
              accessibilityRole="link"
            >
              {part}
            </Text>
          );
        }
        if (!query) return <Text key={`t-${index}`}>{part}</Text>;
        const lower = part.toLowerCase();
        const needle = query.toLowerCase();
        const chunks = [];
        let cursor = 0;
        let found = lower.indexOf(needle);
        let piece = 0;
        while (found >= 0) {
          if (found > cursor) chunks.push(<Text key={`p-${index}-${piece++}`}>{part.slice(cursor, found)}</Text>);
          chunks.push(
            <Text key={`h-${index}-${piece++}`} style={{ backgroundColor: colors.outgoing, color: colors.teal }}>
              {part.slice(found, found + query.length)}
            </Text>
          );
          cursor = found + query.length;
          found = lower.indexOf(needle, cursor);
        }
        if (cursor < part.length) chunks.push(<Text key={`p-${index}-${piece++}`}>{part.slice(cursor)}</Text>);
        return chunks;
      })}
    </Text>
  );
}

function MessageBubbleComponent({
  message,
  mine,
  myId,
  partnerName,
  playing,
  progress,
  playbackRate = 1,
  onCycleRate,
  onToggleVoice,
  onSeekVoice,
  onDownloadVoice,
  voiceReady,
  voiceDownloading,
  voicePlayed,
  onToggleSpeaker,
  onOpenImage,
  onRetry,
  onReply,
  onJump,
  onHold,
  highlight,
  highlightQuery,
  groupStart = true,
  groupEnd = true,
}) {
  const pending = Boolean(message.pending);
  const failed = Boolean(message.failed);
  const waiting = Boolean(message.waiting);
  const moment = message.type === 'text' ? emojiMoment(message.text) : null;
  const speaker = useSpeaker();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const drag = useRef(new Animated.Value(0)).current;
  const replyRef = useRef(onReply);
  const messageRef = useRef(message);
  const mineRef = useRef(mine);
  replyRef.current = onReply;
  messageRef.current = message;
  mineRef.current = mine;

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) => {
        const horizontal = Math.abs(gesture.dx) > 10 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4;
        if (!horizontal || messageRef.current?.deleted) return false;
        return mineRef.current ? gesture.dx < -10 : gesture.dx > 10;
      },
      onPanResponderMove: (_, gesture) => {
        drag.setValue(
          mineRef.current ? Math.max(-76, Math.min(0, gesture.dx)) : Math.max(0, Math.min(gesture.dx, 76))
        );
      },
      onPanResponderRelease: (_, gesture) => {
        const triggered = mineRef.current ? gesture.dx < -52 : gesture.dx > 52;
        if (triggered && messageRef.current?.id && !messageRef.current.deleted) {
          Haptics.selectionAsync().catch(() => {});
          replyRef.current?.(messageRef.current);
        }
        Animated.spring(drag, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 0 }).start();
      },
      onPanResponderTerminate: () => {
        Animated.spring(drag, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 0 }).start();
      },
    })
  ).current;

  const replyName = message.replyTo?.senderId === myId ? 'You' : partnerName;
  const iconOpacity = drag.interpolate({
    inputRange: mine ? [-52, -20, 0] : [0, 20, 52],
    outputRange: mine ? [1, 0.35, 0] : [0, 0.35, 1],
    extrapolate: 'clamp',
  });
  const imageUri = displayUri(message);
  const isMedia = message.type === 'image' || message.type === 'gif';
  const showMeta = groupEnd || failed || waiting || pending;
  const playElapsed = Math.round((message.durationMs || 0) * Math.max(0, Math.min(1, progress)));
  const unplayed = message.type === 'voice' && !mine && !voicePlayed && !playing;
  const hold = () => {
    if (message.deleted) return;
    onHold?.(message);
  };

  return (
    <View
      style={[
        styles.row,
        mine ? styles.mineRow : styles.theirRow,
        message.reactions?.length ? styles.reacting : null,
        groupStart ? styles.groupStart : styles.groupMid,
        groupEnd ? styles.groupEnd : null,
      ]}
      accessibilityLabel={mine ? 'Your message' : 'Partner message'}
    >
      <Animated.View style={[styles.swipeIcon, mine ? styles.swipeIconMine : styles.swipeIconTheirs, { opacity: iconOpacity }]}>
        <Ionicons name="arrow-undo" size={16} color={colors.teal} style={mine ? { transform: [{ scaleX: -1 }] } : null} />
      </Animated.View>
      <Animated.View style={[styles.hitRow, { transform: [{ translateX: drag }] }]} {...pan.panHandlers}>
        <Pressable
          onPress={failed ? onRetry : undefined}
          onLongPress={hold}
          delayLongPress={250}
          style={[styles.hitArea, mine ? styles.hitMine : styles.hitTheirs]}
        >
          <View
            style={[
              styles.bubble,
              mine ? styles.mine : styles.theirs,
              mine && groupEnd ? styles.mineTail : null,
              !mine && groupEnd ? styles.theirTail : null,
              mine && !groupEnd ? styles.mineStacked : null,
              !mine && !groupEnd ? styles.theirStacked : null,
              pending && styles.pending,
              highlight && styles.highlight,
              message.type === 'sticker' && styles.stickerBubble,
            ]}
          >
            {message.deleted ? (
              <View style={styles.deleted}>
                <Ionicons name="ban-outline" size={16} color={colors.muted} />
                <Text style={styles.deletedText}>This message was deleted</Text>
              </View>
            ) : (
              <>
                <Quote
                  reply={message.replyTo ? { ...message.replyTo, senderName: replyName } : null}
                  mine={mine}
                  partnerName={partnerName}
                  onPress={onJump}
                />
                {isMedia && imageUri ? (
                  <Pressable
                    onPress={() => onOpenImage(imageUri)}
                    onLongPress={hold}
                    delayLongPress={250}
                    accessibilityRole="imagebutton"
                    accessibilityLabel={message.type === 'gif' ? 'Open GIF' : 'Open photo'}
                  >
                    <Image
                      source={{ uri: message.localPath || message.mediaUrl || imageUri }}
                      style={message.type === 'gif' ? styles.gif : styles.image}
                      contentFit="cover"
                      recyclingKey={message.id || message.clientId}
                      transition={180}
                      placeholder={
                        message.thumbUrl
                          ? { uri: message.thumbUrl }
                          : { blurhash: 'L6PZfSi_.AyE_3t7t7R**0o#DgR4' }
                      }
                    />
                  </Pressable>
                ) : null}
                {message.type === 'sticker' ? (
                  <Text style={styles.sticker}>{message.text || '✨'}</Text>
                ) : null}
                {message.type === 'voice' ? (
                  <Pressable onLongPress={hold} delayLongPress={250} style={styles.voice}>
                    {voiceDownloading ? (
                      <View style={styles.playBtn}>
                        <ActivityIndicator size="small" color={colors.audioPlayIcon} />
                      </View>
                    ) : voiceReady ? (
                      <Pressable
                        onPress={() => onToggleVoice(message)}
                        onLongPress={hold}
                        delayLongPress={250}
                        hitSlop={8}
                        style={[styles.playBtn, unplayed && styles.playBtnUnplayed]}
                        accessibilityRole="button"
                        accessibilityLabel={playing ? 'Pause voice message' : 'Play voice message'}
                      >
                        <Ionicons
                          name={playing ? 'pause' : 'play'}
                          size={20}
                          color={unplayed ? colors.audioPlayIconUnplayed : colors.audioPlayIcon}
                        />
                      </Pressable>
                    ) : (
                      <Pressable
                        onPress={() => onDownloadVoice?.(message)}
                        onLongPress={hold}
                        delayLongPress={250}
                        hitSlop={8}
                        style={styles.playBtn}
                        accessibilityRole="button"
                        accessibilityLabel="Download voice message"
                      >
                        <Ionicons name="download-outline" size={20} color={colors.audioPlayIcon} />
                      </Pressable>
                    )}
                    <View style={styles.waveSlot}>
                      <Waveform
                        levels={message.waveform}
                        progress={voiceReady ? progress : 0}
                        color={colors.audioWave}
                        dim={colors.audioWaveDim}
                        heard={!unplayed}
                        showThumb={Boolean(playing || progress > 0)}
                        onSeek={voiceReady ? (ratio) => onSeekVoice?.(message, ratio) : undefined}
                        onLongPress={hold}
                      />
                    </View>
                    <Text style={[styles.duration, unplayed && { color: colors.audioWave }]}>
                      {playing || progress > 0 ? durationLabel(playElapsed) : durationLabel(message.durationMs)}
                    </Text>
                    {voiceReady && playing ? (
                      <Pressable
                        onPress={onCycleRate}
                        onLongPress={hold}
                        delayLongPress={250}
                        hitSlop={8}
                        style={styles.rate}
                        accessibilityRole="button"
                        accessibilityLabel={`Playback speed ${playbackRate}x`}
                      >
                        <Text style={styles.rateText}>{playbackRate}x</Text>
                      </Pressable>
                    ) : null}
                    {voiceReady ? (
                      <Pressable
                        onPress={onToggleSpeaker}
                        onLongPress={hold}
                        delayLongPress={250}
                        hitSlop={8}
                        style={styles.speaker}
                        accessibilityRole="button"
                        accessibilityLabel={speaker ? 'Speaker on' : 'Earpiece'}
                      >
                        <Ionicons name={speaker ? 'volume-high' : 'ear-outline'} size={16} color={colors.audioPlayIcon} />
                      </Pressable>
                    ) : null}
                    {unplayed ? <View style={styles.unplayedDot} /> : null}
                  </Pressable>
                ) : null}
                {message.transcript ? <Text style={styles.transcript}>{message.transcript}</Text> : null}
                {moment ? (
                  <EmojiMoment moment={moment} messageKey={message.id || message.clientId} />
                ) : message.type === 'text' ? (
                  <RichText
                    text={message.text}
                    styles={styles}
                    colors={colors}
                    highlightQuery={highlightQuery}
                    mine={mine}
                  />
                ) : null}
                <LinkCard preview={message.linkPreview} colors={colors} styles={styles} />
              </>
            )}
            {showMeta ? (
              <View style={styles.meta}>
                {message.type === 'voice' && pending && !failed && !waiting ? (
                  <ActivityIndicator size="small" color={colors.teal} />
                ) : null}
                {failed ? <Text style={styles.failed}>Failed · tap to retry</Text> : null}
                {message.edited && !message.deleted ? <Text style={styles.edited}>Edited</Text> : null}
                {message.pinned && !message.deleted ? <Ionicons name="pin" size={12} color={colors.teal} /> : null}
                <Text style={[styles.time, waiting && { color: colors.teal }]}>
                  {waiting ? 'Waiting' : pending && !failed ? 'Sending' : timeLabel(message.createdAt)}
                </Text>
                {!message.deleted && !mine && message.removedForSender ? (
                  <Ionicons name="trash-outline" size={13} color={colors.muted} />
                ) : null}
                {!message.deleted && message.starred ? <Ionicons name="star" size={12} color={colors.teal} /> : null}
                {mine && !message.deleted ? <Receipt status={message.status} pending={pending} failed={failed} /> : null}
              </View>
            ) : null}
          </View>
          {!message.deleted && Array.isArray(message.reactions) && message.reactions.length ? (
            <View style={[styles.reactions, mine ? styles.reactionsMine : styles.reactionsTheirs]}>
              {groupReactions(message.reactions).map((item) => (
                <Text key={item.emoji} style={styles.reaction}>
                  {item.emoji}
                  {item.count > 1 ? ` ${item.count}` : ''}
                </Text>
              ))}
            </View>
          ) : null}
        </Pressable>
      </Animated.View>
    </View>
  );
}

function groupReactions(reactions) {
  const counts = new Map();
  reactions.forEach((item) => {
    if (!item?.emoji) return;
    counts.set(item.emoji, (counts.get(item.emoji) || 0) + 1);
  });
  return [...counts.entries()].map(([emoji, count]) => ({ emoji, count }));
}

function makeStyles(colors) {
  return StyleSheet.create({
    row: {
      paddingHorizontal: 10,
      width: '100%',
      position: 'relative',
    },
    hitRow: {
      width: '100%',
    },
    hitArea: {
      width: '100%',
      flexDirection: 'row',
      alignItems: 'flex-end',
      minHeight: 36,
    },
    hitMine: { justifyContent: 'flex-end' },
    hitTheirs: { justifyContent: 'flex-start' },
    groupStart: { marginTop: 6 },
    groupMid: { marginTop: 6 },
    groupEnd: { marginBottom: 2 },
    mineRow: { justifyContent: 'flex-end' },
    theirRow: { justifyContent: 'flex-start' },
    reacting: { marginBottom: 12 },
    deleted: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 },
    edited: { color: colors.muted, fontFamily: font.medium, fontSize: 11, marginRight: 4 },
    deletedText: { color: colors.muted, fontFamily: font.medium, fontStyle: 'italic', fontSize: 14 },
    swipeIcon: { position: 'absolute', top: 0, bottom: 0, justifyContent: 'center', zIndex: 2 },
    swipeIconTheirs: { left: 10 },
    swipeIconMine: { right: 10 },
    highlight: { borderWidth: 1, borderColor: colors.teal },
    reactions: {
      position: 'absolute',
      bottom: -10,
      flexDirection: 'row',
      gap: 4,
      backgroundColor: colors.surface,
      borderRadius: 10,
      paddingHorizontal: 4,
      paddingVertical: 1,
    },
    reactionsMine: { right: 8 },
    reactionsTheirs: { left: 8 },
    reaction: { fontSize: 12 },
    bubble: {
      maxWidth: '82%',
      borderRadius: 16,
      overflow: 'visible',
      paddingHorizontal: 8,
      paddingTop: 6,
      paddingBottom: 4,
    },
    stickerBubble: { backgroundColor: 'transparent', paddingHorizontal: 0 },
    mine: { backgroundColor: colors.outgoing },
    theirs: { backgroundColor: colors.incoming },
    mineTail: { borderBottomRightRadius: 4 },
    theirTail: { borderBottomLeftRadius: 4 },
    mineStacked: { borderBottomRightRadius: 16, borderTopRightRadius: 16 },
    theirStacked: { borderBottomLeftRadius: 16, borderTopLeftRadius: 16 },
    pending: { opacity: 0.72 },
    text: { color: colors.bubbleTextIn, fontSize: 16, lineHeight: 22, paddingHorizontal: 2, fontFamily: font.medium },
    linkInline: {
      color: colors.link,
      textDecorationLine: 'underline',
      fontFamily: font.semibold,
    },
    sticker: { fontSize: 64, lineHeight: 72 },
    image: { width: 220, height: 220, borderRadius: 12, backgroundColor: colors.shell },
    gif: { width: 220, height: 180, borderRadius: 12, backgroundColor: colors.shell },
    voice: {
      width: 250,
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 2,
      gap: 6,
    },
    waveSlot: {
      flex: 1,
      minWidth: 0,
      height: 28,
      justifyContent: 'center',
    },
    playBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.audioPlayBg,
      flexShrink: 0,
    },
    playBtnUnplayed: {
      backgroundColor: colors.audioPlayBgUnplayed,
    },
    unplayedDot: {
      position: 'absolute',
      top: 0,
      right: 0,
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.audioWave,
    },
    speaker: {
      width: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    rate: {
      minWidth: 30,
      height: 22,
      borderRadius: 11,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.audioPlayBg,
      paddingHorizontal: 4,
      flexShrink: 0,
    },
    rateText: { color: colors.audioPlayIcon, fontFamily: font.bold, fontSize: 10 },
    transcript: { color: colors.muted, fontFamily: font.medium, fontSize: 12, marginTop: 4, fontStyle: 'italic' },
    meta: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 4, marginTop: 2 },
    time: { color: colors.muted, fontSize: 11, fontFamily: font.medium },
    duration: {
      color: colors.audioDuration,
      fontSize: 11,
      minWidth: 28,
      fontFamily: font.medium,
      flexShrink: 0,
    },
    failed: { color: colors.danger, fontSize: 11, fontFamily: font.bold },
    linkCard: {
      marginTop: 6,
      borderRadius: 8,
      overflow: 'hidden',
      backgroundColor: colors.shell,
    },
    linkImage: { width: '100%', height: 110 },
    linkBody: { padding: 8, gap: 2 },
    linkTitle: { fontFamily: font.semibold, fontSize: 13 },
    linkDesc: { fontFamily: font.medium, fontSize: 12 },
  });
}

export const MessageBubble = memo(MessageBubbleComponent);
