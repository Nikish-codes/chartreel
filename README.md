# ChartReel 🎬📊

**Turn a CSV into an animated chart video for YouTube Shorts, Instagram Reels, TikTok and LinkedIn, right in your browser.**

**▶ Live app: https://nikish-codes.github.io/chartreel/**

No login, no upload, no watermark you didn't ask for. Paste your data, pick a look and export an MP4 or WebM. **Your data never leaves your browser.**

<p align="center">
  <img src="docs/demo.gif" alt="An animated bar race exported by ChartReel (sample data)" width="280" />
</p>

![ChartReel app screenshot](docs/screenshot.png)

---

## What it does

- **Three animated chart types**, picked for you automatically from the shape of your CSV:
  - **Bar race**: the top N items over time, with smooth overtakes, a moving axis and a big date counter.
  - **Bar chart**: bars grow in one after another, with values counting up. Vertical columns in 16:9, horizontal bars in 9:16 and 1:1.
  - **Line chart**: lines draw on, the y-axis rescales as data is revealed, and each line has a live end label.
- **Three video formats**: 9:16 (1080×1920) for Shorts, Reels and TikTok; 1:1 (1080×1080) for feeds and LinkedIn; 16:9 (1920×1080) for YouTube and slides.
- **Your text**: title, subtitle, source line and an optional watermark or handle.
- **Five colour themes** (Midnight, Paper, Neon, Sunset, Mint), a 5–30 s duration, four easing curves, 30 or 60 fps.
- **Live preview** with play/pause/scrub, plus an optional **safe-zone overlay** that shows where the Shorts/Reels/TikTok UI will cover your video.
- **Export**:
  - **MP4 (H.264)** via WebCodecs + [`mp4-muxer`](https://github.com/Vanilagy/mp4-muxer). Frames are rendered one by one with exact timestamps, so the result never stutters, and it encodes faster than real time.
  - **WebM (VP9/VP8)** via `MediaRecorder` + `canvas.captureStream(0)` + `requestFrame()`, recorded in real time with frame-accurate pacing. Used as a fallback when the browser has no H.264 encoder.
  - **PNG still** of the current frame at full resolution.
- **Three sample datasets**, clearly labelled as made up, so the page is already animating when it opens.

## How to use

1. Open **https://nikish-codes.github.io/chartreel/**. A sample bar race is already playing.
2. Paste your CSV into **"Paste your CSV"**, or drop/upload a `.csv` file. You can copy cells straight from Excel or Google Sheets (tabs work).
3. Check the chart type (*Auto* picks one), choose a format, then edit the title and source.
4. Pick a theme and duration, then click **Export video**. The file downloads when it's done.

## CSV format examples

**Bar race** (wide format): first column = names, other columns = time steps.

```csv
Team,2022,2023,2024,2025
Red,10,25,40,38
Blue,30,32,35,60
Green,5,20,45,50
```

**Line chart**: first column = time (years, dates, months, quarters…), one column per series.

```csv
Month,Visitors,Signups
Jan 2026,1200,80
Feb 2026,1850,95
Mar 2026,2400,160
```

**Bar chart**: one label and one number per row.

```csv
Fruit,Votes
Mango,42
Apple,31
Banana,18
```

Notes:
- Comma, semicolon, tab and pipe separators are detected automatically. Quoted cells are supported.
- Numbers such as `1,234`, `1.234,5`, `$5`, `12%`, `3.4M` and `(12)` are understood.
- Gaps are filled sensibly: 0 before an item first appears, linear between known values, and the last value held after.
- Use the **Prefix/Suffix** fields to show units (`$`, `%`, ` kg`).

## Privacy

ChartReel is a static site with no backend. CSV parsing, rendering and video encoding all happen locally in your browser. There are no analytics, no cookies and no third-party requests; fonts (Inter and Space Grotesk, both SIL OFL) are self-hosted.

## Tech

- **Vite + TypeScript**, no framework, about 22 kB of gzipped JS.
- **Canvas 2D** renderer. `drawFrame(ctx, data, options, t)` is a pure function of time, so the preview and the export are frame-identical.
- **WebCodecs `VideoEncoder` + `mp4-muxer`** for MP4; **`MediaRecorder`** for WebM (+ `fix-webm-duration` so players can seek).
- Self-hosted fonts via **@fontsource** (Inter, Space Grotesk; SIL Open Font License).
- Deployed to **GitHub Pages** with GitHub Actions.

### Run locally

```bash
npm install
npm run dev      # http://localhost:5173/chartreel/
npm run build    # type-check + production build into dist/
```

Optional headless smoke test (uses your installed Chrome through `playwright-core`):

```bash
npm run build && npx vite preview --port 4173 &
node scripts/smoke.mjs http://localhost:4173/chartreel/ test-output
```

## Browser support

| Browser | MP4 export | WebM export |
|---|---|---|
| Chrome / Edge (desktop and Android) | ✅ | ✅ |
| Firefox | Usually ✅ (detected automatically) | ✅ |
| Safari 16.4+ | ✅ | Depends on version (use MP4) |

If MP4 isn't available, the format menu says so and offers WebM instead.

## Known limitations

- WebM export records in real time, so a 20 s video takes about 20 s, and the tab must stay visible. MP4 is much faster.
- Up to 400 rows. Bar race shows up to 15 bars and line charts show the 6 largest series.
- No audio track yet.

## Changelog

### v1.2.0 (2026-12-17): from 3 more tester reviews
- Column-mapping check: after you load a CSV, ChartReel says in plain words how it read it (which column holds the labels, which hold the time steps and series), so you can spot a wrong layout before rendering.
- Export estimate: a quick benchmark of full-size frames on your device shows the expected export time before you click Export.
- Clearer purpose: the header now says what ChartReel does, gives the 3 steps, and states that the samples are made-up data (one tester mistook the language sample for a live poll).
- Loading state: a short "Loading ChartReel…" message shows in the preview area until the app has started, so embeds no longer look blank.

### v1.1.0 (2026-12-17): from tester feedback
- When you load your own CSV after a sample, every label that still holds sample wording (title, subtitle, source, prefix, suffix) is now cleared field by field. Before, editing only the title left the sample subtitle and source in place, so made-up text could end up in your export.
- Square (1:1) videos now use about 20% larger labels, values, axis text and footer, so they stay readable on phones.

### v1.0.0 (2026-12-17)
- First public release.
- Bar race, bar and line charts, with auto-detection from the CSV shape.
- 9:16, 1:1 and 16:9 presets at full HD.
- Title, subtitle, source and watermark text; 5 themes; 5–30 s duration; 4 easings; 30/60 fps.
- Live preview with play/pause/scrub and a safe-zone overlay for Shorts/Reels/TikTok.
- Deterministic MP4 export (WebCodecs + mp4-muxer), real-time WebM export (MediaRecorder), PNG stills.
- CSV paste, upload and drag-and-drop; smart number parsing; three clearly labelled sample datasets.
- Self-hosted OFL fonts, no tracking, no cookies.

---

Made by Nikish ([github.com/Nikish-codes](https://github.com/Nikish-codes)) with AI-assisted tooling for **Merry Shipmas 2026**. Portfolio: https://nikish-codes.github.io/portfolio/

Sample datasets are fictional and for demonstration only. MIT licensed.
