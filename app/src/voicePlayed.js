import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'chatbox.playedVoice';

export async function loadPlayedVoice() {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

export async function markVoicePlayed(id) {
  if (!id) return;
  try {
    const current = await loadPlayedVoice();
    if (current.has(id)) return;
    current.add(id);
    const list = [...current].slice(-400);
    await AsyncStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Local-only mark; fine if storage fails.
  }
}
