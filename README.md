# Dual Lyrics for YouTube

Synced song lyrics on YouTube and YouTube Music, in two languages, one line below the other.

Version 2.5 works in **Chrome, Edge, Brave, Opera, Vivaldi, Firefox and Safari**.

### New in 2.5: music videos that stop for a scene

Some music videos stop the song for a scene, some talking or a silence that the audio version
doesn't have. Before, the lyrics ran ahead after each stop. Now you can fix each stop once, and
Dual Lyrics remembers it for that video:

- **Pause lyrics** (in the lyrics panel and the popup), or the `\` key on the video: press it
  when the music stops for the scene. The lyrics wait. Press it again (it now says
  **Singing is back**) when the singing comes back. That's it: the stop is fixed and saved.
- Or, after the scene, hover the line being sung in the lyrics panel and click **Sung now**.
  Near the start of a song this still moves the whole song, like before. Later in the song it
  fixes the timing from that line on, and the lines before it keep their timing.
- During a fixed stop no lyric line is shown, and the lyrics carry on in step afterwards.
  A video with several stops gets a fix for each one.
- The lyrics panel marks each fixed stop ("Video pauses here: lyrics wait 18 s") with a
  **Remove** button. **Undo** goes back one change at a time, and **Reset** clears everything.
- The `[` and `]` keys and the ¼ s buttons now move the part of the song that is playing and the
  parts after it, so a small correction late in the song doesn't undo your earlier fixes.
- Pause fixes are included in the timing backup file. Timing saved by older versions keeps working.

### New in 2.4

- **Finds the right song more often.** Titles like "Song Full Song | Actors | Singer",
  "Song (Official Video) Artist ft. Singer", "Artist: Song", `Artist "Song"`,
  "Song (Hindi) | Film" and K-pop titles with "_" are now read correctly, and lyric channels
  or record labels (T-Series, HYBE LABELS…) are no longer mistaken for the singer.
- **More reliable free translation.** Google is tried first (it handles songs written in English
  letters, like Hinglish, best), then Bing, then the browser's offline translator. When Google
  refuses its usual address, Dual Lyrics now moves on to Google's other addresses instead of
  giving up. Whichever service worked last is tried first, and a busy service is rested for a while.
- **A failed translation tries again by itself** after 20 seconds, and the popup and lyrics panel
  have a **Try the translation again** button.
- **Lighter on your computer.** The lyrics are only checked against the music while a song with
  timed lyrics is actually playing, and still update straight away when you pause, skip or nudge the timing.
- Automated checks for song matching and translation (`node --test tests/*.test.mjs`).

---

## Install

Pick your browser below. Each one starts the same way: download the right file from the
[packages](packages) folder.

| Browser | File to download |
|---|---|
| Chrome, Edge, Brave, Opera, Vivaldi | [dual-lyrics-chromium.zip](https://github.com/nowblank/dual_lyrics_extension/raw/main/packages/dual-lyrics-chromium.zip) |
| Firefox | [dual-lyrics-firefox.zip](https://github.com/nowblank/dual_lyrics_extension/raw/main/packages/dual-lyrics-firefox.zip) |
| Safari (Mac, needs Xcode) | [dual-lyrics-safari.zip](https://github.com/nowblank/dual_lyrics_extension/raw/main/packages/dual-lyrics-safari.zip) |

If you already have an older Dual Lyrics in your browser, see
[Updating later](#updating-later-keeps-your-saved-timing) instead, so your saved timing fixes stay.

### Chrome, Edge, Brave, Opera or Vivaldi

1. Download **dual-lyrics-chromium.zip**.
2. Unzip it somewhere permanent, for example `Documents\dual-lyrics`.
   The browser runs the extension from this folder, so don't delete or move it later.
3. Open the extensions page by typing this in the address bar and pressing Enter:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
   - Opera: `opera://extensions`
   - Vivaldi: `vivaldi://extensions`
4. Turn on **Developer mode** (a switch at the top right, or on the left in Edge).
5. Click **Load unpacked** and choose the folder that contains `manifest.json`.
6. Click the puzzle-piece icon in the toolbar and pin **Dual Lyrics**.

A short welcome page opens. YouTube tabs that are already open start working on their own;
if one doesn't, refresh it once.

The browser may remind you now and then that a "developer mode" extension is installed.
That is normal for extensions you load yourself.

### Firefox (version 140 or later)

Firefox only keeps extensions permanently if Mozilla has signed them. You have two choices.

**Quick try (until you close Firefox):**
1. Download **dual-lyrics-firefox.zip**. Don't unzip it.
2. Type `about:debugging#/runtime/this-firefox` in the address bar and press Enter.
3. Click **Load Temporary Add-on…** and choose the zip file.

Dual Lyrics works until Firefox is closed. Next time, repeat step 2 and 3.

**Keep it permanently (free, about 10 minutes):** have Mozilla sign your own copy.
1. Sign in at [addons.mozilla.org/developers](https://addons.mozilla.org/developers/) with a free Firefox account.
2. Choose **Submit a New Add-on**, then **On your own** (this keeps it private, not listed in the store).
3. Upload **dual-lyrics-firefox.zip**. Mozilla checks it automatically and gives you a signed `.xpi` file.
4. Open the `.xpi` file in Firefox and click **Add**.

**After installing in Firefox:**
- If the Dual Lyrics popup or settings say it **needs your permission**, click **Allow access**.
  (You can also check this in `about:addons` > Dual Lyrics > **Permissions**.)
- The lyrics panel opens in Firefox's sidebar.

**Firefox on Android (version 142 or later)** needs the signed `.xpi` from the steps above.
Copy it to the phone, then in Firefox open Settings > About Firefox and tap the Firefox logo
five times to turn on the debug menu. Back in Settings, choose **Install add-on from file** and
pick the `.xpi`. (Publishing on Firefox Add-ons, below, makes this a normal one-tap install.)

### Safari (Mac, iPhone, iPad)

Safari extensions have to be wrapped in a small Mac app first. This needs a **Mac** with
**Xcode** (free from the Mac App Store, about 10 GB). It can't be done on Windows.

1. Download **dual-lyrics-safari.zip** on the Mac and unzip it, for example into `Documents/dual-lyrics-safari`.
2. Open the **Terminal** app and paste this line, then press Return:
   ```
   xcrun safari-web-extension-converter ~/Documents/dual-lyrics-safari --app-name "Dual Lyrics" --macos-only
   ```
   (Leave out `--macos-only` if you also want it on iPhone and iPad.)
   Xcode opens with the new project.
3. In Xcode, click the **Run** button (▶). If it asks for a "Team", choose your Apple ID
   (Xcode > Settings > Accounts lets you add one; a free Apple ID is enough for your own Mac).
4. In Safari, open **Settings > Advanced** and tick **Show features for web developers**.
   Then open the new **Developer** tab in Settings and tick **Allow unsigned extensions**
   (in older Safari: **Develop** menu > **Allow Unsigned Extensions**).
   Safari may ask for this again after it restarts, unless you build with a paid Apple Developer account.
5. In Safari **Settings > Extensions**, tick **Dual Lyrics**.
6. Still there, give it access to **youtube.com**, **music.youtube.com** and **lrclib.net**
   (or "Always allow on every website"). Without this, lyrics can't appear.

In Safari the lyrics panel opens in a small window next to the video, because Safari has no sidebar for extensions.

---

## What works where

| | Chrome / Edge / Brave | Opera / Vivaldi | Firefox | Safari |
|---|---|---|---|---|
| Lyrics on the video, timing fixes, YouTube Music | Yes | Yes | Yes | Yes |
| Lyrics panel | Browser's side panel | Small window | Firefox sidebar | Small window |
| Free offline translator (no internet, no limits) | Yes (Edge, Chrome 138+) | No | No | No |
| Free online translation (Google, then Bing) | Yes | Yes | Yes | Yes |
| Claude translation (your own key) | Yes | Yes | Yes | Yes |
| Changing keyboard shortcuts | Yes | Yes | Yes | No (keys stay Alt+Shift+L / Y) |

Where the offline translator isn't available, Dual Lyrics simply uses Google and Bing.

---

## On the video

- Play a song. The lyrics appear over the video in time with the music:
  the original line, with the translation (Hindi by default) underneath.
- Lyrics early or late? (Common when a music video has an intro.)
  - `]` lyrics 1/4 second later, `Shift + ]` 2 seconds later
  - `[` lyrics 1/4 second earlier, `Shift + [` 2 seconds earlier

  If the video is longer than the song, the popup also offers a one-click fix.
- Video stops for a scene in the middle of the song? Press `\` when the music stops and
  `\` again when the singing comes back. The lyrics wait during the scene and stay in step
  afterwards. The **Pause lyrics** button in the lyrics panel and the popup does the same.
  Timing fixes are saved automatically. Next time you play the song, the lyrics start
  already in sync (the popup and panel say "Saved"). Another upload of the same recording
  gets your timing too. Turn this off in Settings > Saved data > Remember my timing fixes.
- Drag the lyrics with the mouse to move them, for example off a singer's face.
- `Alt + Shift + L` shows or hides the lyrics. `Alt + Shift + Y` shows or hides the
  translation. Settings > Keyboard shortcuts shows where to change them in your browser.
- Lyrics are hidden during ads, and YouTube's own subtitles are hidden while lyrics show
  (you can turn that off in Settings).

## The lyrics panel

Open it with **Open lyrics panel** in the popup. It shows the whole song with the
translation under every line, and follows along as the song plays.
- Click a line to jump the video to it.
- Hover a line and click **Sung now** when the singer is on that line: the timing fixes itself.
  Near the start of the song it moves the whole song. After a scene where the video stopped,
  it fixes the timing from that line on and leaves the earlier lines as they were.
- **Pause lyrics** / **Singing is back**: for videos that stop for a scene (see "New in 2.5").
  Each fixed stop shows in the lyrics with a **Remove** button. **Undo** takes back the last change.
- Songs that only have lyrics without timing are shown here.

## Wrong song or no lyrics?

Click the Dual Lyrics icon, open **Wrong song?**, type the artist and song name, and pick a
result. Results marked "timed" follow the music on the video. Dual Lyrics skips videos that
don't look like songs (vlogs, tutorials). On those, the popup has a **Find lyrics anyway** button.

## Free translation: what is used

1. Google. It copes best with songs written in English letters (Hinglish, for example).
2. Bing (the service behind bing.com/translator), when Google is busy.
3. The browser's built-in offline translator, if it has one and it's set up (Edge, and
   Chrome 138 or later), when neither answers. To set it up, open All settings > Check
   translation services > **Download now** (one time). It then works without the internet.

The service that worked last time is tried first, and a service that says "too many requests"
is left alone for 15 minutes. Google and Bing's free access is unofficial and can change.

If a song shows "translation failed", Dual Lyrics tries once more by itself after 20 seconds.
The popup and the lyrics panel also have a **Try the translation again** button, and All settings >
Check translation services shows which services work on your computer right now.

## Better translations with Claude (optional)

The free translators are fast but often translate song lyrics word for word. Claude
understands lyrics, slang and poetry much better, and can write Hindi in English letters (Hinglish).
1. Create an account and an API key at <https://platform.claude.com/settings/keys>
   (the key starts with `sk-ant-`). API use is billed separately from any Claude
   subscription, through that same Claude Console.
2. In Dual Lyrics, open All settings > Translation service > Claude AI.
3. Paste the key and click **Test the key**.

The free translation shows first and is replaced when Claude's is ready. Each new song costs
a little; songs you've already played cost nothing. The key is stored only on this computer.

## Settings worth knowing

All settings: text size, position, box or outlined text, colours, second language, what to use
when the song is already in that language (Hindi songs get English, for example), and Hindi
letters / English letters / both.

## Good to know

- Lyrics come from LRCLIB (lrclib.net), a free community database. Popular songs are usually
  there; very new or niche songs may not be.
- Lyrics and translations are saved after the first play, so replays are instant.
  Settings > Saved data can clear them.

## If something looks wrong

Open the popup on that video and click **Copy details**. It copies what Dual Lyrics sees
(no passwords or keys), ready to paste when asking for help.

## Updating later (keeps your saved timing)

- **Chrome, Edge, Brave, Opera, Vivaldi:** replace the files in your folder with the new ones,
  open the extensions page, and click the circular reload arrow on Dual Lyrics.
  Don't remove the extension: removing it deletes its saved data, including timing fixes.
- **Firefox:** a temporary add-on starts fresh each time. A signed copy updates when you open the new signed `.xpi`.
- **Safari:** unzip the new Safari package over the old folder, run the converter command again, and click Run in Xcode.

## Backing up your timing fixes

Settings > Saved data > **Save a backup file** puts a small file in your Downloads folder.
**Restore from a backup file** brings the timings back, for example after reinstalling the
browser or the extension, or when moving to another browser.

---

## Publishing to the stores (optional)

Publishing lets anyone install Dual Lyrics with one click and gives automatic updates.
Each store needs your own account; nothing here has been published.

| Store | Account | Cost | Package to upload |
|---|---|---|---|
| Chrome Web Store (also used by Brave, Opera can install from it) | Google developer account | One-time US$5 | dual-lyrics-chromium.zip |
| Microsoft Edge Add-ons | Microsoft Partner Center | Free | dual-lyrics-chromium.zip |
| Opera add-ons | Opera account | Free | dual-lyrics-chromium.zip |
| Firefox Add-ons (also needed for Firefox on Android) | Firefox account | Free | dual-lyrics-firefox.zip |
| Apple App Store (Safari) | Apple Developer Program | US$99 a year | The Xcode project from the Safari steps |

All stores ask for a short description, screenshots and a privacy policy. A privacy policy
for Dual Lyrics would say: the video's title and channel are sent to LRCLIB to find lyrics;
lyric lines are sent to Google, Bing or (only if you add your key) Anthropic to translate
them; nothing else leaves the browser, and settings stay on your computer.

---

## For developers

The files in this repository are the Chromium version and can be loaded unpacked as they are.
`node tools/build.mjs` (Node.js 18 or later, nothing to install) makes a copy for each
browser in `dist/` with the manifest adjusted for it, and the zips in `packages/`.
Run it after every change and commit the new zips.

`node --test tests/*.test.mjs` runs the automated checks: song matching on real YouTube titles,
timed-lyrics parsing, and lyrics lookup and the translation fallbacks against stand-ins for
LRCLIB, Google, Bing and the offline translator, timing with pause fixes, and the lyrics on a
stand-in YouTube page (made-up lines only). The tests are not part of the packages.

| File | What it is |
|---|---|
| `manifest.json` | what the extension is and what it may access (Chromium version) |
| `background.js` | finds lyrics, translates them, saves them, shortcuts |
| `lib/core.js` | shared logic: timed lyrics, matching songs to video titles |
| `content/` | the lyrics on the video (`content.js`, `content.css`) and the part that reads YouTube's player (`bridge.js`) |
| `popup/` | the window from the toolbar icon |
| `panel/` | the lyrics panel |
| `options/` | the settings page |
| `ui/` | shared look and helpers, including the differences between browsers |
| `icons/` | the extension icon |
| `tools/build.mjs` | makes the per-browser packages |
| `tests/` | automated checks (`node --test tests/*.test.mjs`) |
| `packages/` | ready-to-install zips |
