/**
 * Voice messages in chat: record from the mic with MediaRecorder (Opus at a low bitrate)
 * and store the clip as a data: URL in the message's attachment_url, like images.
 * The rules cap attachment_url at 350 000 characters, so clips are limited to 60 s.
 */

export const VOICE_MESSAGE_MAX_MS = 60_000;
export const VOICE_MESSAGE_BITRATE = 24_000;
/** Same limit as the database rules for attachment_url. */
export const ATTACHMENT_URL_MAX_CHARS = 350_000;

const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/ogg;codecs=opus',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/webm',
];

/** First container/codec this browser can record, or null (no voice messages here). */
export function pickVoiceMimeType(isTypeSupported: (type: string) => boolean): string | null {
  for (const type of MIME_CANDIDATES) {
    try {
      if (isTypeSupported(type)) return type;
    } catch {
      // Some engines throw for unknown types
    }
  }
  return null;
}

export function canRecordVoiceMessages(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.MediaRecorder === 'function' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    pickVoiceMimeType((t) => window.MediaRecorder.isTypeSupported(t)) !== null
  );
}

/** 0:07, 1:00 */
export function formatClipDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function voiceMessageName(durationMs: number): string {
  return `Sesli mesaj (${formatClipDuration(durationMs)})`;
}

/** Attachments that are audio clips (voice messages) rather than images. */
export function isAudioAttachment(url: string | null | undefined): boolean {
  return Boolean(url && /^data:audio\//i.test(url));
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Okunamadı'));
    reader.readAsDataURL(blob);
  });
}

export interface RecordedClip {
  dataUrl: string;
  durationMs: number;
  mimeType: string;
}

/**
 * Records one voice message. start() asks for the mic, stop() resolves with the clip,
 * cancel() throws it away. Stops by itself at VOICE_MESSAGE_MAX_MS.
 */
export class VoiceMessageRecorder {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private autoStop: number | null = null;
  private finish: ((clip: RecordedClip | null) => void) | null = null;
  private done: Promise<RecordedClip | null> | null = null;
  private mimeType = '';

  constructor(
    private readonly getMic: () => Promise<MediaStream> = () =>
      navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      }),
    private readonly now: () => number = () => performance.now(),
  ) {}

  get recording(): boolean {
    return this.recorder !== null;
  }

  elapsedMs(): number {
    return this.recorder ? this.now() - this.startedAt : 0;
  }

  async start(onAutoStop?: () => void): Promise<void> {
    if (this.recorder) return;
    const mimeType = pickVoiceMimeType((t) => MediaRecorder.isTypeSupported(t));
    if (!mimeType) throw new Error('Bu cihaz sesli mesaj kaydını desteklemiyor.');
    this.stream = await this.getMic();
    this.mimeType = mimeType;
    this.chunks = [];
    const recorder = new MediaRecorder(this.stream, {
      mimeType,
      audioBitsPerSecond: VOICE_MESSAGE_BITRATE,
    });
    this.done = new Promise((resolve) => {
      this.finish = resolve;
    });
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    recorder.onstop = () => {
      const durationMs = Math.min(this.now() - this.startedAt, VOICE_MESSAGE_MAX_MS);
      const blob = new Blob(this.chunks, { type: this.mimeType.split(';')[0] });
      const resolve = this.finish;
      this.cleanup();
      if (!resolve) return;
      if (blob.size === 0) {
        resolve(null);
        return;
      }
      blobToDataUrl(blob)
        .then((dataUrl) => resolve({ dataUrl, durationMs, mimeType: blob.type }))
        .catch(() => resolve(null));
    };
    this.recorder = recorder;
    this.startedAt = this.now();
    recorder.start(1000);
    this.autoStop = window.setTimeout(() => {
      onAutoStop?.();
    }, VOICE_MESSAGE_MAX_MS);
  }

  /** Ends the recording; null if nothing usable was recorded. */
  async stop(): Promise<RecordedClip | null> {
    if (!this.recorder || !this.done) return null;
    const done = this.done;
    if (this.recorder.state !== 'inactive') this.recorder.stop();
    const clip = await done;
    if (clip && clip.dataUrl.length > ATTACHMENT_URL_MAX_CHARS) {
      throw new Error('Sesli mesaj çok uzun oldu, daha kısa kaydet.');
    }
    return clip;
  }

  cancel(): void {
    this.finish = null;
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
    this.cleanup();
  }

  private cleanup() {
    if (this.autoStop !== null) {
      window.clearTimeout(this.autoStop);
      this.autoStop = null;
    }
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.stream = null;
    this.recorder = null;
    this.done = null;
  }
}
