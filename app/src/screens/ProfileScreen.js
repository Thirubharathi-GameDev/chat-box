import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { api, uploadProfilePhoto } from '../api';
import { useAuth } from '../auth/AuthContext';
import { Avatar } from '../components/Avatar';
import { Field, PrimaryButton } from '../components/Field';
import { Header } from '../components/Header';
import { LOCK_INTERVALS } from '../appLock';
import { useAppLock } from '../components/AppLock';
import { clearKeyPair, loadOrCreateKeyPair } from '../e2ee';
import { loadPushEnabled, savePushEnabled, syncAccountPush } from '../notifications';
import { useChat } from '../state/ChatContext';
import { font, themes, useColors, useTheme } from '../theme';
import { KeyboardScreen } from '../useKeyboardInset';
import { useWallpaper, wallpapers } from '../wallpaper';

function SettingRow({ title, value, onValueChange, disabled, colors, last }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 14,
        borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        borderBottomColor: colors.line,
      }}
    >
      <Text style={{ color: colors.text, fontFamily: font.semibold, fontSize: 16, flex: 1, paddingRight: 12 }}>
        {title}
      </Text>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: colors.shell, true: colors.teal }}
        thumbColor={colors.surface}
      />
    </View>
  );
}

function LinkRow({ icon, label, onPress, colors, last }) {
  return (
    <Pressable
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 15,
        borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        borderBottomColor: colors.line,
      }}
    >
      <Ionicons name={icon} size={20} color={colors.text} />
      <Text style={{ color: colors.text, fontFamily: font.semibold, fontSize: 16, marginLeft: 12, flex: 1 }}>
        {label}
      </Text>
      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
    </Pressable>
  );
}

export function ProfileScreen({ navigation }) {
  const { token, user, applyUser } = useAuth();
  const { conversation } = useChat();
  const appLock = useAppLock();
  const { id, setTheme } = useTheme();
  const { id: wallpaperId, setWallpaper } = useWallpaper();
  const colors = useColors();
  const [name, setName] = useState(user?.displayName || '');
  const [mood, setMood] = useState(user?.mood || '');
  const [moodEmoji, setMoodEmoji] = useState(user?.moodEmoji || '');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pushOn, setPushOn] = useState(true);
  const [pushBusy, setPushBusy] = useState(false);
  const [e2eeOn, setE2eeOn] = useState(Boolean(user?.e2eeEnabled));

  useEffect(() => {
    if (!user?.id) return undefined;
    let cancel = false;
    loadPushEnabled(user.id).then((enabled) => {
      if (!cancel) setPushOn(enabled);
    });
    return () => {
      cancel = true;
    };
  }, [user?.id]);

  async function togglePush(next) {
    if (!user?.id) return;
    setPushBusy(true);
    setPushOn(next);
    try {
      await savePushEnabled(user.id, next);
      const result = await syncAccountPush({ authToken: token, enabled: next });
      if (next && !result.registered) {
        setPushOn(false);
        await savePushEnabled(user.id, false);
        if (result.reason === 'permission') {
          Alert.alert('Notifications', 'Allow notifications for Kin in Settings, then try again.', [
            { text: 'Not now', style: 'cancel' },
            { text: 'Open settings', onPress: () => Linking.openSettings() },
          ]);
        } else {
          Alert.alert('Notifications', 'Could not register this phone for push.');
        }
      }
    } catch (err) {
      setPushOn(!next);
      await savePushEnabled(user.id, !next).catch(() => {});
      Alert.alert('Notifications', err.message);
    } finally {
      setPushBusy(false);
    }
  }

  async function changePhoto() {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Photos', 'Allow photo access to set your picture.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (result.canceled || !result.assets?.[0]?.uri) return;
    setUploading(true);
    try {
      const data = await uploadProfilePhoto(token, result.assets[0].uri);
      applyUser(data.user);
    } catch (err) {
      Alert.alert('Profile photo', err.message);
    } finally {
      setUploading(false);
    }
  }

  async function saveProfile() {
    setSaving(true);
    try {
      const data = await api('/api/me', { token, method: 'PATCH', body: { displayName: name } });
      applyUser(data.user);
      if (mood !== (user?.mood || '') || moodEmoji !== (user?.moodEmoji || '')) {
        const moodData = await api('/api/me/mood', {
          token,
          method: 'PATCH',
          body: { mood, moodEmoji },
        });
        applyUser(moodData.user);
      }
      navigation.goBack();
    } catch (err) {
      Alert.alert('Profile', err.message);
    } finally {
      setSaving(false);
    }
  }

  async function toggleE2ee(next) {
    try {
      if (next) {
        const keys = await loadOrCreateKeyPair();
        const data = await api('/api/me/e2ee', {
          token,
          method: 'PATCH',
          body: { enabled: true, publicKey: keys.publicKey },
        });
        applyUser(data.user);
        setE2eeOn(true);
      } else {
        await clearKeyPair();
        const data = await api('/api/me/e2ee', {
          token,
          method: 'PATCH',
          body: { enabled: false, publicKey: '' },
        });
        applyUser(data.user);
        setE2eeOn(false);
      }
    } catch (err) {
      Alert.alert('Encryption', err.message);
    }
  }

  async function exportChat() {
    if (!conversation?.id) {
      Alert.alert('Export', 'Connect with someone first.');
      return;
    }
    try {
      const data = await api(`/api/conversation/${conversation.id}/export`, { token });
      const path = `${FileSystem.cacheDirectory}kin-chat-export.json`;
      await FileSystem.writeAsStringAsync(path, JSON.stringify(data, null, 2));
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(path, { mimeType: 'application/json', dialogTitle: 'Export chat' });
      } else {
        Alert.alert('Export', 'Export saved on this device.');
      }
    } catch (err) {
      Alert.alert('Export', err.message);
    }
  }

  return (
    <KeyboardScreen style={{ backgroundColor: colors.background }}>
      <Header title="Profile" onBack={() => navigation.goBack()} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 24, paddingBottom: 40 }}
      >
        <View style={{ alignItems: 'center', marginBottom: 24 }}>
          <Pressable onPress={changePhoto} disabled={uploading} accessibilityLabel="Change photo">
            <Avatar name={user?.displayName} photoUrl={user?.photoUrl} size={112} />
            <View
              style={{
                position: 'absolute',
                right: 0,
                bottom: 0,
                width: 32,
                height: 32,
                borderRadius: 16,
                backgroundColor: colors.teal,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 2,
                borderColor: colors.background,
              }}
            >
              {uploading ? (
                <ActivityIndicator color={colors.onHeader} size="small" />
              ) : (
                <Ionicons name="camera" size={15} color={colors.onHeader} />
              )}
            </View>
          </Pressable>
          <Text style={{ color: colors.text, fontFamily: font.bold, fontSize: 24, marginTop: 14 }}>
            {user?.displayName || 'You'}
          </Text>
          <Text style={{ color: colors.muted, fontFamily: font.medium, marginTop: 4 }}>{user?.userId}</Text>
        </View>

        <Field label="Name" value={name} onChangeText={setName} placeholder="Your name" maxLength={40} />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ width: 88 }}>
            <Field label="Emoji" value={moodEmoji} onChangeText={setMoodEmoji} placeholder="😊" maxLength={8} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Mood" value={mood} onChangeText={setMood} placeholder="Feeling…" maxLength={40} />
          </View>
        </View>

        <View
          style={{
            backgroundColor: colors.surface,
            borderRadius: 18,
            overflow: 'hidden',
            marginBottom: 14,
          }}
        >
          <SettingRow
            title="Notifications"
            value={pushOn}
            onValueChange={togglePush}
            disabled={pushBusy}
            colors={colors}
          />
          <SettingRow
            title="App lock"
            value={appLock.enabled}
            onValueChange={(next) => (next ? appLock.beginSetup() : appLock.beginDisable())}
            colors={colors}
            last={!appLock.enabled}
          />
          {appLock.enabled ? (
            <>
              <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 12 }}>
                {LOCK_INTERVALS.map((item) => {
                  const selected = item.ms === appLock.intervalMs;
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => appLock.chooseInterval(item.ms)}
                      style={{
                        flex: 1,
                        borderRadius: 12,
                        paddingVertical: 9,
                        alignItems: 'center',
                        backgroundColor: selected ? colors.header : colors.background,
                      }}
                    >
                      <Text
                        style={{
                          color: selected ? colors.onHeader : colors.text,
                          fontFamily: font.semibold,
                          fontSize: 13,
                        }}
                      >
                        {item.label.replace(' minutes', 'm').replace('1 hour', '1h')}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <SettingRow
                title="Biometrics"
                value={appLock.biometrics}
                onValueChange={(next) => appLock.setBiometrics(next)}
                colors={colors}
              />
            </>
          ) : null}
          <SettingRow title="Encryption" value={e2eeOn} onValueChange={toggleE2ee} colors={colors} last />
        </View>

        <View
          style={{
            backgroundColor: colors.surface,
            borderRadius: 18,
            overflow: 'hidden',
            marginBottom: 22,
          }}
        >
          <LinkRow
            icon="phone-portrait-outline"
            label="Devices"
            onPress={() => navigation.navigate('Sessions')}
            colors={colors}
          />
          <LinkRow icon="download-outline" label="Export chat" onPress={exportChat} colors={colors} last />
        </View>

        <Text style={{ color: colors.text, fontFamily: font.bold, fontSize: 18, marginBottom: 12 }}>Theme</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 22 }}>
          {themes.map((theme) => {
            const selected = theme.id === id;
            return (
              <Pressable
                key={theme.id}
                onPress={() => setTheme(theme.id)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${theme.name} theme`}
                style={({ pressed }) => ({
                  width: '47%',
                  backgroundColor: colors.surface,
                  borderRadius: 16,
                  padding: 10,
                  transform: [{ scale: pressed ? 0.98 : 1 }],
                  borderWidth: selected ? 1.5 : 1,
                  borderColor: selected ? colors.teal : colors.line,
                })}
              >
                <View style={{ height: 36, borderRadius: 10, overflow: 'hidden', flexDirection: 'row', marginBottom: 8 }}>
                  <View style={{ flex: 1, backgroundColor: theme.colors.header }} />
                  <View style={{ flex: 1, backgroundColor: theme.colors.outgoing }} />
                  <View style={{ flex: 1, backgroundColor: theme.colors.incoming }} />
                  <View style={{ flex: 1, backgroundColor: theme.colors.teal }} />
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={{ color: colors.text, fontFamily: font.bold, fontSize: 14, flex: 1 }}>{theme.name}</Text>
                  {selected ? <Ionicons name="checkmark-circle" size={18} color={colors.teal} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>

        <Text style={{ color: colors.text, fontFamily: font.bold, fontSize: 18, marginBottom: 12 }}>Chat wallpaper</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 22 }}>
          {wallpapers.map((paper) => {
            const selected = paper.id === wallpaperId;
            const previewIcon =
              paper.id === 'hearts'
                ? 'heart'
                : paper.id === 'stars'
                  ? 'star'
                  : paper.id === 'leaves'
                    ? 'leaf'
                    : paper.id === 'blooms'
                      ? 'flower'
                      : paper.id === 'sparkles'
                        ? 'sparkles'
                        : paper.id === 'rain'
                          ? 'water-outline'
                          : paper.id === 'dots'
                            ? 'ellipse'
                            : 'square-outline';
            return (
              <Pressable
                key={paper.id}
                onPress={() => setWallpaper(paper.id)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${paper.name} wallpaper`}
                style={({ pressed }) => ({
                  width: '47%',
                  backgroundColor: colors.surface,
                  borderRadius: 16,
                  padding: 10,
                  transform: [{ scale: pressed ? 0.98 : 1 }],
                  borderWidth: selected ? 1.5 : 1,
                  borderColor: selected ? colors.teal : colors.line,
                })}
              >
                <View
                  style={{
                    height: 52,
                    borderRadius: 12,
                    backgroundColor: colors.background,
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: 8,
                    overflow: 'hidden',
                    borderWidth: 1,
                    borderColor: colors.line,
                  }}
                >
                  {paper.id === 'none' ? (
                    <View style={{ width: '100%', height: '100%', backgroundColor: colors.background }} />
                  ) : (
                    <View style={{ flexDirection: 'row', gap: 10, opacity: 0.55 }}>
                      <Ionicons name={previewIcon} size={14} color={colors.teal} />
                      <Ionicons name={previewIcon} size={18} color={colors.teal} />
                      <Ionicons name={previewIcon} size={12} color={colors.teal} />
                    </View>
                  )}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontFamily: font.bold, fontSize: 14 }}>{paper.name}</Text>
                    <Text style={{ color: colors.muted, fontFamily: font.medium, fontSize: 11, marginTop: 2 }} numberOfLines={1}>
                      {paper.line}
                    </Text>
                  </View>
                  {selected ? <Ionicons name="checkmark-circle" size={18} color={colors.teal} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>

        <PrimaryButton label="Save" onPress={saveProfile} busy={saving} icon="check" />

        <Text
          style={{
            marginTop: 28,
            textAlign: 'center',
            color: colors.muted,
            fontFamily: font.medium,
            fontSize: 13,
          }}
        >
          Version {'1.0.6'}
        </Text>
      </ScrollView>
    </KeyboardScreen>
  );
}
