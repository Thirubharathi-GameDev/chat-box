import { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../api';
import { useAuth } from '../auth/AuthContext';
import { Header } from '../components/Header';
import { useChat } from '../state/ChatContext';
import { font, useColors } from '../theme';

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function NotesScreen({ navigation }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { token } = useAuth();
  const { socket } = useChat();
  const [notes, setNotes] = useState([]);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    let cancel = false;
    api('/api/shared/notes', { token })
      .then((data) => {
        if (!cancel) setNotes(data.notes || []);
      })
      .catch((err) => Alert.alert('Notes', err.message));
    return () => {
      cancel = true;
    };
  }, [token]);

  useEffect(() => {
    if (!socket) return undefined;
    const onNotes = ({ notes: next }) => setNotes(next || []);
    socket.on('shared:notes', onNotes);
    return () => socket.off('shared:notes', onNotes);
  }, [socket]);

  async function save(next) {
    setNotes(next);
    try {
      const data = await api('/api/shared/notes', { token, method: 'PUT', body: { notes: next } });
      setNotes(data.notes || next);
    } catch (err) {
      Alert.alert('Notes', err.message);
    }
  }

  function addNote() {
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    save([{ id: makeId(), text, done: false }, ...notes]);
  }

  return (
    <View style={styles.screen}>
      <Header title="Shared notes" onBack={() => navigation.goBack()} />
      <View style={styles.composer}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Add a note or to-do"
          placeholderTextColor={colors.muted}
          style={styles.input}
          onSubmitEditing={addNote}
        />
        <Pressable onPress={addNote} style={styles.add}>
          <Ionicons name="add" size={24} color={colors.onHeader} />
        </Pressable>
      </View>
      <FlatList
        data={notes}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Pressable
              onPress={() =>
                save(notes.map((note) => (note.id === item.id ? { ...note, done: !note.done } : note)))
              }
            >
              <Ionicons
                name={item.done ? 'checkbox' : 'square-outline'}
                size={22}
                color={item.done ? colors.teal : colors.muted}
              />
            </Pressable>
            <Text style={[styles.text, item.done && styles.done]}>{item.text}</Text>
            <Pressable onPress={() => save(notes.filter((note) => note.id !== item.id))}>
              <Ionicons name="trash-outline" size={18} color={colors.danger} />
            </Pressable>
          </View>
        )}
        ListEmptyComponent={<Text style={styles.empty}>Notes you both share appear here.</Text>}
      />
    </View>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    composer: { flexDirection: 'row', gap: 8, padding: 16 },
    input: {
      flex: 1,
      backgroundColor: colors.surface,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
      color: colors.text,
      fontFamily: font.medium,
    },
    add: {
      width: 48,
      height: 48,
      borderRadius: 24,
      backgroundColor: colors.header,
      alignItems: 'center',
      justifyContent: 'center',
    },
    list: { paddingHorizontal: 16, gap: 10, paddingBottom: 40 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: colors.surface,
      borderRadius: 12,
      padding: 14,
    },
    text: { flex: 1, color: colors.text, fontFamily: font.medium, fontSize: 15 },
    done: { textDecorationLine: 'line-through', color: colors.muted },
    empty: { color: colors.muted, textAlign: 'center', marginTop: 24, fontFamily: font.medium },
  });
}
