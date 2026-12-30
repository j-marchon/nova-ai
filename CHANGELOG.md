# Changelog

## [2.0.1] - 2026-12-28

- **Reading prompt** moves from the first second and never stands still at zero. On PolyStrata and Strata it follows what the server says it has read.
- **Models on your own machine** keep track of the scene: with the Default preset they open each reply with short private notes on who is there, what was left where and who knows what. The notes show as the reply's thought, never in the story. Turn Model thinking off in Reply style to go without. Hover tags start off for these models.
- **Following a reply** keeps the newest line in sight even when the device draws slowly.
- **Linked pictures**: pictures that a character's card links to now show in Chub, on the character's page and in the chat, and open large with a tap.
- **Default preset**: rewritten at about 2,000 tokens, with toggles split into Writing and Graphics. Its scripts follow the toggles. New: voice tones, and optional scene header, bonds panel and surprises.
- **Loading** shows Sending, Reading, Thinking and Writing for every provider, with token speed and count.
- **Hover tags** can be opened while the reply is still being written, and translations work for a second language.
- **Reply style pop-up** scrolls with the mouse on desktop.
- **Buttons under a message**: the three dots come last, and their backdrop matches the bubble opacity, as do the name and the top bar buttons.
- **Desktop title bar** no longer shows the icon and name.
- **Local servers**: type any address, or search this device and your home network. Change the program, address or name at any time. Strata is supported beside PolyStrata.
- **Waiting time** counts only the part of the chat the server has not read yet, and now shows for local chat completion too. Speed is at the top of the reply while it is written.
- **Opening a chat** starts at the beginning of the last reply or greeting.
- **Buttons under a message** line up with the bubble, are smaller on the phone, and include Delete.
- **Chub**: Read more shows a card's whole description, and Back to your characters stays on screen.
- **Connection**: providers come before the model, and a new install starts with none. Nova searches by itself only once.
- **Pictures** no longer stop the chat on a local server that cannot read them.
- **Local models**: Local is under Recommended when you add a provider. Search finds KoboldCpp, PolyStrata, Ollama, LM Studio and llama.cpp, or you pick one and type its address.
- **PolyStrata** works on the computer and on the phone, with the model's name and context size shown.
- **Subscriptions** is the new name of the Nova Bridge provider.

## [2.0.0] - 2026-12-26

### A new look
- **Rebuilt from top to bottom**: every screen is new, with pictures first, less empty space and shorter menus.
- **Its own light**: a chat takes its colour from the character's picture. You can turn it off in Settings, Look.
- **New name mark, icons and lettering**, with a book font to choose for stories and replies.
- **Aero and Holo** were redrawn for the new screens. The Minimal skin is gone.
- **Chat pictures** look the same in every skin and theme, and tall ones stand whole on a wide screen.
- **Notices** go away with a slide in any direction.

### On a computer
- **Your chats at the side**: the Library, search and every chat are one click away. Ctrl+B opens and folds the bar, and in a chat it glows with the picture's colours.
- **Search everything**: Ctrl+K finds chats, characters, settings and actions. Ctrl+/ lists the keys.
- **Bigger by default**, and the size slider applies when you let go of it.

### On a phone
- **Three tabs**: Chats, Library and Settings, with big buttons under your thumb.
- **Tap a character to play**: hold the card for everything else.
- **Lighter**: chats open sooner, and Nova stops drawing when nothing moves.

### Library
- **One bar** with search, view and new, for characters, universes, stories, personas and lorebooks.
- **Share universes** as a file, and bring personas over from SillyTavern or another Nova.
- **Chub** loads as you scroll, with its filters behind one button.

### Chat
- **Chat settings**: persona, memory, lorebooks, instructions, looks and bookmarks in one box with tabs.
- **The + menu** has everything you do in a chat, with the phone and Nova Scope first.
- **Switch model or reply style** from the message box, and find in chat from the top.
- **Nothing lost**: unsent text and cut-off replies come back after the app closes, and forms ask before throwing your work away.
- **Clear reasons**: an empty reply or a refused key says why.
- **Bubbles**: your messages now sit on the right and theirs on the left. You can go back to full width in Settings, Chats.
- **What was sent**: a reply's menu shows every piece of text the model got and where it came from.
- **What it cost**: replies show their tokens, cached tokens, price and time where the provider reports them, with the chat's total in Chat settings, Token use.
- **Variables**: when a card keeps values in the chat, Chat settings shows them, lets you change them and says which message did.

### In-chat phone
- **Redrawn**: a home screen with your notifications, and simpler apps.
- **Beside the chat on a computer**: keep writing while the phone is open.
- **Long feeds** open faster.

### Characters and stories
- **Shorter forms**: a character is one page in clear groups, with the picture and tags beside it on a computer.
- **Fill with AI** (it was Card studio) writes a whole card from your idea, or one field at a time.
- **Big lorebooks** open much faster.
- **Update a card**: importing a newer copy of a card you have can update it and keep your chats. The card you had stays under Earlier versions.
- **Own model and instructions**: a character or universe can keep its own, in Chat settings, General.
- **Stories** have a chapter list, tools at the bottom and their settings at the side.

### Models and memory
- **Longer memory**: 8,000 tokens of history go with each reply by default, up from 3,000. You can lower it in Settings, Writing.
- **Lorebooks** follow SillyTavern's rules, and entries that are always on no longer use up the budget.
- **Local models**: thinking can be switched per server, and Nova says so when KoboldCpp can't.
- **Generation settings follow the model**: a style with none of its own uses what your server, OpenRouter or Google gives for the model, and Nova's own where they give nothing.

### Fixes
- **Sync** keeps what each device changed.
- **Nova Bridge** picks up edited and deleted messages, sends pictures and waits for slow replies.
- **Picture this** no longer fails on names with a bracket.

### License
- Nova is now source-available: anyone can read the code and check that it is safe, but not copy or reuse it. Versions up to 1.5.2 stay under MIT.

## [1.5.2] - 2026-12-23

### Local models
- **Easier setup**: Nova finds a model running on your computer or Wi-Fi, and tells you what to check if it can't.
- **The model by name**: the model you have loaded shows by name, and Nova picks the right format for it from the first message.
- **More models**: more are supported, with a thinking switch where the model has one.
- **Faster replies**: replies start much sooner, and Continue is much faster.
- **Live progress**: you can see when a reply is being read, thought about or written.
- **Long chats fit better**: the character is kept and the reply gets shorter if space runs out.
- **Better results**: card creation works better, and repeated phrases are reduced without punishing names.

### Chat
- **Auto-scroll that lets go**: it stops when you touch the screen or scroll, then returns you to the start of the finished reply.
- **Nothing lost**: text you typed is kept, and a dropped connection keeps what already arrived.
- **More remembered**: more of your conversation is included with each reply.
- **Undo**: regenerating in the middle of a chat can be undone.
- **Write my reply**: it now writes only your character.
- **Steadier messages**: they no longer jump or flicker when they finish.
- **A new default preset**: the world moves on its own and the writing is tighter.
- **Thinking**: you can choose how much the model thinks.

### Colours
- **One colour each**: every character keeps their own colour throughout a chat.
- **On any preset**: a new switch in Settings gives one colour per character on any preset. It is off by default.

### Memory
- **On by default**: memory keeps a running list of what happened and who knows what.
- **Quicker and roomier**: it updates faster, has more room in long stories and loses fewer details.
- **Older notes**: characters now remember what an older note or text message said.
- **Recall**: it finds more. It is still off until you turn it on.

### Cards
- **Token size**: it now shows on your library cards, in the character editor and in the online card browser.
- **To check**: the card studio lists what a card is missing or repeats, and can ask for fixes.
- **Better cards**: generated cards are more detailed and no longer get names or instructions you didn't ask for.

### Your library
- **Saving** recovers on its own after a storage problem.
- **Sync** keeps messages from both devices.
- **Stories** keep writing when you leave the page.

### Phone and layout
- **Light mode**: the clock and battery icons are readable.
- **Phone updates** report correctly and likes are no longer sent twice.
- **Layout**: bigger buttons, clearer menus and better keyboard spacing.

### Fixes and safety
- **Preset switches** can be turned back on after you turn them off.
- **Shared cards** can't contact outside servers or cover the app.
- **Nova Bridge** no longer mixes up two replies written at once.

## [1.5.1] - 2026-12-18

### Imported presets
- **Card prompts follow the preset**: a card's system prompt and post-history instructions replace the preset's Main and post-history blocks only where the preset allows it. A locked or missing block keeps the preset's own text, so replies keep the preset's length and style.
- **Continue picks up mid-sentence**: the reply being continued is now the last thing the model reads, after the preset's closing blocks. Claude also gets the preset's prefill on Continue.
- **Speaker names on Claude and Gemini**: with a preset that sends names in their own field, every message now carries its speaker on Claude and Gemini too.
- **"Use system prompt" off is followed**: Claude and Gemini then get the preset's instructions as messages.
- **Prefills on the newest Claude models**: a "start the reply with" line is sent as a message instead of being refused.
- **Lorebook placement**: entries go before or after the character, at a depth near the newest message, with the author's note or with the example dialogue, as the book sets.
- **Examples and triggers**: example dialogue is one message per speaker, swipe-only and normal-only blocks fire only on their kind of reply, and Continue works on Gemini 3.6/3.7 Flash and 3.5 Flash-Lite.

### Nova Bridge
- **Prompts read like an API call**: the preset's opening instructions are the system prompt. Later notes (author's note, quick tweaks, trackers) stay where they are as notes and are never labelled as your message in the Gemini app, Antigravity or Hoplite.
- **One thread per chat**: a chat has a single thread on the service, also across model changes. A new model replaces the chat's old thread.
- **Edits and deletions reach the service**: editing or deleting a message starts the chat's thread over from the chat as it is now, and the old thread is deleted (archived on Hoplite). A swipe stays in the same thread.
- **Deleted chats leave the service too**: deleting a chat in Nova deletes its thread in the Gemini app, OpenCode and Kilo, and archives it on Hoplite, once Undo has passed.
- **Only the chat you are in is active**: Hoplite keeps only the current chat's thread open. Background requests (memory, scene notes, the phone) are never kept or tracked: their thread is deleted or archived as soon as they finish.
- **Older chats stay reachable**: the Bridge keeps a small record for up to 1000 chats, so deleting an old chat still removes its thread.

## [1.5.0] — 2026-12-13

### Games and stories
- **An attempt on the card** — when a reply marks a moment to play for (a duel, a lie to sell, a lock to crack), the card under it says what is at stake and offers three ways on: **Play it**, **Roll for it**, or **Let the story decide**.
- **A game designed for the scene** — Play it asks the Game Designer to build the game from the story so far: the people, the place, what is at stake, everyone's numbers and the universe's own theme (kept once chosen, so its games look alike). The card shows "Building the game." for a moment, then Play it; the designed game is kept on the message.
- **Every kind of moment** — a clash (battles), a sway (persuasion), an investigation, a sneak or a chase, a craft (a recipe), a gamble (dice, cards, a wheel), a crack (locks, riddles, codes) and holding out under pressure, each with its own engines. The result plays out on the stage, then goes into the chat as the persona's turn, with its gains and losses.
- **A game that cannot be built still plays** — the attempt falls back to a plain version of the same kind, its danger and odds read from the scene, marked "Plain version" with **Build again** beside it.
- **Roll for it, or the story decides** — Roll for it leaves it to a 50/50 roll, said as "left it to chance". Let the story decide sends your move and tells the next reply to judge it from the story and everyone's numbers, as fairly as a die would: it can fail, and failing costs something, and your reaction is never written for you.
- **Older games come back redesigned** — step-by-step games in older replies no longer play as boards and keypads; they open as attempts and are redesigned from the same moment.
- **A game is on the card, never over the story** — it opens in the play area above the message box.

### Chub and universes
- **Chub works on Android again**: the browser asks Chub, not Android's own HTTP client, which Chub's firewall was blocking with a 403. When Chub does block a connection (region, VPN, too many requests) it now says so.
- **Nova Universe**: the universe builder's game switch is now a Nova Universe card, on by default. Off, the universe plays as a normal group chat.
- **One universe menu** — Moves, Stats, World and Cast in a tabbed menu, replacing the hub, the World sheet, the stats pop-up and Nova Scope's sheet. A tap on a picture, a strip chip or Scope opens it at its own tab.
- **Everyone's stats** — the persona's and every character's numbers are read from the universe card and can be edited after; a stat added once is added for everyone at a value, and games read them.
- **A game library for universes** — 22 pieces of mind, hands and chance, with tries, speed, hints, weights, symbol locks, anagrams and what a round needs, plus a `<bar>` gauge the scene moves reply by reply. Timed games open as a pop-up.
- **The phone, from Settings** — Settings → Replies has Phone in chats; off hides the phone's button and skips its work in every chat.
- **Sheets open in the middle** — no bottom sheets or drag handles, on phones either: every sheet opens centred over a blurred scrim, stays above the keyboard and keeps its buttons in view. Story comments on the phone open centred too.

### Replies
- **One card for a preset's settings** — a preset's switches, blocks and lines are gathered in one Preset Settings card in Replies → Your prompts, set in one place.
- **A reply that says what it is doing** — its waiting line names each step as it happens (Memory Summary, Scene Notes, Scope · Card Scan, Play · Game Designer, the phone) and shimmers with a new loop while it waits.
- **The style list opens** — reply styles open as a list with shorter previews and a row of marks for what each one does (regex, tracker, hover cards, HTML, post-processing, depth), instead of a closed picker.
- **A built-in Default style** — Nova's Default preset is listed with your own and cannot be lost. Its display scripts give every speaker their own colour and bubble even when a reply does not tag who is talking, two quotes in a row included.
- **New saves start on Default** — a save with no style of your own starts on Nova's Default rather than No prompt; existing chats keep whatever they had, so nothing reads differently.
- **A picture for each side character** — a Nova Scope cast member can now have their own: choose one from the device, or describe them in a line and have it drawn, and remove it again.
- **A start guide** — the Info page lists nine short steps in the order a new person needs them (model, character, chat, more people, story, universe, phone, replies, backup); each says what it is for, opens the right screen and ticks off.

### Presets
- **Imported presets are kept whole** — every block with its switch, role, depth and triggers. Turn blocks on and off, edit their text or role, and change the preset's own lines (new chat, Continue, Impersonate, Claude prefill), speaker names, squashing and post-processing in Replies → Your prompts. Presets imported before this keep working as before; import them again to get the blocks.
- **Prompts are sent as the preset lays them out** — each block is its own message in its own role, the conversation goes as real turns, in-chat blocks sit at their depth grouped by order and role, and blocks after the chat come after it. Nothing of Nova's own wording is added around a preset (no frame, style reminder or language line). The author's note, the card's note, the tracker and Nova Scope are added alongside.
- **Prompt post-processing** — None / Merge / Semi / Strict / Single, with Auto picking what each provider takes, so a local chat template or a host behind OpenRouter no longer errors on a system message mid-chat or a chat opening with the greeting.
- **Text completion** — a custom server can be set to Text completion with an instruct template (ChatML, Llama 3, Mistral V7, Gemma, Alpaca, or one loaded from a file). Text-completion exports import as a prompt.

### Speed
- **Long chats open at once** — a chat draws its newest 60 messages and loads earlier ones a step at a time as you near the top, holding your place on the row you were reading. Opening a 400-message chat no longer waits on all of it.
- **Pages are ready before you tap** — the main pages are prepared while the app is idle and open without a skeleton or a pause.
- **Model lists from last time** — a model picker shows the list each provider gave last time at once, marked syncing, instead of an empty list while it asks.

### Usage and fallback
- **A card for every connected service** in Settings → Usage, each saying whether it is fine, running low or out: OpenRouter is this session's cost, the credit left (and how many more replies at this pace) and tokens; Nova Bridge shows its own traffic and a card per subscription; every other provider shows the tokens it reported and the last limit it hit.
- **Fallback is a list you keep** — Settings → Model → Fallback (also behind the notice after a failed reply) holds models from any service you have saved. When a reply fails, is refused or comes back empty, they are tried in the order you set or at random; a notice says which one answered and opens the list. The list is kept in settings and backups.

### Providers
- **Gemini (AI Studio) talks Google's own format** — Google's safety filters are off, so replies are no longer cut off or blank. Thinking is set per model. Gemini through OpenRouter has the filters off too.
- **Claude** keeps an instruction placed mid-chat where it was put, takes a preset's prefill where the model allows it, and caches the character prompt.

### Nova Bridge
- **One thread per chat** — Hoplite, Antigravity and the Gemini app continue the chat's own thread and send only the new message, so the history is read from their cache instead of paid for again (a resumed Hoplite turn costs about a third of a new thread). Nova tells the Bridge which chat a reply is for, so a reply tidied by a preset, a lorebook entry, a new memory summary or a long chat's window moving on no longer starts a new thread; every new chat gets its own, even with the same character. A swipe or an edited message stays in the same thread, which is told what changed.
- **Zed** — a Zed plan's models, signed in the way the Zed editor signs in (zed.dev in the browser, from the Bridge window). Its models show in Nova's picker like any other service's and switch from the app or the phone; each chat keeps its own thread and prompt cache at Zed, so later turns read the chat's opening from the cache. A used-up plan counts as a used-up allowance (a reserve Zed account or the next service takes over). A warning first says that Zed's plan is meant for the Zed editor.
- **OpenCode and Kilo** — the OpenCode and Kilo CLIs on the Bridge's computer, with every provider each is signed in to (OpenCode Zen and Go, the Kilo Gateway, API keys added to the CLI). Sign in from the Bridge window: OpenCode connects at once, Kilo first signs in to your Kilo account with a code in the browser when it is not. Each chat is one session in the CLI, kept when you switch models, so later turns send only what is new and read the rest from the provider's cache. The Bridge runs the CLI with a tool-less agent of its own, about 700 tokens a turn instead of the coding agent's 7,000. A used-up free tier counts as a used-up allowance instead of waiting until the CLI's retry.
- **Accounts list** — a button on each connected service in the Bridge window shows every account signed in, the one in use first and the reserves in the order they take over. The + for a reserve account now sits after Disconnect.
- **Who is signed in** — each connected service in the Bridge window names its account: Hoplite's workspace, Antigravity's e-mail (read at most once a minute), the Gemini app's Google account. Several accounts on one service still show their count beside it.
- **Hoplite workspaces** — the CLI's credentials file keeps one entry per workspace, each with its own key and no e-mail, so the Bridge uses the default one's key from the file or the keychain and shows its name. A second workspace signs in without taking the first one's key, and one already connected is refused.
- **Clearer Hoplite setup failures** — WSL with no Linux installed says so, and a WSL that cannot start names the fix (Windows' Virtual Machine Platform off), reading wsl.exe's own message from where it prints it.
- **Open sign-ins in** — under Subscriptions, choose which installed browser the sign-in pages open in, or the default. Windows reads its list from the Start menu (localised names, Internet Explorer left out); macOS and Linux offer the common browsers. A chosen browser that will not start falls back to the default, and the choice is kept on the Bridge's computer.
- **Hoplite's sandbox limit** — every open Hoplite thread keeps a cloud sandbox, and a workspace may keep only a few. The Bridge keeps the two most recent chats' threads open, archives the rest (a chat coming back reopens its own) and archives one-off requests (memory, scene notes, the phone) as soon as they are answered. At the limit it frees its own threads and asks again, and the limit no longer counts as a used-up allowance that switches to a reserve account.
- **Steadier caching** — ChatGPT keeps each chat on one prompt cache, and for ChatGPT and Claude a tracker or note inside the chat no longer changes the system prompt, which made every turn a cache miss.
- **Reserve accounts** — the + after Disconnect adds another Antigravity, Hoplite, ChatGPT, Claude or Gemini app account. For Antigravity, agy opens in a window to sign in to the other Google account; since agy has one sign-in for the whole computer, a warning first says that your own agy and the Antigravity app switch accounts along with the Bridge. When the one in use runs out, the Bridge switches to the next by itself and asks again; Disconnect removes the account in use and the next takes over.
- **Hoplite** — a Hoplite workspace answers through its CLI on the Bridge's computer. Sign in is one click: on Windows the Bridge offers to install the CLI in WSL, then opens Hoplite's approval page. Its models, its workspace spend and a used-up allowance show in Nova.
- **Sign-in popups** — whatever a sign-in needs of you (agreeing to an install, approving in the browser, a code, a failure) now opens a popup in the Bridge window instead of a line under the service.
- **Gemini app prompt rewritten** — the preset's instructions, then the chat as a script with real names, then whose turn it is; no "backend" framing, which the app was refusing. "Here's the next reply:" lines, the speaker's label and code fences are taken off replies.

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
