# Assets

Place production media here before deploy:

| File | Purpose |
|------|--------|
| `default_loop.mp4` | Looping video FFmpeg streams to RTMP (required) |
| `banner_640x360.png` | Optional 640×360 dark hero for @BotFather start media |

## default_loop.mp4

- Recommended: 720p or 640×360, H.264 + AAC, short seamless loop (5–30s)
- Path is configured via `DEFAULT_LOOP_VIDEO` or defaults to `./assets/default_loop.mp4`
- Docker mounts this directory read-only

## banner_640x360.png

Upload manually in Telegram via @BotFather (Bot Settings → Edit Bot / Description picture).
A generated dark-mode PUMPSTREAM banner is available in the local build artifacts.

Do not commit secrets or large raw footage; keep the loop under a few MB for fast deploys.
