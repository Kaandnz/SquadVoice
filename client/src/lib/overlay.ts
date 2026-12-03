import { isTauriRuntime } from './platform';
import type { Channel, VoiceMemberState } from '../types/protocol';

/**
 * In-game overlay: a small always-on-top, click-through window that shows who is in the
 * call and who is talking. The desktop app opens a transparent Tauri window; in a browser
 * it is a pop-up you can keep next to the game. The main window pushes OverlayState to it.
 */

export interface OverlayMember {
  id: string;
  name: string;
  color: string;
  avatarUrl: string | null;
  speaking: boolean;
  muted: boolean;
  deafened: boolean;
}

export interface OverlayState {
  channelName: string | null;
  members: OverlayMember[];
}

export const OVERLAY_LABEL = 'overlay';
export const OVERLAY_EVENT = 'overlay-state';
export const OVERLAY_HELLO = 'overlay-hello';
const CHANNEL_NAME = 'squadvoice-overlay';

export function buildOverlayState(input: {
  voiceMembers: VoiceMemberState[];
  activeVoiceChannelId: string | null;
  channels: Channel[];
  selfId: string | null;
  selfSpeaking: boolean;
}): OverlayState {
  const { activeVoiceChannelId } = input;
  if (!activeVoiceChannelId) return { channelName: null, members: [] };
  const members = input.voiceMembers
    .filter((m) => m.channel_id === activeVoiceChannelId && !m.kicked_by_admin)
    .map((m) => {
      const muted = Boolean(m.muted || m.force_muted);
      const speaking = !muted && (m.user_id === input.selfId ? input.selfSpeaking : Boolean(m.speaking));
      return {
        id: m.user_id,
        name: m.display_name,
        color: m.avatar_color,
        avatarUrl: m.avatar_url ?? null,
        speaking,
        muted,
        deafened: Boolean(m.deafened),
      };
    })
    // Talkers first, then by name, so the eye finds them at the top
    .sort((a, b) => Number(b.speaking) - Number(a.speaking) || a.name.localeCompare(b.name, 'tr'));
  return {
    channelName: input.channels.find((c) => c.id === activeVoiceChannelId)?.name ?? null,
    members,
  };
}

export function overlayStatesEqual(a: OverlayState | null, b: OverlayState): boolean {
  return a !== null && JSON.stringify(a) === JSON.stringify(b);
}

/** Main window → overlay. Returns an unsubscribe for the "overlay just opened" hello. */
export async function publishOverlayState(state: OverlayState): Promise<void> {
  if (isTauriRuntime()) {
    const { emitTo } = await import('@tauri-apps/api/event');
    await emitTo(OVERLAY_LABEL, OVERLAY_EVENT, state).catch(() => {});
    return;
  }
  getChannel()?.postMessage({ type: OVERLAY_EVENT, state });
}

/** Main window: called when an overlay asks for the current state (it just loaded). */
export async function onOverlayHello(handler: () => void): Promise<() => void> {
  if (isTauriRuntime()) {
    const { listen } = await import('@tauri-apps/api/event');
    return listen(OVERLAY_HELLO, () => handler());
  }
  const channel = getChannel();
  if (!channel) return () => {};
  const onMessage = (e: MessageEvent) => {
    if (e.data?.type === OVERLAY_HELLO) handler();
  };
  channel.addEventListener('message', onMessage);
  return () => channel.removeEventListener('message', onMessage);
}

/** Overlay window: receive states, and say hello so the main window sends one now. */
export async function subscribeOverlayState(onState: (s: OverlayState) => void): Promise<() => void> {
  if (isTauriRuntime()) {
    const { listen, emit } = await import('@tauri-apps/api/event');
    const unlisten = await listen<OverlayState>(OVERLAY_EVENT, (e) => onState(e.payload));
    await emit(OVERLAY_HELLO).catch(() => {});
    return unlisten;
  }
  const channel = getChannel();
  if (!channel) return () => {};
  const onMessage = (e: MessageEvent) => {
    if (e.data?.type === OVERLAY_EVENT) onState(e.data.state as OverlayState);
  };
  channel.addEventListener('message', onMessage);
  channel.postMessage({ type: OVERLAY_HELLO });
  return () => channel.removeEventListener('message', onMessage);
}

let channelSingleton: BroadcastChannel | null = null;
function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!channelSingleton) channelSingleton = new BroadcastChannel(CHANNEL_NAME);
  return channelSingleton;
}

let browserPopup: Window | null = null;
let closeHookInstalled = false;

export function overlayUrl(): string {
  return `${window.location.pathname.replace(/[^/]*$/, '')}index.html?overlay=1`;
}

/** Opens the overlay window. Returns false if the browser blocked the pop-up. */
export async function openOverlayWindow(): Promise<boolean> {
  if (isTauriRuntime()) {
    const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
    const existing = await WebviewWindow.getByLabel(OVERLAY_LABEL);
    if (existing) return true;
    const win = new WebviewWindow(OVERLAY_LABEL, {
      url: 'index.html?overlay=1',
      title: 'SquadVoice Overlay',
      width: 230,
      height: 320,
      x: 16,
      y: 16,
      transparent: true,
      decorations: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      focus: false,
      shadow: false,
    });
    await new Promise<void>((resolve, reject) => {
      void win.once('tauri://created', () => resolve());
      void win.once('tauri://error', (e) => reject(new Error(String(e.payload))));
    });
    // Clicks go through to the game underneath
    await win.setIgnoreCursorEvents(true).catch(() => {});
    if (!closeHookInstalled) {
      // Otherwise the app keeps running after the main window is closed
      closeHookInstalled = true;
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      void getCurrentWindow().onCloseRequested(async () => {
        await closeOverlayWindow();
      });
    }
    return true;
  }
  if (browserPopup && !browserPopup.closed) {
    browserPopup.focus();
    return true;
  }
  browserPopup = window.open(
    overlayUrl(),
    'squadvoice-overlay',
    'popup=yes,width=240,height=340,left=16,top=16',
  );
  return browserPopup !== null;
}

export async function closeOverlayWindow(): Promise<void> {
  if (isTauriRuntime()) {
    const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
    const existing = await WebviewWindow.getByLabel(OVERLAY_LABEL);
    await existing?.close().catch(() => {});
    return;
  }
  browserPopup?.close();
  browserPopup = null;
}

export function isOverlayPage(): boolean {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('overlay') === '1';
}
