# Changelog

## [1.4.2] — 2026-12-03

### Nova Scope and universes
- **Every voice in its own bubble** — a reply with several people shows one bubble per speaker, each with their picture and name, so a scene reads as people talking to each other. This also works when a preset draws replies as HTML.
- **Pictures for the whole cast** — a cast member without a picture of their own uses the library character with the same name.
- **Scenes keep playing on their own** — a scene set to play on no longer depends on the model remembering to say so; it carries on until someone speaks to you or asks you something.

### Presets
- **Hover cards keep their stylesheet** — a preset's `<style>` stays whole, with no gaps around it.

### Nova Bridge
- **Gemini app sign-in renews itself** — the Bridge refreshes the sign-in from the browser (never while Sign in or Learn models has it open), asks again after a stock refusal and says what a reply is waiting on.
- **A signed-out Gemini app** is reported as a lost sign-in, not as missing models.
- **No warning before connecting the Gemini app** — it signs in straight away.

## [1.4.1] — 2026-12-03

### Stories
- **Bold and italic show as you type** — text between `**` or `*` marks is drawn bold or italic right in the editor, with the marks dimmed beside it.
- **Memory** — a new Memory button holds what the model always knows, a summary of the story so far, your lorebooks and a form to add entries of your own. Once the story outgrows what the model reads at once, older text is summarised for you (edit it, turn it off, or press Summarise now).
- **Lorebooks** — attach any of your lorebooks in Story settings. Always-on entries are always sent; keyword entries go along when the end of the text names them. The settings list shows what is active now.
- **Formatting** — bold, italic, headings and scene breaks from a bar over the text (Ctrl+B, Ctrl+I), and a Read view that shows them as a page.
- **Export and import** — export as text, Markdown, a web page, a Nova story file (with its lorebooks) or a KoboldAI save. Import Nova and KoboldAI files (memory, author's note and world info come along) or any text or Markdown file from the Stories tab.

### Look
- **Dark mode is dark grey** — the page is a very dark grey instead of pure black, with lighter greys for cards and sheets, off-white text and a soft shadow under pop-ups. Easier on the eyes; no smearing on OLED screens.
- **New group chat is a pop-up**, like the other menus, with Start pinned at the bottom. So is "Who are you here?".

### Pictures
- **Picture the scene is in the + menu**, beside the send button; the Scene art tab in chat settings is gone. Pick the picture model right there; it is kept as the new default.

### Settings
- **Model tab** — no more gap between the providers and Models used on wide windows.

### Phone
- **More goes on by itself** — established characters post, reply to each other and text each other without waiting for you (at least one new post per catch-up), and Light and Lively bring more posts, stories and DMs. Light now moves on every second reply.
- **Texts are not always two bubbles** — the number of bubbles in a row now follows the person and the moment (one, two, five).
- **Follower counts** — a star's count is no longer pushed to 300K, and guesses spread across the whole range. Set your own followers in Phone settings, and any account's followers, how known they are and its check mark from its profile (Edit stats). Famous accounts answer a bigger account less, a smaller one more, by their real reach.

### Nova Bridge
- **Gemini models stay listed** — one slow or failed check no longer empties Antigravity or Gemini; the last good list is kept and a saved service filter can no longer hide every model.
- **Pictures pick the model for you** — the Bridge makes pictures with your ChatGPT subscription and ignores a Gemini or Claude model name left over from chat. Gemini and Claude have no picture service on the Bridge.
- **Tailscale, from anywhere** — with Tailscale on the computer and the phone (same account), Nova reaches the Bridge away from home by itself: no port forwarding, no address to type. A phone paired at home follows the computer there and back, and chats, pictures and sync all work through it. The Bridge window shows its Tailscale address, or a link to get Tailscale.
- **Model picker by subscription** — Bridge models show their service's mark and colour instead of "(Claude)", with a filter per subscription; the free filter and price sort, which meant nothing there, are gone.

## [1.4.0] — 2026-12-01

### Menus and model picker
- **Menus are pop-ups** — a message's options, the chat menus and the rest open as a floating card over a blurred background, on the phone and the computer. They scroll without closing, and the delete buttons stay in view under the list.
- **A faster, truer model picker** — stars and filters no longer undo each other, typing in the search is smooth, and every word you type has to match. On OpenRouter each model shows whether anything is serving it right now (and whether your account allows it, or it is being retired). Sync asks for the list and every check again.
- **Models used** — Settings → Model lists the chat model, the card writer, the picture model and the voice in one place, each with the same picker. OpenRouter can now make pictures and read aloud.

### Nova Bridge
- **Antigravity runs through agy** — the Bridge now uses Antigravity's own CLI, headless, instead of its sign-in token. Sign in to agy once on the Bridge's computer. A warning appears before connecting Claude or the Gemini app, the two that can get an account limited.

### Phone
- **Runs by itself** — the phone sets itself up and moves on with the story after each reply (Lively), or every few replies and whenever the story touches phones, posts or money (Light). No more Refresh, Sync or time skips.
- **No clock** — posts and messages show the scene they belong to ("Friday night") instead of minutes and hours, so time skips in the story never break it.
- **People type like people** — short bursts of texts, each person's own typing habit, real comment sections; nobody writes like an author. The characters you are with stay out of the feed, and the feed stays in your story's world.
- **Story and phone, linked** — under a message, a line shows what landed on the phone with it; tap it to open the phone. The story can show a text or a post right in the reply as a card (Phone settings → Phone in story replies).
- **Bank only moves money** — sending money no longer makes anyone answer; the story hears about it and reacts when it fits.
- **A phone shape on the computer** — tall at any window size and UI size, with a thinner frame.
- **Skip forward?** — after you post or send a DM, tap it to move the phone's time on and get the answer and reactions at once. If nobody is going to answer, it shakes and says "No response queued".
- **A livelier feed** — memes, hot takes, quote-dunks, polls, gifs, video clips and link cards; far more quotes and reposts; no more vague mood posts. A few familiar accounts come and go.
- **Fame matters** — when a famous persona posts, likes or reposts, fan accounts, meme pages and gossip pick it up. Your followers grow with the engagement you get, and your profile shows the gain.
- **Story characters aren't automatically friends** — they act like your friends online only when their card, the story or their messages say so. A new phone starts with an empty inbox, and stories come only from story characters, famous accounts and people you talk to; none at all is fine.
- **Murmur looks like a timeline** — X-style posts, a post page with the replies, For you / Following tabs, profile pictures with character instead of initials, follower counts on every profile, and replies that load when you open a post.

### Stories
- **A new Stories tab** — a plain text editor the model writes into with you, KoboldAI-style: Generate continues from the end of your text, with Retry, Undo and Redo. Stories are cards like universes; **Blank story**, beside New story, opens an empty editor at once. The page has the model picker, Quick tweaks and its own settings: length, creativity, keep going, and suggestions as you type (Tab accepts).

### Nova Scope
- **Every voice apart** — a reply with several people shows one block per speaker, each with their picture and name, already while it arrives.
- **Tracks each character** — the scene tracker keeps a line per main character (where they are, what they want, what they know), and every turn of a scene that plays on reads the newest one.
- **More natural scenes** — people play off each other, stop where you would answer, ask one thing at a time, and nobody sounds alike. Continue keeps the whole cast.
- **Plays on visibly** — the strip says which turn is playing ("turn 2 of 3"), and turns that played by themselves are marked.

### Universes
- **Actions and news** — a compass button beside + gathers what you can do now (choices, quick-time events, actions), what you carry, and what changed lately; it lights up with a count when the story waits for your move.
- **Scenes like Nova Scope** — universe chats get every voice apart, per-character tracking and scenes that play on by themselves.
- **The strip above the message box scrolls with a mouse wheel.**
- **Play like a game** — the story can give you choices that matter (some timed, some remembered), quick-time events, shops, money, items and stats, pop-ups for big moments, and things you could do next, all as cards you tap. What you carry shows on the strip. Set money, stats and starting items in the universe's World step, or turn it off.

### Skins
- **Holo is lighter** — the background draws at 30 frames a second (20 on phones with 4 GB or less), pauses while a chat is open, and drops blur and large shadows on those phones.
- **Holo: Cobalt Current in light** — its red and cyan edges show on the silver again, and the haze behind titles covers the screen.

### iOS
- **Nova for iPhone** — an unsigned .ipa to install with AltStore or SideStore. Updates come as a new .ipa.

## [1.3.2] — 2026-11-26

### Skins
- **Aero and Holo are free** — both skins are now part of Nova for everyone; pick them in Settings → Look. They no longer take space in backups.
- **Holo: Cobalt Current in light** — the glass moves again in light mode, with its colour film, split edges and sparkles, and no dark smudges on the silver.
- **Nova Bridge wears Holo** — the Bridge window follows the app into Holo, in dark and light.

### Settings
- **About** — a new first tab: what Nova can do, section by section, and a button to support Nova on Ko-fi.
- **Backup** — the You tab is now Backup.
- **Update** — the update check has its own tab, with every release's notes (the newest open).

### Chat
- **Your name per chat** — playing as yourself (no persona) asks for the name to use in that chat; Cancel plays on without one. The app-wide Your name field is gone.

## [1.3.1] — 2026-11-26

- New Holo skin support, with a light mode

## [1.3.0] — 2026-11-25

### Updates
- **Update in one tap** — "A new update is available" offers Later or Update. The Windows installer, the AppImage and the .deb download the new version and restart into it (the .deb asks for your password once); Android downloads it and opens the installer; the web app saves and reloads. The portable .exe opens the download page.
- **Nova's icon on Windows** — Nova.exe carries Nova's icon and name, so the Start menu, the taskbar and the Nova Bridge shortcut no longer show Electron's.

### Look
- **UI size** — on the desktop app 100% is now a size larger than before (the old 125%); a size you picked is kept as it looked.
- **Chat bubble size** — a slider for the text in chat bubbles, in Settings → Look and in a chat's own Look.
- **Bubble colours are back** — pick the colour of your bubbles and theirs per character or world, from presets or anywhere on the colour wheel; the text stays readable on it. Untouched, every skin keeps its own colours.

### Chat
- **Hide from AI** — a message stays in the chat but is no longer sent to the model.
- **Thinking kept** — a reply's reasoning is saved under a "Thought for Ns" row.
- **Versions** — a sheet to browse every version of a message.

### Lorebooks
- SillyTavern's entry options: recursion (with a Recursive scan switch in Settings → Memory), trigger chance, sticky, cooldown and delay, inclusion groups, per-entry scan depth and whole-word matching.

### Characters & Reply Styles
- **Character's note** on cards, **card regex** (keep or skip on import) and **CharX** import.
- **Regex lists** with on/off switches in reply styles; a regex file can be dropped onto a style.
- More samplers: XTC, typical P, TFS, smoothing and top n sigma.
- **SillyTavern presets run as they do in SillyTavern** — block macros (`{{if}}`, `{{trim}}`, scoped macros), the newer macros and variable shorthands, and regex scripts with SillyTavern's pattern, macro and trim rules.

### Nova Bridge
- **One-click sign-ins** — Antigravity and ChatGPT use a signed-in agy or Codex CLI straight away, or open a sign-in page; Gemini retries with a fresh browser sign-in when a saved one has expired.
- **Exact model lists** — every sign-in lists only the models its account can use right now.
- **Linux** — the .deb installs secret-tool, which the Bridge needs to find an Antigravity sign-in.

## [1.2.0] — 2026-11-25

### Desktop
- **Nova's own title bar on Windows** — a frameless window with Nova's font, icon and light/dark colours; the menu shortcuts still work.
- **Portable .exe tidies up** — old copies unpacked into Temp by earlier launches are removed; the Bridge gets its own stable copy.
- **Update check on every launch** — while Check for updates is on, Nova asks GitHub each time it opens (it used to wait a day).

### Nova Bridge
- **Antigravity sign-in** — a signed-in Antigravity (the agy CLI or app) is used straight away, and its token is renewed when Google refuses it.
- **Gemini app sign-in** — Chrome, Edge and Brave sign in through a plain window Google accepts, then the cookies are read unseen; Firefox reads the new XDG profile folder and one cookie jar only, so mixed or expired sign-ins no longer read as signed out.
- **Sign-in messages** — a sign-in's progress or error is shown in full and can be copied.
- Nova Bridge is always listed first under Model and can't be removed.

### Look & Settings
- **Chat bubbles** — greys that stand off the page in both modes; skins paint their own.
- **Settings copy trimmed** — most descriptions removed or cut to one short line.
- Settings → Model replaces the old Providers wording everywhere; a setup marker shows until a provider is working.
- Dropdown lists use the app's colours; hover zoom only on real controls; the character creator uses two columns on desktop.

## [1.1.0] — 2026-11-23

### Character Creator
- **Advanced character editor** — an Advanced toggle opens structured fields for description (appearance, story, speech, movement, thoughts, feelings) and personality (likes, dislikes, goals, fears, quirks, limits), editable as individual sections or as free text.
- **Character profile template** — new `characterTemplate.js` parses and renders profile sections; cards round-trip between structured and plain text seamlessly.
- **Card Studio rewrite** — the AI writer now uses a swappable writing prompt (`src/prompts/card-studio/default.txt`) instead of hard-coded instructions; cleaner system/user split; interview questions built into the prompt.
- **JSON card export** — characters can be exported as `.json` (Character Card V2) alongside the existing PNG card export.
- **Scenario field** — the scenario field is now visible and editable in advanced mode.
- **Tags field** — tags are shown and round-tripped as a string array.

### Chat & Conversation
- **Memory conflict detection** — when a reply style brings its own tracker or summary, Nova detects the overlap and offers to turn off its own scene tracker, story summary, or recall for that chat (or globally). New `MemoryConflict` sheet.
- **Editable bubble improvements** — on phones the save/cancel buttons float near the caret instead of sitting at the bottom; a caret-tracking mirror positions them beside the edit point.
- **Display regex macro substitution** — regex scripts that use `{{user}}` and `{{char}}` in their patterns now fill those from the active chat, with optional escaping (substituteRegex modes 1 and 2).
- **Error island linger** — a failed activity job stays visible for 30 seconds (up from 2.5 s) so the error can be read.
- **Chat list in desktop layout** — a toggle opens the chats list as a panel beside the open chat, keeping the navigation rail.

### Reply Styles & Presets
- **Full SillyTavern preset fidelity** — imported presets now keep their layout order (marker positions for card sections), impersonate/continue blocks, scenario/personality/world format strings, and "saved" regex scripts.
- **Max reply length raised to 128 k tokens** — the slider now reaches 128 000 tokens, clamped per model to its published output limit (Gemini 2.5+: 65 k; Claude 4/5: 64 k; GPT-5/o-series: 128 k; etc.).
- **Output-limit table** — `styles.js` ships a table of known model families and their output caps; the tuning slider and the sent request respect it.
- **Reply style token count** — `styleTokens()` estimates how many tokens a preset's own text adds to every request, shown in the UI.

### Skins & Appearance
- **Animated skin tiles** — the Look → Skin picker shows each skin's first scene as a looping animated WebP (`SkinTile.jsx`), playing only while on screen and motion is Full.
- **Skin-in-chats default changed** — "Skin in chats" now defaults to off (the chat itself is plain black or white; the rest keeps the skin).
- **Look page desktop layout** — the skin picker and the rest of Look flow into two balanced columns on wide windows.
- **Background per-screen filtering** — a "Only desktop pictures" toggle on a wide screen skips phone-shaped backgrounds; a phone always skips desktop-only ones.
- **Background crop editor** — the editor now has a phone/desktop shape switch; each crop is kept beside the other and each screen shows its own. Recropping starts from the saved crop's shape and position.
- **Background thumbnails** — the thumbnail row shows each picture at its own aspect ratio (no forced square), greyed when it is not shown on this screen.
- **Higher-resolution scene layers** — all three Nova night scenes (Afterglow, Ignition, Outburst) ship with larger, higher-quality WebP layers for both phone and desktop.

### Nova Bridge
- **System tray** — the Bridge window can close to the tray; an icon in the status area brings it back. On by default; toggled from Bridge settings. Closing while hosting hides instead of quitting.
- **Gemini model list** — `parseGeminiModelList` reads the app's own model picker (otAQ7b batchexecute), returning every model the account can see, locked ones included.
- **Batch helper** — `_batch()` refactors the batchexecute call into a reusable method; `listModels()` and `deleteConversation()` both use it.
- **Delete-conversation verification** — `deleteConversation` now returns whether the rpc itself answered, checked against the history list.
- **Tray setting** — Bridge settings expose a "Keep running in the tray" toggle.

### Speech (TTS)
- **Cancel-then-speak fix** — a `speak()` right after `cancel()` on Chromium is deferred by 120 ms so the engine does not swallow it.
- **Start watchdog** — if no `start` event arrives within 8 seconds the utterance is cancelled and `onError` is called, catching silent-failure engines (Android WebView with no TTS, desktop Linux without speech-dispatcher).
- **Voice loading** — `loadVoices()` waits for the engine to populate its list (polls + voiceschanged), resolving once voices arrive or the timeout expires.
- **Speech diagnostics** — `speechProblem()` returns a one-line explanation of what is missing (Android: no engine; Linux: install speech-dispatcher; browser: permission).
- **Paused-engine fix** — `stopSpeech()` resumes a paused engine before cancelling, so the next `speak()` is not swallowed.
- **Voice language** — when a matched voice has a `.lang`, it is set on the utterance so the engine picks the right pronunciation.

### HTML & Preset Styling
- **Scoped preset CSS** — a reply style's own `<style>` blocks are now allowed, fenced: every class and id is prefixed `pv-`, every rule scoped to `.nv-pv` (the bubble), and unsafe values (`url()`, `expression()`, `@import`, `position:fixed/sticky`) are stripped. SVG icons in preset HTML are allowed.
- **CSS sanitiser** — `scopeCss()` walks at-rules (media, supports, container, layer, keyframes), rewrites selectors, cleans declarations, and caps `z-index` to 20.

### SillyTavern Import Compatibility
- **Injection triggers** — blocks that fire only on `impersonate` or `continue` are saved in the preset's `modes`; `swipe` and `regenerate` map to `normal`.
- **Format strings** — `scenario_format`, `personality_format` and `wi_format` are imported as `formats`.
- **Saved regex scripts** — scripts that are neither prompt-only nor display-only (the message itself is rewritten) are imported as `saved`.
- **Regex macro substitution** — `substituteRegex` mode 1 (fill macros) and 2 (fill and escape) are now honoured in pattern matching.

### Settings & UI
- **Settings flow layout** — the Replies tab on a wide window uses a balanced two-column flow (`.nv-settings-flow`) so blocks fill evenly.
- **Conversation memory relocated** — the conversation-memory slider moved from Replies into the chat's own controls for easier access.
- **Backup defaults guard** — restoring a backup from before the current defaults generation no longer brings older defaults back.
- **Phone settings** — reworked Phone settings with more controls.

### Tests
- **37 new or expanded tests** — Card Studio, Gemini Web (model list parsing, batch calls), TTS (cancel/speak race, start watchdog, loadVoices, speechProblem, paused resume, voice lang, deferred speak), tavern import (triggers, formats, layout, modes, saved regex, macro substitution), HTML scoping (scopeCss, pv- prefix, style blocks), display regex, memory conflicts, activity error linger, bubble editing, card export, background shapes, defaults generation, and more.

### Fixes
- **Light mode scene colours** — only Nova's scene picture is inverted; the haze and the chat wash keep their colours.
- **Android icon switch** — the launcher icon changes at the next start, never while Nova is open.
- **Backup defaults** — a backup from before the current defaults generation does not overwrite newer defaults.


## [1.0.0] — 2026-11-10

Initial public release.
