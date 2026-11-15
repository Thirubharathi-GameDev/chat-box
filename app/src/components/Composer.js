import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import {
  RecordingPresets,
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Alert,
  Animated,
  AppState,
  LayoutAnimation,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  UIManager,
  View,
} from 'react-native';
import { durationLabel } from '../format';
import { DEFAULT_REACTIONS, loadRecentReactions } from '../recentReactions';
import { font, useColors } from '../theme';
import { useToast } from '../toast';
import { AttachMenu } from './AttachMenu';
import { EmojiPanel } from './EmojiPanel';
import { Waveform, downsampleLevels, normalizeMeter } from './Waveform';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

export function Composer({
  onSendText,
  onPickImage,
  onPickCamera,
  onOpenStickers,
  onOpenGifs,
  onVoice,
  onTyping,
  onRecording,
  disabled,
  reply,
  onCancelReply,
  draft = '',
  onDraft,
  editing,
  onCancelEdit,
  onSubmitEdit,
}) {
  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
    numberOfChannels: 1,
    bitRate: 48000,
    sampleRate: 22050,
    android: {
      ...RecordingPresets.HIGH_QUALITY.android,
      extension: '.m4a',
      outputFormat: 'mpeg4',
      audioEncoder: 'aac',
      sampleRate: 22050,
      bitRate: 48000,
      numberOfChannels: 1,
    },
    ios: {
      ...RecordingPresets.HIGH_QUALITY.ios,
      extension: '.m4a',
      outputFormat: 'mpeg4aac',
      audioQuality: 32,
      sampleRate: 22050,
      bitRate: 48000,
      numberOfChannels: 1,
    },
    web: {
      mimeType: 'audio/webm',
      bitsPerSecond: 48000,
    },
  });
  const recorderState = useAudioRecorderState(recorder, 80);
  const toast = useToast();
  const [text, setText] = useState(draft);
  const inputRef = useRef(null);
  const keepFocus = useRef(false);
  const textRef = useRef(draft);
  const dirty = useRef(false);
  textRef.current = text;
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [quickEmoji, setQuickEmoji] = useState(DEFAULT_REACTIONS);
  const [recording, setRecording] = useState(false);
  const [locked, setLocked] = useState(false);
  const [paused, setPaused] = useState(false);
  const [preview, setPreview] = useState(null);
  const activeRef = useRef(false);
  const preparingRef = useRef(false);
  const gestureRef = useRef(0);
  const cancelRef = useRef(false);
  const lockedRef = useRef(false);
  const startedAt = useRef(0);
  const pausedAt = useRef(0);
  const pausedTotal = useRef(0);
  const samplesRef = useRef([]);
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState([]);
  const [armed, setArmed] = useState(false);
  const [lockHint, setLockHint] = useState(false);
  const slide = useRef(new Animated.Value(0)).current;
  const micScale = useRef(new Animated.Value(1)).current;
  const pulse = useRef(new Animated.Value(1)).current;
  const attachSpin = useRef(new Animated.Value(0)).current;
  const sendMorph = useRef(new Animated.Value(0)).current;
  const armedRef = useRef(false);
  const reduceMotion = useRef(false);
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then((value) => {
        reduceMotion.current = Boolean(value);
      })
      .catch(() => {});
    loadRecentReactions().then(setQuickEmoji).catch(() => {});
  }, []);

  useEffect(() => {
    if (dirty.current) return;
    if (draft && draft !== textRef.current) setText(draft);
  }, [draft]);

  useEffect(() => {
    if (!editing?.id) return;
    dirty.current = true;
    setText(editing.text || '');
  }, [editing?.id]);

  useEffect(() => {
    const hasText = Boolean(text.trim()) || Boolean(editing?.id);
    Animated.timing(sendMorph, {
      toValue: hasText ? 1 : 0,
      duration: reduceMotion.current ? 0 : 160,
      useNativeDriver: true,
    }).start();
  }, [text, editing?.id, sendMorph]);

  useEffect(() => {
    Animated.timing(attachSpin, {
      toValue: attachOpen ? 1 : 0,
      duration: reduceMotion.current ? 0 : 180,
      useNativeDriver: true,
    }).start();
  }, [attachOpen, attachSpin]);

  function updateText(value) {
    dirty.current = true;
    if (!reduceMotion.current) {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    }
    setText(value);
    if (!editing?.id) onDraft?.(value);
  }

  const recordingNotify = useRef(onRecording);
  recordingNotify.current = onRecording;
  useEffect(() => () => recordingNotify.current?.(false), []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        if (!activeRef.current && !preparingRef.current) actions.current.silence?.();
        return;
      }
      if (!activeRef.current) return;
      if (lockedRef.current) return;
      cancelRef.current = true;
      gestureRef.current += 1;
      actions.current.finish?.();
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!recording || paused) return undefined;
    const timer = setInterval(() => setElapsed(Date.now() - startedAt.current - pausedTotal.current), 200);
    return () => clearInterval(timer);
  }, [recording, paused]);

  useEffect(() => {
    if (!recording || paused || !recorderState.isRecording) return;
    const level = normalizeMeter(recorderState.metering);
    samplesRef.current.push(level);
    setLevels(samplesRef.current.slice(-32));
  }, [recording, paused, recorderState.durationMillis, recorderState.isRecording, recorderState.metering]);

  useEffect(() => {
    if (!recording || reduceMotion.current) {
      pulse.setValue(1);
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.35, duration: 420, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 420, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [recording, pulse]);

  const sendingText = useRef(false);

  async function sendText() {
    if (sendingText.current || disabled) return;
    const value = String(textRef.current || '').trim();
    if (!value) return;
    sendingText.current = true;
    try {
      if (editing?.id) {
        dirty.current = true;
        setText(draft || '');
        onTyping?.(false);
        onSubmitEdit?.(editing.id, value);
        return;
      }
      dirty.current = true;
      setText('');
      textRef.current = '';
      onDraft?.('');
      setEmojiOpen(false);
      onTyping?.(false);
      await onSendText(value);
    } finally {
      sendingText.current = false;
    }
  }

  function withTimeout(promise, ms) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), ms);
      Promise.resolve(promise).then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error) => {
          clearTimeout(timer);
          reject(error);
        }
      );
    });
  }

  async function silenceRecorder() {
    preparingRef.current = false;
    try {
      const status = recorder.getStatus();
      if (!recorder.isRecording && !status?.isRecording && !status?.canRecord) return;
      await withTimeout(recorder.stop(), 4000);
    } catch {
      // The recorder was already idle, or this reset could not finish.
    }
  }

  async function beginRecording(gesture) {
    if (disabled) return;
    const alive = () => gestureRef.current === gesture;
    if (activeRef.current) {
      await finishRecording();
      if (!alive()) return;
    }
    try {
      const current = await getRecordingPermissionsAsync();
      if (!alive()) return;
      if (!current.granted) {
        keepFocus.current = false;
        const asked = await requestRecordingPermissionsAsync();
        if (!alive()) return;
        if (!asked.granted) {
          Alert.alert('Microphone', 'Allow microphone access to send voice messages.');
        }
        return;
      }

      preparingRef.current = true;
      onRecording?.(true);
      await silenceRecorder();
      if (!alive()) return;
      preparingRef.current = true;
      await withTimeout(
        setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
          interruptionMode: 'doNotMix',
          shouldPlayInBackground: false,
          shouldRouteThroughEarpiece: false,
        }),
        8000
      );
      if (!alive()) {
        await silenceRecorder();
        onRecording?.(false);
        return;
      }
      try {
        await withTimeout(recorder.prepareToRecordAsync(), 8000);
      } catch {
        await silenceRecorder();
        if (!alive()) {
          onRecording?.(false);
          return;
        }
        preparingRef.current = true;
        await withTimeout(recorder.prepareToRecordAsync(), 8000);
      }
      if (!alive() || cancelRef.current) {
        await silenceRecorder();
        onRecording?.(false);
        return;
      }
      samplesRef.current = [];
      setLevels([]);
      setPreview(null);
      pausedTotal.current = 0;
      pausedAt.current = 0;
      setPaused(false);
      recorder.record();
      preparingRef.current = false;
      activeRef.current = true;
      startedAt.current = Date.now();
      setRecording(true);
      setElapsed(0);
      onTyping?.(false);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      if (!reduceMotion.current) {
        Animated.spring(micScale, { toValue: 1.35, useNativeDriver: true, speed: 18, bounciness: 6 }).start();
      }
    } catch {
      activeRef.current = false;
      preparingRef.current = false;
      setRecording(false);
      onRecording?.(false);
      await silenceRecorder();
      if (alive()) Alert.alert('Voice message', 'Could not start recording.');
    }
  }

  async function pauseLocked() {
    if (!lockedRef.current || !activeRef.current) return;
    try {
      await withTimeout(recorder.stop(), 8000);
      pausedAt.current = Date.now();
      setPaused(true);
      const durationMs = Date.now() - startedAt.current - pausedTotal.current;
      const waveform = downsampleLevels(samplesRef.current, 36).map((level) => Math.round(level * 100));
      setPreview({
        uri: recorder.uri || '',
        durationMs,
        waveform,
      });
    } catch {
      // Keep recording UI; user can still cancel.
    }
  }

  async function finishRecording({ forceCancel = false, forceSend = false } = {}) {
    const wasActive = activeRef.current;
    const cancelled = forceCancel || (cancelRef.current && !forceSend);
    const wasLocked = lockedRef.current;
    cancelRef.current = false;
    activeRef.current = false;
    preparingRef.current = false;
    lockedRef.current = false;
    setLocked(false);
    setLockHint(false);
    if (!reduceMotion.current) {
      Animated.spring(micScale, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 0 }).start();
    } else {
      micScale.setValue(1);
    }
    if (!wasActive) {
      releaseKeyboard();
      return;
    }
    setRecording(false);
    onRecording?.(false);
    let uri = preview?.uri || '';
    let durationMs = preview?.durationMs || 0;
    let waveform = preview?.waveform || [];
    try {
      if (!paused || !uri) {
        durationMs = Date.now() - startedAt.current - pausedTotal.current;
        waveform = downsampleLevels(samplesRef.current, 36).map((level) => Math.round(level * 100));
        await withTimeout(recorder.stop(), 8000);
        uri = recorder.uri || uri;
      }
    } catch {
      uri = uri || '';
      await silenceRecorder();
    } finally {
      samplesRef.current = [];
      setLevels([]);
      setPaused(false);
      setPreview(null);
      releaseKeyboard();
      slide.setValue(0);
      armedRef.current = false;
      setArmed(false);
    }
    if (cancelled) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      return;
    }
    if (!wasLocked && durationMs < 700) {
      toast.show('Hold to record');
      return;
    }
    if (durationMs < 700 || !uri) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    onVoice(uri, durationMs, waveform);
  }

  function lockRecording() {
    if (lockedRef.current || !activeRef.current) return;
    lockedRef.current = true;
    setLocked(true);
    setLockHint(false);
    cancelRef.current = false;
    armedRef.current = false;
    setArmed(false);
    slide.setValue(0);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    if (!reduceMotion.current) {
      Animated.spring(micScale, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 4 }).start();
    }
  }

  function holdKeyboard() {
    keepFocus.current = true;
    inputRef.current?.focus();
  }

  function releaseKeyboard() {
    inputRef.current?.focus();
    setTimeout(() => {
      keepFocus.current = false;
    }, 400);
  }

  const actions = useRef({});
  actions.current = {
    begin: beginRecording,
    finish: finishRecording,
    silence: silenceRecorder,
    holdKeyboard,
    lock: lockRecording,
    disabled,
  };

  const micPan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => {
        if (actions.current.disabled || lockedRef.current) return false;
        actions.current.holdKeyboard();
        return true;
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        slide.setValue(0);
        armedRef.current = false;
        setArmed(false);
        setLockHint(false);
        gestureRef.current += 1;
        actions.current.begin(gestureRef.current);
      },
      onPanResponderMove: (_, gesture) => {
        if (lockedRef.current) return;
        const x = Math.max(-140, Math.min(0, gesture.dx));
        slide.setValue(x);
        const cancelNext = x <= -88;
        if (cancelNext !== armedRef.current) {
          armedRef.current = cancelNext;
          cancelRef.current = cancelNext;
          setArmed(cancelNext);
          if (cancelNext) Haptics.selectionAsync().catch(() => {});
        }
        const lockNext = gesture.dy <= -80 && Math.abs(gesture.dx) < 40;
        setLockHint(lockNext);
        if (lockNext) actions.current.lock();
      },
      onPanResponderRelease: () => {
        if (lockedRef.current) return;
        gestureRef.current += 1;
        actions.current.finish();
        slide.setValue(0);
        armedRef.current = false;
        setArmed(false);
        setLockHint(false);
      },
      onPanResponderTerminate: () => {
        if (lockedRef.current) return;
        gestureRef.current += 1;
        if (!armedRef.current) cancelRef.current = false;
        actions.current.finish();
        slide.setValue(0);
        armedRef.current = false;
        setArmed(false);
        setLockHint(false);
      },
    })
  ).current;

  const trashOpacity = slide.interpolate({
    inputRange: [-120, -88, -40, 0],
    outputRange: [1, 1, 0.2, 0],
    extrapolate: 'clamp',
  });
  const hintOpacity = slide.interpolate({
    inputRange: [-120, -88, -40, 0],
    outputRange: [0, 0.2, 0.8, 1],
    extrapolate: 'clamp',
  });
  const attachRotate = attachSpin.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '45deg'],
  });

  function onAttachSelect(id) {
    if (id === 'stickers') onOpenStickers?.();
    else if (id === 'gifs') onOpenGifs?.();
    else if (id === 'photos') onPickImage?.();
    else if (id === 'camera') onPickCamera?.();
  }

  const showSend = Boolean(text.trim()) && !recording;
  const micOpacity = sendMorph.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  const sendOpacity = sendMorph;

  return (
    <ScrollView
      keyboardShouldPersistTaps="always"
      keyboardDismissMode="none"
      scrollEnabled={false}
      bounces={false}
      style={styles.wrap}
    >
      {emojiOpen ? (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.quickRow}
          >
            {quickEmoji.map((emoji) => (
              <Pressable
                key={emoji}
                style={styles.quickChip}
                onPress={() => updateText(`${textRef.current}${emoji}`)}
                accessibilityRole="button"
                accessibilityLabel={`Insert ${emoji}`}
                hitSlop={6}
              >
                <Text style={styles.quickEmoji}>{emoji}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <EmojiPanel onPick={(emoji) => updateText(`${textRef.current}${emoji}`)} />
        </>
      ) : null}
      {editing?.id && !recording ? (
        <View style={styles.reply}>
          <View style={styles.replyBody}>
            <Text style={styles.replyName}>Edit message</Text>
            <Text style={styles.replyText} numberOfLines={1}>
              {editing.text}
            </Text>
          </View>
          <Pressable
            onPress={() => {
              dirty.current = true;
              setText(draft || '');
              onCancelEdit?.();
            }}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Cancel edit"
          >
            <Ionicons name="close" size={20} color={colors.muted} />
          </Pressable>
        </View>
      ) : null}
      {reply && !recording && !editing?.id ? (
        <View style={styles.reply}>
          <View style={styles.replyBody}>
            <Text style={styles.replyName} numberOfLines={1}>
              {reply.author}
            </Text>
            <View style={styles.replyLine}>
              {reply.type === 'voice' ? <Ionicons name="mic" size={14} color={colors.muted} /> : null}
              <Text style={styles.replyText} numberOfLines={1}>
                {reply.text}
              </Text>
            </View>
          </View>
          <Pressable onPress={onCancelReply} hitSlop={12} accessibilityRole="button" accessibilityLabel="Cancel reply">
            <Ionicons name="close" size={20} color={colors.muted} />
          </Pressable>
        </View>
      ) : null}

      {locked && recording ? (
        <View style={styles.lockedBar}>
          <Pressable
            style={styles.lockedAction}
            onPress={() => finishRecording({ forceCancel: true })}
            accessibilityRole="button"
            accessibilityLabel="Delete recording"
            hitSlop={8}
          >
            <Ionicons name="trash-outline" size={22} color={colors.danger} />
          </Pressable>
          <View style={styles.lockedCenter}>
            <Animated.View style={[styles.dot, { opacity: pulse }]} />
            <Text style={styles.timer}>{durationLabel(elapsed)}</Text>
            <View style={styles.liveWave}>
              <Waveform
                levels={preview?.waveform || levels}
                progress={0}
                color={colors.audioWave}
                dim={colors.audioWaveDim}
              />
            </View>
          </View>
          {!paused ? (
            <Pressable
              style={styles.lockedAction}
              onPress={pauseLocked}
              accessibilityRole="button"
              accessibilityLabel="Preview recording"
              hitSlop={8}
            >
              <Ionicons name="pause" size={22} color={colors.header} />
            </Pressable>
          ) : null}
          <Pressable
            style={styles.send}
            onPress={() => finishRecording({ forceSend: true })}
            accessibilityRole="button"
            accessibilityLabel="Send voice message"
            hitSlop={8}
          >
            <Ionicons name="send" size={18} color={colors.onAccent} />
          </Pressable>
        </View>
      ) : (
        <View style={styles.bar}>
          {recording ? null : (
            <Pressable
              style={styles.icon}
              onPress={() => setEmojiOpen((open) => !open)}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={emojiOpen ? 'Show keyboard' : 'Open emoji picker'}
              hitSlop={8}
            >
              <Ionicons name={emojiOpen ? 'keypad-outline' : 'happy-outline'} size={26} color={colors.muted} />
            </Pressable>
          )}
          <View style={styles.field}>
            <TextInput
              ref={inputRef}
              value={text}
              onChangeText={(value) => {
                updateText(value);
                onTyping?.(Boolean(value.trim()));
              }}
              onBlur={() => {
                if (!keepFocus.current) return;
                requestAnimationFrame(() => inputRef.current?.focus());
              }}
              placeholder="Message"
              placeholderTextColor={colors.muted}
              style={[styles.input, recording && styles.inputHidden]}
              multiline
              maxLength={4000}
              blurOnSubmit={false}
              editable={!disabled}
              accessibilityLabel="Message"
            />
            {recording ? (
              <View pointerEvents="none" style={styles.recordSlot}>
                <Animated.View style={[styles.dot, { opacity: pulse }]} />
                <Text style={styles.timer}>{durationLabel(elapsed)}</Text>
                <View style={styles.liveWave}>
                  <Waveform levels={levels} progress={0} color={colors.audioWave} dim={colors.audioWaveDim} />
                </View>
                <Animated.View style={{ opacity: trashOpacity }}>
                  <Ionicons name="trash" size={18} color={colors.danger} />
                </Animated.View>
                <Animated.Text style={[styles.slideHint, armed && styles.slideHintArmed, { opacity: hintOpacity }]} numberOfLines={1}>
                  {armed ? 'Release to cancel' : '‹  Slide to cancel'}
                </Animated.Text>
              </View>
            ) : null}
          </View>
          {recording || editing?.id ? null : (
            <Pressable
              style={styles.icon}
              onPress={() => setAttachOpen(true)}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel="Attach"
              hitSlop={8}
            >
              <Animated.View style={{ transform: [{ rotate: attachRotate }] }}>
                <Ionicons name="attach" size={26} color={colors.muted} style={{ transform: [{ rotate: '-45deg' }] }} />
              </Animated.View>
            </Pressable>
          )}
          {editing?.id && !text.trim() ? (
            <Pressable style={[styles.send, styles.sendIdle]} disabled accessibilityLabel="Save edit">
              <Ionicons name="checkmark" size={18} color={colors.onAccent} />
            </Pressable>
          ) : showSend || editing?.id ? (
            <Animated.View style={{ opacity: sendOpacity }}>
              <Pressable
                style={styles.send}
                onPress={sendText}
                disabled={disabled}
                accessibilityRole="button"
                accessibilityLabel={editing?.id ? 'Save edit' : 'Send message'}
                hitSlop={8}
              >
                <Ionicons name={editing?.id ? 'checkmark' : 'send'} size={18} color={colors.onAccent} />
              </Pressable>
            </Animated.View>
          ) : (
            <View style={styles.micWrap}>
              {recording && !locked ? (
                <View style={[styles.lockHint, lockHint && styles.lockHintOn]}>
                  <Ionicons name="lock-closed" size={14} color={lockHint ? colors.teal : colors.muted} />
                </View>
              ) : null}
              <Animated.View
                style={{
                  opacity: micOpacity,
                  transform: [{ translateX: slide }, { scale: micScale }],
                }}
                {...micPan.panHandlers}
              >
                <View style={[styles.send, recording && styles.sendRecording]} accessibilityLabel="Hold to record voice message">
                  {recording ? <View style={styles.micHalo} /> : null}
                  <Ionicons name="mic" size={20} color={colors.onAccent} />
                </View>
              </Animated.View>
            </View>
          )}
        </View>
      )}
      <AttachMenu visible={attachOpen} onClose={() => setAttachOpen(false)} onSelect={onAttachSelect} />
    </ScrollView>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    wrap: {
      flexGrow: 0,
    },
    bar: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      paddingHorizontal: 8,
      paddingTop: 8,
      backgroundColor: colors.background,
    },
    lockedBar: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 8,
      paddingTop: 8,
      paddingBottom: 4,
      gap: 6,
      backgroundColor: colors.background,
    },
    lockedAction: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    lockedCenter: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: colors.surface,
      borderRadius: 22,
      paddingHorizontal: 12,
      minHeight: 44,
    },
    field: {
      flex: 1,
      marginHorizontal: 4,
      justifyContent: 'flex-end',
    },
    input: {
      maxHeight: 120,
      backgroundColor: colors.surface,
      borderRadius: 22,
      paddingHorizontal: 14,
      paddingTop: 10,
      paddingBottom: 10,
      fontSize: 16,
      color: colors.text,
      fontFamily: font.medium,
      minHeight: 44,
    },
    inputHidden: {
      opacity: 0,
    },
    recordSlot: {
      ...StyleSheet.absoluteFillObject,
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.surface,
      borderRadius: 22,
      paddingHorizontal: 12,
    },
    liveWave: {
      flex: 1,
      height: 26,
      minWidth: 48,
    },
    icon: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sendIdle: {
      opacity: 0.45,
    },
    send: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: colors.green,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 2,
      overflow: 'visible',
    },
    sendRecording: {
      backgroundColor: colors.danger,
    },
    micWrap: {
      alignItems: 'center',
      justifyContent: 'flex-end',
    },
    micHalo: {
      position: 'absolute',
      width: 58,
      height: 58,
      borderRadius: 29,
      borderWidth: 3,
      borderColor: 'rgba(196,71,71,0.35)',
    },
    lockHint: {
      position: 'absolute',
      top: -28,
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
      opacity: 0.7,
    },
    lockHintOn: {
      opacity: 1,
      backgroundColor: colors.outgoing,
    },
    reply: {
      flexDirection: 'row',
      alignItems: 'center',
      marginHorizontal: 12,
      marginTop: 8,
      paddingHorizontal: 10,
      paddingVertical: 8,
      backgroundColor: colors.surface,
      borderLeftWidth: 3,
      borderLeftColor: colors.header,
      borderRadius: 8,
    },
    replyBody: {
      flex: 1,
      marginRight: 8,
    },
    replyName: {
      color: colors.header,
      fontFamily: font.bold,
      fontSize: 13,
    },
    replyLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    replyText: {
      color: colors.muted,
      fontFamily: font.medium,
      fontSize: 13,
      flexShrink: 1,
    },
    timer: {
      color: colors.danger,
      fontFamily: font.bold,
      minWidth: 36,
    },
    dot: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: colors.danger,
    },
    slideHint: {
      color: colors.muted,
      fontFamily: font.semibold,
      fontSize: 13,
      maxWidth: 120,
    },
    slideHintArmed: {
      color: colors.danger,
    },
    quickRow: {
      paddingHorizontal: 10,
      paddingTop: 8,
      gap: 8,
    },
    quickChip: {
      minWidth: 44,
      minHeight: 40,
      borderRadius: 20,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 10,
    },
    quickEmoji: {
      fontSize: 22,
    },
  });
}
