# Reviewing assets

A review means looking at an asset and deciding: approve it, or send it back with a note. The examples use the demo game, Lanternwood. If you have not opened it yet, start with [getting-started.md](getting-started.md).

> [!TIP]
> **Fastest: let your agent do it.** It finds what waits, looks through the frames, compares them with the concept and gives you a short list to open first; looking and approving stay yours.

```text
Prepare my AssetCrew review. You prepare, I decide.
Do not approve, send back, choose, archive or change any note. Do not generate anything. Do not overwrite any picture, frame or sound.

1. In the game repo, run `assetcrew project which`. No project found: add `--project <id>` to every command; if you do not know the id, ask me. No `assetcrew` command: use `node <AssetCrew folder>/packages/cli/bin/assetcrew`. It prints a rules file and a server address. In the rules file, read "Checks" and "Review state". Use the `assetcrew` skill if you have it.
2. List what waits:
   - `assetcrew redo --answered` (its lines with "answered" wait for me, the others wait for an agent) and `assetcrew entity ls --state pending`.
   - Sounds, maps and UI parts: read <server address>/audio, <server address>/maps, and `components` in <server address>/ui. Take what has the state "pending" and is not archived. If the studio is not running, say so and go on without them.
   - `assetcrew approved` shows the approved version of each item. An item with a newer version is in the lists above too: "v02 is new, v01 stays approved", or `newer` in /audio and /ui. List those apart.
   If more than 20 animations wait, start with the answers to my notes and ask me how far to go.
3. Look through the frames of each pending animation. Look for cut-off edges, sliding feet, a jump at the loop point, loose specks, and parts that come and go. The free `check` commands under "Checks" in the rules file measure some of this. If the version answers a note of mine, say whether the note is met. For a pending concept, say in one line how its options differ.
4. Compare each of these animations with the chosen concept of its entity, with the `concept-match` skill. If you do not have it, read plugins/concept-match/skills/concept-match/SKILL.md in the AssetCrew folder. If its script cannot run, compare by eye. If no concept is chosen, skip this and say so. Keep your working pictures in a temp folder.
5. Write what I should look at into `checks` in that version's meta.json, in the format of the rules file, with your own name in `by`. Replace only your own earlier entries. Change nothing else in an existing version. If the version has no folder of its own in the game repo, or `project which` prints another adapter than `native`, write nothing and tell me here.
6. Report: at most 10 items to open first, the most important on top. For each: name, version, what to look at, which frames. Then how many others wait, and what you could not judge, for example sounds you cannot hear. 3D models have no Approve yet: leave them off the list.
```

Paste it into your agent's terminal in the game repo, or into the studio [chat](chat.md). It generates nothing. It writes only its remarks, which you then see [beside **Approve**](#checks-beside-approve).
Then open the items on its list, look, and click **Approve** or **Send back**.

## Ask your agent

| Job | What to say |
|---|---|
| Redo what I sent back | "Run `assetcrew redo`. Read each note and open the version it names. Tell me your plan and the cost, and wait for my OK before any paid generation. Write each fix as a new version next to the old one, at the path the `assetcrew` skill gives. Never overwrite, never approve. Run `assetcrew redo --answered` to see that it arrived, then tell me what to open." |
| What changed between two versions | "Compare v01 and v02 of the walk of thornhound. Look at the frames and the meta.json of both. List what is better, worse or lost, with frame numbers, and say whether my note is met. Write no files and do not approve." |
| What got lost from the concept | "Use the `concept-match` skill on the idle of wren, v02. Compare it with the chosen concept and put what changed into the checks. Do not approve." |
| Names and tags in the **Inbox** | "Run `assetcrew lint` and read organize.md, in the same folder as the rules file that `assetcrew project which` prints. Propose a category, a feature and tags for every item without a place, and list names that break the id rules. After my OK, write the category, feature and tags into the game repo as organize.md says. Do not rename or move files, do not merge items, do not approve." |

Replace the names and versions with yours. In the chat you can point at the item with [**@**](chat.md#mention-assets-with-) instead.

- If the agent says that `assetcrew` is not found, install it once: [agent-workflow.md](agent-workflow.md#install-the-command).
- An agent's remarks are a second pair of eyes, not a verdict. It can miss things, and many agents cannot hear a sound or feel the timing of a motion.
- Renaming an item is a decision for you. The studio keeps approvals and notes by id, so an item with a new id starts again without them.
- Merging look-alikes into one item can end an approval. Do that yourself in the **Inbox**.

## Contents

With an agent:

- [Ask your agent](#ask-your-agent)
- [Checks beside Approve](#checks-beside-approve): its remarks
- [Notes and the redo loop](#notes-and-the-redo-loop): your notes, its new versions

What you decide:

- [How a review works](#how-a-review-works)
- [What an approval covers](#what-an-approval-covers)

[Look and decide yourself](#look-and-decide-yourself), page by page:

- [Find what waits for you](#find-what-waits-for-you)
- [Concepts](#concepts) and [the image viewer](#the-image-viewer)
- [Animations](#animations), [Compare](#compare) and [On a map](#on-a-map)
- [Sounds, music and voice](#sounds-music-and-voice), [Maps](#maps), [3D models](#3d-models), [Game UI](#game-ui)
- [Archive and restore](#archive-and-restore)
- [Filters, Inbox and bulk actions](#filters-inbox-and-bulk-actions)

## Checks beside Approve

Some versions come with remarks from a tool or an agent, for example "Touches the right edge in frames 18-31: is something cut off?".

- **Worth a look** holds remarks to look into.
- **Measurements** is folded. It holds plain numbers, such as how far the foot point moves.
- **Show frame 18** stops the player on that frame. Click again to go to the next frame in the list.
- **Send back for this** sends the version back and adds the remark to your note. It then reads **in your note**.

A check has no pass or fail. It does not approve, block or send back anything, and **Approve** works the same with or without one. Many remarks are harmless: an attack that touches the edge may be fine, and "loose specks" may be sparks you want.

No checks on a version means that nobody measured it, not that it is free of problems. The prompt at the [top of this page](#reviewing-assets) has an agent measure it.

## Notes and the redo loop

<img src="../media/clip-sendback.webp" width="100%" alt="A note is typed on an animation and the version is sent back">

1. Click **Send back** on the version you looked at.
2. In the **What should change?** box, say what is wrong and what you want instead. Click outside the box to save. On concepts and animations you can also write the note first.
3. Tell an agent: "Redo what I sent back" (the full message is in [Ask your agent](#ask-your-agent)). It reads the version, its path and your note with `assetcrew redo`, or from an **@** mention in the [chat](chat.md). Sending back does not start an agent by itself.
4. The agent writes a new version next to the old one. The state becomes **Pending review**, and a yellow box shows your request and the new version.
5. Click **Compare** in that box, then approve the new one or send it back again.

<img src="../screenshots/guide-sendback.webp" width="100%" alt="An animation in the Redo state with the note that says what to change">

A note an agent can work with names the place, the problem and the goal: "The lantern flare is cut off in a straight line at the right edge (frames 7 to 17). Leave more room on the right." One like "looks off" gives it nothing to work from.

Good to know:

- Sounds, maps and UI parts show the note box after you send them back.
- A note alone does not send anything back. The state must be **Redo** for the item to be in `assetcrew redo`.
- Approving closes the note. You can read closed notes of an entity under **History** on its page.
- Only something new answers a request. If a v02 was already there when you sent v01 back, the item stays **Redo**. Your own image edit counts as something new.
- Changed your mind? Approve the version you sent back. The request is closed.

[agent-workflow.md](agent-workflow.md) shows the same loop from the agent's side.

## How a review works

There are three decisions:

| Action | What it does | Does it ship? |
|---|---|---|
| **Choose** | Marks one option, version or take as your favorite. Use it to keep your place while you think. | No |
| **Approve** | Marks what is on screen as final, and chooses it. | Yes: [exports](exporting.md) and `assetcrew approved` list it |
| **Send back** | Asks for a new one. Your note says what to change. If you send back the approved version itself, its approval ends. | The version you sent back does not. An older version you approved [keeps shipping](#what-an-approval-covers) |

Buttons name what they act on: **Approve v02**, **Send back 1B**. Read the name before you click when an item has several versions.

- Every click is saved at once; a **Saved** message appears at the bottom.
- Decisions, notes and image edits are kept in the `.data` folder of AssetCrew. The studio does not write into your game folder.
- No version is deleted when you approve or send back. Older ones stay on the page.
- Agents are told never to approve. That decision is yours.
- **Unapprove** takes an approval back. The item returns to **Pending review**, and the choice stays.

The four states (**Missing**, **Pending review**, **Approved**, **Redo**) are explained in [getting-started.md](getting-started.md#what-the-states-mean).

## What an approval covers

You approve the files you see, not a name. The studio remembers their content and, for animations, how they play. If they change later, they stop shipping: the item goes back to **Pending review** by itself. A yellow box says why:

| Message | What happened |
|---|---|
| "Approved before, but files were added, removed or swapped since." | For example, a frame was added |
| "Approved before, but its files were overwritten since." | Someone drew over an approved file |
| "Approved before, but its playback settings changed since." | The frame rate, anchor, clip or loop setting is different |
| "Approved before, but its files are gone." | The picked candidate of a UI part was deleted |

Look at it again and approve or send it back. If the old files return, for example when you switch back to another git branch, the approval returns too.

A newer version does not touch an approval, but you have not seen it. So the item reads **Pending review** again, and the page opens on the new version: "New: v02. v01 stays approved and ships until you approve or choose another one." Exports and `assetcrew approved` still list v01. You have three ways out:

- **Approve v02**: it ships instead.
- **Keep v01**: v01 stays, and v02 no longer waits.
- **Send back v02**: agents see your request, and v01 keeps shipping.

If the new version is deleted, the item reads **Approved** again. Versions that were there when you approved do not count as new, unless one was replaced by other files under the same number.

A note you write now is about v02. It becomes the request if you send v02 back, and it goes away if you keep v01. What you had written about v01 stays with v01.

Sending back a newer version leaves an older approval alone too. Say v01 is approved and you send back the newer v02. Then v01 stays approved and keeps shipping: exports and `assetcrew approved` still list it. The page says so: "v01 stays approved and ships until you approve or choose another one." The item itself reads **Redo**, and **Pending review** once a new version has come. This holds for concepts, animations, sounds, and UI parts with several candidates. A map or a UI part without candidates has only one set of files, so sending it back always ends its approval.

The approval ends when you:

- approve another option, version, take or candidate. That one ships instead.
- choose another one without approving it. Then nothing ships.
- send back the approved one itself. **Redo…** on several items at once does this too: it is about the chosen version of each. Two exceptions: an item that is still **Redo** keeps the version you sent back, and an item with a new version waiting is sent back about that one.
- click **Unapprove**.

- A new file date alone changes nothing, so a git clone or a copy keeps approvals.
- If a file changed after you loaded the page, **Approve** is refused with a message, and the page loads the new files. Look, then approve again.

## Look and decide yourself

This part describes every review page and its controls. Read the section you need.

### Find what waits for you

An agent can [list everything that waits](#reviewing-assets), including sounds, maps and UI parts. To look for yourself:

- On **Overview**, click a yellow count in the **Kind × stage** table. The list opens with that filter set.
- On an entity page, click **Next item to review**. It goes through the pending concept and animations of this entity, then opens the next entity.

One thing is easy to miss. An entity with one missing animation reads **Missing**, even when another one waits for you. In the demo, The Hollow Stag has a pending **Attack** that you only find by opening its page. `assetcrew entity ls --state pending` looks at every animation separately. The command needs a [one-time setup](getting-started.md#4-see-what-an-agent-sees).

The page updates by itself when an agent adds or changes files. You do not need to reload.

### Concepts

Open an entity and look at **Concept**. Images come in rounds, and each round has options: A, B, C. The newest round is on top. Older ones are folded under **older rounds**. The name **2A** means round 2, option A.

<img src="../screenshots/guide-concept.webp" width="100%" alt="Concept options A, B and C of the Gloamling, with Approve and Send back buttons">

| Control | Result |
|---|---|
| Click the image | Opens the [image viewer](#the-image-viewer) |
| **Choose** | The option gets **Chosen**. If another option was approved, that approval ends. If it was sent back, your request is withdrawn and agents no longer see it. In both cases it returns to **Pending review**. Click **Chosen** to clear the choice; this also ends an approval. |
| **Approve 1B** | Chooses and approves this option. Any other option of this concept is no longer the approved one. |
| **Send back 1B** | The concept becomes **Redo**, and your request is about this option. |
| **Edit** | Opens the image editor |
| 🛠 | Runs a [tool](exporting.md#tools-for-one-asset) on this image |
| **@** | Adds this option to the [chat](chat.md) |

The buttons beside the heading do the same for the chosen option. **Approve** there is off until you choose one.

**Details** under a round shows the model, cost, file path and prompt, when the agent recorded them.

You approve one option per concept. To ask for a mix ("the hood of A on the body of B"), send one back and say so in the note.

#### Edit an image by hand

For anything larger than a stray pixel or a crop, send the option back with a note and let an agent redo it.

1. Click **Edit** on an option.
2. Choose **Eraser** and paint over what should go, or choose **Crop**, drag a rectangle and click **Apply crop**. **Undo** steps back.
3. **Preview** switches the background, so you can spot leftover pixels.
4. Type a note if you want, then click **Save as new version**.

The result is added as a new round with an **edit** badge. The original stays as it was, and so does an approval. The new image is not approved until you approve it. It is saved in `.data`, not in your game folder.

### The image viewer

It opens when you click most images in the studio.

| Input | Result |
|---|---|
| ← / → | Previous or next image |
| Scroll or pinch, + / − | Zoom |
| 1 | Actual size (100%) |
| 0 | Fit to the window |
| Drag | Move the image |
| Double-click | Zoom in on that spot; again to fit the window |
| Esc, ✕, or a click beside the image | Close |

The buttons at the top right change the background: checkerboard, dark or light. Try more than one, since pale edges hide on a pale background.

### Animations

Each animation of an entity has its own row, such as **Idle** or **Attack**. Each row has its own versions, state and note.

<img src="../screenshots/guide-animation.webp" width="100%" alt="An animation row: the player on the left, the versions, review buttons and checks on the right">

#### Versions

The buttons v01, v02 and so on switch the version in the player. ★ marks the chosen version and ↺ the one you sent back. A click here only changes what you see. **Choose v02**, **Approve v02** and **Send back v02** always act on the version in the player.

#### Player

| Control | Result |
|---|---|
| ⏸ / ▶ | Stop and play. |
| ‹ / › | Stops the clip and goes one frame back or on |
| Slider | Stops the clip and shows the frame you drag to |
| 1× to 4× | Zoom. 1× fits the picture to the panel. |
| **1:1** | Counts the zoom in the art's own pixels: at 1× each one is one pixel on the page, and 2×, 4× and 8× enlarge it by whole numbers, so all pixels of pixel art have the same size. Click it again to go back to the fitted view. |
| ▦ / ◼ / ◻ | Checkerboard, dark or light background |
| ⋯ | Opens the speed and the guides below. It is highlighted while one of them is on. |

The text beside the slider shows the frame and the frame rate, for example `10/24 · 12fps`. The clip plays at the frame rate set for it, or at 12 frames per second when none is set. It repeats or plays once as in the game: the version's own `loop` setting counts, then the one of the animation. When neither says, it plays once. A clip that plays once holds its last frame for a moment, then starts again.

Behind ⋯:

| Control | Use it for |
|---|---|
| **1× / 0.5× / 0.25×** | Slow motion, for a jump at the loop point or a blow that is too quick to judge |
| **Ghost frames** | Shows the previous frame in red and the next one in cyan behind the current one, so sliding feet and uneven steps stand out. The last and the first frame are neighbours only in a clip that repeats. |
| **Anchor and ground line** | A cross on the feet point the game places the picture by, and the ground line through it. Look for feet that float or sink. It appears when the version has an anchor. |

All of this only changes your view. Nothing is saved, and an approval does not depend on it. A video file has the controls of your browser instead.

**Edit this frame** opens the frame on screen in the image editor. Saving makes a new version with that one image, not a corrected copy of the whole clip.

**Details** shows the model, cost, path and the agent's own note about the version.

#### Empty rows

Animations without a version are folded at the end, under **slots with nothing yet**. **Generate with agent** puts a request in the chat; it is not sent until you send it.

**Add animation** adds an empty row, for example "Hurt", so an agent can fill it.

**Remove slot** appears on rows marked **custom**: those you added, and animations the project does not define for this kind. It asks first. For a row with versions the dialog says what is lost: "Its approval, note and choice are lost. No file is deleted: add the animation again with the same id to see its versions again." Click **Remove slot** in the dialog to go on, or **Cancel**.

### Compare

Compare needs at least two versions, or one version and a concept.

1. On an animation row, click **Compare**. The dialog opens with the version in the player and the chosen one. If they are the same, it takes the version before it.
2. To see other versions, change the two lists at the top.
3. Choose a view: **Side by side**, **Overlay** or **Blink**.
4. Click **Approve** or **Send back** under the version you mean. The dialog stays open; close it with Esc.

<img src="../screenshots/guide-compare.webp" width="100%" alt="Two versions of one animation side by side in the Compare dialog, with shared playback controls below">

| View | Use it for |
|---|---|
| **Side by side** | Motion and timing. When you zoom in, both sides scroll to the same spot. |
| **Overlay** | Position and size. Both pictures lie on top of each other; the slider fades from the left one to the right one. |
| **Blink** | Small differences. The two take turns, a little over half a second each. |

Both versions run on one clock and start together. If one is shorter, it repeats, or holds its last frame when it plays once. When neither repeats, both hold their last frame for a moment and start again. The controls below are those of the [player](#player) and apply to both sides. The ghost frames and the anchor are there in **Side by side**.

**Overlay** and **Blink** work with frames and still images. With a video or a 3D model on one side, you only get side by side, and each side has its own controls.

#### Line up two pictures by hand

In **Overlay** and **Blink** you can move the left picture:

- Drag it. On a touch screen, do this at 1× zoom with **1:1** off.
- Or click it once and use the arrow keys. Hold Shift for bigger steps.
- **Mirror** flips it, for when the two face opposite ways.
- **Size of** makes it larger or smaller.
- **Reset** undoes all of this.

<img src="../screenshots/guide-overlay.webp" width="100%" alt="The Overlay view: a concept image lies over the idle animation, with the fade slider, Mirror, Size and Reset below it">

This only changes the view. Nothing is saved, and it is gone when you change a version or go back to **Side by side**.

Two versions of an animation are not lined up for you. If they are out of place, that shift is in the files.

#### Against the concept

<img src="../media/clip-overlay.webp" width="100%" alt="An animation laid over its concept image, then the two blink in turn">

The quick way is to let an agent look first. Open **With concept** and click **Ask an agent what changed**. It adds both pictures and a question to the chat; nothing is sent until you send it. The agent lists what was kept, changed or lost, and puts it beside **Approve**. It gives no score. It uses the [`concept-match`](../../plugins/concept-match/) skill, which comes with AssetCrew and needs Python with `numpy` and `pillow`.

To compare yourself:

1. On an animation row, click **With concept**. The chosen concept option opens on the left, the animation on the right.
2. Choose **Overlay** or **Blink**, and look for what got lost: a belt, a color, the shape of the head.

The studio scales the concept to the height of the character and puts both on the same ground line. That is a starting point. Correct it with the controls above.

The concept is marked **to compare with**. It has no buttons here; you decide on it in the **Concept** block.

**With concept** is missing when the entity has no concept, or none is chosen.

#### Compare concept options

To look at options next to each other, use the round on the entity page. **Compare** appears for concepts when a new round answers one you sent back. It opens the old and the new option. To see others, change the lists at the top.

### On a map

A checkerboard does not show whether a character reads against the ground, or how large it looks in the scene. Click **On a map** on an animation row, or in the **Concept** block for the option its header is about. The asset stands on one of the project's maps and plays there. An animation that plays once starts again after a short pause.

<img src="../media/clip-on-a-map.webp" width="100%" alt="The fox archer is dragged along a forest path on a painted map, then a shadow wolf is placed near it">

- **Place it**: drag it, or use the arrow keys (hold Shift for bigger steps). It stands on the version's `anchor`, or on the bottom centre of the subject when there is none.
- **Size**: the height of the subject as a share of the map's height. The studio does not know the scale of your game, so you set it; this browser remembers it for each entity.
- **Mirror** turns it to face the other way.
- **Beside it** adds a second entity, to compare sizes. Its badge shows the review state of what you see. Drag that one too, or choose which of the two the arrow keys, size and mirror are for.

It is only a look: nothing is approved or written to the game. The button is missing for videos and 3D models, and in a project without maps. A concept with a painted background keeps that background here.

### Sounds, music and voice

Open **Audio**. Each row is one sound, with its versions and takes.

<img src="../screenshots/guide-audio.webp" width="100%" alt="The Audio page: rows of sounds with play buttons for each take and review buttons">

1. Read the description. It says when the sound plays in the game. **Belongs to** links to its entity. If some sounds have none, a note at the top counts them: **Ask an agent to describe them** puts the request in the chat box, and you send it.
2. Click ▶ on each take. Starting one stops the one before.
3. The buttons on the row act on the take you played last. Click **Approve v02 A** or **Send back v02 A**.

The round button beside a take chooses it without approving. On an approved sound, choosing another take ends the approval and puts it back to **Pending review**.

When a sound has several takes, **Approve** is off until you play or choose one.

After a new version answers your request, **Compare** lists the takes of the old and the new version next to each other, each with its own ▶. They do not play at the same time.

**Add sound** creates an empty entry with a type, name and category, for an agent to fill. It does not upload a file.

### Maps

<img src="../screenshots/guide-maps.webp" width="100%" alt="The Maps page: a list of maps on the left and the selected map on the right">

Open **Maps** and click a map in the list. Click the map itself for the image viewer. If the project has layers or build spots, you can switch them on and off below the map.

**Approve**, **Send back** and the note work as for other assets. An approved map is in `assetcrew approved`, and one you send back is in `assetcrew redo` with your note. The list above the maps filters them by state.

A map has one file and no versions, so there is nothing to compare. When an agent replaces the file, the map reads **Pending review** again and says why: the approved file was overwritten, or your request was answered. Sending an approved map back always ends its approval. If you want to keep the old picture, ask for the new one under another id. The approval covers the picture and its layers, not build spots or routes.

**Open map editor** lets you put numbered markers on the picture. They are not saved.

### 3D models

An entity with a 3D file has a **Model** block. In the demo, open **Lantern Shrine**. Drag to turn the model and scroll to zoom. If the file has an animation, it plays.

Models cannot be approved yet. They stay **Pending review**. This is why **Next item to review** can open an entity where nothing is left for you to decide.

A `.glb` file used as an animation version is different: it is in an animation row, so you can approve it there.

### Game UI

#### UI components

<img src="../screenshots/guide-ui.webp" width="100%" alt="The UI components tab: parts grouped by category, with filters above and states on each card">

Open **Game UI**, then **UI components**. Each card is one part, such as **Primary button**. Its states (normal, pressed, disabled) are on one card and are approved together, so look at all of them.

Some parts have several candidates: different tries at the same thing. In the demo, find **Moonstone** among the icons.

1. Click **Compare** on the card. Each column is one candidate.
2. Click **Pick this** under the best one.
3. Click **Approve pick**. Only the files of that candidate will ship.

**Approve** on the card is off until you have picked a candidate.

**New version with agent** opens the chat with a prepared request. **New component with agent** first asks for a group and a name, then does the same. Nothing runs until you send it. Parts that the design system lists but nobody has drawn are at the bottom, with **Create with agent**.

#### Design system

<img src="../screenshots/guide-design.webp" width="100%" alt="The Design system tab: a progress bar, section links with state dots, and the Art direction section">

The **Design system** tab holds the style and the rules of your UI: art direction, colors, fonts, layout and more. Agents read it before they draw UI. Approve each section, or click **Redo**.

- There is no note box here. To say what to change, click **Edit with agent** and write it in the chat.
- Sections have no versions. A section stays on **Redo** until you approve it, also after an agent has changed it.
- An approved section does not go back to **Pending review** when its text changes later.

[../design-system.md](../design-system.md) describes the sections and the file format.

### Archive and restore

Archive hides something you no longer want to see. It also leaves `assetcrew approved` and `assetcrew redo`. No file is deleted.

| Item | Archive | Restore |
|---|---|---|
| Entity | **Archive** at the top of its page | In the list, tick **Archived**, then click **Restore** on the card |
| Sound | **Archive** on its row | On **Audio**, tick **Archived**, then click **Restore** |
| UI part | Tick its box, then **Archive** in the bar | Tick **Archived**, tick the part, then **Restore** |

A restored item has the same approvals and notes as before. Maps, single versions and concept rounds cannot be archived.

### Filters, Inbox and bulk actions

Entity lists, **Audio** and **UI components** have the same controls:

- Search by name, and a list to filter by review state.
- **New** shows what was made since you last clicked **Mark all seen** in the **Inbox**. On your first visit it is empty.
- **Today**, **Yesterday**, **Last 7 days**, and **Generated** for any other date.
- Tags, and a tree of categories or features on the left.
- **Clear filters** resets them, except the search and state boxes above the entity and audio lists.

Filters are part of the page address, so you can bookmark a view.

**Inbox** collects items without a category or feature, suggestions for where they belong, new items, and items with a newer version than the approved one. An agent can do the sorting: see [Ask your agent](#ask-your-agent). By hand, accept a suggestion or dismiss it. This only changes how the studio sorts things; files are not moved. See [../organize.md](../organize.md).

To act on many items, tick their boxes. A bar appears with the actions:

- **Audio** and **UI components**: **Approve**, **Redo…**, **Tag…**, **Move…**, **Archive**. UI parts also have **Merge…** when you tick two or more.
- Entities: **Tag…**, **Move…** and **Archive**. Approve concepts and animations on the entity page.

**Redo…** asks for one note and saves it on every selected item. Bulk **Approve** covers the chosen take or candidate, or the new one when it waits beside an approved one. It skips sounds without a chosen take, also when there is only one take, parts with several candidates and none picked, new versions with several takes, and items where a new version answers your request. A message says how many failed.
