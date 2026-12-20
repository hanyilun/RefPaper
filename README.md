# RefPaper

**Turn reference images into a visual brief that shows collaborators and AI what to borrow from each image and what to avoid.**

English / [简体中文](README.zh-CN.md)

> “The dots grow and shrink like a heartbeat. Let’s keep that rhythm and change the colors.”

On the *Pulse* poster in the demo, circle **Rhythm** and cross out **Palette**. You can set a shared direction for a whole group and make exceptions for individual images. The exported brief keeps the groups intact and puts each choice beside the original image.

**[Open RefPaper](https://hanyilun.github.io/RefPaper/)** · [Try the editable example](https://hanyilun.github.io/RefPaper/?demo=night-shift) · [Watch the 54-second tour](https://hanyilun.github.io/RefPaper/tour.mp4) · [Read the finished brief](https://hanyilun.github.io/RefPaper/brief.html)

[![Two branches grow from a jazz poster study. The designer groups references, marks choices, compares proofs and exports a brief.](docs/demo.gif)](https://hanyilun.github.io/RefPaper/tour.mp4)

[View the still image](docs/preview.png) · [Download ZIP](https://github.com/hanyilun/RefPaper/archive/refs/heads/main.zip)

## Try it in your browser

[Open the board](https://hanyilun.github.io/RefPaper/) on a desktop browser. No installation or sign-in is needed. [Night Shift](https://hanyilun.github.io/RefPaper/?demo=night-shift) gives you your own editable copy of the three linked reference groups in the tour. Open that link again to revisit your changes.

Boards and images stay in this browser profile. Sharing the link gives other people their own workspace. Use **Export brief** to show them your work. Before clearing site data, choose **Boards → Back up board (ZIP)** for each board you want to keep. To continue editing on desktop, extract the ZIP and open its `board.json` in the local version.

The browser can import files, pasted images and web images that permit cross-origin access. If a site blocks a drop, copy the image and paste it. The local version adds folder-based archives, the agent CLI and a local downloader for supported web references.

## Start locally

You need **Node.js 22 or later** and a desktop browser. RefPaper has no npm dependencies or build step.

**Windows** — Extract the ZIP and double-click **Start Moodboard.cmd**. The launcher starts the local service in the background and opens your last board.

**Terminal** — From a fresh checkout, run

```sh
git clone https://github.com/hanyilun/RefPaper.git
cd RefPaper
node server.mjs
```

Open [127.0.0.1:47321](http://127.0.0.1:47321/). Press Ctrl+C in the terminal to stop this service.

The interface follows your browser language on first use. Choose **EN** or **中文** at the top to switch. The interface, built-in reading guides and brief change language. Your words, custom tags and saved choices stay intact.

## From a reference to a brief

1. **Collect.** Drag files or web images onto a group. If a website blocks the download, copy the image and paste it. Drag a saved image from **Library** to use it again. Each card keeps its own size, notes and choices.
2. **Set a direction.** Describe the project on the left. Choose a context such as Graphic design or Concept art to surface relevant tags. The **Index** has 54 tags across nine creative contexts, plus room for your own.
3. **Mark a choice.** Hover over a card. Click a tag once to take that quality, again to avoid it, and a third time to clear the choice. A card inherits the nearest group choice until you override it. Give the group a note to explain how the references work together.
4. **Review.** Open **Proofs** to see the groups side by side. Shift-select images and press Space to compare them in **Lightbox**. Your canvas layout stays in place.
5. **Share.** **Export brief** creates a self-contained HTML file with the brief first, then the images by group. You can edit or copy the AI prompt and download the originals as a ZIP. Preview before sharing. Card notes marked *For discussion* can appear alongside *Use in output* notes. Group notes are included only when selected for the brief.

| On the canvas | Gesture |
| --- | --- |
| Pan / zoom | Middle-drag / mouse wheel |
| Select several items | Drag on empty space or Shift-click |
| Move an entire group | Drag its heading |
| Branch into a new group | Pull from **+ Group** |
| Resize an image | Drag its lower-right corner |
| Reset a floating panel | Double-click its heading |

## Work with a local agent

The board works on its own. If a coding agent such as Codex has access to this folder, it can read the selected image and write an interpretation back to its card. RefPaper does not run an AI model or send the board to a model.

Select one card, then try these commands in PowerShell. The CLI defaults to Chinese. You can set `MOODBOARD_LANG=en` independently of the browser.

```powershell
$env:MOODBOARD_LANG = 'en'
node moodboard.mjs selected
node moodboard.mjs decision selected take "Rhythm" "Repeat the curve at shorter intervals."
node moodboard.mjs decision selected avoid "Palette"
node moodboard.mjs note selected --adopted "Use two inks on warm paper."
node moodboard.mjs labels "Visual hierarchy" --context "Digital product"
```

`selected` includes the original file path for a card. For a longer discussion, capture its ID and use that ID in place of `selected` on the same board. The CLI follows the most recently activated board. Changes appear in the browser automatically. Run `node moodboard.mjs help` for more commands.

## Storage and development

**Boards** shows the save location of each board. The first lives in `data/`, additional boards in `data/.moodboards/`. To back up a board, copy `board.json`, `assets/` and `board.json.bak` if present. Open the copy through **Boards → Open another board** to edit it in place.

The server listens on loopback. Loading a web reference contacts the source website. Local boards and exported briefs are excluded from Git by default.

Set both `MDB_DATA_DIR` and `MDB_PORT` to run a separate instance. Run `npm test` to execute the Node test suite.

To build the static version, run `npm run build:web` from a clean checkout. Serve `dist/` over HTTPS or localhost. The build includes the tour and regenerates its HTML brief from the six bundled posters.

## License

[MIT](LICENSE). The bundled Zhuque Fangsong font is distributed under the [SIL Open Font License 1.1](public/fonts/zhuque/LICENSE.txt). The static ink strokes were drawn with Rough Notation 0.5.1.
