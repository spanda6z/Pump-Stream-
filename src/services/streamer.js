const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const DEFAULT_LOOP = process.env.DEFAULT_LOOP_VIDEO || path.join(__dirname, '../../assets/default_loop.mp4');

/**
 * Isolated FFmpeg RTMP workers.
 * Loops a local video file to the given RTMP(S) URL + stream key.
 */
const activeWorkers = new Map(); // streamId → { proc, startedAt }

function buildRtmpTarget(rtmpUrl, streamKey) {
  const base = rtmpUrl.replace(/\/$/, '');
  return `${base}/${streamKey}`;
}

function startStream({ streamId, rtmpUrl, streamKey, loopPath = DEFAULT_LOOP }) {
  if (activeWorkers.has(streamId)) {
    stopStream(streamId);
  }

  if (!fs.existsSync(loopPath)) {
    throw new Error(`Loop video not found: ${loopPath}`);
  }

  const target = buildRtmpTarget(rtmpUrl, streamKey);

  const args = [
    '-re',
    '-stream_loop', '-1',
    '-i', loopPath,
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-b:v', '2500k',
    '-maxrate', '2500k',
    '-bufsize', '5000k',
    '-pix_fmt', 'yuv420p',
    '-g', '60',
    '-c:a', 'aac',
    '-b:a', '128k',
    '-ar', '44100',
    '-f', 'flv',
    target,
  ];

  const proc = spawn('ffmpeg', args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
  });

  const worker = {
    proc,
    startedAt: Date.now(),
    rtmpUrl,
    streamKey,
  };
  activeWorkers.set(streamId, worker);

  proc.stderr.on('data', (chunk) => {
    // Keep logs quiet in production; surface only errors
    const line = chunk.toString();
    if (line.includes('Error') || line.includes('error')) {
      console.error(`[ffmpeg:${streamId}] ${line.trim()}`);
    }
  });

  proc.on('exit', (code, signal) => {
    console.log(`[streamer] stream ${streamId} exited code=${code} signal=${signal}`);
    activeWorkers.delete(streamId);
  });

  proc.on('error', (err) => {
    console.error(`[streamer] failed to spawn ffmpeg for ${streamId}:`, err.message);
    activeWorkers.delete(streamId);
  });

  console.log(`[streamer] started stream ${streamId} → ${rtmpUrl}`);
  return { pid: proc.pid };
}

function stopStream(streamId) {
  const worker = activeWorkers.get(streamId);
  if (!worker) return false;
  try {
    worker.proc.kill('SIGTERM');
    // Force kill after 3s if still alive
    setTimeout(() => {
      if (!worker.proc.killed) {
        try {
          worker.proc.kill('SIGKILL');
        } catch {
          /* ignore */
        }
      }
    }, 3000);
  } catch (err) {
    console.error(`[streamer] stop error ${streamId}:`, err.message);
  }
  activeWorkers.delete(streamId);
  return true;
}

function isRunning(streamId) {
  return activeWorkers.has(streamId);
}

function getActiveCount() {
  return activeWorkers.size;
}

function listActive() {
  return Array.from(activeWorkers.keys());
}

module.exports = {
  startStream,
  stopStream,
  isRunning,
  getActiveCount,
  listActive,
  DEFAULT_LOOP,
};
