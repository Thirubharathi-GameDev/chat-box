import { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { api } from '../api';
import { useAuth } from '../auth/AuthContext';
import { Header } from '../components/Header';
import { PrimaryButton } from '../components/Field';
import { dayLabel, timeLabel } from '../format';
import { font, useColors } from '../theme';

export function SessionsScreen({ navigation }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { token, logout } = useAuth();
  const [sessions, setSessions] = useState([]);

  async function load() {
    const data = await api('/api/auth/sessions', { token });
    setSessions(data.sessions || []);
  }

  useEffect(() => {
    load().catch((err) => Alert.alert('Sessions', err.message));
  }, [token]);

  async function logoutEverywhere() {
    Alert.alert('Log out everywhere', 'This signs out every device, including this one.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out everywhere',
        style: 'destructive',
        onPress: async () => {
          try {
            await api('/api/auth/logout-everywhere', { token, method: 'POST', body: {} });
            logout();
          } catch (err) {
            Alert.alert('Sessions', err.message);
          }
        },
      },
    ]);
  }

  return (
    <View style={styles.screen}>
      <Header title="Devices" onBack={() => navigation.goBack()} />
      <FlatList
        data={sessions}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{item.deviceName || 'Unknown device'}</Text>
              <Text style={styles.meta}>
                {item.platform || 'device'} · {dayLabel(item.lastActiveAt)} {timeLabel(item.lastActiveAt)}
              </Text>
            </View>
            <Pressable
              onPress={async () => {
                await api(`/api/auth/sessions/${item.id}`, { token, method: 'DELETE' });
                setSessions((prev) => prev.filter((row) => row.id !== item.id));
              }}
            >
              <Text style={styles.remove}>Remove</Text>
            </Pressable>
          </View>
        )}
        ListEmptyComponent={<Text style={styles.empty}>No recent devices.</Text>}
      />
      <View style={styles.footer}>
        <PrimaryButton label="Log out everywhere" onPress={logoutEverywhere} />
      </View>
    </View>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    list: { padding: 16, gap: 10 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: colors.surface,
      borderRadius: 12,
      padding: 14,
    },
    title: { color: colors.text, fontFamily: font.semibold, fontSize: 15 },
    meta: { color: colors.muted, fontFamily: font.medium, fontSize: 12, marginTop: 4 },
    remove: { color: colors.danger, fontFamily: font.semibold },
    empty: { color: colors.muted, textAlign: 'center', marginTop: 24, fontFamily: font.medium },
    footer: { padding: 16 },
  });
}
