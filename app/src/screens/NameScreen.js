import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthContext';
import { Field, PrimaryButton } from '../components/Field';
import { font, useColors } from '../theme';
import { KeyboardScreen } from '../useKeyboardInset';

export function NameScreen() {
  const { saveName, logout } = useAuth();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError('');
    try {
      await saveName(name);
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
            <Text style={styles.tag}>Choose your name</Text>

            <View style={styles.card}>
              <Field
                value={name}
                onChangeText={setName}
                placeholder="Your name"
                maxLength={40}
                autoFocus
                returnKeyType="done"
                onSubmitEditing={submit}
              />
              {error ? <Text style={styles.error}>{error}</Text> : null}
              <PrimaryButton label="Continue" onPress={submit} busy={busy} />
              <Pressable onPress={logout} style={styles.logout} hitSlop={8}>
                <Text style={styles.logoutText}>Log out</Text>
              </Pressable>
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
      paddingTop: 22,
      paddingBottom: 18,
      borderWidth: 1,
      borderColor: 'rgba(247,244,238,0.08)',
    },
    error: {
      color: colors.danger,
      fontFamily: font.medium,
      marginBottom: 12,
    },
    logout: {
      marginTop: 16,
      alignItems: 'center',
      paddingVertical: 6,
    },
    logoutText: {
      color: colors.muted,
      fontFamily: font.semibold,
    },
  });
}
