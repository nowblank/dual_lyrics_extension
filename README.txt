DUAL LYRICS FOR YOUTUBE  (version 2.2)
Synced song lyrics on YouTube and YouTube Music, in two languages,
one line below the other.


INSTALL IN MICROSOFT EDGE
If you have version 1.0 installed, remove it first:
   open edge://extensions, find "Dual Lyrics for YouTube" 1.0, click Remove.

1. Unzip this folder somewhere permanent, for example Documents\dual-lyrics-v2.
   Edge runs the extension from this folder, so don't delete or move it.
2. In Edge, type  edge://extensions  in the address bar and press Enter.
3. Turn on "Developer mode" (left side of that page).
4. Click "Load unpacked" and choose the folder that contains manifest.json.
5. Click the puzzle-piece icon in Edge's toolbar and pin "Dual Lyrics".
A short welcome page opens. YouTube tabs that are already open start working
on their own. If one doesn't, refresh it once.


ON THE VIDEO
- Play a song. The lyrics appear over the video in time with the music:
  the original line, with the translation (Hindi by default) underneath.
- Lyrics early or late? (Common when a music video has an intro.)
    ]          lyrics 1/4 second later        Shift + ]   2 seconds later
    [          lyrics 1/4 second earlier      Shift + [   2 seconds earlier
  If the video is longer than the song, the popup also offers a one-click fix.
  Timing fixes are saved automatically. Next time you play the song, the
  lyrics start already in sync (the popup and panel say "Saved"). Another
  upload of the same recording gets your timing too. Turn this off in
  Settings > Saved data > Remember my timing fixes.
- Drag the lyrics with the mouse to move them, for example off a singer's face.
- Alt + Shift + L shows or hides the lyrics. Alt + Shift + Y shows or hides the
  translation. You can change these in edge://extensions/shortcuts.
- Lyrics are hidden during ads, and YouTube's own subtitles are hidden while
  lyrics show (you can turn that off in Settings).


THE LYRICS PANEL (in Edge's sidebar)
Open it with "Open lyrics panel" in the popup, or right-click the Dual Lyrics
icon and choose "Open in sidebar". It shows the whole song with the
translation under every line, and follows along as the song plays.
- Click a line to jump the video to it.
- Hover a line and click "Sung now" when the singer is on that line: the
  timing fixes itself.
- Songs that only have lyrics without timing are shown here.


WRONG SONG OR NO LYRICS?
Click the Dual Lyrics icon, open "Wrong song?", type the artist and song name,
and pick a result. Results marked "timed" follow the music on the video.
Dual Lyrics skips videos that don't look like songs (vlogs, tutorials). On those,
the popup has a "Find lyrics anyway" button.


FREE TRANSLATION: WHAT IS USED
1. Edge's built-in offline translator, if it's set up. To set it up, open
   All settings > Check translation services > "Download now" (one time).
   It then works without the internet and has no daily limits.
2. Otherwise Bing (the service behind bing.com/translator).
3. Google as a last resort.
If a song shows "translation failed", All settings > Check translation
services shows which of these work on your computer right now.


BETTER TRANSLATIONS WITH CLAUDE (optional)
The free translators are fast but often
translate song lyrics word for word. Claude understands lyrics, slang and
poetry much better, and can write Hindi in English letters (Hinglish).
1. Create an account and an API key at  https://platform.claude.com/settings/keys
   (the key starts with sk-ant-). API use is billed separately from any Claude
   subscription, through that same Claude Console.
2. In Dual Lyrics, open All settings > Translation service > Claude AI.
3. Paste the key and click "Test the key".
The free translation shows first and is replaced when Claude's is ready.
Each new song costs a little; songs you've already played cost nothing.
The key is stored only on this computer.


SETTINGS WORTH KNOWING
All settings: text size, position, box or outlined text, colours, second
language, what to use when the song is already in that language (Hindi songs
get English, for example), and Hindi letters / English letters / both.


GOOD TO KNOW
- Lyrics come from LRCLIB (lrclib.net), a free community database. Popular
  songs are usually there; very new or niche songs may not be.
- Lyrics and translations are saved after the first play, so replays are
  instant. Settings > Saved data can clear them.
- Edge may remind you that a "developer mode" extension is installed. That is
  normal for extensions you load yourself.
- This version is for personal use and isn't set up for the Edge Add-ons store.


IF SOMETHING LOOKS WRONG
Open the popup on that video and click "Copy details". It copies what Dual
Lyrics sees (no passwords or keys), ready to paste when asking for help.


UPDATING LATER (keeps your saved timing)
Replace the files in your folder with the new ones, open edge://extensions,
and click the circular reload arrow on Dual Lyrics. Don't remove the
extension: removing it deletes its saved data, including timing fixes.

BACKING UP YOUR TIMING FIXES
Settings > Saved data > "Save a backup file" puts a small file in your
Downloads folder. "Restore from a backup file" brings the timings back, for
example after reinstalling Edge or the extension.


WHAT'S IN THE FOLDER (no need to touch these)
manifest.json        what the extension is and what it may access
background.js        finds lyrics, translates them, saves them, shortcuts
lib/core.js          shared logic: timed lyrics, matching songs to video titles
content/             the lyrics on the video (content.js, content.css) and the
                     part that reads YouTube's player (bridge.js)
popup/               the window from the toolbar icon
panel/               the lyrics panel in the sidebar
options/             the settings page
ui/                  shared look and helpers
icons/               the extension icon
