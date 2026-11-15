import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { api, uploadMedia } from '../api';
import { useAuth } from '../auth/AuthContext';
import { Avatar } from '../components/Avatar';
import { Field, PrimaryButton } from '../components/Field';
import { Header } from '../components/Header';
import { partnerTitle } from '../format';
import { useChat } from '../state/ChatContext';
import { font, useColors } from '../theme';
import { KeyboardScreen } from '../useKeyboardInset';

function toDateOnly(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function toIsoDate(value) {
  const date = toDateOnly(value);
  if (!date) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDisplay(value) {
  const date = toDateOnly(value);
  if (!date) return 'Pick a date';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function DateField({ label, value, onChange, minimumDate, colors }) {
  const [open, setOpen] = useState(false);
  const selected = useMemo(() => toDateOnly(value) || toDateOnly(new Date()) || new Date(), [value]);

  function onPick(event, next) {
    if (Platform.OS === 'android') setOpen(false);
    if (event?.type === 'dismissed' || !next) return;
    onChange(toIsoDate(next));
  }

  return (
    <View style={{ marginBottom: 14 }}>
      {label ? (
        <Text
          style={{
            color: colors.muted,
            fontFamily: font.semibold,
            fontSize: 12,
            letterSpacing: 0.6,
            marginBottom: 8,
            textTransform: 'uppercase',
          }}
        >
          {label}
        </Text>
      ) : null}
      <View style={{ backgroundColor: colors.shell, borderRadius: 22, padding: 5 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: colors.surface,
            borderRadius: 17,
            minHeight: 52,
            paddingLeft: 16,
            paddingRight: 8,
          }}
        >
          <Pressable
            onPress={() => setOpen(true)}
            style={{ flex: 1, paddingVertical: 14 }}
            accessibilityRole="button"
            accessibilityLabel={label || 'Pick date'}
          >
            <Text style={{ color: value ? colors.text : colors.muted, fontFamily: font.medium, fontSize: 16 }}>
              {formatDisplay(value)}
            </Text>
          </Pressable>
          {value ? (
            <Pressable
              onPress={() => onChange('')}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear date"
              style={{ paddingHorizontal: 8, paddingVertical: 8 }}
            >
              <Ionicons name="close-circle" size={20} color={colors.muted} />
            </Pressable>
          ) : (
            <Pressable onPress={() => setOpen(true)} hitSlop={8} style={{ paddingHorizontal: 8, paddingVertical: 8 }}>
              <Ionicons name="calendar-outline" size={20} color={colors.teal} />
            </Pressable>
          )}
        </View>
      </View>
      {open ? (
        <DateTimePicker
          value={selected}
          mode="date"
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          minimumDate={minimumDate}
          onChange={onPick}
        />
      ) : null}
      {Platform.OS === 'ios' && open ? (
        <Pressable onPress={() => setOpen(false)} style={{ alignSelf: 'flex-end', marginTop: 6, paddingVertical: 4 }}>
          <Text style={{ color: colors.teal, fontFamily: font.semibold }}>Done</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function PartnerScreen({ navigation }) {
  const { token, applyUser } = useAuth();
  const { conversation, setConversation } = useChat();
  const colors = useColors();
  const partner = conversation?.partner;
  const [nickname, setNickname] = useState(partner?.nickname || '');
  const [countdownLabel, setCountdownLabel] = useState(conversation?.countdownLabel || '');
  const [countdownAt, setCountdownAt] = useState(conversation?.countdownAt ? conversation.countdownAt.slice(0, 10) : '');
  const [anniversaryAt, setAnniversaryAt] = useState(
    conversation?.anniversaryAt ? conversation.anniversaryAt.slice(0, 10) : ''
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [photoDay, setPhotoDay] = useState(null);
  const today = useMemo(() => toDateOnly(new Date()), []);

  useEffect(() => {
    if (!token) return;
    api('/api/shared/photo-of-day', { token })
      .then(setPhotoDay)
      .catch(() => {});
  }, [token]);

  async function save() {
    setSaving(true);
    setError('');
    try {
      const data = await api('/api/me/nickname', { token, method: 'PATCH', body: { nickname } });
      applyUser(data.user);
      if (conversation?.id) {
        const settings = await api(`/api/conversation/${conversation.id}/settings`, {
          token,
          method: 'PATCH',
          body: {
            countdownLabel,
            countdownAt: countdownAt || null,
            anniversaryAt: anniversaryAt || null,
          },
        });
        setConversation((current) =>
          current
            ? {
                ...current,
                partner: { ...current.partner, nickname: data.user.partnerNickname || '' },
                ...settings.conversation,
              }
            : current
        );
      } else {
        setConversation((current) =>
          current
            ? { ...current, partner: { ...current.partner, nickname: data.user.partnerNickname || '' } }
            : current
        );
      }
      navigation.goBack();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function postPhotoOfDay() {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Photos', 'Allow photo access to post.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
    });
    if (result.canceled || !result.assets?.[0]?.uri) return;
    try {
      const uploaded = await uploadMedia(token, result.assets[0].uri, 'image');
      const data = await api('/api/shared/photo-of-day', {
        token,
        method: 'POST',
        body: { mediaUrl: uploaded.url },
      });
      setPhotoDay(data);
    } catch (err) {
      Alert.alert('Photo of the day', err.message);
    }
  }

  const moodLine = [partner?.moodEmoji, partner?.mood].filter(Boolean).join(' ');

  return (
    <KeyboardScreen style={{ backgroundColor: colors.background }}>
      <Header title="Contact" onBack={() => navigation.goBack()} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 24, paddingBottom: 40 }}
      >
        <View style={{ alignItems: 'center', marginBottom: 24 }}>
          <Avatar name={partnerTitle(partner)} photoUrl={partner?.photoUrl} size={112} online={Boolean(partner?.online)} />
          <Text style={{ color: colors.text, fontFamily: font.bold, fontSize: 24, marginTop: 14 }}>
            {partner?.displayName || 'Chat'}
          </Text>
          <Text style={{ color: colors.muted, fontFamily: font.medium, marginTop: 4 }}>{partner?.userId}</Text>
          {moodLine ? (
            <Text style={{ color: colors.teal, fontFamily: font.medium, marginTop: 8 }}>{moodLine}</Text>
          ) : null}
        </View>

        <Field label="Nickname" value={nickname} onChangeText={setNickname} placeholder="Nickname" maxLength={40} />
        <Field
          label="Countdown"
          value={countdownLabel}
          onChangeText={setCountdownLabel}
          placeholder="Label"
          maxLength={40}
        />
        <DateField label="Date" value={countdownAt} onChange={setCountdownAt} minimumDate={today} colors={colors} />
        <DateField label="Anniversary" value={anniversaryAt} onChange={setAnniversaryAt} colors={colors} />

        <Pressable
          onPress={() => navigation.navigate('Gallery')}
          accessibilityRole="button"
          accessibilityLabel="Shared media"
          style={{
            backgroundColor: colors.surface,
            borderRadius: 18,
            paddingHorizontal: 14,
            paddingVertical: 14,
            marginTop: 4,
            marginBottom: 14,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <View
            style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              backgroundColor: colors.shell,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="images-outline" size={22} color={colors.teal} />
          </View>
          <Text style={{ color: colors.text, fontFamily: font.bold, fontSize: 16, flex: 1 }}>Shared media</Text>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </Pressable>

        <View style={{ backgroundColor: colors.surface, borderRadius: 18, padding: 14, marginBottom: 18 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
            <Text style={{ color: colors.text, fontFamily: font.bold, fontSize: 16, flex: 1 }}>Photo of the day</Text>
            <Pressable onPress={postPhotoOfDay} hitSlop={8}>
              <Text style={{ color: colors.teal, fontFamily: font.semibold }}>
                {photoDay?.reveal ? 'Add' : 'Post'}
              </Text>
            </Pressable>
          </View>
          {(photoDay?.photos || []).length ? (
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {photoDay.photos.map((item) => (
                <Image key={item.userId} source={{ uri: item.mediaUrl }} style={{ width: 96, height: 96, borderRadius: 12 }} />
              ))}
            </View>
          ) : (
            <Text style={{ color: colors.muted, fontFamily: font.medium }}>No photos yet today</Text>
          )}
        </View>

        {error ? <Text style={{ color: colors.danger, fontFamily: font.medium, marginBottom: 10 }}>{error}</Text> : null}
        <PrimaryButton label="Save" onPress={save} busy={saving} icon="check" />
      </ScrollView>
    </KeyboardScreen>
  );
}
