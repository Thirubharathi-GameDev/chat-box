import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

const native = requireOptionalNativeModule('VoiceRoute');

let session = 0;
let expoPlayer = null;
let nativeSub = null;
let activeUpdate = null;

function bumpSession() {
  session += 1;
  return session;
}

function detachNativeSub() {
  try {
    nativeSub?.remove?.();
  } catch {
    // Listener already gone.
  }
  nativeSub = null;
}

function destroyExpoPlayer() {
  const player = expoPlayer;
  expoPlayer = null;
  if (!player) return;
  try {
    player.pause?.();
  } catch {
    // Already idle.
  }
  try {
    player.remove?.();
  } catch {
    // Already released.
  }
}

/** Hard-stop every voice path. Safe to call before starting a new note. */
export function stopAllVoicePlayback() {
  bumpSession();
  activeUpdate = null;
  detachNativeSub();
  destroyExpoPlayer();
  try {
    native?.stop?.();
  } catch {
    // Native module may be unavailable.
  }
}

async function applyExpoMode(earpiece) {
  await setAudioModeAsync({
    allowsRecording: Platform.OS === 'ios' && earpiece,
    playsInSilentMode: true,
    interruptionMode: 'doNotMix',
    shouldPlayInBackground: false,
    shouldRouteThroughEarpiece: earpiece,
  });
}

function createNativeController({ uri, onUpdate }) {
  let rate = 1;
  let mySession = 0;
  let pausedAt = 0;
  let earpieceOn = false;

  function attach() {
    detachNativeSub();
    activeUpdate = onUpdate;
    nativeSub = native.addListener('status', (status) => {
      if (mySession !== session || activeUpdate !== onUpdate) return;
      const position = Number(status?.position) || 0;
      pausedAt = position;
      onUpdate({
        position,
        duration: Number(status?.duration) || 0,
        didFinish: Boolean(status?.didFinish),
      });
    });
  }

  return {
    async play(earpiece, position = 0) {
      stopAllVoicePlayback();
      mySession = bumpSession();
      earpieceOn = Boolean(earpiece);
      pausedAt = Number(position) || 0;
      attach();
      if (typeof native.setRate === 'function') native.setRate(rate);
      await native.play(uri, earpieceOn, pausedAt);
      if (mySession !== session) {
        // A newer stop/play won. Leave the newer owner alone.
        return;
      }
    },
    seek(position) {
      if (mySession !== session) return;
      pausedAt = Number(position) || 0;
      native.seek(pausedAt);
    },
    resume() {
      if (mySession !== session) return undefined;
      native.resume();
      return undefined;
    },
    setEarpiece(earpiece) {
      if (mySession !== session) return undefined;
      earpieceOn = Boolean(earpiece);
      return native.setEarpiece(earpieceOn);
    },
    setRate(next) {
      rate = Number(next) || 1;
      if (mySession === session && typeof native.setRate === 'function') native.setRate(rate);
    },
    pause() {
      if (mySession !== session) return;
      native.pause();
    },
    stop() {
      if (mySession !== session && mySession !== 0) return;
      stopAllVoicePlayback();
      mySession = 0;
    },
  };
}

function createExpoController({ uri, onUpdate }) {
  let mySession = 0;
  let earpieceOn = false;
  let pausedAt = 0;
  let rate = 1;
  let ticket = 0;

  function attach(player, id) {
    player.addListener('playbackStatusUpdate', (status) => {
      if (id !== ticket || mySession !== session) return;
      const position = status.currentTime || 0;
      pausedAt = position;
      onUpdate({
        position,
        duration: status.duration || 0,
        didFinish: Boolean(status.didJustFinish),
      });
    });
  }

  async function start(earpiece, position) {
    ticket += 1;
    const id = ticket;
    mySession = bumpSession();
    const owned = mySession;
    destroyExpoPlayer();
    try {
      native?.stop?.();
    } catch {
      // Ignore.
    }
    await applyExpoMode(earpiece);
    if (id !== ticket || owned !== session) return;
    const player = createAudioPlayer(uri);
    expoPlayer = player;
    if (id !== ticket || owned !== session) {
      if (expoPlayer === player) destroyExpoPlayer();
      else {
        try {
          player.remove?.();
        } catch {
          // Ignore.
        }
      }
      return;
    }
    attach(player, id);
    if (typeof player.setPlaybackRate === 'function') player.setPlaybackRate(rate);
    else if ('playbackRate' in player) player.playbackRate = rate;
    if (position > 0.05) await player.seekTo(position);
    if (id !== ticket || owned !== session) {
      if (expoPlayer === player) destroyExpoPlayer();
      return;
    }
    player.play();
  }

  return {
    async play(earpiece, position = 0) {
      stopAllVoicePlayback();
      earpieceOn = Boolean(earpiece);
      pausedAt = Number(position) || 0;
      await start(earpieceOn, pausedAt);
    },
    async seek(position) {
      if (mySession !== session) return;
      pausedAt = Number(position) || 0;
      if (expoPlayer) await expoPlayer.seekTo(pausedAt);
    },
    resume() {
      if (mySession !== session) return undefined;
      if (expoPlayer && !expoPlayer.playing) {
        expoPlayer.play();
        return undefined;
      }
      return start(earpieceOn, pausedAt);
    },
    async setEarpiece(earpiece) {
      earpieceOn = Boolean(earpiece);
      if (mySession !== session) return;
      const position = expoPlayer?.currentTime || pausedAt;
      if (!expoPlayer?.playing) {
        await applyExpoMode(earpieceOn);
        return;
      }
      await start(earpieceOn, position);
    },
    setRate(next) {
      rate = Number(next) || 1;
      if (!expoPlayer || mySession !== session) return;
      if (typeof expoPlayer.setPlaybackRate === 'function') expoPlayer.setPlaybackRate(rate);
      else if ('playbackRate' in expoPlayer) expoPlayer.playbackRate = rate;
    },
    pause() {
      if (mySession !== session) return;
      pausedAt = expoPlayer?.currentTime || pausedAt;
      expoPlayer?.pause();
    },
    stop() {
      if (mySession !== session && mySession !== 0) return;
      stopAllVoicePlayback();
      mySession = 0;
      ticket += 1;
    },
  };
}

export function createVoiceController(options) {
  if (native) return createNativeController(options);
  return createExpoController(options);
}

export const PLAYBACK_RATES = [1, 1.5, 2];

export function nextPlaybackRate(current) {
  const index = PLAYBACK_RATES.indexOf(current);
  return PLAYBACK_RATES[(index + 1) % PLAYBACK_RATES.length];
}
