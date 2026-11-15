import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthContext';
import { Field, PrimaryButton } from '../components/Field';
import { font, useColors } from '../theme';
import { KeyboardScreen } from '../useKeyboardInset';

export function LoginScreen() {
  const { login, register } = useAuth();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [mode, setMode] = useState('login');
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError('');
    setBusy(true);
    try {
      if (mode === 'register') await register(userId.trim(), password);
      else await login(userId.trim(), password);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardScreen style={styles.screen}>
      <View pointerEvents="none" style={styles.glowA} />
      <View pointerEvents="none" style={styles.glowB} />
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.centerBlock}>
            <Text style={styles.brand}>Kin</Text>
            <Text style={styles.tag}>Just the two of you</Text>

            <View style={styles.card}>
              <View style={styles.tabs}>
                <Pressable
                  onPress={() => {
                    setMode('login');
                    setError('');
                  }}
                  style={[styles.tab, mode === 'login' && styles.tabOn]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: mode === 'login' }}
                >
                  <Text style={[styles.tabText, mode === 'login' && styles.tabTextOn]}>Log in</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setMode('register');
                    setError('');
                  }}
                  style={[styles.tab, mode === 'register' && styles.tabOn]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: mode === 'register' }}
                >
                  <Text style={[styles.tabText, mode === 'register' && styles.tabTextOn]}>Create</Text>
                </Pressable>
              </View>

              <Field
                label="User ID"
                value={userId}
                onChangeText={setUserId}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="your_id"
                returnKeyType="next"
              />
              <Field
                label="Password"
                value={password}
                onChangeText={setPassword}
                revealable
                placeholder="Password"
                returnKeyType="done"
                onSubmitEditing={submit}
              />

              {error ? <Text style={styles.error}>{error}</Text> : null}

              <PrimaryButton
                label={mode === 'register' ? 'Create account' : 'Log in'}
                onPress={submit}
                busy={busy}
              />
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </KeyboardScreen>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.header,
    },
    safe: {
      flex: 1,
    },
    scroll: {
      flexGrow: 1,
      justifyContent: 'center',
      paddingHorizontal: 22,
      paddingVertical: 28,
    },
    glowA: {
      position: 'absolute',
      width: 280,
      height: 280,
      borderRadius: 140,
      backgroundColor: colors.teal,
      opacity: 0.18,
      top: -60,
      right: -80,
    },
    glowB: {
      position: 'absolute',
      width: 220,
      height: 220,
      borderRadius: 110,
      backgroundColor: colors.green,
      opacity: 0.12,
      bottom: 40,
      left: -70,
    },
    centerBlock: {
      width: '100%',
      maxWidth: 420,
      alignSelf: 'center',
    },
    brand: {
      color: colors.onHeader,
      fontFamily: font.bold,
      fontSize: 56,
      letterSpacing: -1.4,
      textAlign: 'center',
    },
    tag: {
      color: 'rgba(247,244,238,0.72)',
      fontFamily: font.medium,
      fontSize: 16,
      textAlign: 'center',
      marginTop: 6,
      marginBottom: 28,
    },
    card: {
      backgroundColor: colors.background,
      borderRadius: 28,
      paddingHorizontal: 20,
      paddingTop: 18,
      paddingBottom: 22,
      borderWidth: 1,
      borderColor: 'rgba(247,244,238,0.08)',
    },
    tabs: {
      flexDirection: 'row',
      backgroundColor: colors.shell,
      borderRadius: 16,
      padding: 4,
      marginBottom: 18,
    },
    tab: {
      flex: 1,
      minHeight: 40,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tabOn: {
      backgroundColor: colors.surface,
    },
    tabText: {
      color: colors.muted,
      fontFamily: font.semibold,
      fontSize: 14,
    },
    tabTextOn: {
      color: colors.text,
    },
    error: {
      color: colors.danger,
      fontFamily: font.medium,
      marginBottom: 12,
    },
  });
}
