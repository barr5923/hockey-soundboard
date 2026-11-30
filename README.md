# Hockey Soundboard

## Registration code

Public account registration is closed until an administrator sets a registration
code. Open **Admin panel**, enter a code of 8 to 200 characters under
**Registration code**, and select **Save registration code**. Share the code
privately with people who should be able to create an account. Existing users
can still log in, and administrators can still create accounts directly.

Saving a new code replaces the previous one. The server stores only a salted
hash and does not display the code again. Repeated incorrect registration codes
are temporarily rate-limited. An existing `SOUNDBOARD_INVITE` environment code
continues to work until an administrator saves a code in the panel.

## Admin integration controls and shared API setup

### Shared app music

Open **Music library** from the side menu to browse the shared songs and add them to your own
categories. Administrators can upload selected local audio to the app's shared
library; spreadsheet imports upload their selected audio too. Other users can
choose already-shared songs or store their own files in OneDrive. All signed-in users
can access these files. Existing browser-only and OneDrive tracks remain where
they were and are not moved automatically. Shared app audio requires internet unless
it has been downloaded for offline use on the current device.

The **Shared playlists** selector offers imported playlists to every signed-in
user. Add a whole playlist or choose one song and a destination category; both
retain the playlist's saved start and stop times. Existing categories are not
replaced. Tracks without a verified uploaded audio match are not included.

### Managing shared songs and templates

Open **Local Song Management** from the side menu for a full-screen workspace.
The **All songs** tab searches shared songs and filters **To Sort** for songs not
assigned to a saved template. Select a song to preview it, seek by slider or
enter `MM:SS.fff`, and see its category-template and personal-board timings.
Time fields insert the colon automatically as you type; use the decimal key for
fractions of a second.
Use the position buttons to set start and stop times precisely. Saving a
personal-board entry does not change a template, and vice versa. On small screens, use **Back to songs** to
return to the list. **Category templates** is a separate tab.
To update one of your categories, choose it and a template in that tab and
select **Update from selected template**. Missing songs are added with the
template's timings; existing songs and their personal edits are left unchanged.
Songs are matched by their shared audio file, even if renamed. The latest saved
template is fetched when you update; unsaved drafts must first be saved or discarded.
Administrators can upload files, edit library names, and create category
templates. Renaming a library song
updates that song's name in saved shared playlists, personal boards, and the
default board, while preserving timings and other details. Signed-in devices
refresh names while online; offline devices receive changes after reconnecting.
Save or discard category drafts before renaming a library song. Use **Add to
category** in the song details or choose a song from a template's **Add song**
menu, then save the
category. Editing or removing an entry changes that template only: existing
personal board copies are not changed. Other signed-in users have read-only
access and can add shared playlists to their boards.

Song selectors can be searched by typing. Administrators can permanently delete
a song from All songs after confirmation, but deletion is blocked while any
saved shared category, personal board, or default board references it. Unsaved
changes on other devices are not visible to this check. Offline downloads
already stored on devices are not removed automatically.

Category entries have their own names and start/stop times.
Existing timings, including fractional seconds, are preserved. A new entry starts at `00:00` and plays to the
end of the file; the table displays the file's duration when known, or
**Unknown** otherwise. Changing that stop field sets an explicit stop time.
Unsaved edits are drafts, and a conflicting update requires closing and
reopening the manager before trying again. Management and uploads require an
internet connection. Song descriptions are removed from the active shared library,
saved boards, and category templates without creating a backup; devices remove
their saved descriptions when they run this version.

### Downloading playlists for offline use

While signed in and online, add a shared playlist to your board, then open
**Music library → Offline playlists** and select its category. The app shows how
many songs are ready, the additional download size, and an estimate of available
browser storage. Choose **Download for offline** and keep the app open until it
finishes.
Each shared song is downloaded only once per account and device, even when it
appears in multiple categories. The original playlist and its start/stop times
are unchanged. Other sources, such as Spotify, YouTube, and OneDrive, are not
downloaded and may still require internet.

Open the app and sign in online at least once on each device before going
offline. The browser may clear downloaded data, especially under storage
pressure; check that a category says **ready offline** before a game. Downloads
remain in the browser profile after signing out. Use **Remove all downloads**
to remove the current account's downloaded shared songs from that device without
changing the online library. Offline edits and played status are not guaranteed
to synchronize after reconnecting.

The offline browser regression test can be run with Node.js 22 or newer and
Edge/Chromium: `node tests/test_offline_playlists.js`. It uses a temporary local
server, database, and browser profile. Set `SOUNDBOARD_TEST_PYTHON` or
`SOUNDBOARD_TEST_BROWSER` if the Python or browser executable is not on the
default path.

On Fly, audio is stored alongside the database on the persistent `/data`
volume. Back up both the database and uploads; a volume is not an independent
backup. Uploads are limited to 60 MiB per file.

Open **Admin panel** from the hamburger menu (visible only to administrators).
In **Music integrations**, check or uncheck Spotify, YouTube, and
Apple Music, then choose **Save integrations**. These settings apply to all
users and are stored in the server database, separately from account settings.
Existing integrations start enabled to preserve the prior default.

### OneDrive audio storage

Soundboard profiles (categories, settings, and track metadata) already sync
between signed-in devices through the Fly.io app database. Audio files stay in
the browser unless a user connects OneDrive and selects **Store selected audio
in OneDrive** when adding a file. OneDrive files are saved in the app's private
app folder; each user must connect the same Microsoft account on every device.
Tracks stored in OneDrive need an internet connection and are not included when
sharing a category with other soundboard users or saving a default board for
other accounts.

To enable it, register a Microsoft Entra application that supports work/school
and personal Microsoft accounts. Add the production URL
`https://hockey-soundboard.fly.dev/msal-redirect.html` as a
**Single-page application** redirect URI, and add delegated Microsoft Graph permission
`Files.ReadWrite.AppFolder`. Configure the registration's Application (client)
ID on Fly.io as `SOUNDBOARD_ONEDRIVE_CLIENT_ID`, then deploy/restart the app.
The client ID is public configuration, not a client secret. In the app, each
user connects OneDrive from **Settings** and chooses the OneDrive checkbox when
adding audio. Existing browser-local audio is not moved automatically.

Below **Create user**, the compact **Existing users** table lists accounts with
password-reset and admin-access controls. On narrow screens, scroll the table
horizontally to reach all controls.

### Default categories

In **Default categories**, choose **Save my categories as the default** to
snapshot your categories, songs, category settings, and hidden
categories. Played flags are reset; settings, tokens, roster, and score sheet
are not included. Category positions and sizes are stored only on each device,
so desktops and touch devices keep separate layouts. Every new account (registered or admin-created) starts with
this snapshot. The snapshot doesn't change on its own, so save again after
editing your board. To replace an existing user's categories with the snapshot,
choose **Apply defaults** in their **Existing users** row. This overwrites their
categories, and anyone already signed in must reload to see the change.

## Phone layout

On screens 720px wide or narrower, and on touch-first devices in either
orientation, categories use a separate local device layout. In Normal mode,
the header stays in place while the board options and categories scroll. Expanded
built-in sounds open with the + button, fit the available width, and scroll
vertically when needed. Feedback appears briefly without taking board space.
Drag a category by its top-center grab bar to an empty grid position, including
on phones. On touch devices, Game and Laptop modes reorder categories instead.
The grab bar also supports arrow keys. Drag the bottom-right handle to resize a category;
categories can be as narrow as one-quarter of a standard column and as short
as two grid rows. On short touch-screen landscape views, the logo and grid
rows are more compact; scroll the options away to fit two short cards vertically.
A phone's
saved sizes and positions stay separate from the desktop layout and are not
overwritten by signing in on another device. Desktop categories can also
be resized in quarter-column steps. Resize handles support arrow keys as well.
Song lists fill the category down to its footer on both screens, showing as many
songs as fit and scrolling for the rest. Narrow categories use a flatter,
full-width Auto On/Off button.

Foldable phones, including iPhone Duo, keep separate category sizes and ordering
for the front screen, expanded inside screen, and Laptop mode. Touch viewports whose shortest
side is at least 600 CSS pixels use the expanded layout and fit multiple columns
when space allows. Rotating a screen or opening the keyboard keeps its layout;
folding or unfolding switches layouts without changing songs or playback.
The board recalculates when its available space changes or the app returns
from the background, including when a fold briefly makes the board unmeasurable.
The live viewport determines the screen profile, even when iOS still reports
the other screen's dimensions. Existing phone layouts remain on the compact
screen; the expanded and Laptop layouts start with automatic placement.
All three layouts stay on this device, including after
sign-in. Game mode follows the active screen's category order. Category footers
use compact 32-pixel-high controls and a backwards-L resize grip at the very
bottom-right edge, including arrow-key resizing. Its 5-pixel thickness matches
the top grab bar. Reset, Shuffle, and Delete share one row even on the smallest
front-screen categories. Below 96 pixels of content width, their buttons and
icons shrink to fit, with 24-pixel-high buttons and space reserved for the grip.
Autoplay switches to the next song at the selected clip's end without fading.
Previously saved fade durations are ignored; fade controls have been removed.

Run the foldable layout regression test with Node.js 22 or newer and
Edge/Chromium: `node tests/test_foldable_layout.js`. It uses a temporary local
server and browser profile, without accessing production data.

### Laptop mode

Use **Laptop mode** beside Game mode on larger screens, or in the playback
controls on smaller screens, to put songs on the upper half and
Stop, Pause, Horn, Visitor horn, Score, the menu, and Scorekeeper controls below.
This also works in Game mode. Each half scrolls independently. Forms, including
Add Goal, Add Penalty, Score, and Settings, open on the upper half, leaving the
lower half available for the system keyboard. The app cannot choose the iOS
keyboard's screen or position. Leaving laptop mode restores the normal controls
and category layout without stopping playback or changing saved song data.

Pop-ups follow the browser's visual viewport, staying above the keyboard and
within the screen when the browser pans or resizes it. Short spaces use compact
Goal/Penalty fields; Add Goal fits in a 300-pixel-high area. Longer forms scroll
inside the pop-up rather than expanding off-screen. Keyboard resizing preserves
typed data and keeps the focused field visible.

In **Settings -> Screen layout**, choose **Automatic**, **Always on**, or **Off**.
The Laptop button and selector are hidden until foldable posture or multiple
screen segments are detected. If Safari or Edge on iOS does not expose those
signals, enable **This is a foldable device** in the same Settings section.
Screen size alone does not enable Laptop mode. This override stays in this browser.
The quick button selects Always on or Off; select Automatic again to resume
posture detection. This preference stays in the current browser and is not
synced to other devices. Automatic mode requires a partially folded device and
two vertically stacked viewport segments; book posture does not activate it.
If the browser exposes segment geometry, the layout avoids the hinge. Without
foldable APIs (including many Edge on iOS versions), Always on splits the
available viewport in half. Safari's experimental foldable APIs must be enabled
in its feature flags for automatic detection; the app reports availability in
Screen layout settings.

### Viewing modes

Choose a viewing mode beside the team title: **Game** shows only music
categories, **Scorekeeper** opens the score sheet and live-entry controls without
the music board, and **G/S** combines the music categories and Scorekeeper.
Choose **Normal** to return to the editor; closing the Scorekeeper sheet also
returns to Normal. The playback
controls stay at the bottom without a reserved top gap. On smaller screens,
Pause, Horn, and Visitor horn stack to the left of the large Stop button;
Score and mode buttons stack to its right. At widths of 600 CSS pixels or more,
the larger Stop button remains centered between the other playback buttons.
Game and Laptop mode sit separately above the action row. Outside Game/Laptop
mode, the action row is beneath the team title. Visitor horn plays the built-in
Default horn without changing the selected home horn. Either horn button can
stop an active horn; Stop and Pause also control horn playback.
Category play buttons are enlarged. Phones show compact
category cards with Play, Auto On/Off, Reset, and Shuffle; larger screens also show song
lists when there is room. Each category's name fits on its green Play button,
with a Play watermark behind it.
Categories shrink to fit the available Game mode board; with many categories,
their buttons can become small. The full-width grab bar at the top moves a category,
separately from Play. In G/S, Scorekeeper spans two category slots where
space allows, and its actions scroll independently. Its score uses V and H
watermarks for visitor and home. In Laptop mode, Scorekeeper stays on the lower
screen instead. These modes do not request browser full screen or change saved
categories.

### Spotify on phones

iPhones (and some Android browsers) only let the Spotify player make sound after
a tap inside the player itself. When a Spotify song is started and no audio has
begun after about 2.5 seconds, the app shows the Spotify player at the bottom of
the screen with a "Tap ▶" hint. Tap play once; the player hides itself as soon
as the music starts, and clip timing and auto-stop continue as usual. Log in to
Spotify at open.spotify.com in the phone's browser to hear full tracks instead
of 30-second previews.

Disabled providers disappear from setup/help sections, import labels, song cards,
category choices, and CSV conversion instructions. Categories containing only
disabled-provider songs are hidden too. Saved songs, credentials, ordering, and
played state are not deleted; enabling the provider restores them. Local audio
and built-in sounds remain available. With all providers off, online import
controls and Playlist Conversion disappear, leaving a local-audio interface.
Active disabled-provider playback stops without marking its song played.

API setup is managed centrally:

- Admin stores the shared Spotify Client ID. Users still connect/disconnect their
  own Spotify accounts in Settings; changing the shared client may require
  reconnecting. Register every served callback address with the developer app.
- Admin stores the shared YouTube Data API key. It is never returned by the
  configuration API; playlist/duration requests go through the server.
  Blank replacement fields keep the stored key. Use **Clear stored API key**
  only when intentionally removing it.
- Apple Music's private signing key and Team/Key IDs stay in the server
  environment. The Admin panel provides the server setup check.

For migration, **Copy my previous API settings into this form** copies the
signed-in administrator's old per-user API values. They become shared only after
explicitly saving; other users' credentials are never promoted automatically.
Old per-user values remain saved but are no longer used for shared API requests.

Restart the server once after updating to create the configuration table and
enable the endpoints. No restart is required for later Admin changes. Other open
clients refresh configuration on focus, reconnection, or every 30 seconds while
visible. Offline clients use the last app-wide configuration cached on that
device. If configuration cannot load online, integration controls fail closed
with a visible error, while local audio remains usable.

## Deploying to fly.io

The repo includes a `Dockerfile` and `fly.toml` for the app `hockey-soundboard`.
Users and boards are stored in SQLite on a persistent volume mounted at `/data`,
so the app must run as a single machine (`--ha=false`).

### Test app

The separate [test app](https://hockey-soundboard-test.fly.dev/) uses
`fly.test.toml` and its own volume. Its home-screen icon and name say **TEST**.
Its database and shared songs are a point-in-time copy of production, not a
live sync. Copied sessions and registration codes were removed; music
integrations and email credentials are disabled initially. Existing copied
accounts can sign in. Changes made in the test app do not appear in production.
The test volume and machine can incur Fly.io charges.

To deploy the current working tree to the test app:

```powershell
fly deploy -c fly.test.toml --ha=false --remote-only
```

This command includes local uncommitted changes. Once tested, commit the
intended changes and push to `main` to deploy production through GitHub Actions;
that deploy does not copy test database or audio changes into production.
Refreshing the test data is a separate, destructive operation for test data and
requires care to avoid copying active sessions or integrations.

### Via GitHub Actions (no local flyctl needed)

`.github/workflows/fly-deploy.yml` deploys on every push to `main`. It creates
the `soundboard_data` volume if it is missing. Add these repository secrets in
GitHub (Settings → Secrets and variables → Actions):

- `FLY_API_TOKEN`: a deploy token from https://fly.io/apps/hockey-soundboard/tokens
- `SOUNDBOARD_ADMIN_PASSWORD` (optional): initial admin password

### Via flyctl

```powershell
fly auth login
fly secrets set SOUNDBOARD_ADMIN_PASSWORD="choose-a-strong-password" -a hockey-soundboard
fly deploy --ha=false
```

Create the volume before the first deploy:
`fly volumes create soundboard_data --size 1 -r lax -a hockey-soundboard`.
`SOUNDBOARD_ADMIN_PASSWORD` only sets the password when the `admin` user is
first created on a fresh database. Add `https://hockey-soundboard.fly.dev` to
any Spotify/Microsoft redirect URI allow-lists you use.

## Playlist conversion

Choose **Playlist Conversion** in the menu, paste a Spotify, YouTube, or public Apple Music playlist
URL, enter your preferred **CSV file name**, and select **Download CSV**.
The filename box starts blank; the `.csv` extension is added automatically if
omitted and is not duplicated if included. Both boxes clear after a successful
conversion starts the download; errors leave your entries intact.
The file contains Artist, Length (min:sec),
Song Name, and Song Link, with one row per accessible playlist entry. It does not
modify soundboard categories. Spotify uses the connection in Settings; YouTube
uses the shared server Data API key. Only enabled providers are offered.
Provider access restrictions still apply.
YouTube artist values are uploader/channel names, not verified performing artists.
Unavailable song lengths are left blank. Conversion reads all playlist pages
and reports API failures instead of exporting a silently incomplete response.

## Playlist Converter (Spotify to YouTube)

Choose **Playlist Converter** in the menu, paste a Spotify playlist link,
optionally name the new playlist and pick its privacy, then select
**Convert to YouTube**. After you sign in with Google, the app searches YouTube
for each song and adds the best match to a new playlist in your YouTube account.
Songs that can't be matched (or are skipped) are listed in a table with
Artist, Song, Length, and Reason, and can be downloaded as a CSV. Select
**Stop converting** to stop partway through; the remaining songs are listed as skipped.
The menu item only appears when both Spotify and YouTube are enabled.

One-time admin setup in Google Cloud Console:

1. Use (or create) a project and enable **YouTube Data API v3**.
2. Configure the **OAuth consent screen** (External). While it is in *Testing*,
   add every Google account that will convert playlists as a test user, or
   publish the app.
3. Create **Credentials → OAuth client ID → Web application** and add
   **Authorized JavaScript origins** for every address you use, for example
   `https://hockey-soundboard.fly.dev`, `http://127.0.0.1`, and `http://localhost`.
   No redirect URI or client secret is needed. Google does not accept LAN IP
   addresses such as `192.168.x.x`, so convert playlists from the fly.dev site
   or on the server computer itself.
4. Paste the client ID into **Admin panel → Music integrations → Google OAuth
   Client ID** and save.

The Google account needs a YouTube channel. YouTube's default quota is 10,000
units per day per project; each song uses about 150 units, so roughly 60 songs
can be converted per day. Songs not reached because the quota ran out are listed
as skipped. Matching is automatic, so check the new playlist for wrong matches.

## Apple Music imports (metadata and links only)

Apple Music public playlists can be imported from Music library, expanded from
spreadsheet Source links, or converted to CSV. Imported entries retain
lengths and individual song links through saving,
editing, copying, category export, and sharing. Cards open Apple Music externally;
category playback and autoplay skip these entries. Full soundboard playback and
private library playlists are not supported in this stage.

The server administrator needs Apple Developer Program membership and a MusicKit
private key. Install `requirements.txt`, then set these environment variables in
the server process and restart it:

- `SOUNDBOARD_APPLE_TEAM_ID`: Apple's 10-character Team ID.
- `SOUNDBOARD_APPLE_KEY_ID`: the MusicKit key's 10-character Key ID.
- `SOUNDBOARD_APPLE_PRIVATE_KEY_PATH`: an absolute path to the `.p8` private key,
  **outside the publicly served app folder**.

Never commit the key or place it in browser settings, app assets, or a deployment
archive. The authenticated `/api/apple-music/token` endpoint signs one-hour ES256
developer tokens; the private key stays on the server. Tokens are used transiently
by the browser, are not saved to account settings, and are not service-worker
cached. Admin's **Check server setup** verifies signing configuration; a real
playlist request verifies Apple's acceptance and playlist access.

Use a full `https://music.apple.com/{region}/playlist/.../pl...` link. The URL's
region controls catalog availability. All track pages are fetched before
import/export; non-song entries are skipped, missing durations are blank in CSV,
and any failed page aborts the operation. No Apple Music subscriber login is
required for public catalog metadata. See `how-to.html#apple-music` for setup.

In a song's settings, choose another category under **Copy to category**, then
select **Copy song**. This copies the saved source and timing without moving the
original; save pending edits first. The copy starts unplayed and can be edited
independently. Local audio copies share the stored audio file, which is retained
while another song still references it.

YouTube songs use a hidden embedded player. Playback depends on the video's
availability and embedding permissions; the app reports player errors and
autoplay blocks in its status bar. If autoplay is blocked, allow autoplay for
the site in your browser and retry, or use a local audio file. Unavailable or
embedding-restricted videos need a different video source or a local audio file.
The app accepts common audio formats such as
MP3, M4A/AAC, WAV, OGG/Opus, WebM, and FLAC; playback depends on browser support
for the file's codec. Use localhost or the hosted site rather than opening
the HTML file directly.

Spotify clips use the selected Start/Stop times rather than the full song length.
Playback timing follows the player's position and pauses while buffering.
The active song shows its current MM:SS position beside its source badge,
including the clip's start offset. The timestamp remains visible while paused.

**Stop** ends music, horn and score announcements, and cancels autoplay timers.
Resume cannot restart a stopped song; select a song or category to play again.
Stopping before 7 seconds leaves a song unplayed; at 7 seconds or more it is
marked played, except repeatable songs. Time spent paused does not count.
Greyed-out played songs cannot play again until reset, but their settings menu
and drag-and-drop remain available. Moving or editing them preserves played state.

The hamburger menu contains **Team Roster**, **Game Score Sheet**, **Game Rules**, and
**Settings**. Choose **Settings** to open a pop-out settings dialog. Close it with
**Close**, Escape, or a click outside the dialog.

## Game rules

**Game Rules** opens a source-linked quick reference for Sno-King (SKAHA) 12U C
recreational/MHL play. It covers game timing, MHL minor penalties, ice curfew,
and USA Hockey 12U contact, offside, icing, and neck-protection rules. Sources
were checked October 5, 2026; the summary is bundled with the app, not live-updated.
Select, tournament, and playoff rules may differ. Confirm event-specific rules
with the officials and team manager, and consult the linked official documents.

## Game score sheet

Open **Game Score Sheet** after **Team Roster** in the hamburger menu, or choose
**Scorekeeper** mode. The on-screen sheet shows game details, both 17-player
rosters, scoring, goaltender records, and penalties. Coaches, officials, and
team contacts are print-only sections in the exported PDF; any previously saved
values remain in the PDF. Entries are saved in browser storage and synced with
the signed-in soundboard account.

On a completely blank score sheet, **Load Home Roster** lets you select up to
17 attending players from Team Roster. Selected goalies (position G) are added
to the goalie rows; choose the starter if two are selected. A maximum of two
goalies with distinct jersey numbers is allowed. Loading is undoable, and is
blocked if the score sheet contains any entries.

The **Live Game Entry** panel shows the score and the same direct Home/Visitor
buttons as G/S mode. Goals update the scoring team's score and the opposing active
goalie's shots; **Home Save** and **Visitor Save** each update that team's
goalie's saves and shots. Empty-net goals do
not add a goalie shot. Choose the current period in the panel or the G/S
Scorekeeper card; it is saved with the game.

The game clock counts down from 15:00. Start, pause, or edit the clock in either
scorekeeper view. **Next Period** pauses it and keeps its current time;
**Period Preset** sets 15:00 for periods 1 and 2 or 12:00 for period 3.
Set overtime manually.

**Game History** lists the current game's quick-entry saves, goals, penalties,
and goalie swaps, with their game-clock time and actual recorded time. Edit a
play to correct its game time or details. Moving a goalie swap recalculates
tracked saves and shots, including shots from goals, for the appropriate goalie.
Plays at the same game time retain recorded order; use **Earlier** or **Later**
to change it. Existing and manually entered goalie totals remain as untracked
statistics and cannot be reassigned automatically. If a tracked scoring or
penalty row was edited directly on the sheet, restore its tracked values before
editing that play in history. Saved games can be resumed from the same history.

Use **Goalie Swap** in either view to choose the team and its active goalie.
It offers goalie numbers already in the goalie rows or in that team's sheet
roster with position G, and also accepts a new number. Each team has two goalie
slots; a third goalie cannot be added. If first-row statistics were recorded
before a goalie number was entered, they belong to the first goalie assigned.
For older sheets with two numbered goalies and no active selection, choose the
active goalie before recording a shot, save, or opposing goal. Conflicting
numbers or invalid counts must be corrected on the sheet first. Switching
goalies, the active period, and each goalie's statistics persist with the sheet
and saved-game history. Undo reverses the last quick entry or goalie swap.

On dual-screen devices, the
entry panel uses the left screen segment while the full sheet stays on the right.
The main board also includes a movable **Scorekeeper** category with the same
buttons. Goal and penalty buttons open a complete entry form before submitting.
Successful quick entries and Undo briefly show their effect on the category;
save errors are shown there too.
Use **Edit Sheet** for manual corrections and **Game History** to reopen a
previously completed sheet. **Save Game & Start New** archives up to 50 games.

Use **Download PDF** to save a completed, single-page Letter-size PDF, or download
the blank sheet as a template. PDF creation runs locally without uploading player
information or requiring an external library. The PDF is a high-resolution image
of the completed sheet, not an editable PDF form. Typed sign-offs are not digital
signatures. The sheet initially fits its own viewport; pinch or use its + and −
buttons to zoom, and scroll within it to pan. Fit is the maximum zoom out. The
sheet keeps its zoom when the available area changes; zoom out or reopen the
sheet to fit it again.
**Reset Score Sheet** asks for confirmation before clearing all entries and the
saved draft in this browser. Canceling leaves the sheet unchanged.

## Password recovery email

The app can send verification and password-reset links through Microsoft Graph or SMTP. Graph is the configured provider in `deploy-azure.ps1`.

### Microsoft Graph with a personal Outlook.com mailbox

This uses delegated `Mail.Send` permission and a one-time device-code sign-in. No Microsoft account password or client secret is stored by the app.

1. Register an application in Microsoft Entra ID with support for **Personal Microsoft accounts**.
2. Add the delegated Microsoft Graph permission `Mail.Send`. Enable public client flows for device-code authorization.
3. Configure these App Service application settings:
   - `SOUNDBOARD_EMAIL_PROVIDER=graph`
   - `SOUNDBOARD_GRAPH_CLIENT_ID=<application-client-id>`
   - `SOUNDBOARD_PUBLIC_URL=https://<app-name>.azurewebsites.net`
4. In the App Service SSH console, run `python server.py --authorize-email` and complete the sign-in at the verification URL using the Outlook.com mailbox that should send the email.

The MSAL token cache is written to `/home/data/graph-token-cache.json` on Azure App Service, which persists across app restarts and deployments. The cache is excluded from deployment archives and static file access. Keep access to the App Service restricted; rerun the authorization command if the user revokes consent or the refresh token expires.

The deployment script defaults to the Basic B1 App Service tier for reliable hosting; this is a recurring paid resource (roughly $13/month in West US 2, before other charges). To use the Free F1 tier instead, provide `-Sku F1`; F1 has strict usage limits and does not support Always On.

For local development, set `SOUNDBOARD_GRAPH_CLIENT_ID`, then run `python server.py --authorize-email` once before starting the server. The cache is written to `~/.hockey-soundboard/graph-token-cache.json`, outside the public app directory.

### SMTP alternative

Set `SOUNDBOARD_EMAIL_PROVIDER=smtp` and configure:

- `SOUNDBOARD_SMTP_HOST`: SMTP server hostname.
- `SOUNDBOARD_SMTP_FROM`: sender address accepted by the SMTP provider.
- `SOUNDBOARD_SMTP_PORT`: SMTP port (defaults to `587`).
- `SOUNDBOARD_SMTP_USER` and `SOUNDBOARD_SMTP_PASSWORD`: optional SMTP credentials.
- `SOUNDBOARD_SMTP_SSL`: set to `true` for implicit TLS (typically port `465`); otherwise the server negotiates STARTTLS.

For Azure App Service, set SMTP credentials under **Configuration > Application settings** or use Key Vault references. Do not put credentials in source control.

Verification and reset links are single-use and expire after 30 minutes. Reset requests return the same confirmation whether or not the email belongs to a verified account. Existing users can sign in, save a recovery email in Settings, and verify it there.
