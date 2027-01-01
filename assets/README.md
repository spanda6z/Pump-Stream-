# Assets

**Required before running the streamer:**

```bash
# From a machine with the binaries:
cp /path/to/your/loop.mp4 assets/default_loop.mp4
# Optional banner for @BotFather:
cp /path/to/banner_640x360.png assets/

git add assets/
git commit -m "Add stream loop video and banner"
git push
```

| File | Required | Purpose |
|------|----------|--------|
| `default_loop.mp4` | **Yes** | FFmpeg loops this to RTMP (`libx264` / AAC) |
| `banner_640x360.png` | No | 640×360 hero for Telegram bot start media |

## Specs for default_loop.mp4

- Short seamless loop (5–30s ideal)
- 640×360 or 720p, H.264 + AAC
- Keep under a few MB for fast Docker builds

Docker mounts `./assets` read-only into the container.

> Note: GitHub’s file API used for this push only accepts text; binary PNG/MP4 must be added from your local git client.
