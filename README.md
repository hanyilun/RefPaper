# RefPaper

English / [简体中文](README.zh-CN.md)

You might love the rhythm of a poster and want nothing to do with its colors. RefPaper lets you circle **Rhythm**, cross out **Palette**, and hand those choices to a collaborator or an AI alongside the original images.

![A jazz poster joins a reference group. Rhythm is circled, Palette is crossed out, and the group opens in Proofs.](docs/demo.gif)

[View the still image](docs/preview.png) · [Download ZIP](https://github.com/hanyilun/RefPaper/archive/refs/heads/main.zip)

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

## License

[MIT](LICENSE). The bundled Zhuque Fangsong font is distributed under the [SIL Open Font License 1.1](public/fonts/zhuque/LICENSE.txt). The static ink strokes were drawn with Rough Notation 0.5.1.
