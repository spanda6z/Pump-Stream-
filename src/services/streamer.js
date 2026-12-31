// src/services/streamer.js
const { spawn } = require('child_process');

async function startStreamWorker(stream) {
  const fullRtmpEndpoint = `${stream.rtmpUrl.replace(/\/$/, '')}/${stream.streamKey}`;

  // Streams an optimized looping 720p/30fps asset to pump.fun RTMP with low CPU overhead
  const ffmpeg = spawn('ffmpeg', [
    '-re',
    '-stream_loop', '-1',
    '-i', './assets/default_loop.mp4',
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-b:v', '2500k',
    '-maxrate', '2500k',
    '-bufsize', '5000k',
    '-pix_fmt', 'yuv420p',
    '-g', '60',
    '-c:a', 'aac',
    '-b:a', '128k',
    '-f', 'flv',
    fullRtmpEndpoint,
  ]);

  // Schedule auto-termination at stream.expiresAt
  const ttlMs = new Date(stream.expiresAt).getTime() - Date.now();
  setTimeout(() => ffmpeg.kill('SIGTERM'), Math.max(ttlMs, 0));

  return ffmpeg.pid;
}

module.exports = { startStreamWorker };
