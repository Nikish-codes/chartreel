// Video export: MP4 (WebCodecs + mp4-muxer, faster than real time) or WebM (MediaRecorder, real time).

import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import fixWebmDuration from 'fix-webm-duration';

export type FrameDrawer = (ctx: CanvasRenderingContext2D, timeSec: number) => void;

export interface ExportJob {
  width: number;
  height: number;
  duration: number;
  fps: number;
  draw: FrameDrawer;
  onProgress: (p: number) => void;
  signal: AbortSignal;
}

const AVC_CODECS = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'avc1.640032', 'avc1.42e032'];

export async function findMp4Codec(width: number, height: number, fps: number): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
  for (const codec of AVC_CODECS) {
    try {
      const res = await VideoEncoder.isConfigSupported({ codec, width, height, bitrate: 8_000_000, framerate: fps });
      if (res.supported) return codec;
    } catch {
      /* try next */
    }
  }
  return null;
}

export function webmMimeType(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const m of ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return null;
}

function makeCanvas(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  return { canvas, ctx };
}

const abortError = () => new DOMException('Export cancelled', 'AbortError');

export async function exportMp4(job: ExportJob, codec: string): Promise<Blob> {
  const { width, height, fps, duration } = job;
  const { canvas, ctx } = makeCanvas(width, height);
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width, height, frameRate: fps },
    fastStart: 'in-memory',
  });
  let encodeError: unknown = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => (encodeError = e),
  });
  encoder.configure({
    codec,
    width,
    height,
    bitrate: width * height >= 1920 * 1080 ? 10_000_000 : 8_000_000,
    framerate: fps,
    avc: { format: 'avc' },
  });
  const total = Math.round(duration * fps);
  const frameDur = 1e6 / fps;
  try {
    for (let i = 0; i < total; i++) {
      if (job.signal.aborted) throw abortError();
      if (encodeError) throw encodeError;
      job.draw(ctx, i / fps);
      const frame = new VideoFrame(canvas, { timestamp: Math.round(i * frameDur), duration: Math.round(frameDur) });
      encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4));
      if (i % 5 === 0) {
        job.onProgress(i / total);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    await encoder.flush();
    if (encodeError) throw encodeError;
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
  muxer.finalize();
  job.onProgress(1);
  return new Blob([muxer.target.buffer], { type: 'video/mp4' });
}

export async function exportWebm(job: ExportJob, mimeType: string): Promise<Blob> {
  const { width, height, fps, duration } = job;
  const { canvas, ctx } = makeCanvas(width, height);
  // Draw first frame before starting so the stream has content.
  job.draw(ctx, 0);
  const stream = canvas.captureStream(0);
  const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: width * height >= 1920 * 1080 ? 12_000_000 : 9_000_000,
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise<void>((res) => (recorder.onstop = () => res()));
  recorder.start(1000);
  const total = Math.round(duration * fps);
  const frameMs = 1000 / fps;
  const t0 = performance.now();
  try {
    for (let i = 0; i < total; i++) {
      if (job.signal.aborted) throw abortError();
      // MediaRecorder timestamps by wall clock, so pace frames in real time.
      const target = t0 + i * frameMs;
      const wait = target - performance.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      job.draw(ctx, i / fps);
      track.requestFrame();
      if (i % 3 === 0) job.onProgress(i / total);
    }
    // Hold the last frame for one frame duration so it isn't clipped.
    await new Promise((r) => setTimeout(r, frameMs * 2));
    track.requestFrame();
  } finally {
    recorder.stop();
    await stopped;
    stream.getTracks().forEach((t) => t.stop());
  }
  if (job.signal.aborted) throw abortError();
  job.onProgress(1);
  const raw = new Blob(chunks, { type: 'video/webm' });
  // MediaRecorder leaves the duration out of the WebM header; patch it so players can seek.
  try {
    return await fixWebmDuration(raw, duration * 1000, { logger: false });
  } catch {
    return raw;
  }
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
