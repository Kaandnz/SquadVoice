import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

interface VoiceCallNativePlugin {
  start(options: {
    channelName: string;
    serverName: string;
    muted: boolean;
    deafened?: boolean;
    /** Register the call with Android Telecom (hold on phone calls). */
    telecom?: boolean;
  }): Promise<void>;
  update(options: {
    channelName?: string;
    serverName?: string;
    muted?: boolean;
    deafened?: boolean;
  }): Promise<void>;
  stop(): Promise<void>;
  /** "Görüşmeye dön": takes the line back after a phone call held us (Telecom mode). */
  resume(): Promise<{ resumed: boolean }>;
  addListener(
    eventName: 'toggleMute' | 'toggleDeafen' | 'hangup' | 'callHold' | 'callResume',
    listenerFunc: () => void,
  ): Promise<PluginListenerHandle>;
}

const VoiceCall = registerPlugin<VoiceCallNativePlugin>('VoiceCall');

export function isNativeMobileRuntime(): boolean {
  try {
    return typeof window !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

let listenerHandles: PluginListenerHandle[] = [];

async function clearNativeListeners(): Promise<void> {
  const handles = listenerHandles;
  listenerHandles = [];
  for (const h of handles) {
    try {
      await h.remove();
    } catch {
      // Ignore cleanup errors
    }
  }
}

export async function startNativeVoiceService(options: {
  channelName: string;
  serverName: string;
  muted: boolean;
  deafened?: boolean;
  onToggleMute: () => void;
  onToggleDeafen?: () => void;
  onHangup: () => void;
  telecom?: boolean;
  /** A phone call put the SquadVoice call on hold (Telecom mode only). */
  onCallHold?: () => void;
  /** The phone call ended and SquadVoice is active again. */
  onCallResume?: () => void;
}): Promise<void> {
  if (!isNativeMobileRuntime()) return;
  await clearNativeListeners();
  try {
    const handles: PluginListenerHandle[] = [];
    handles.push(await VoiceCall.addListener('toggleMute', options.onToggleMute));
    if (options.onToggleDeafen) {
      handles.push(await VoiceCall.addListener('toggleDeafen', options.onToggleDeafen));
    }
    handles.push(await VoiceCall.addListener('hangup', options.onHangup));
    if (options.onCallHold) {
      handles.push(await VoiceCall.addListener('callHold', options.onCallHold));
    }
    if (options.onCallResume) {
      handles.push(await VoiceCall.addListener('callResume', options.onCallResume));
    }
    listenerHandles = handles;
  } catch {
    // Ignore listener registration errors
  }
  await VoiceCall.start({
    channelName: options.channelName,
    serverName: options.serverName,
    muted: options.muted,
    deafened: Boolean(options.deafened),
    telecom: Boolean(options.telecom),
  }).catch(() => {});
}

export function updateNativeVoiceService(options: {
  channelName?: string;
  serverName?: string;
  muted?: boolean;
  deafened?: boolean;
}): void {
  if (!isNativeMobileRuntime()) return;
  VoiceCall.update(options).catch(() => {});
}

/** Resumes the Telecom call held for a phone call; false if there was nothing to resume. */
export async function resumeNativeCall(): Promise<boolean> {
  if (!isNativeMobileRuntime()) return false;
  try {
    return (await VoiceCall.resume()).resumed;
  } catch {
    return false;
  }
}

export function stopNativeVoiceService(): void {
  if (!isNativeMobileRuntime()) return;
  void clearNativeListeners();
  VoiceCall.stop().catch(() => {});
}
