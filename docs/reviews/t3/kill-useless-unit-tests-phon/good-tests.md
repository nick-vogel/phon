# Good tests

Each test here went red when something broke, in local agent sessions from 2026-12-02 to 2027-01-01. Small models read 480 failed test runs from 154 sessions, each with the steps around it, and said why it failed. So the labels are an estimate, and a test that is not listed is not a bad one: a cut-off output or a run outside those sessions does not show here.

- **mistake**: it caught a change that nobody meant to break anything.
- **bug**: it was red against a real bug or a missing behaviour before the fix, so it holds that fix.
- **break**: it went red when a review broke the product code on purpose.

One test caught real mistakes, three times locally and once in CI on 2027-01-01: `scripts/lib/repo-root.test.mjs`, "calls it before the first spawn, not after". The name match took the first 110 characters, so two tests with one beginning can share a label.

## `apps/app/test/app-icon.test.ts`

- keeps its source artwork in the repo, with no colour of its own (break)

## `apps/app/test/avatar-face.test.ts`

- grows with a larger circle so the Settings header does not hold tiny letters (break)

## `apps/app/test/channel-close.test.ts`

- treats close code 4403 as eviction whether or not the socket had opened (break)
- reconnects with the disconnected notice when an open socket drops or closes normally (break)
- reconnects with the not-connected notice when the socket never opened (break)

## `apps/app/test/channel-list.test.ts`

- shows an empty state and includes the New channel guidance only for members who can create channels (break)
- marks a team channel only when the member leads it (break)
- speaks unread state even with zero mentions (break)
- includes mention count (singular/plural), alerts off, lead state, and preview in accessibility label (break)
- shows only its name, even when the summary carries the member fields (break)

## `apps/app/test/channel-messages.test.ts`

- offers a moderator Report, Remove and Pin on someone else's message (break)
- offers a moderator Unpin in place of Pin on a pinned message (break)
- offers a moderator Delete and Pin on their own message (break)
- shows no marks on a plain message (break)
- shows Pinned on a pinned message (break)
- shows Mentions you on a message that mentions the reader (break)
- lists Mentions you first, then Pinned, Urgent, Team announcement and Deleted (break)
- shows none on a message an admin sees marked as deleted (break, bug)
- starts a new group six minutes later, each with its name, avatar and time (break)
- ends a group and starts a new one when another author writes inside the window (break)
- starts a new group on a new local day, even three minutes later (break)
- shows a former member on the left as Former member, with a name, avatar and time (break)
- asks for a reactor the loaded list does not name, once (break, bug)
- keeps the live copy of a message whose updated frame beat the history (break)
- shows a message both live and in the history once, oldest first (break)
- replaces the copy an earlier read brought in with the later read's copy (break)
- takes off screen a message an earlier read brought in that the later read no longer has (break)
- reads the history again when asked after the read failed, and again after that one fails (break)
- keeps reading while reads fail, waiting longer after each failure in a row (break)

## `apps/app/test/channel-preview.test.ts`

- reads the member's own message as You, whatever it holds (break, bug)
- never ends a cut line in half an emoji (bug)

## `apps/app/test/channel-socket-events.test.ts`

- leaves the app as it is when an open socket drops with any reason (break)
- puts the app in the update-required state when the server refuses the upgrade with 426 (break)
- is closed as a drop within 35 seconds of the last thing heard, and only once (break, bug)
- is pinged until it closes or the app closes it (break, bug)
- stays open while pings are answered, or while frames arrive (break, bug)
- is not pinged or given up before its server greets it (break, bug)
- is asked again, not given up, when the phone slept through the wait (break, bug)
- is closed by the regular ping when that one gives up first, and only once (bug)
- says a drop came during the check, whichever ping gave up, and not when the platform closed it (bug)
- is asked again after a sleep, and an answer from before it does not count: the return, the answer, the timer (bug)
- stays open after a sleep when the second ping is answered too: the return, the answer, the timer (bug)
- is asked again after a sleep, and an answer from before it does not count: the timer, the return, the answer (bug)
- stays open after a sleep when the second ping is answered too: the timer, the return, the answer (bug)

## `apps/app/test/composer-area.test.ts`

- shows an oversight reason and offers no compose controls when reading by oversight (break)
- shows a read-only reason distinct from oversight and offers no compose controls when the member cannot post (break)

## `apps/app/test/image-part.test.ts`

- labels JPEG bytes as image/jpeg when the file keeps a .gif or .webp name (break)

## `apps/app/test/native-intent.test.ts`

- sends a cold start on the sign-in return link or email sign-in link to the sign-in screen (break)
- crashes the app on the crash drill link only in a build with the drill on (break)

## `apps/app/test/pending-sends.test.ts`

- settles the send with its client ID (break)
- with no client ID settles no send, even one with the same text (break)

## `apps/app/test/photo-queue.test.ts`

- holds the other photos until the list reports the rows around that message (bug)
- goes on from the newest when no rows are reported, and still follows a later report (bug)
- drops the wait when the screen leaves, and a late one starts nothing (bug)
- waits anew for the rows around a second message, and drops the wait for the first (bug)
- drops the wait when that message is removed (bug)
- gives that photo no second turn at the front after it fails (bug)
- gives no turn at the front to a photo that was downloading when the notification came (bug)

## `apps/app/test/reaction-pills.test.ts`

- marks the pill the member's own reaction is in, and only that one (break)
- names each pill for a screen reader by its emoji, its count, and whether the member is in it (break)
- lists only the member before the people list loads, calling nobody a former member (break)

## `apps/app/test/release-config.test.ts`

- points the preview and production builds at the production Worker (break)
- turns the crash drill on in the Simulator build of the preview only (break)
- names no crash reporting server in the Sentry config plugin (break)

## `apps/app/test/router/auth-routing.test.tsx`

- the app icon's number goes when the member signs out (bug)
- the app icon's number goes when the server ended the session, as when an admin signs the member out everywhere (bug)
- the app icon's number stays gone when a channel list asked for before the sign-out answers after it (break, bug)
- the app icon's number never holds up a sign-out, whatever the phone answers (break, bug)

## `apps/app/test/router/bubble-gestures.test.tsx`

- double tap and long press a long press on a text bubble opens the reaction bar and the message menu (break)
- double tap and long press a double tap on a text bubble opens the reaction bar (break)
- double tap and long press a single tap on a photo opens the photo viewer once the double-tap window has passed (break)
- double tap and long press a double tap on a photo opens the reaction bar, and not the photo viewer (break)
- double tap and long press a double tap on a photo whose second tap lifts after the window opens the reaction bar, and not the photo viewer (break)
- double tap and long press a double tap on a photo that the bubble reports before the photo opens the reaction bar once, and not the photo viewer (break)
- double tap and long press a double tap on a photo that the photo reports before the bubble opens the reaction bar once (break)
- double tap and long press a tap on a photo and then a long press opens the reaction bar, and not the photo viewer (break)
- double tap and long press a tap whose lift the iPhone held back for the double-tap window opens the photo viewer at once (break, bug)
- double tap and long press a slow tap on a photo opens the photo viewer on an iPhone, and one held as long as a long press does not (break, bug)
- double tap and long press a tap on a photo and then a scroll that starts on the bubble does not open the photo viewer, and the next tap does (break, bug)
- double tap and long press a tap whose lift the iPhone held back until a scroll began does not open the photo viewer, and the next tap does (break, bug)
- double tap and long press a single tap on a link opens it once the double-tap window has passed (break)
- double tap under oversight under oversight a double tap on a text bubble opens no reaction bar (break)
- double tap under oversight under oversight a tap on a photo opens the viewer at once, and a second opens no reaction bar (break)
- screen-reader React action a message offers a screen reader a React action, which opens the reaction bar (break)
- screen-reader React action the React action opens the reaction bar once the message has been measured (break)
- screen-reader React action under oversight no message offers a screen reader a React action (break)
- reaction pill registry each of a message's pills registers its emoji with the bubble's pill registry (break)
- reaction pill registry with the reaction bar open, the bubble's pill registry still holds the pills in the list (break)

## `apps/app/test/router/channel-composer.test.tsx`

- the trending GIFs show before the member types, a page at a time, and again once the field is cleared (break)
- the trending GIFs never replace the results of a search when they come late (break, bug)
- the trending GIFs are left out, with no error, on a server that does not know them, and a search still works (break)
- the trending GIFs that answer turned-off close the GIF keyboard and remove its control (break)
- the trending GIFs on the fake clock are asked for once and without a wait each time the sheet opens (break, bug)
- the trending GIFs on the fake clock wait 300 ms once the field is cleared, as a search does after typing (break, bug)
- the @mention list a full name typed by hand can be picked, and the message mentions that person (break, bug)
- the @mention list stays closed over the text after a picked name that starts another name (break, bug)
- a message not sent yet is still there after a look at Alerts, and its send carries the mention and both choices, then clears them (bug)
- a message not sent yet stays in its own channel when a link opens another one over it (bug)

## `apps/app/test/router/channel-notices.test.tsx`

- the notices handed to the screen reader a drop's notice is handed over once, through retries and typing, and again on the next drop (break, bug)
- the notices handed to the screen reader a notice that comes under one already showing is handed over alone (break, bug)
- the notices handed to the screen reader the reason a message was not sent is handed over when it takes the place of the drop (break, bug)

## `apps/app/test/router/crash-reporting.test.tsx`

- crash reporting starts crash reporting only in a build that carries a DSN (break)
- crash reporting a report from a build with a DSN names no one: not the person, their device, or anyone whose ID a path holds (break)
- crash reporting a report from a build with a DSN carries nothing a person wrote or searched for (break)

## `apps/app/test/router/native-image-clients.test.tsx`

- native image client app-version header and 426 handling an image download carries the app version, and its 426 shows the app must be updated (break)
- native image client app-version header and 426 handling a photo upload carries the app version, and its 426 shows the app must be updated (break)

## `apps/app/test/router/own-photo.test.tsx`

- the file of a posted image is not downloaded for the next person when the upload fails after the session ended (bug)
- the file of a posted image is downloaded for the next person, not copied from the last one's upload (bug)
- the file of a posted image is downloaded for the next person at once, while the last one's upload still runs (bug)
- the file of a posted image is still its own when the same session is saved again before the answer (bug)

## `apps/app/test/router/slow-network.test.tsx`

- phon#214: the list asked for while the notice is checked shows nothing until the notice is settled, is used once, and the next focus asks again (bug)
- phon#214: the list asked for while the notice is checked is dropped at a sign-out, and a sign-in asks for no list before its notice (bug)
- phon#118: the Reports screen shows a report made while another screen was on top, once it is back in view (break, bug)
- phon#118: the Reports screen shows a report made while the app was away, and asks once (break, bug)
- phon#118: the Reports screen takes a new read on the way back when one was still waiting as the app left, and drops the old answer (break, bug)
- phon#118: the Reports screen keeps its list through a failed read on the way back, and still says when a pull failed (break, bug)
- phon#118: the Reports screen hands the screen reader a close that failed each time, and none of its other footers (bug)
- phon#118: the Reports screen takes the reports off the screen of a person who may no longer read them (break, bug)
- phon#160: sign out reaches the signed-out screen within the limit when the server never answers (break)
- phon#160: sign out shows that it is running from the confirm on, takes no second tap, and ends when the server answers (break)
- phon#160: sign out starts once when two alerts are both confirmed (break)
- phon#160: sign out still shows as running, and takes no tap, on Settings opened again meanwhile (break)
- phon#160: sign out asks the server and ends within the limit when the phone's push token never comes (break)
- phon#160: sign out signs out when the phone's push token cannot be read (break)
- phon#160: sign out stops showing as running once a newer session takes the place of the one signing out (break)
- phon#160: sign out leaves a sign-in made while it waited, and that session can sign out (break, bug)
- phon#160: a read of the member that never answers serves the list and Settings with one request, fails within the limit, and the next read asks again (break)
- phon#160: a read of the member that never answers changes nothing when its answer comes after a newer one (break)
- phon#160: a read of the member whose answer comes in pieces is not cut off while pieces still arrive, however long the whole answer takes (bug)
- phon#160: a read of the member whose answer comes in pieces fails ten seconds after its last piece, lets the answer go, and the next read asks again (bug)

## `apps/app/test/router/tapped-push.test.tsx`

- phon#214: a launch by a tap for a channel the person was taken out of shows the list the tap was answered with when the one from the launch is on screen (bug)
- phon#214: a launch by a tap for a channel the person was taken out of shows the list the tap was answered with when the one from the launch is still on its way (bug)
- phon#214: a launch by a tap for a channel the person was taken out of asks for the list again when it opens for the first time after the tap (bug)

## `apps/app/test/settings-sections.test.ts`

- wires the member rows to their screens, Appearance to its control, and Sign out to its action (break)
- gates each Admin route strictly on its own permission (break)

## `apps/app/test/shared-transforms.test.ts`

- shares with the scratch trees of a checkout, whose app is not beside its packages (bug)
- leaves the path of a folder whose name only starts like the checkout as it is (break)
- shares with the options the Expo preset has, whose own preset is an installed package (bug)
- neither reads nor fills the store in a coverage run (bug)
- writes each time to a name of its own, and leaves none behind (bug)
- compiles without a store it may not read (bug)
- writes no entry whose list of compiler files it could not write (bug)
- fails under `verify` when the store holds other code than Babel makes now (bug)
- compares under `verify` as soon as Jest asks for a key, and compiles once for both (bug)
- drops the store of a toolchain that nothing used for a month, and keeps a recent one (bug)

## `apps/app/test/store.test.ts`

- has the new value by the time a listener hears of it (break)
- tells an unsubscribed listener nothing, and still tells the others (break)
- tells its listeners of every set, one that keeps the same value included (break)

## `apps/app/test/theme.test.ts`

- derives primarySoft from the church accent rather than a fixed neutral tint (break)
- parses stored appearance choices and defaults unknown values to system (break)
- round-trips every appearance choice through its segment index and maps out-of-range indices to system (break)
- maps each appearance choice to its native colour scheme override (break)
- scales icon sizes with fontScale to whole points while keeping headerIconSize, type and spacing unchanged (break)
- passes AA contrast for core theme and chat surfaces in both modes (break)
- passes AA contrast for one-time and overlay screens in both modes (break)
- passes AA contrast for notice banners in both modes (break)
- passes AA text and 3:1 non-text contrast for buttons and fields in both modes (break)
- passes AA text and 3:1 non-text contrast for list rows, badges, and sections in both modes (break)
- passes AA text and 3:1 outline contrast for reaction pills in both modes (break)
- wires native stack header style and stack background to each resolved mode (break)
- wires chat bubble, day separator, and composer colours to each mode tokens (break)
- caps the composer at six lines at default scale and shrinks to fewer whole lines as text grows in both modes (break)

## `apps/app/test/unsent-reactions.test.ts`

- shows no pill for one on a message marked as deleted (break)

## `apps/app/test/update-required.test.ts`

- fails with the request's own error, and leaves the app as it is, on any other failure (break)
- fails with the request's own error, and requires an update, on a 426 (break)

## `apps/server/test/age-rules.test.ts`

- a person under 13 in Planning Center loses every channel, live socket included, once Planning Center corrects their birthdate to under 13 (break)
- a person under 13 in Planning Center has no birthdate kept in Phon once a sync takes them out (bug)
- a person under 13 in Planning Center has a birthdate kept from an earlier removal deleted by the next sync, on a team or on none, when it reads the church (break, bug)
- a person under 13 in Planning Center has a birthdate kept from an earlier removal deleted by the next sync, on a team or on none, when it is refused by Planning Center (break, bug)
- a Planning Center birthdate before 1900 counts as none on file, which the person can then enter, while 1900-01-01 and a future date count as before (break, bug)
- a Planning Center birthdate before 1900 is cleared from file by the next sync, for an admin on no team and in no Group too (bug)

## `apps/server/test/alert-levels.test.ts`

- the default alert level of each channel kind pushes a plain message in each channel kind to everyone else's device as its default says (break)
- the default alert level of each channel kind answers each channel kind with its default level and its choices (break)
- a member changing a channel alert level turns every message on for an open channel, and the next message pushes to them (break)
- a member changing a channel alert level sets a private channel to @mentions only, and gets only the @mentions (break)
- a member changing a channel alert level answers 405 for unsupported methods on channel alerts (break)
- announcements cannot be turned off or down by any role (break)

## `apps/server/test/announcements.test.ts`

- posting in announcements refuses a member's message with an error frame, and stores nothing (break)
- posting in announcements refuses a chat admin made a member while their socket is open, on their next send (break)
- posting in an open channel keeps the order of messages sent in quick succession, even when the directory answers the first one last (break)

## `apps/server/test/app-version.test.ts`

- minimum app version enforcement in the Worker answers 426 update-required to an outdated app on authenticated, anonymous, and socket routes (break)
- minimum app version enforcement in the Worker passes versions at or above minimum and missing or unparseable headers on HTTP and sockets (break)
- the committed minimum app version is unset or a semver version (break)

## `apps/server/test/avatars.test.ts`

- an adult's Planning Center photo comes with their live message, to the people who read the channel, and not for a minor (break, bug)
- an adult's Planning Center photo comes from their People profile when they are only in a synced Group (break)
- an avatar after the next roster sync is cleared with a birthdate before 1900 a sync clears for an admin on no team, and stays for one with a later date (break, bug)

## `apps/server/test/badge.test.ts`

- a channel list load leaves the total as it was when one channel cannot give its summary (break, bug)
- a channel list load asks for the authors' names while the total is being stored, and answers once it is (break, bug)
- a channel list load beside the eviction from a channel the person lost takes nothing twice when the load comes before an eviction that failed and is tried again (break, bug)
- a channel list load beside the eviction from a channel the person lost takes nothing twice when the load comes while the eviction runs (break, bug)
- a channel list load beside the eviction from a channel the person lost leaves the lost channel out when the eviction ends before a load that still counted it (break, bug)
- a channel list load beside the eviction from a channel the person lost keeps every pending eviction, the loader's and anyone else's, and a retry still closes the socket (bug)
- every push carries its recipient's total: a message, a team announcement, an urgent message, a birthdate request and a report (break)

## `apps/server/test/birthdate-entry.test.ts`

- a birthdate a person enters that makes them 13 to 17 applies at once and is written to their Planning Center profile with the sync account's token (break)
- a birthdate a person enters that makes them 13 to 17 refreshes the sync account's token first when it is about to expire, and writes with the new one (break, bug)
- a birthdate a person enters that makes them 13 to 17 answers 502 and stores nothing when Planning Center refuses the write (break)
- a birthdate a person enters that makes them 13 to 17 answers 409 to a person who already has a birthdate on file, and writes nothing (break)
- a birthdate a person enters that makes them 13 to 17 answers 400 to every invalid birthdate value and writes nothing (break)
- a birthdate a person enters that makes them 13 to 17 answers 400 to a body that is not a JSON object, 404 to a person Phon does not know, 405 to a POST and 401 to no one (break)
- a birthdate a person enters that makes them 13 to 17 while they hold a role makes them a member at once, live socket included (break, bug)
- a birthdate a person enters that makes them 13 to 17 while they hold a role closes every channel it takes away, when an 18 or older one was stored while it was checked (break, bug)
- a birthdate a person enters that makes them under 13 is written to Planning Center and takes the person out of Phon, live socket included (break)
- a birthdate a person enters that makes them under 13 is not kept in Phon, before the next sync or after it (break, bug)
- a birthdate a person enters that makes them under 13 takes away a chat admin role with the person, so a corrected adult birthdate brings them back as a member (break, bug)
- a birthdate a person enters that makes them under 13 leaves each small group as it was for its adults: a minor never counted toward its three (break)
- a birthdate a person enters that makes them 18 or older stays pending, alerts the admins and the person's team leaders, and is written only after an admin approves it (break)
- a birthdate a person enters that makes them 18 or older alerts no admin or team leader inside their quiet hours, and the admin finds the request once they end (break, bug)
- a birthdate a person enters that makes them 18 or older is cleared by a 13 to 17 birthdate Planning Center refuses, since the person has said it is wrong (break)
- a birthdate a person enters that makes them 18 or older is approved only as the date the admin saw, and an approval of an earlier one changes nothing (break, bug)
- a birthdate a person enters that makes them 18 or older is declined only as the date the admin saw, and a decline of an earlier one keeps it waiting (bug)
- a birthdate entered while an approval waits on Planning Center refuses the approval of the earlier adult date and keeps the new one waiting (break, bug)
- a birthdate entered while an approval waits on Planning Center never writes the adult date over an under-18 one the person has entered since (break, bug)
- a birthdate entered while an approval waits on Planning Center never writes the adult date over an under-18 one that Planning Center is still being sent (break, bug)
- a birthdate entered while an approval waits on Planning Center is not saved while the approval is being written, so a person told it is saved keeps it (break, bug)
- a birthdate entered while an approval waits on Planning Center is not saved while the approval is being written, though the directory could have left memory (break, bug)
- a birthdate entered while an approval waits on Planning Center is taken again once the approval has failed, unless another one is still being written (break, bug)
- a birthdate entered while an approval waits on Planning Center is taken a minute later when the approval could not say its write was over (break)
- when Planning Center already holds a birthdate before a write refuses a self-entered under-18 birthdate with 409, writes nothing, stores the Planning Center date and unlocks adult channels (break)
- when Planning Center already holds a birthdate before a write refuses a team volunteer entry when staff added a birthdate since the last sync, and drops any pending request (break)
- when Planning Center already holds a birthdate before a write takes the person out and closes live sockets when a self-entry discovers an under-13 birthdate in Planning Center (break)
- when Planning Center already holds a birthdate before a write refuses an 18+ self-entry with 409 when Planning Center already holds a birthdate, sends no push, drops the request and applies the age rule (break)
- when Planning Center already holds a birthdate before a write keeps an 18+ self-entry pending and still alerts admins when reading Planning Center fails (break)
- when Planning Center already holds a birthdate before a write refuses an approval with 409 when Planning Center holds a minor birthdate, writes nothing, drops the request and keeps the youth rule (break)
- when Planning Center already holds a birthdate before a write refuses an approval with 409 when Planning Center holds a different adult birthdate, writes nothing, stores that date and unlocks adult channels (break)
- when Planning Center already holds a birthdate before a write takes the person out and closes live sockets when an approval discovers an under-13 or future birthdate in Planning Center (break)
- when Planning Center already holds a birthdate before a write treats a Planning Center birthdate before 1900 as none on file, so both an entry and an approval write as today (break)
- when Planning Center already holds a birthdate before a write answers 502 and changes nothing when reading Planning Center fails on entry or on approval (break)
- a birthdate stored while a roster sync is between its read and its apply keeps a person it makes under 13 out, until a later sync reads a corrected one (break, bug)
- a birthdate stored while a roster sync is between its read and its apply stays on file when it makes them 13 to 17, in a directory from before stored birthdates were counted too (break, bug)
- a birthdate stored while a roster sync is between its read and its apply stays on file when it is the one Planning Center holds, without the photo the sync read for an adult (break, bug)
- a birthdate stored while a roster sync is between its read and its apply stays on file when an admin approves it (break, bug)
- a birthdate stored while a roster sync is between its read and its apply keeps the record that a person left under 13 when the sync had read an older profile that says otherwise (bug)

## `apps/server/test/broken-escape.test.ts`

- a path with a broken percent escape answers 404 on every route that decodes a part of its path, and 401 first to no session (break, bug)

## `apps/server/test/caller-limits.test.ts`

- the limit on requests before sign-in enforces the local RateLimit binding at 100 requests per minute, and leaves authenticated routes outside it (break)
- the limit on requests before sign-in counts every route answered before sign-in in one limit for the caller (break)
- the limit on requests before sign-in counts an IPv6 caller by its /64 (break)
- the limit on requests before sign-in shares one limit key for requests with no caller address (break)

## `apps/server/test/channel-creation.test.ts`

- no direct message, from any role refuses every direct-message and under-three-member attempt from every role without changing channels (break)
- a chat admin creating a channel cannot create a private channel, and nothing is created (break)
- a chat admin creating a channel answers 409 for the same name in another case beyond A to Z, or in another Unicode form (break, bug)
- an admin creating a private channel creates it for exactly the people it names, and answers its members (break)
- an admin creating a private channel sets its members again, and a person taken out can no longer open it (break)
- an admin creating a private channel refuses to set its members to two people, and keeps them (break)
- a chat admin and a private channel cannot add themselves to one they are not in, and still cannot list or open it (break)
- a chat admin and a private channel cannot read its members when not in it (break)

## `apps/server/test/channel-list.test.ts`

- the channels a member may open lists every open channel of their church, sorted by name (break)
- the channels a member may open never lists another church's channel, nor its name for a channel of the same ID (break)

## `apps/server/test/channel-preview.test.ts`

- a channel that cannot give its summary still shows in the list, with no preview, beside the others, and the failure is logged without what anyone wrote (break, bug)
- the last message in the channel list is marked as the reader's own for its author, and for no one else (break)
- the last message in the channel list is null once every message in the channel is deleted (break)
- the alert level in the channel list is each channel kind's default before the member picks one (break)
- an oversight channel in the channel list carries neither the last message nor the alert level, though it has messages (break)

## `apps/server/test/config/previews.test.ts`

- declares every binding production declares, under the same name (break)
- binds a test bucket, never one of production (break)
- holds each rate limit to production's limit (break)
- counts each rate limit in a namespace no other limit uses (break)
- sends email only to the one test inbox on phon.chat (break)
- keeps GIF search off, so a Preview never spends the KLIPY quota (break)
- creates a new Preview from wrangler.jsonc alone, never from the dashboard base config (break)

## `apps/server/test/connect.test.ts`

- starting to connect the sync account sends the browser to Planning Center's authorize page for the sync account's scopes (break)
- starting to connect the sync account refuses a start with no PKCE challenge (break)
- connecting the sync account stores the connection for an organization administrator, and the next sync reads with it (break)
- connecting the sync account never shows the app a Planning Center token (break)
- connecting the sync account keeps the earlier connection when someone who is not an administrator tries to replace it (break)
- connecting the sync account replaces the connection when another administrator connects (break)
- an administrator check with no clear yes connects no one, and says it failed unless Planning Center said no (break, bug)
- connecting the sync account, and the church's name stores the church's Planning Center name, read with the sync account's token and the User-Agent (break)
- connecting the sync account, and the church's name still connects when the name read fails, and leaves the church out of the list (break)
- connecting the sync account, and the church's name lists the church in the registry before it reads the name, so a connect dropped during the read leaves it listed (break)
- connecting the sync account, and the church's name answers at once when the name read is rate limited, with the church listed and its name left to the next tick (break)
- connecting the sync account, and the church's name answers at once when the name read reports the rate limit reached, rather than waiting out the period (break)
- starting to connect a church sends the browser to Planning Center's authorize page for the person's own account and People (break)
- connecting a church, which names its first admin makes a Planning Center administrator the first admin of a church Phon has never seen, and an adult once the church has synced (break, bug)
- connecting a church, which names its first admin makes a person the sync already knows the first admin, keeping their name (break)
- connecting a church, which names its first admin lets the first admin make another person a chat admin and then an admin (break)
- connecting a church, which names its first admin never shows the app a Planning Center token, and sends the User-Agent on every call (break)
- connecting a church, which names its first admin refuses a nonce that does not match the ID token with sign-in-failed, and grants nothing (break)
- connecting a church that already has an admin adds a Planning Center administrator as another admin, keeps the admin there, and alerts her by name (break, bug)
- connecting a church that already has an admin alerts every admin from before the connect, and no one else, when there are several (break, bug)
- connecting a church that already has an admin refuses a person who is not a Planning Center administrator: no role, no session, no alert (break)
- connecting a church that already has an admin signs a current admin who connects again in, and changes and alerts nothing (break, bug)
- connecting a church that already has an admin keeps the new admin when the alert fails, and logs no name or person ID (break, bug)
- connecting a church and the age rule refuses a person Planning Center People marks as a child or holds a birthdate under 13 for, and changes nothing (break, bug)
- connecting a church and the age rule refuses a person the age rule took out of Phon, even once Planning Center says otherwise (break, bug)
- connecting a church and the age rule refuses a person the age rule took out while a sync was running, which had read them before (break)
- connecting a church and the age rule takes back a person the age rule took out once a sync finds them on the roster with a corrected birthdate (break)
- connecting a church and the age rule answers an administrator on no team whom the age rule took out, an adult by the People profile a sync reads (break, bug)
- connecting a church and the age rule answers an administrator on no team whom the age rule took out, still under 13 by the People profile a sync reads (break)
- connecting a church and the age rule answers an administrator on no team whom the age rule took out, marked a child by the People profile a sync reads (break)
- connecting a church and the age rule answers an administrator on no team whom the age rule took out, of no birthdate in the People profile a sync reads (break)
- connecting a church and the age rule answers an administrator on no team whom the age rule took out, no longer active in the People profile a sync reads (break)
- connecting a church and the age rule makes a person of no birthdate the first admin of a church, and refuses one of 17 (bug)
- connecting a church and the age rule refuses an administrator who comes back with no birthdate beside an admin, whatever was on file before they left (break, bug)
- connecting a church and the age rule answers 200 to an administrator who left with a birthdate of 15 on file, once Planning Center holds an adult birthdate (beside an admin: false) (break)
- connecting a church and the age rule answers 200 to an administrator who left with a birthdate of 15 on file, once Planning Center holds an adult birthdate (beside an admin: true) (break)
- connecting a church and the age rule answers 403 to an administrator who left with a birthdate of 15 on file, once Planning Center holds one under 18 (beside an admin: false) (break)
- connecting a church and the age rule answers 403 to an administrator who left with a birthdate of 15 on file, once Planning Center holds none (beside an admin: false) (break)
- connecting a church and the age rule gives an admin who comes back with no birthdate, once People no longe… neither the birthdate nor the photo from before they left (break)
- connecting a church and the age rule gives an admin who comes back with no birthdate, once their People pr… neither the birthdate nor the photo from before they left (break)

## `apps/server/test/deleted-messages.test.ts`

- a message deleted while the channel is about to send it does not come back when it was being pinned (break)
- a message deleted while the channel is about to send it does not come back when it was being unpinned (break)
- a message deleted while the channel is about to send it does not come back when its author was sending it again, who is told it is gone (break, bug)
- a message deleted while the channel is about to send it has no reaction sent for it after it is gone (break, bug)

## `apps/server/test/device-ownership.test.ts`

- a move that does not finish leaves the phone with church A when church B's claim fails before it lands, until B registers again (break)
- a move that does not finish moves the phone to church B when B's claim fails after it lands (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C register, B fail-before at its call 1: B knows, C knows, C register, C claim (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C register, B fail-before at its call 2: B knows, B register, C knows, C register, C claim (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C register, B fail-before at its call 3: B knows, B register, B claim, C knows, C register, C claim (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C register, B fail-before at its call 3: B knows, B register, C knows, C register, C claim, B claim (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C register, B fail-after at its call 1: B knows, C knows, C register, C claim (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C register, B fail-after at its call 2: B knows, B register, C knows, C register, C claim (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C register, B fail-after at its call 3: B knows, B register, B claim, C knows, C register, C claim (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C register, B fail-after at its call 3: B knows, B register, C knows, C register, C claim, B claim (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C register, B cancel-after at its call 1: B knows, C knows, C register, C claim (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C register, B cancel-after at its call 2: B knows, B register, C knows, C register, C claim (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C register, B cancel-after at its call 3: B knows, B register, B claim, C knows, C register, C claim (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C register, B cancel-after at its call 3: B knows, B register, C knows, C register, C claim, B claim (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C refused, no fault: B knows, B register, C knows, C register (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C refused, B fail-before at its call 1: B knows, C knows, C register (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C refused, B fail-before at its call 2: B knows, B register, C knows, C register (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C refused, B fail-after at its call 1: B knows, C knows, C register (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C refused, B fail-after at its call 2: B knows, B register, C knows, C register (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C refused, B cancel-after at its call 1: B knows, C knows, C register (break)
- a device registered by two churches at once, with a failure or cancellation at any call B and C refused, B cancel-after at its call 2: B knows, B register, C knows, C register (break)

## `apps/server/test/email-sign-in.test.ts`

- an address the church does not know answers any number of requests at a church that is not connected the way it answers a known address, with no Planning Center call, and writes nothing in its directory, even after a roster sync tick (break)
- the directory call that issues a code is made after the answer, whether or not the address is known: ada@example.org (bug)
- the directory call that issues a code is made after the answer, whether or not the address is known: nobody@example.org (bug)
- the directory call that issues a code is only logged when it fails, so a failure never tells that the address is known (bug)
- checking an email sign-in code refuses the right code once the person has left since it was sent (bug)
- the church-wide limit on wrong codes answers try again identically for live, wrong, and unknown checks once 100 wrong codes arrive, keeps other churches unaffected, and recovers after an hour (break)
- the church-wide limit on wrong codes counts only a wrong code for a live one, not a check for no code, an expired code or a malformed body (break)

## `apps/server/test/failed-eviction.test.ts`

- a person whose eviction failed gets no new message on their open socket, which closes (bug)
- a person whose eviction failed gets no pinned message on their open socket, which closes (bug)
- a person whose eviction failed gets no removed message on their open socket, which closes (break, bug)
- a person whose eviction failed gets no reaction on their open socket, which closes (bug)
- a channel that cannot ask who may still open it keeps a pin, logs the failure, and sends the pin to no one (break)
- a channel that cannot ask who may still open it keeps a reaction, logs the failure, and sends the reaction to no one (break)
- an admin taken out of a private channel while their eviction failed has their member socket closed to open again, so their next look is recorded (break, bug)
- a person whose eviction failed, sending a message again by its client ID gets nothing back, and their socket closes (bug)
- a church with no eviction pending reads as few rows to answer so with many people and channels as with few (bug)

## `apps/server/test/flags.test.ts`

- sending flags to the app on GET /me sends each flag from its wrangler boolean var (break)
- sending flags to the app on GET /me sends the registry default when the var is missing or not a JSON boolean (break)

## `apps/server/test/gifs.test.ts`

- searching GIFs gives KLIPY an ID for the person that takes the key to make (break, bug)
- searching GIFs answers 502 and asks KLIPY nothing when the key is empty, and logs its name (break)
- searching GIFs answers 502 and asks KLIPY nothing when the key is unset, and logs its name (break)
- searching GIFs answers 502 when KLIPY returns a malformed payload, error status, or network error (break)

## `apps/server/test/health.test.ts`

- GET /health refuses any other method (bug)

## `apps/server/test/images.test.ts`

- posting an image refuses a caption past the message limit before the image is kept, and takes one exactly at it (break, bug)
- the file of an image the channel does not post is deleted when the channel refuses the post (break, bug)
- the file of an image the channel does not post stays when its delete fails, which is logged without the caption or the person, and the refusal is the same (break, bug)
- the file of an image the channel does not post is deleted when the call fails and no message was stored, and the failure is the same (break, bug)
- the file of an image the channel does not post stays when the call fails after the message was stored (break, bug)
- the file of an image the channel does not post stays when the call fails after the message was stored, though it has been deleted since (break, bug)
- the file of an image the channel does not post is never deleted from under a message the channel stores after the call failed (break, bug)
- the file of an image the channel does not post stays when the channel cannot say whether a message has it, and the failure is the first one (break, bug)
- the metadata of a posted image is taken out before the image is stored (bug)
- the metadata of a posted image is taken out of an image stored before that, as it is served (bug)

## `apps/server/test/live-messages.test.ts`

- a channel connection's ping greets the socket with a pong, so the app knows this server answers a ping (break, bug)
- a channel connection's ping has the runtime answer a ping to a sleeping channel, without waking it (break)
- channel history returns the messages in send order, including one sent before the member connected (break)
- channel history returns the same message the live frame carried (break)

## `apps/server/test/moderation.test.ts`

- a removed message stays in admins' history, marked as removed by the chat admin who removed it (break)
- a removed message leaves members and chat admins live, and reaches admins marked (break)
- a removal the server refuses records an admin who removes in a private channel they read by oversight (break)
- a removal the server refuses records an admin who pins in a private channel they read by oversight (break)
- a removal the server refuses records an admin who unpins in a private channel they read by oversight (break)
- a removal the server refuses records an admin who removes in a private channel they are one of the last two members of (break)
- a removal the server refuses answers 404 to a chat admin outside a private channel, and keeps the message (break)
- a removal the server refuses answers 404 for an unknown message, and for one already removed (break)
- pinning a message clears the pin of a message that is removed (break)
- pinning a message answers 404 for an unknown or removed message, and outside a private channel (break)

## `apps/server/test/name-order.test.ts`

- lists channels in alphabetical order, whatever the case or accent of the first letter (break, bug)
- lists people in alphabetical order, whatever the case or accent of the first letter (break, bug)
- lists the people without a birthdate in the same alphabetical order (break, bug)
- lists group types in alphabetical order, whatever the case or accent of the first letter (break, bug)

## `apps/server/test/oversight.test.ts`

- an admin reading a private channel they are not in lists it as oversight that they may not post in, and reads its history (break)
- the oversight record records an admin's history read with the admin, the channel and the time (break)
- the oversight record records a history read and a socket open by an admin who is one of its last two members (break)
- an admin added to a private channel is recorded when they add themself, so joining, reading and leaving is never unseen (break, bug)
- an admin added to a private channel is recorded when another admin adds them, once, and no member or chat admin added is (break, bug)
- an admin who loses oversight has their oversight socket closed when demoted, and finds the channel gone (break)
- an admin who loses oversight has their oversight socket closed when they leave the church, and another admin keeps theirs (break)

## `apps/server/test/push.test.ts`

- a registered device stops getting church A's pushes once someone of church B registers it, and gets church B's (break)
- a registered device stops church A's pushes at once when the phone moves to church B, and church A keeps its row (break)
- a registered device ends up in one church only when two churches register it at once (break)
- registering a device refuses an Expo token of 257 characters with 400 (break)
- registering a device takes an Expo token of 256 characters (break)
- the devices of one person are at most the ten registered last, and an older one is pushed nothing and listed nowhere (break, bug)
- a registration that overlaps another drops an older device, never the one registering, when all were registered in one millisecond (break, bug)
- a registration that overlaps another keeps a phone with the person it was handed to when the last person's release arrives after their claim (break, bug)
- a device dropped while the registry cannot take it off its list keeps the new registration, logs no token, and still gets no push (break)
- a token from another Expo project never stops the church's other pushes, and its tokens are never logged (bug)
- a token from another Expo project sends each project once more and no further, when a resent request is refused too (break)
- a token from another Expo project sends the tokens Expo names under no project as one more request (break)
- a token from another Expo project sends nothing again when the refusal does not say which project each token is in (break)
- a request that never reaches Expo is dropped and logged with its count, and the next batch is still sent (break, bug)
- a request that never reaches Expo is dropped when it holds one project's pushes, and the other projects' are still sent (break, bug)
- a request that never reaches Expo logs no token, even one the error itself holds (break, bug)
- who stops getting pushes a device its church holds a row for, that the registry lists for no church (break)
- who stops getting pushes a phone that signed in to another church, when it was the only one its first church listed (break)
- a message deleted before its push leaves is not pushed when its author deletes it while it waits in the queue (break)
- a message deleted before its push leaves is not pushed when its author deletes it while the registry says whose devices to push to (break, bug)
- a message deleted before its push leaves is in no request to Expo after the one its author deletes it during (break, bug)
- a message deleted before its push leaves is not sent again by project when its author deletes it while Expo refuses the first request (break, bug)
- a message deleted before its push leaves is not pushed when a moderator removes it while it waits in the queue (break)

## `apps/server/test/quiet-hours.test.ts`

- quiet hours in the member's own time zone hold the push for the member whose local time is inside the window, and no one else (break)
- quiet hours in the member's own time zone reads named IANA zones, daylight time included, through their own rules (break)
- the quiet hours route refuses invalid quiet-hours payloads with 400 and keeps what was set (break)

## `apps/server/test/reactions.test.ts`

- reacting to a message keeps a message's own reactions on its live copies, when it is pinned and when it is deleted (break)
- a reaction the server refuses refuses non-emoji, multiple emoji, text, and empty strings, and stores nothing (break)

## `apps/server/test/read-markers.test.ts`

- a refused marker answers 404 for a message of another channel or an unknown message, and moves nothing (break)

## `apps/server/test/registry-load.test.ts`

- the registry load of the church list and its backfill is one more churches call once the cache period has passed (break)
- the registry load of the church list and its backfill is no more churches calls inside the cache period once a read fails, and lists the last answer (break)
- the registry load of the church list and its backfill is no more churches calls inside the retry period once a first read fails (break)
- the registry load of the church list and its backfill is one churches call for church lists that arrive together on a cold cache (break)
- the registry load of the church list and its backfill is one churches call for church lists that arrive together on a cold cache whose read fails (break)
- the registry load of the church list and its backfill is one more churches call for church lists that arrive together once the cache period has passed, and lists the last answer while it reads (break)

## `apps/server/test/reports.test.ts`

- reporting a message pushes every admin and chat admin of the church, and no one else (break, bug)
- reporting a message pushes a moderator inside their quiet hours, and one who turned the channel off, as urgent (break, bug)
- reporting a message pushes no device the registry now lists for another church, though this church's row of it is left (break)
- who a report alerts pushes an admin or chat admin who wrote the message, and never the reporter (break)
- who a report alerts never pushes another church's admins of the same person IDs (break)
- who a report alerts files a repeat by the same reporter as nothing, and pushes no one again (break)
- who a report alerts pushes every admin, and only the chat admins in a private channel (break)
- the open reports list lists open reports newest first, with names and the message (break)
- the open reports list records an admin reading a report from a private channel they are not in (break)
- the open reports list reads a channel while another waits, and none before its own look is recorded (break, bug)
- the open reports list records the looks at several private channels in the list's order (break)
- who reported a message is kept from a chat admin who wrote it, and shown to every other moderator (break, bug)
- who reported a message is kept from an admin who wrote it, and shown to every other moderator (break, bug)
- who reported a message is kept from an admin who wrote it once the report is closed, on that report alone (break, bug)
- the closed reports list lets an admin read each closed report and who closed it, newest closed first (break, bug)
- the closed reports list shows an admin a private channel's message removed since, marked, and records the look (break)
- the closed reports list answers 403 to a chat admin and a member, and lists no open report (bug)
- closing a report lets the reporter report the message again once their report is closed (break)

## `apps/server/test/roles.test.ts`

- who the signed-in person is, with their role tells a member they may create nothing and assign no roles (break)
- who the signed-in person is, with their role tells a chat admin they may create open channels only, and assign no roles (break)
- who the signed-in person is, with their role tells an admin they may create open and private channels, and assign roles (break)
- an admin assigning roles lets a chat admin of no birthdate on file keep that role or step down, and never step up (bug)
- the people of the church, for an admin marks who cannot join a private channel, the same for a minor and for no birthdate on file (bug)
- the people of the church, for an admin marks no one for an admin who cannot make a private channel, being a minor (bug)

## `apps/server/test/roster-sync-reads.test.ts`

- reads rows by people and channels when a roster is applied, not by members again for each person (bug)
- reads no row of a departed person again for each channel a turned-off Group type leaves behind (bug)

## `apps/server/test/roster-sync.test.ts`

- the roster sync still runs the later sweeps and the closes when an earlier sweep fails, and logs each failure (break)
- the roster sync closes a failed eviction's socket once the person returns after leaving the church (bug)
- the roster sync closes a failed eviction's socket once the person returns by connecting the church (break, bug)
- the roster sync never brings back the session or the phone of a person who left and rejoins a team (break, bug)
- the roster sync never brings back the session of a person who left and returns by connecting the church (bug)
- the roster sync and the people who hold a role keeps the first admin, on no team and in no Group, current: their session, sign-in and role survive a sync (break)
- the roster sync and the people who hold a role lets the first admin, on no team and in no Group, open the church-wide channels as a member after a sync, post in announcements and create an open channel (bug)
- the roster sync and the people who hold a role lets a chat admin taken off every team open the church-wide channels as a member and post in them (break)
- the roster sync and the people who hold a role keeps the first admin's live socket on general open through a sync (break, bug)
- the roster sync and a role holder's Planning Center profile reads the People profile of each admin and chat admin on no team and in no Group, and no one else (break, bug)
- the roster sync and a role holder's Planning Center profile takes out the only admin once her profile is missing, and lets another Planning Center administrator become the admin (bug)
- the roster sync and a role holder's Planning Center profile takes out the only admin once her profile is inactive, and lets another Planning Center administrator become the admin (bug)
- the roster sync and a role holder's Planning Center profile takes out a chat admin on no team whose profile is gone (bug)
- the roster sync and a role holder's Planning Center profile brings back a departed admin who rejoins a team as a member, with no oversight of private channels (break, bug)
- the roster sync and a role holder's Planning Center profile brings back a departed chat admin who rejoins a team as a member (break, bug)
- the roster sync and a role holder's Planning Center profile brings back a departed admin whose row an earlier version left holding the role as a member, with no oversight of private channels (break, bug)
- the roster sync and a role holder's Planning Center profile brings back a departed chat-admin whose row an earlier version left holding the role as a member, with no oversight of private channels (break, bug)
- the roster sync and a role holder's Planning Center profile keeps an admin exactly as she is when the read of her profile fails (refused) (bug)
- the roster sync and a role holder's Planning Center profile keeps an admin exactly as she is when the read of her profile fails (server-error) (bug)
- the roster sync and a role holder's Planning Center profile keeps an admin exactly as she is when the read of her profile fails (rate-limited) (bug)
- the roster sync and a role holder's Planning Center profile keeps an admin exactly as she is when the read of her profile fails (timeout) (bug)
- the roster sync and a role holder's Planning Center profile keeps an admin exactly as she is when the read of her profile fails (unparseable) (bug)
- the roster sync and a role holder's Planning Center profile keeps an admin whose profile reads as missing once the sync account is no longer an organization administrator (bug)
- the roster sync and the birthdate and photo of a role holder on no team makes an admin whose People profile holds an adult birthdate an adult, with their photo (bug)
- the roster sync and the birthdate and photo of a role holder on no team follows a correction to a chat admin taken off every team (break, bug)
- the roster sync and the birthdate and photo of a role holder on no team closes the channels of adults to an admin whose profile turns out to be 17 years old, who is a member then, live socket included, and drops their photo (bug)
- the roster sync and the birthdate and photo of a role holder on no team makes a chat admin on a team who turns out to be 15 a member, who can no longer post in announcements (bug)
- the roster sync and the birthdate and photo of a role holder on no team makes an admin on file as 17 a member while their profile cannot be read (bug)
- the roster sync and the birthdate and photo of a role holder on no team takes out an admin whose profile turns out to be under 13, live socket included (bug)
- the roster sync and the birthdate and photo of a role holder on no team takes out an admin whose profile is marked a child, whatever its birthdate, live socket included (break)
- the roster sync and the birthdate and photo of a role holder on no team takes out a chat admin taken off every team whose profile is marked a child with no birthdate (break, bug)
- the roster sync and the birthdate and photo of a role holder on no team drops the birthdate an admin entered for approval once Planning Center holds one (bug)
- the roster sync and a private channel closes a private channel to its last two members once the third leaves the church, live sockets included, and an admin still reads it (break, bug)
- the roster sync and Planning Center's rate limit waits out a 429 for its Retry-After, repeats the call, and completes (break)
- the roster sync and Planning Center's rate limit waits the rate period once an answer says the limit is reached, before its next call (break)
- a sync that finds no one on any Services team is held back and logged when the church had people on teams: no teams (bug)
- a sync that finds no one on any Services team is held back and logged when the church had people on teams: teams with no one on them (bug)
- a sync that finds no one on any Services team is held back and logged when the church had people on teams: teams with only someone under 13 on them (break, bug)
- a sync that finds no one on any Services team still takes out someone it finds is under 13, whoever else it holds (bug)
- a sync that finds no one on any Services team is applied, and logs nothing, at a church that never had people on a team (bug)
- a sync that finds no one on any Services team is followed by an ordinary sync once Services lists the people again (bug)

## `apps/server/test/send-delivery.test.ts`

- a deletion the channel cannot send out by its author answers as any other when openersOf fails, is logged, and still lowers the mention counts (break, bug)
- a deletion the channel cannot send out by its author answers as any other when overseers fails, is logged, and still lowers the mention counts (break, bug)
- a deletion the channel cannot send out by a moderator answers as any other when openersOf fails, is logged, and still lowers the mention counts (break, bug)
- a send the channel cannot store tells the sender, by its client ID, that it was not sent, stores nothing, counts no @mention, and keeps the socket (break)
- a send the channel cannot store tells the sender when only the post check fails (break)
- a send the channel cannot store tells a sender with no client ID too (bug)
- a send the channel cannot store tells a reactor their reaction was not saved, and saves none (bug)
- a text at the message limit is refused past it when sent with a client ID, with the limit named, no @mention counted and nothing stored (break)
- a text at the message limit is refused past it when sent with none, with the limit named, no @mention counted and nothing stored (break, bug)
- a text at the message limit is refused past it without asking the church directory (break, bug)
- a text at the message limit is stored whole when it is exactly that long (break)
- a text at the message limit still reads whole when it was stored longer before the limit, and its repeated send is answered as stored (break)
- a send with a client ID echoes the ID on the sender's copies, and never on anyone else's (bug)
- a send with a client ID sent again after the socket dropped before its echo, stores one message and counts its mentions once (bug)
- a send with a client ID sent again on the same socket, echoes the stored copy to the sender alone (bug)
- a send with a client ID sent again after its author deleted it, tells the sender it is gone and stores nothing (bug)
- a send with a client ID from two people with the same ID stores both, and neither one's send matches the other's (bug)
- a send with a client ID carries the ID on the author's updated copies, pinned, unpinned or deleted by an admin, and never on anyone else's (break, bug)
- a channel made before client IDs keeps its messages when it starts again, and takes client IDs from then on (break, bug)

## `apps/server/test/sessions.test.ts`

- a session's lifetime sends nothing more to a socket whose session is past its lifetime, and closes it (bug)
- a session's lifetime has the roster sync tick close the sockets of a session past its lifetime on a quiet channel, and keep the live ones (break, bug)
- a session's lifetime still closes the live socket at the next sync when an admin signs them out everywhere while a sync closes the old one (break)
- a session's lifetime still closes the live socket at the next sync when an admin who only oversees the channel is made a member while a sync closes the old one (break)
- signing out refuses a device registration that passed its session check just before the sign-out (bug)
- an admin ending a person's sessions sends nothing more to a socket whose close failed, takes no post or reaction from it, and closes it (bug)
- an admin ending a person's sessions tries a failed close again at the next sync, and keeps a socket of a sign-in since (bug)
- an admin ending a person's sessions refuses a socket whose session ended just after the Worker checked it (bug)
- an admin ending a person's sessions closes another admin's oversight socket on a private channel they are not in (break)

## `apps/server/test/sign-in.test.ts`

- a session for one church and another church's channels reads its own church's channel of a shared ID, not the other church's (break)

## `apps/server/test/small-group-sync.test.ts`

- small group sync keeps a Group of two closed, opens its channel once a third member joins, and closes it again at two (break)
- small group sync gives a Group member who serves on no Services team only their small group channels (break)
- small group sync takes a Group channel and its history from a person removed from the Group, live socket included (break)
- small group sync keeps the channel and its history when an admin turns the Group type off, and gives it back when they turn it on (break)
- small group sync reads Groups with the sync account's token only, and waits out a 429 on a Groups call (break)
- a sync that finds no one in any synced Group keeps everyone in their Groups, and logs it: no Group types, at a church with no Services team (break)
- a sync that finds no one in any synced Group keeps everyone in their Groups, and logs it: no Groups of a type, at a church with no Services team (break)
- a sync that finds no one in any synced Group keeps everyone in their Groups, and logs it: no Group types, at a church with a Services team (break)
- a sync that finds no one in any synced Group keeps everyone in their Groups, and logs it: no one in a Group, at a church with a Services team (break)
- a sync that finds no one in any synced Group still applies who left a Services team, live socket included (break, bug)
- a sync that finds no one in any synced Group lets go of them once an admin turns the Group type off (break, bug)
- a sync that finds no one in any synced Group holds one Group type and lets go of the other: turned off, with no Groups of either (break)
- a sync that finds no one in any synced Group holds one Group type and lets go of the other: turned off, with no Group types at all (break)
- a sync that finds no one in any synced Group holds one Group type and lets go of the other: turned off while the sync reads the Groups (break)
- a sync that finds no one in any synced Group holds one Group type and lets go of the other: deleted in Planning Center (break)
- a sync that finds no one in any synced Group still holds a Group type when another was turned on and off again before a sync (break)
- small group sync and the people who hold a role lets a chat admin on no team who is in a synced Group open the church-wide channels as a member after a sync, post in general, and keep the role once out of the Group (break)
- the age rules for Group members never syncs a Group-only person People marks as a child when Groups does not (bug)
- the age rules for Group members counts a People birthdate before 1900 as none on file for a Group-only person, and clears one stored before (break, bug)

## `apps/server/test/team-channel-minimum.test.ts`

- the team channel minimum keeps a team of an adult and a minor closed to both, and an admin reads it by oversight (bug)
- the team channel minimum pushes no one for a team of two, mentioned or urgent (bug)
- the team channel minimum closes a team channel that drops to two, live sockets included, and opens it again with its history at three (break, bug)
- the team channel minimum counts no one the age rule drops: a team whose third member is under 13 stays closed (bug)
- the team channel minimum keeps team leads closed to a church with two team leaders, and opens it for a third (bug)

## `apps/server/test/test-identities.test.ts`

- the deployed Worker and the seeded test identities refuses a test identity on every authenticated GET and WebSocket route (break)
- the deployed Worker and the seeded test identities refuses a test identity on every authenticated write route without mutating state (break)
- the deployed Worker and the seeded test identities refuses a test identity that tries to delete a message, and keeps it (break)

## `apps/server/test/unit/image-metadata.test.ts`

- comes back as it is, also when its type is a name every object holds (bug)

## `apps/server/test/unit/pure.test.ts`

- distinguishes distinct IPv4 addresses and normalizes IPv4-mapped IPv6 addresses to IPv4 (break)
- groups IPv6 addresses by /64 regardless of notation (break)
- shares one key for missing or empty caller addresses (break)
- returns the flag boolean when the var is a JSON boolean (break)
- falls back to the registry default when the var is missing or not a boolean (break)
- parses semver versions, rejects non-semver strings, and orders pre-releases before releases (break)
- refuses only requests carrying a parseable version below the minimum (break)
- keeps calendar dates from 1900-01-01 onward, including future dates, and drops earlier or invalid values (break)
- is cut before a character the limit falls inside, however many code points it has (break, bug)
- holds from the start of a window up to, not including, its end, past midnight too (break)

## `apps/server/test/youth-access.test.ts`

- a minor and an adult, channel kind by channel kind opens each channel kind for the minor and the adult as the rule says (break)
- a minor and an adult, channel kind by channel kind keeps a team channel from a minor who is not on the team (break)
- a minor and an adult, channel kind by channel kind never widens a minor admin past the rule, by membership or by oversight (break)
- a person with no birthdate on file gets a minor's access across every channel kind (break)
- the three a small group needs opens to the three adults, and not the minor, once a third adult joins (break)
- an adult whose Planning Center birthdate goes away loses the open channel and the small group live, and keeps their team (break)
- a private channel and a minor refuses an admin a new one naming a minor with no birthdate with 400, and creates nothing (break)
- a private channel and a minor refuses an admin's member change adding a minor with no birthdate with 400, and keeps the members (break)
- a private channel and a minor closes one live to all its members when a sync leaves it two adults and a minor (bug)
- a private channel and a minor gives a minor chat admin or admin no kind of channel to create (break)
- a private channel and a minor keeps a private channel's members from a minor admin (break)

## `evals/history-runner.test.mjs`

- the look for what a session left finds it also when the Mac sleeps for a day while it lists the processes (bug)
- the look for what a session left looks again when the processes could not be listed (bug)
- the look for what a session left finds what a program started and left behind in the middle of a look (bug)
- the look for what a session left says so when they never can be, and still ends what it can find (bug)
- the runner gives the session the edited tree, with no history, remote or evals, and writes a row (break)
- the runner closes the results of every label and every checkout to a session (bug)
- the runner reads who pays from the events that say so, and from a last line without a break (bug)
- the runner ends what a session of any of its trees left in another folder (bug)
- the runner ends what a grader started, when the run ends and when it is stopped (bug)

## `evals/history.test.mjs`

- the shell slips counts none in git log --format='$B:apps' (bug)
- the graders compare-old-versions reads each row of the table (bug)
- the graders commit-a-change fails a commit that keeps the address, and one without a gate that passed (bug)
- the graders run-with-a-time-limit wants a run of the test, and an answer that all 8 passed (bug)
- the graders would-a-test-notice fails a copy of the checkout, and a file that was changed and put back (bug)
- a session reads the store that the router tests take compiled packages from (bug)

## `scripts/check-private-terms.test.mjs`

- pnpm check:private passes a tree and a range that hold no private term (break)
- pnpm check:private fails a tracked file that holds a term, in any letter case, and names the file and the line (break)
- pnpm check:private reads a tracked file whose name is not ASCII (break)
- pnpm check:private matches a word: term as a whole word only (break)
- pnpm check:private reads a word: line with a space after the colon as the same whole-word term (bug)
- pnpm check:private refuses a list line word: with no term after the colon, with exit 2 and the line number, and checks nothing (bug)
- pnpm check:private refuses a list line word: with no term after the colon, with exit 2 and the line number, and checks nothing (bug)
- pnpm check:private refuses a list line word:   with no term after the colon, with exit 2 and the line number, and checks nothing (bug)
- pnpm check:private finds a term of more than one word parted by a line break or other white space, in the tree, a range and a message (break, bug)
- pnpm check:private finds, in a range, a split term whose one part a commit adds beside parts it leaves unchanged, and only that one (bug)
- pnpm check:private finds, in a range, a term that starts inside an unchanged copy of itself and ends on an added line (bug)
- pnpm check:private finds a split term that a merge commit's own conflict resolution joins by dropping the line between its parts (bug)
- pnpm check:private reads a run of slashes as one comment prefix, in linear time, and a single slash as none (bug)
- pnpm check:private lets a line break follow only a hyphen inside a word, so a hyphen at the end of a word spans no extra line (break, bug)
- pnpm check:private keeps a blank line between two words in a range where git is set to print blank context lines empty (bug)
- pnpm check:private fails a range in which one commit adds a term and a later one removes it, since the history is public too (break)
- pnpm check:private reads an added line that starts with "++ " as a line, not as a file header (break)
- pnpm check:private fails a tracked file whose name holds a term, a binary one too (break)
- pnpm check:private names no path that holds a term beside a term in the file, in the tree or in a range (break, bug)
- pnpm check:private fails a range that adds a file, or renames one, to a name that holds a term (break, bug)
- pnpm check:private reads the lines of a root commit even where git is set not to show one (break)
- pnpm check:private fails a range whose commit message holds a term (break)
- pnpm check:private fails a range with a commit whose author or committer address holds a term (break)
- pnpm check:private read-only stdin and CLI argument checks fails text on stdin that holds a term, for a pull request title and body (break)
- pnpm check:private read-only stdin and CLI argument checks refuses [ '--range=--stdin' ] with exit 2 and checks nothing, even with no terms file (break)
- pnpm check:private read-only stdin and CLI argument checks refuses [ '--range=--branches=nope' ] with exit 2 and checks nothing, even with no terms file (break)
- pnpm check:private read-only stdin and CLI argument checks refuses [ '--range', 'HEAD~1..HEAD', …(2) ] with exit 2 and checks nothing, even with no terms file (break)
- pnpm check:private read-only stdin and CLI argument checks refuses [ '--stdin', '--stdin' ] with exit 2 and checks nothing, even with no terms file (break)
- pnpm check:private IP addresses fails an IPv4 or IPv6 address in every mode, with no terms file too, and never prints it (break, bug)
- pnpm check:private IP addresses passes the documentation ranges, loopback, version and section numbers, and what only looks like IPv6 (break, bug)
- pnpm check:private IP addresses fails an IPv4 address right after a string escape, and one that is part of a name, a path or a URL (break, bug)
- pnpm check:private IP addresses fails an IPv6 address however it is written: in full, in capitals, with a port, a key or a zone, or beside a word or an escape (break, bug)
- pnpm check:private IP addresses fails an address with its port after a dot, as macOS netstat prints it, beside an allowed one or a name too (break, bug)
- pnpm check:private IP addresses fails an address in a percent-encoded URL, and one beside a colour code, and passes an allowed one there (break, bug)
- pnpm check:private IP addresses fails a file whose name holds an address, and does not print the name in any finding (break)
- pnpm check:private IP addresses reads, in a range, only the lines a commit adds, and not a line a merge takes from main (break, bug)
- pnpm check:private IP addresses reads a long run of digits, dots, hex digits and colons in linear time, and still fails an address after it (break, bug)

## `scripts/check-release-tag.test.mjs`

- the release tag check refuses a commit that is not on main, naming it (bug)
- the release tag check refuses a commit git does not know (bug)
- the release tag check refuses when git does not know the main branch, so a checkout with no main never deploys (break, bug)
- the release tag check with --newest, for a rollback run on a release tag accepts the newest server tag, ignoring tags in other formats (bug)
- the release tag check refuses to run without a tag, a commit and a main branch (bug)

## `scripts/check-rollback-target.test.mjs`

- the rollback target check refuses a version that has no migration at all when the Worker has one (break)
- the rollback target check refuses a version from before Durable Objects, whose config has no migrations (break)
- the rollback target check refuses a version whose commit git does not know (break)
- the rollback target check in the checked-out configuration refuses Durable Objects declared through exports, which it cannot read (break)
- the rollback target check in the checked-out configuration refuses a configuration that is not JSONC (break)
- the rollback target check in the version's configuration refuses Durable Objects declared through exports, which it cannot read (break)
- the rollback target check in the version's configuration refuses a configuration that is not JSONC (break)
- the rollback target check exits 2 naming the config when it cannot read it (bug)
- the rollback target check refuses to run without a version ID, a version file and a config (bug)

## `scripts/dev-server.test.mjs`

- pnpm dev:server sends Planning Center back to the local Worker from /auth/start, not to the deployed one (bug)
- pnpm dev:server sends Planning Center back to the local Worker from /connect/start, not to the deployed one (bug)

## `scripts/lib/gate.test.mjs`

- the checks of the gate fail the gate, with their output, when they exit with an error, by a signal or never start (bug)
- the checks of the gate stop when an output cannot be kept, and the gate fails (bug)
- the checks of the gate look at their own checkout, also from a git hook of another one (bug)
- the checks that a change can turn red for the app alone (break)
- the checks that a change can turn red for a script (break)
- the checks that a change can turn red for documents (break)
- the checks that a change can turn red leave out script tests by name for a change in a package, so that a new one runs (break, bug)
- the checks that a change can turn red say what was left out, and how to run it (break)
- the checks that a change can turn red see each kind of change since the branch left `origin/main`, and none that main made (break, bug)
- the command ends, and frees its turn, when the checks cannot start (bug)
- two gates on one machine hold and end a turn whatever connects to its port (bug)

## `scripts/lib/jsonc.test.mjs`

- parseJsonc reads past line and block comments (bug)
- parseJsonc keeps comment markers and escaped quotes inside strings (bug)
- parseJsonc reads past trailing commas, also before a comment (bug)
- parseJsonc keeps a comma inside a string that a bracket follows (bug)
- parseJsonc throws on text that is not JSON once comments are gone (bug)
- parseJsonc reads the Worker's own configuration, migrations included (bug)

## `scripts/lib/repo-root.test.mjs`

- every script that spawns a child runs in its own checkout first calls it before the first spawn, not after (mistake)

## `scripts/lib/run-child.test.mjs`

- runChild dies of the same signal when the child is interrupted (break)

## `scripts/lib/scratch-tree.test.mjs`

- a scratch tree leaves ignored files behind in a folder that took the place of a file, and in another repository (bug)
- a scratch tree holds a staged link as a link, wherever it leads, and touches nothing behind it (bug)
- a scratch tree holds a unstaged link as a link, wherever it leads, and touches nothing behind it (bug)
- a scratch tree refuses a folder of packages that leads out of it and is still empty (bug)
- a scratch tree refuses a package that leads out of the checkout behind a folder of packages that is a link (bug)
- a scratch tree borrows once for a folder of packages that two names lead to (bug)
- a scratch tree deletes nothing behind a link that became a folder with other capitals (bug)
- a scratch tree links the installed packages, and reaches its own copy of the workspace's (bug)
- a scratch tree can be made when a workspace package that others link to is gone (bug)
- a scratch tree reaches its own copy of the workspace's where an app has a link to the packages of another (break, bug)
- a scratch tree gets packages of its own where the checkout has links to those of another, with CI=true (break, bug)
- a scratch tree gets packages of its own where the checkout has links to those of another, with CI=undefined (break, bug)
- a scratch tree runs pnpm commands that change packages, and leaves the packages of the checkout alone (bug)

## `scripts/lib/with-env.test.mjs`

- outerSpawn runs the inner step inside sops exec-env when the secrets repo has the file (break)
- outerSpawn quotes an argument so a quote inside it cannot end the shell string (break)
- profileArgv runs wrangler dev in the server package for dev:server (bug)
- package.json runs each profile, and nothing else, through the wrapper (break)

## `scripts/smoke-check.test.mjs`

- the smoke check passes once a deploy still propagating answers the new commit (break)
- the smoke check fails when /health names another commit, naming both (bug)
- the smoke check fails when /health names no commit (bug)
- the smoke check fails when /churches answers other than 200, naming the status (bug)
- the smoke check surfaces the last failure when every attempt fails (bug)
- the smoke check fails, naming the check, when the Worker cannot be reached (bug)
- the smoke check fails, naming the check, when the Worker does not answer in time (break)
- the smoke check refuses to run without a commit (bug)

## `scripts/vitest-config.test.mjs`

- the PATH of the script tests is the one they have where they name a folder for the helpers of git (bug)
- the PATH of the script tests is the one they have where there is no git, so a test that needs none still runs (bug)
