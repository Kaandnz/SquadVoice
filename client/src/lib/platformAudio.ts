import { Capacitor } from '@capacitor/core';

/**
 * Android — Chrome and the Capacitor app's WebView alike — gives full audio focus to any
 * audible <audio>/<video>. Android then pauses whatever else is playing (YouTube, Netflix…),
 * and every time one of our elements (re)starts it takes the focus back, so a video the
 * user watches next to a voice call keeps stopping. Web Audio output doesn't take part in
 * Android audio focus, so on Android we play sound through it and keep elements muted.
 */
export function isAndroidAudioRuntime(nav?: { userAgent?: string }): boolean {
  try {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') return true;
  } catch {
    // Capacitor unavailable (tests, desktop builds)
  }
  const ua = nav?.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  return /Android/i.test(ua ?? '');
}
