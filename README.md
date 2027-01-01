# Phon

A church team chat for iPhone and Android, built on Planning Center, with no direct messages of any kind.

Phon starts with one church. Every record carries a church ID, so any church on Planning Center can use it later.

The spec is [phon#1](https://github.com/nick-vogel/phon/issues/1).

## Layout

A pnpm workspace:

- `apps/server`: the server, a Cloudflare Worker. One Durable Object per church holds its directory (people and channels), and one per channel holds that channel's messages and its live WebSockets.
- `packages/api-types`: `@phon/api-types`, the wire types the server and the phone app share, and the limits both hold a message to.
- `apps/app`: `@phon/app`, the phone app. An Expo app (React Native, expo-router) that opens on the member's channel list, with a Settings screen and a channel screen built on `@kesha-antonov/react-native-chat`. It holds no rules: it shows what the server sends.

## Scripts

Run these from the root after `pnpm install`:

- `pnpm gate`: every check below but the build, at the same time, plus `pnpm check:private` on the tree and on the commits not on `origin/main` yet. It prints one line per check and the output of a failed one. It leaves out a suite that reads nothing of what changed since `origin/main`, and says so; `pnpm gate --all` runs them all, as CI does on every pull request. Two gates on one machine take turns.
- `pnpm lint`: Biome over the whole workspace.
- `pnpm typecheck`: TypeScript in every package.
- `pnpm test`: the app and server test suites (`apps/app` and `apps/server`). On one machine, checkouts share Babel's output for installed packages, never for the app's own files. `PHON_JEST_STORE=verify` compiles each shared file again and fails on a difference, and `PHON_JEST_STORE=off` does without (`apps/app/test/router/shared-transforms.js`).
- `pnpm test:scripts`: the repository, release, and privacy script tests (`scripts/**/*.test.mjs`), and the tests of the evals' runner and graders (`evals/**/*.test.mjs`).
- `pnpm evals:history --out <folder>`: gives work that agents got wrong here before to real Claude Code sessions, and scores them (`evals/history/README.md`). It runs on your own Claude plan, and CI does not run it.
- `pnpm build`: the Worker's `wrangler deploy --dry-run`, which bundles it without deploying, and an Expo export of the app for iOS and Android into `apps/app/dist`.
- `pnpm dev:server`: `wrangler dev` for the Worker, with the local env (see "Local development").
- `pnpm dev:app`: `expo start` for the phone app, with the local env.
- `node scripts/scratch-tree.mjs`: prints the path of a throwaway copy of the checkout, to break code or run tests in. It borrows the installed packages through links.
- `pnpm env:check`: checks that the local env delivers every name in `.env.example`, and that no package holds an env file of its own. It prints names only.

CI runs `lint`, `typecheck`, `test:scripts` and `test` on every pull request.

## Local development

Run the Worker with `pnpm dev:server` and the app with `pnpm dev:app`. Both go through `scripts/with-env.mjs`, which builds their environment from one of two sources (eng-pipeline#54):

- Nick's Mac reads `phon/local.env` from the private secrets repo, cloned at `~/.config/sops/envs` (`SOPS_ENV_DIR` overrides it), encrypted with SOPS. The wrapper decrypts it for each run. Never run `sops` yourself; the standard is `~/.claude/docs/secrets.md`.
- A clone with no secrets repo copies `.env.example` to `.env` at the repo root (git-ignored) and fills it in. It needs no SOPS and no age.

The order, highest first, is the SOPS file, then the root `.env`, then the shell. The wrapper fails, and names each one, when a name in `.env.example` is not set at all (an empty value is fine). It also refuses to run while a package holds an env file of its own (`apps/server/.dev.vars`, `apps/server/.env*`, `apps/app/.env*`), because `wrangler dev` and Expo read those ahead of the wrapper's environment. `wrangler dev` reads the four secrets that `wrangler.jsonc` names in `secrets.required` from that environment, and a missing one only logs a warning. A missing or empty `EMAIL_HASH_KEY` fails `POST /auth/email/code` and `POST /auth/email/session` with an error that names it, and makes `GET /gifs` and `GET /gifs/trending` answer 502 and log that error.

The tests need no env: `apps/server/vitest.config.ts` sets fixed test values for the four secrets.

## The phone app's settings

The app reads one variable when it is bundled, from the same local env as the Worker:

- `EXPO_PUBLIC_PHON_API_URL`: the Worker's origin, such as `https://phon.example.workers.dev`. The app derives the WebSocket origin from it.

### Crash reporting

The app reports crashes to the maintainer's self-hosted GlitchTip through the Sentry React Native SDK and its Expo config plugin (phon#47). The setup is `apps/app/src/crash-reporting.ts`. GlitchTip's address names the maintainer's own host, so it lives only in EAS, in the `preview` and `production` environments:

- `EXPO_PUBLIC_GLITCHTIP_DSN`: the GlitchTip project's DSN. A build without it, such as every local build, starts no reporting.
- `SENTRY_URL`, `SENTRY_ORG` and `SENTRY_PROJECT`: the GlitchTip instance, and the slugs of its organization and project. The plugin in `app.json` names none of them, and Sentry's CLI reads them from the build's environment ahead of the `sentry.properties` file the plugin writes.
- `SENTRY_AUTH_TOKEN`, a secret: a GlitchTip API token, which uploads the source maps.

A release build uploads its Hermes source maps during the native build, through the plugin's Xcode and Gradle steps, and GlitchTip matches a crash to its map by the debug ID that `apps/app/metro.config.js` writes into both. Without the token the Xcode step fails the build; set `SENTRY_DISABLE_AUTO_UPLOAD=true` to build a release locally. A report carries the release (the app's version and build) and no person, device name, console line, or ID or query in a URL, so no name, email or message leaves the phone. A crash in native code skips that scrub, and carries the native SDK's random ID for the install as its user.

The crash drill proves it end to end. The `preview-simulator` build profile, the only one that turns the drill on, makes a preview build for the iOS Simulator. Opening `phon://crash-drill` in it throws a `CrashDrillError` from `apps/app/src/crash-drill.ts`, and the report in GlitchTip names that file and line.

## Sign-in

A volunteer signs in with their Planning Center account: OAuth 2.0 with PKCE and the `openid` scope, through one confidential OAuth application. The Worker keeps no state between the three routes:

1. `GET /auth/start?code_challenge&state&nonce`: the app makes the PKCE verifier, the state and the nonce, and opens this route in an auth session. The Worker redirects to Planning Center's authorize page with its client ID and its redirect URL, `<worker origin>/auth/callback`.
2. `GET /auth/callback`: Planning Center sends the browser here, and the Worker sends only the `code` and the `state` (or the `error` and the `state`) back to the app at `phon://sign-in`.
3. `POST /auth/session` with the code, the verifier and the nonce: the Worker exchanges the code with the client secret, reads `organization_id` and `sub` from the ID token, and answers a Phon session when that church knows the person. A person the church does not know gets 403 `{ "problem": "not-known" }`, and a failed exchange gets 400 `{ "problem": "sign-in-failed" }`.

Planning Center tokens never leave the server: the Worker drops them after it reads the ID token, and stores none. The app sends its Phon session as `Authorization: Bearer <token>`, and keeps it in the phone's secure storage.

The Worker needs four secrets: `PCO_CLIENT_ID` and `PCO_CLIENT_SECRET`, `EMAIL_HASH_KEY`, and `KLIPY_API_KEY`. Their deployed values live in `phon/prod.env` in the private secrets repo, and Nick pushes them from there with `pnpm secrets:push phon`, in his own terminal (eng-pipeline#54). Creating the real OAuth application and registering its redirect URL, `<worker origin>/auth/callback`, is [phon#14](https://github.com/nick-vogel/phon/issues/14). A Worker Preview signs in through a test application of its own, never this one (see "Signing in to a Preview").

`EMAIL_HASH_KEY` is the HMAC key of the hashes email code sign-in stores in place of an address and a code, so a leaked church directory confirms no guessed address and no code. It also keys the ID that GIF search gives KLIPY for a person (see GIFs below). Make one with `openssl rand -hex 32`; the Worker uses the string's bytes as the key, as it is. Email code sign-in and GIF search do not work on the deployed Worker until it has its own `EMAIL_HASH_KEY`, never the local one. Agents never run `wrangler secret`. `wrangler deploy` refuses while it is unset. Changing it voids every live email code, starts every address's send counts over, and makes every person new to KLIPY.

`KLIPY_API_KEY` is the KLIPY app key the GIF search sends (see GIFs below). It stays on the Worker and never reaches the app. A Testing-mode key allows 100 requests an hour; production access is requested in KLIPY's Partner Panel. `wrangler deploy` refuses while it is unset.

Every request to Planning Center goes through one function, `planningCenterFetch` in `apps/server/src/planning-center.ts`, which sends `User-Agent: Phon (https://phon.chat)`, as Planning Center asks.

### Limits for each caller

Every route the Worker answers before sign-in (`GET /churches`, the `/auth/*` and `/connect*` routes, and `POST /me/sign-out`) has limits for each caller, through the Workers Rate Limiting binding. A caller is the address in `CF-Connecting-IP`: one IPv4 address, or one IPv6 /64. Each caller may make 100 such requests a minute, 10 `POST /auth/email/code` and 1 `POST /auth/email/session`. A caller past a limit gets 429 `{ "problem": "try-again" }` with `Retry-After: 60`, before the request's body is read. `apps/server/wrangler.jsonc` holds the values and the reason for each. The limits are approximate and counted in each Cloudflare location on its own. `wrangler dev` and the tests use a local simulation of the binding.

## Roles and channels

A person has one of three roles in their church: `member` (the default), `chat-admin` or `admin`. Roles are set in Phon, never synced. The rules live in one file, `apps/server/src/permissions.ts`:

- No member can create any channel, and there is no direct message kind, so a direct message or a room for two cannot exist. A synced channel needs three people too: a team or team leads channel opens only while three people belong to it, and a small group channel while three adults do (see "What a sync does" and "Small groups").
- A chat admin creates open channels (`POST /channels` with `kind: 'open'`). A name that a channel they may open already has is refused with 409, ignoring upper and lower case, beyond A to Z too. The name of a channel they may not open is free to take, since a refusal would tell them that the channel exists, so two channels can then share a name. An admin may open every channel, so for an admin every name counts.
- An admin creates open and private channels, and sets a private channel's members (`GET` and `PUT /channels/:channelId/members`). A private channel has at least three members. A person taken out loses the channel and its history, and any socket they hold on it closes with code 4403. No one else can read or change its members: a chat admin outside it gets 404, and one inside it gets 403, so a chat admin cannot add themselves. An admin may add themselves or another admin, and each admin a member change adds is recorded in the oversight log at that moment, as a look at the channel, since a member reads its whole history unrecorded.
- Only admins and chat admins post in announcements. The channel checks on every send, so a role change takes effect on the next message.
- An admin lists the church's people (`GET /people`) and sets roles (`PUT /people/:personId/role`). The church's last admin cannot be demoted.
- No one under 18 is a chat admin or an admin. `PUT /people/:personId/role` answers 400 for one of those roles on a person under 18 or with no birthdate on file, unless they hold it already. When the birthdate on file of someone who holds a role turns out to be under 18, the next sync makes them a member, and one they enter themselves does so at once. That goes for the church's only admin too, so an organization administrator then connects the church again. Someone with no birthdate on file keeps the role they have.

`GET /me` carries the person's `role`, the kinds they may create (`canCreate`) and `canAssignRoles`, and each channel in `GET /channels` carries `canPost`, so the app shows the right screens and holds no rules.

### Sending a message

The app sends a message as a `send` frame on the channel's socket: the text, the person IDs it @mentions, `teamAnnouncement` or `urgent` when asked for, and `clientId`, an ID the app makes for that message (8 to 64 letters, digits, hyphens and underscores, a UUID in practice). The server stores it and sends it to every socket in the channel as a `message` frame. Before it sends any frame, a message, an update, a removal or a reaction, the channel asks the church directory whose sockets may still open it, and closes any other with code 4403, so a person who lost the channel gets nothing more there even while the close the roster sync left pending keeps failing. The same goes for a message the server sends again for a repeated `clientId`. A socket also belongs to the session that opened it. Once that session ends, because its holder signed out, an admin signed them out everywhere, or its 90 days are over, the channel sends the socket nothing, takes no message or reaction from it, and closes it with 4403 at the next frame. An admin's sign-out closes the person's sockets at once, a close that fails is tried again at each roster sync, and each sync also closes the sockets of the sessions whose 90 days are over. A socket the same person opened with a later sign-in stays open. An admin whose socket was opened as a member, and who may now open the channel only by oversight, has it closed with code 4409 instead: the app opens it again, through the read gate that records the look. Only the author's own copies carry the `clientId`, live and in `GET /channels/:channelId/messages`, so no one sees another person's ID. The text is at most 4,000 characters, counted as a JavaScript string's length (`MAX_MESSAGE_LENGTH` in `packages/api-types`). A longer one is refused before the directory is asked, so none of its @mentions is counted, and a longer message stored before the limit still reads whole. A send the server refuses, or cannot store because the church directory did not answer, gets an `error` frame with the same `clientId` and is stored nowhere. A failure is logged without the message's text and is not tried again by the server, because the directory's post check also counts the @mentions.

A second send with a `clientId` its sender already used in the channel stores nothing and counts no @mention again: that socket gets the stored message again, or a `removed` frame with the `clientId` when the message has been deleted since. An ID is matched only against its own sender's messages in the channel, so one person's ID never matches another's message. A `clientId` of any other shape refuses the send. An app from before client IDs sends none, and every such send is stored.

The app shows a message as sending until its echo arrives, and as not sent, with its text, when an `error` frame names it, when the socket drops first, or when no answer comes within 15 seconds. A connection given up while the app checks it on its return leaves the message those 15 seconds. The history read on the reconnect settles each one the server stored after all, by its `clientId`. Hold a not-sent message to send it again with the same `clientId`, or to discard it. A text over the limit is never cut and never sent: it stays in the composer, a banner says it is too long, and Send is off until it is shortened.

### Read markers

Each channel's object keeps one read marker per person, the newest message they have seen there. `PUT /channels/:channelId/read` with `{ "messageId": "..." }` moves it and answers 204. A marker only moves forward: marking an older message answers 204 and leaves it where it is. It is the person's, not the session's, so a read on one phone shows on every other. A message not in the channel answers 404, as does a channel the person may not open. An admin who reads the channel only by oversight gets 204, and nothing is stored: no marker and no oversight row.

Each of the person's own channels in `GET /channels` carries `unread`, whether any message after their marker is someone else's and not deleted, and `mentions`, how many of those @mention them. A person with no marker has read nothing yet. Each also carries `lastMessage`, the channel's newest message that is not deleted, whoever wrote it: the author's first name (null once they leave the church), `mine` when the person wrote it, the text or the caption, `photo` or `gif` for an image or null for text, and the sent time. It is null for a channel with no messages, and a deleted or removed message is never the last one. And each carries `alertLevel`, the person's level for the channel, stored or the kind's default, the same level `GET /channels/:channelId/alerts` answers. An oversight channel carries none of the four.

The church's directory keeps each person's unread mention total across their channels, the number the app icon's badge shows. A message that @mentions them adds one, even when their alerts let no push through. A read marker that passes mentions takes them away, as do a deleted or removed message they had not read yet and their removal from the channel. Each `GET /channels` sets the total to the sum of the `mentions` it lists, which corrects any drift, and leaves out a channel the person lost while the list was read. Closing the person's sockets on a channel they lost then takes nothing more from the total. Every push carries the recipient's total as Expo's `badge`: messages, team announcements, urgent messages, birthdate requests and reports.

The app asks for the badge with the notification permission, sets the icon's badge to the sum of the list's `mentions` on each `GET /channels` it loads, and lets a push set it, in the foreground too. On Android the app never sets the badge itself, because Expo's set of 0 there dismisses every notification in the shade; the launcher counts the notifications. The list loads again, even under another screen, when the app comes to the foreground and when a read marker is taken. A read sends no push, so another phone keeps its badge until its next push or list load.

### Devices

After sign-in the app registers the phone's Expo push token with `POST /devices` and `{ "token" }`. The server takes only an Expo token, `ExponentPushToken[...]` or `ExpoPushToken[...]`, of at most 256 characters, and anything else gets 400. Expo documents the token only by its example, 41 characters, and its server SDK checks only the prefix and the closing bracket, so the cap leaves room for a longer token later. A person keeps the 10 devices they registered last: an eleventh drops the oldest, which gets no push from then on. Ten covers a phone, a tablet and a few reinstalls, each of which brings a new token. A registration whose session was signed out after the Worker checked it gets 404 and writes nothing.

Pushes go to Expo at most 100 to a request. Expo refuses a whole request whose tokens belong to more than one Expo project, so when it does, the server sends each project's pushes again as a request of their own. A push to a token from another app is then sent in that app's request, and no longer stops the church's other pushes. A request that fails on the network is logged and not sent again, and the requests after it still go out. The log names how many pushes, or Expo's error code for one it could not deliver, never a token.

Each push's `data` says what it is about: a message's channel and ID, a report, the person of a birthdate request, or a new admin. Behind the `release_push_taps` flag, off, a tap opens it: the message's channel at that message, or the Reports, Birthdate requests or Roles screen. The app first asks the server who the person is and, for a message, for their channels, so a channel or a screen they may not open leads to the channel list. A tap waits behind the update screen, the oversight notice and the urgent setup screen, and is dropped while signed out, when the server does not answer within 5 seconds, when the app does not understand its data, and when the phone hands over a tap that was opened already, as Android does when it ended the app in the background.

### Connecting a church

Connecting a church makes a Planning Center organization administrator an admin of their church. It is the sign-in flow with the People scope added: `GET /auth/connect/start` (scopes `openid people`, the same `<worker origin>/auth/callback` and `phon://sign-in`), then `POST /auth/connect` with the code, the verifier and the nonce. Before anything changes, the Worker reads the person's own `GET /people/v2/me` with their access token (`readOrganizationAdministrator`), and then drops the tokens. A person who is not an organization administrator, or who has no access to People at all, gets 403 `{ "problem": "not-administrator" }`. A person the age rule keeps out of Phon gets 403 `{ "problem": "not-eligible" }`: People marks them a child, the birthdate People or Phon holds for them makes them under 18 (one of 13 to 17 that Phon holds from before they left does not count once People holds an adult one), or Phon keeps that they left under 13 ("Age rules and birthdates" below). So does a person with a birthdate in neither (one Phon holds from before they left the church does not count), unless the church has no admin yet or they are an admin already. A failed exchange gets 400 `{ "problem": "sign-in-failed" }`, and so does an administrator check that Planning Center did not answer, or answered with something that does not say. None of those changes anything. Anyone else becomes an admin and gets a Phon session: the church's first admin, or one more beside the admins it has. No one loses their role. Every admin from before gets a push, "New admin", that names the new admin. A failed push keeps the new admin, and is logged without names. A current admin who connects again is only signed in, and no one is alerted. A person the roster sync already knows as a member becomes an admin the same way.

This is how a church gets a new admin when its admin has left without making anyone else one: any of its Planning Center organization administrators connects the church. It also means that any Planning Center organization administrator can make themselves a Phon admin at any time, and a Phon admin reads every private channel by oversight. So whoever a church makes a Planning Center organization administrator can read its chats in Phon. The push to the other admins is what makes it visible.

The sign-in screen always offers "Connect your church", at the bottom before "Connect your church's sync account", under a note for the Planning Center administrator setting Phon up or adding themselves as an admin.

### Moderation and reports

Admins and chat admins moderate (`mayModerate`). They do it in any channel they may open, so an admin may moderate a private channel they read by oversight, and a chat admin only the channels they are in or that are open to everyone:

- `POST /channels/:channelId/messages/:messageId/remove` removes anyone's message. It is kept and marked like an author's delete, with the remover as `deleted.by`: members and chat admins lose it from history and get a `removed` frame, and admins keep it in history and get an `updated` frame with it marked. `DELETE /channels/:channelId/messages/:messageId` stays the author's own delete.
- `PUT` and `DELETE /channels/:channelId/messages/:messageId/pin` pin and unpin a message. A pinned message carries `pinned: { at, by }`, and every socket gets the message as an `updated` frame. A second pin keeps the first. Removing a pinned message clears its pin.
- A member gets 403 for each, and a channel the caller may not open answers 404.

Anyone who may open a channel reports a message in it with `POST /channels/:channelId/messages/:messageId/reports`. The report pushes every device of every admin, and of every chat admin who may open the channel, but the reporter's own: "Message reported", "A message in #<channel> was reported.", with no names and no text. It goes out as an urgent message does, `time-sensitive` and on the Android `urgent` channel, through quiet hours and whatever level the person set for the channel. A second report of the same message by the same person, while the first is open, files nothing and pushes no one. `GET /reports` lists the open reports a moderator may see, newest first, with the message as they may see it now: an admin sees one removed since, marked, and a chat admin gets `message: null`. A chat admin sees no report from a channel they may not open. A moderator who wrote the reported message is not told who reported it, on this list or the closed one: the `reporterName` is "a member". `POST /reports/:reportId/close` closes one for everyone, except that the person who wrote the reported message gets 403, so no moderator closes a report about themselves; the released app shows its line for a close that failed. `GET /reports/closed` lists every closed report, newest closed first, with `closedAt`, `closedById` and `closedByName`, the message as the reader may see it now, and an oversight record for a private channel they are not in, as the open list does. Admins only: anyone else gets 403. `GET /me` carries `canModerate`, and the app's Settings shows "Reports" in its Admin section when it is set.

## Reactions and images

A person who may open a channel as a member reacts to any message in it, in announcements too, with one emoji at a time: a `react` or `unreact` frame on the channel's socket. The server answers every socket in the channel with the message's whole reaction set, as a `reactions` frame. An admin who reads a private channel only by oversight cannot react, because oversight is read only.

A member posts an image with `POST /channels/:channelId/images`, a `multipart/form-data` body with one `image` file part, an optional `body` caption, and an optional `teamAnnouncement` or `urgent` part set to `true`. It goes through the same post gate as a text message, those two options included. The caption is held to the text's limit of 4,000 characters, and a longer one answers 400 before the image is kept. The server takes JPEG, PNG, WebP and GIF up to 10 MiB, checks each file's first bytes against its type, takes its metadata out (where and when a photo was taken, the phone, any text in the file, and a second picture or video after the end), keeps it in R2 under `<churchId>/<channelId>/<imageId>`, and posts the message, which every open socket receives. When the channel refuses the post, the server deletes the file. When the call to the channel fails, the server asks it whether a message has the image: with none, the channel stores no message with it any more and the file is deleted, and with no answer the file stays. `GET /channels/:channelId/images/:imageId` serves it to whoever may read the channel's history, admins included, and to no one else. An image stored before the server took the metadata out has it taken out each time it is served. Of a photo's Exif data only the orientation stays, and the picture itself is never drawn again (`apps/server/src/image-metadata.ts`). The image of a deleted message is hidden from members, as the message is.

The Worker binds the bucket `phon-images` as `IMAGES` (`apps/server/wrangler.jsonc`). The bucket has to exist on the Cloudflare account.

### GIFs

The composer's GIF button opens a GIF keyboard, whose search field reads "Search KLIPY", the attribution KLIPY requires. The app searches with `GET /gifs?q=<text>&page=<n>`, open to any current person of the church. While the field is empty it shows KLIPY's trending GIFs, from `GET /gifs/trending?page=<n>`, which the server holds to the same rules as a search, so each opening of the keyboard spends one KLIPY request. An app on a server from before that route shows an empty keyboard. The server asks KLIPY with its own key and fixed parameters: `content_filter=high` (G rated only) and `format_filter=gif` on every request, whatever the app's query says. It answers only allow-listed fields, each GIF's slug, title, a preview file and the file to post, and drops any GIF whose kept strings carry the key. KLIPY also gets a `customer_id`, an ID that stays the same for a person: an HMAC of the church and person IDs under `EMAIL_HASH_KEY`, so it cannot be guessed back to either. A KLIPY failure answers 502 with Phon's own body, and so does a missing `EMAIL_HASH_KEY`, before KLIPY is asked. The app downloads the picked GIF's file from KLIPY's CDN and posts it with `POST /channels/:channelId/images` like any image, so the post gate, the send options and the 10 MiB limit apply as they do to a photo.

GIF search sits behind the `ops_gif_search` flag, a kill switch for the KLIPY quota. While it is off, `GET /gifs` and `GET /gifs/trending` answer 503 with `{ "problem": "turned-off" }` and ask KLIPY nothing. The composer shows no GIF button, and either one answered `turned-off` closes the GIF keyboard and removes the button, with no error. To turn it off, set `FLAG_OPS_GIF_SEARCH` to `false` in `vars` in `apps/server/wrangler.jsonc` and deploy. See Flags below.

### Flags

`apps/server/src/flags.ts` holds the one registry of flags: each flag's name, kind and default, and the wrangler var that holds its value. `apps/server/wrangler.jsonc` sets each var in `vars`, and a missing var, or one that is not a JSON boolean, reads as the flag's default, so a flip is a commit and a deploy. The Worker sends every flag's value to the app as `flags` on `GET /me`, and the app holds no value of its own, so a flag missing there is off. The Vitest suite runs every flag's var at its registry default, and a test that needs another value calls `turnFlag` or `setFlagVar` from `apps/server/test/support/flags.ts`.

An `ops` flag is a kill switch and stays. A `release` flag holds back a feature that is on `main` and not released, and goes once the feature is on for everyone.

| Flag                | Kind      | Default | Var                           | Guards                                           |
| ------------------- | --------- | ------- | ----------------------------- | ------------------------------------------------ |
| `ops_gif_search`    | `ops`     | off     | `FLAG_OPS_GIF_SEARCH`, on     | GIF search, which spends the KLIPY quota         |
| `release_push_taps` | `release` | off     | `FLAG_RELEASE_PUSH_TAPS`, off | A tap on a notification opening what it is about |

### Minimum app version

The app sends its marketing version, the native application version (`version` in `apps/app/app.json` at build time), as the `Phon-App-Version` header on every request to the Worker, signed in or not, and on the channel socket's upgrade. The Worker reads it before any route, the caller limits included. When the header parses as semver and is below `MIN_APP_VERSION`, it answers `426 Upgrade Required` with `{ "problem": "update-required" }`. A request with no header (curl, Planning Center's OAuth redirects), or with one that does not parse as semver, goes on.

`MIN_APP_VERSION` is a wrangler var in `vars` in `apps/server/wrangler.jsonc`, read by `readMinimumAppVersion` in `apps/server/src/flags.ts`. Unset, as it is now, it means no minimum. Raising it is a commit and a deploy, like a flag flip. `apps/server/test/app-version.test.ts` fails when the committed value is set and not semver, since the Worker would read it as no minimum.

The first 426 from any call or from the socket puts the app in one update-required state for the rest of its run, and the root layout shows the update screen in place of every other screen. Its store button opens the listing in `STORE_URLS` (`apps/app/src/update-screen.tsx`); while a platform's URL is empty, as both are until the listings exist, the screen has no button and says to update from the store. To see it locally, run the Worker with a minimum above the app's version:

```sh
pnpm dev:server --var MIN_APP_VERSION:99.0.0
```

## Roster sync

Planning Center Services, and the Groups of the Group types an admin turns on, are the source of truth for who is in which channel. The sync reads with one dedicated Planning Center account per church, the sync account, and never with a volunteer's token: sign-in drops every volunteer token, as above.

### Connecting the sync account

An administrator connects the sync account through the same three-step flow as sign-in, on its own routes:

1. `GET /connect/start?code_challenge&state&nonce` redirects to Planning Center's authorize page with the scopes `openid people services groups` and the redirect URL `<worker origin>/connect/callback`. Services is read now, Groups is for small groups (phon#7), and People is for birthdates (phon#13) and the administrator check.
2. `GET /connect/callback` sends only the `code` and the `state` (or the `error` and the `state`) back to the app at `phon://connect`.
3. `POST /connect` with the code, the verifier and the nonce exchanges the code and answers 204. Only a Planning Center organization administrator may connect or replace a church's sync account: the Worker asks `GET /people/v2/me` with the new access token, and stores the connection only when it answers `site_administrator: true`. Anyone else gets 403 `{ "problem": "not-administrator" }` and nothing is stored, and a failed exchange, or a check Planning Center did not answer, gets 400 `{ "problem": "connect-failed" }` and stores nothing either. The check is one function, `readOrganizationAdministrator` in `apps/server/src/planning-center.ts`.

The sync account's access token, refresh token and expiry stay on the server, in the church's own directory, with the person ID of the administrator who connected it. No token reaches the app. The church is also listed in the `ChurchRegistry` Durable Object, which the sync walks. That redirect URL, `<worker origin>/connect/callback`, has to be registered on the OAuth application alongside the sign-in one.

The app's connect screen (`apps/app/app/connect.tsx`), linked from the sign-in screen as "Connect your church's sync account" and reachable signed out, plays these three steps and saves no session, because connecting the sync account signs no one in.

### What a sync does

A Cron Trigger runs the sync every 15 minutes (`*/15 * * * *` in `apps/server/wrangler.jsonc`), for every connected church in turn. For each church it:

1. Refreshes the sync account's access token when it expires within 5 minutes, and stores the new access and refresh tokens before anything else, because Planning Center issues a new refresh token on every refresh. A refresh Planning Center does not answer within 30 seconds is given up on, and the next call tries again.
2. Reads `GET /services/v2/teams`, then each team's `people` and `team_leaders`, 100 records a page, skipping archived or deleted teams and archived people. A leader counts as a member of their own team. Each person's `birthdate` comes from the same Services person records.
3. Reads `GET /groups/v2/group_types`, then, for each Group type whose sync an admin turned on, its Groups that are not archived (`/groups/v2/group_types/<id>/groups?where[archive_status]=not_archived`) and each Group's `memberships?include=person&fields[Person]=first_name,last_name,child`. A Group leader counts as a member. A Group type that is off is never read past the type list.
4. Reads the birthdate, and whether People marks them a child, of each person in a synced Group who is on no Services team and whom Groups does not mark as a child, from Planning Center People (`GET /people/v2/people/<id>`).
5. Reads the People profile (`GET /people/v2/people/<id>`) of each current admin and chat admin it did not find on a team or in a synced Group, for its `status`, their birthdate, their photo, and whether People marks them a child. It reads the profile of each person who left under 13 and whom it did not find there the same way ("Age rules and birthdates" below).
6. Applies what it read in one transaction, and only once all of it was read. A failed read in steps 2 to 4, a refused refresh or a 429 past the retry limit leaves everything as it was. A failed read in step 5 leaves only that person as they are, their birthdate and photo on file included. When step 2 finds no one on any Services team who may be in Phon, at a church the last sync found people on teams for, the teams are held back: everyone on a team stays on it and stays signed in, and the log names the church. Everything else the sync read still applies, and someone it finds is under 13 or marked as a child still leaves. A sync account that lost its Services access can read empty lists rather than an error, and applying them would sign out every member. The synced Groups are held back the same way when step 3 finds no one in any of them, though the last sync did, except for the people of a Group type whose sync an admin turned off, or one that is gone from a list that still names others, since that explains who is missing. So an admin ends a hold by turning the Group type's sync off. A birthdate Phon stores while a sync is reading (an entry, an approval, or the one Planning Center already holds) is newer than what that sync read, so it stays on file, and a person it took out for being under 13 stays out. The next sync reads after it and applies as usual.

Applying writes one `team` channel per Services team (`team-<team id>`, named and renamed after the team), a `team-leads` channel holding exactly the leaders of every team, and the church-wide channels `general`, `off-topic`, `prayer-requests` and `announcements`, which everyone on any team can open, and so can every admin and chat admin (below). A person removed from a team loses that channel and its history, and any socket they hold on it closes with code 4403. A person on no team any more, and in no synced Group, can no longer sign in, and their sessions stop working. When they return, on a team, in a synced Group or by connecting the church, every session and device from before they left is deleted, so they sign in again and no old phone alerts them. A person who returns by connecting the church has no birthdate and no photo on file, so they are a minor, until the next sync that reads their profile. A socket of theirs whose close was still pending closes then too, even on a channel they are back in. Their row is kept, so the messages they wrote keep their name, but any role they held is not: a person who leaves and later returns on a team or in a synced Group returns as a member, until an admin gives them a role again or they connect the church as an organization administrator. An admin or chat admin is the exception: they stay a current person on no team and in no Group while their Planning Center People profile is active, because church office staff often hold a role without serving on a team. One whose profile is inactive (`status` is `inactive`) or gone leaves like anyone else, whatever their role. Planning Center answers 404 for a profile that is gone: deleted, or merged into another profile, which deletes the one merged away. A 404 counts only while the sync account is still an organization administrator, who can read every profile. Any other answer leaves the person exactly as they are: a refusal, a 429 past the retry limit, a server error, a call that fails, or a body that is not their profile. The sync logs how many it could not read, without who they are. A person whose profile was merged away signs in with the profile they were merged into, which Phon knows as another person, so an admin makes them an admin again, or they connect the church as an organization administrator. Every admin and chat admin counts as serving, whether or not they are on a team and whether or not they are in a synced Group, so they open the church-wide channels as a member and post where their role allows, announcements included. Once an admin makes them a member, the plain member rule applies: they open the church-wide channels only while they serve on a team, a person only in a Group keeps just their small group channels, and the next sync takes out a person on no team and in no Group like anyone else. The age rule still takes out anyone under 13 whatever their role, by the birthdate the sync reads for everyone it keeps: from Services for a person on a team, and from their People profile for a person only in Groups and for an admin or chat admin on no team and in no Group. It takes out anyone that profile marks as a child too. A team gone from Planning Center keeps its channel and history, with no members.

A team or team leads channel opens only while at least three people belong to it, minors included. Someone the age rule drops does not count, since the sync takes them out of every channel. Below three, none of its members lists, reads, opens or posts in it, and no message in it pushes anyone, so a Services team of two, or a church with two team leaders, never becomes a room for two. A channel that drops to two closes for the two who remain, whose sockets close with code 4403, and it opens again with its history when a third person joins. An admin reads it by oversight meanwhile, as they read any team channel they are not in.

### Small groups

Each Group of a Group type whose sync is on gets a `small-group` channel (`group-<group id>`, named and renamed after the Group) holding exactly the Group's members. The channel opens only when the Group has three or more members: below three, none of its members lists or opens it, and a Group that drops to two closes it for the two who remain, whose sockets close with code 4403. A person removed from a Group loses its channel and its history, like a person removed from a team. A Group type turned off, a Group archived, or a Group gone from Planning Center keeps its channel and history, with no members.

A person in a synced Group who serves on no Services team is a current person of the church, so they can sign in, but they see only their small group channels: `general`, `off-topic`, `prayer-requests` and `announcements` are for people who serve. An admin or chat admin in a Group is the exception, since every role holder counts as serving. A person on a team and in a Group sees both, under their Services name.

Group sync is off for every Group type until an admin turns it on, in the app's "Group sync" screen:

- `GET /group-types` lists the church's Group types the latest sync saw, sorted by name, each with `syncEnabled`. A type new to Planning Center starts off, and no type shows before the first sync.
- `PUT /group-types/:groupTypeId/sync` with `{ "enabled": true }` or `{ "enabled": false }` answers 204, or 404 for a type the latest sync did not see. The change takes effect at the next sync, within 15 minutes.
- Only admins may use either route: anyone else, a chat admin included, gets 403.

The sync paces itself from Planning Center's own headers and hard-codes no limit: once `X-PCO-API-Request-Rate-Count` reaches `X-PCO-API-Request-Rate-Limit`, it waits `X-PCO-API-Request-Rate-Period` seconds, and on a 429 it waits `Retry-After` seconds and repeats the call, up to 5 times.

## Age rules and birthdates

The age rule lives once, in `apps/server/src/age.ts`, counted on today's UTC date. The sync skips anyone under 13, and anyone Groups, or a People profile it reads, marks as a child: they are dropped from the people, every team, the team leads and every small group before anything is applied, so they are never synced, cannot sign in, and someone already in Phon whose Planning Center birthdate turns out to be under 13, or whom one of those marks as a child, is taken out on the next sync, live sockets closed, and Phon deletes their birthdate. Connecting the church checks them against Planning Center People again, so it takes them back only once nothing in "Connecting a church" refuses them any more. A person whom a birthdate entered or approved in Phon takes out for being under 13 has it deleted too, and Phon keeps only that they left under 13, so connecting the church does not bring them back until a sync finds them on the roster again, or, for someone on no team and in no synced Group, until it finds an active People profile whose birthdate makes them 13 or older and which does not mark them a child. Each sync does the same with a birthdate under 13 still on file for someone who left, also when it can read nothing from Planning Center. A person with no birthdate on file is a minor, and so is anyone 13 to 17; 18 or older is an adult. A person on a Services team takes the birthdate Services reads, and a person only in small groups the one Planning Center People holds, as does an admin or chat admin on no team and in no Group, so all of them follow the same age rules. The birthdate the sync last read is the one on file, unless Phon stored a newer one while that sync was reading, and none in Planning Center is none in Phon. A Planning Center date before 1900-01-01 counts as none, the same floor a date entered in Phon has, so the person is on the list of people with no birthdate and can enter their own. Each sync also clears such a date already on file, and the synced photo with it, for an admin or chat admin whose profile it could not read too. A date in the future still counts as under 13.

- `GET /me/birthdate` answers the person's `BirthdateStatus`: the birthdate on file, a pending one, and the age group.
- `PUT /me/birthdate` with `{ "birthdate": "YYYY-MM-DD" }` enters the person's own birthdate, only while none is on file (409 otherwise). A date that is not a real calendar date, in the future, or before 1900 answers 400. Before writing an under-18 birthdate or asking an admin to approve an 18+ one, Phon reads the person from Planning Center (`GET /people/v2/people/:id`) with the sync account's token (refreshed first when it is about to expire, never the person's own) and the same 1900-01-01 floor. When Planning Center already holds a birthdate, Phon writes nothing, stores the one Planning Center holds, drops any pending request, applies the age rule (including taking out a person it makes under 13, live sockets closed and the birthdate deleted), and answers 409. Otherwise, a birthdate that makes them 13 to 17 is written to their Planning Center profile at once (`PATCH /people/v2/people/:id`) and stored once Planning Center takes it; one under 13 is written the same way and takes the person out of Phon, which then keeps no birthdate of theirs; and one that makes them 18 or older waits for an admin's approval and pushes a "Birthdate to approve" alert to every admin and to the leaders of the person's Services teams, but to no one inside their quiet hours. A held alert is dropped, as a message's is, and never sent later: an admin finds the request in the list below. On an 18+ entry, a failed read or a church with no sync connection still leaves the request pending because approval reads again before writing. On an under-18 entry or an approval, a failed read or refused write answers 502 and a church with no sync connection 503, and both write nothing. An under-18 entry drops the person's pending request before Planning Center is asked, so it is gone even then, and an approval that has not started its write stops. While an approval is being written, for at most a minute, the person's own entry answers 502 and changes nothing, since Planning Center could take the approval's older date last. That hold is in memory: a restart of the directory, or a slower write, lets an entry through. A failed approval keeps the request.
- `GET /birthdate-requests` lists the pending birthdates, oldest first. `POST /birthdate-requests/:personId/approval` takes `{ "birthdate" }`, the date the admin saw. When the person has entered another since, it answers 409 `{ "problem": "birthdate-changed" }` and changes nothing, and the app shows the new date. An older app sends no body, and its approval takes the date that is waiting. The approval then reads the person from Planning Center first, checks again that the same date is waiting, writes it when Planning Center holds none and stores it (204), or stores the birthdate Planning Center holds, drops the request, applies the age rule the same way as an entry does and answers 409. `DELETE /birthdate-requests/:personId` declines a request, writing nothing. It takes the same body, with the same 409. Admins only, and never their own.
- `GET /people/without-birthdate` lists every current person with no birthdate on file, for admins.

A minor opens fewer channels than an adult (phon#17): announcements while they count as serving, and the team and team leads channels they are a synced member of, once three people belong to the channel. They open no open channel, no small group and no private channel, whatever their role, and an admin's oversight never widens that, so an admin or chat admin with no birthdate on file reads only what any minor reads and creates no channel. A private channel refuses a minor: a create or a member change that names one answers 400 and changes nothing. So that an admin does not pick one, `GET /people` marks each minor `cannotJoinPrivate`, for an admin who may make a private channel only, and the app greys them out. The mark is the same for someone under 18 and for someone with no birthdate on file, and no birthdate or age is sent with it. Only adults count toward the three a small group or a private channel needs, so a Group of two adults and a minor stays closed to everyone. A team or team leads channel counts everyone in it, minors included, so a team of two adults and a minor opens. A pending 18+ birthdate changes nothing until an admin approves it. When a sync takes an adult's birthdate away, or corrects it to 13 to 17, the channels a minor cannot open close to them on that sync, live sockets included. An admin who connects a church Phon has never seen has no birthdate on file until the first sync reads theirs, at most 15 minutes after the sync account is connected, so until then they are a minor.

## Deploying

A production deploy of the Worker is a published GitHub release (phon#45), never a `wrangler deploy` from a laptop. `.github/workflows/release.yml` runs on a published release that is not a pre-release:

1. A first job, which holds no secret, runs `scripts/check-release-tag.mjs`. The tag must be `server-YYYY-MM-DD.N`: the UTC date, then the day's release number from 1, such as `server-2026-12-06.1`, so releases sort by time and need no version bump. The tagged commit must be on `main`. A refused tag or commit fails the job, and nothing deploys.
2. A second job, in the `production` GitHub environment, runs `wrangler deploy` with the commit SHA as the version tag and the release tag as its message, so `wrangler deployments list` names the commit and the release that are live.
3. The same job runs the smoke check, `scripts/smoke-check.mjs`: `GET /health` must name the commit, and `GET /churches` must answer 200 with its list. A new version takes a few seconds to reach every Cloudflare location, so it tries 12 times, 5 seconds apart, then fails naming the check that failed last.

The release workflow and the rollback workflow (Rolling back, below) share the concurrency group `production`: one runs at a time, a running one is never cancelled, and a waiting one keeps its place.

`GET /health` is public, needs no session and counts toward no caller limit. It answers `{ "commit": "<sha>" }` from the version's tag (the `CF_VERSION_METADATA` binding), or `{ "commit": null }` for a version with no tag, such as `wrangler dev`.

To release, publish a release on `main`'s newest commit, with the next free tag for today's UTC date:

```sh
gh release create server-2026-12-06.1 --repo nick-vogel/phon --target main --title server-2026-12-06.1 --generate-notes
```

GitHub holds one secret for this, `CLOUDFLARE_API_TOKEN` in the `production` environment, which the release and rollback workflows both use. It is an Account API token from Cloudflare's "Edit Cloudflare Workers" template, scoped in two parts ([API token templates](https://developers.cloudflare.com/fundamentals/api/reference/template/), [Workers roles and permissions](https://developers.cloudflare.com/workers/authorization/workers/)):

- The template's Workers permissions (Workers Scripts Write and the rest) on phon's account, never on a zone. Workers Scripts Write is Cloudflare's legacy name for the Workers Editor role, which `wrangler deploy` and `wrangler rollback` need.
- Only Workers Routes Write on the phon.chat zone, which a deploy needs for the `api.phon.chat` Custom Domain.

A token whose Workers permissions sit on the zone instead fails the deploy with "No access to the specified service" on `GET /accounts/<id>/workers/services/phon-server`, as the first release's first two attempts did. Move those permissions to the account. The Worker's own secrets never pass through GitHub. They stay in `phon/prod.env` in the private secrets repo and go out with `pnpm secrets:push phon` (see Sign-in). A release whose `wrangler.jsonc` adds a name to `secrets.required` fails at the deploy until that secret is pushed, so push it first. The workflow pins Wrangler to the version `phon/cloudflare.json` in the secrets repo pins, and refuses a lockfile that installs another: bump it there and in both workflows together.

When the smoke check fails, the new version is already live. Read the failed check in the run's log:

- `GET /health` names another commit, or fails: the new version may not have reached every location. Check `curl https://api.phon.chat/health` and `pnpm --filter @phon/server exec wrangler deployments list`. When the list shows the release's commit and `/health` answers it, re-run the failed job, which deploys the same commit again and checks it.
- `GET /churches` fails while `/health` names the commit: the new version is broken. Roll back to the version before it (Rolling back, below), then fix forward with a new release.

### Rolling back

A rollback is a run of `.github/workflows/rollback.yml` (phon#54), not a `wrangler rollback` from a laptop, which would run outside the `production` concurrency group, beside a release. The workflow takes the ID of the Worker version to roll back to. Cloudflare can roll back to any of the Worker's 100 most recent versions.

1. A first job, which holds no secret, refuses a run on a branch, and runs `scripts/check-release-tag.mjs --newest` on the run's own tag: it must be the newest server tag, on `main`. The `production` environment admits only `server-*` tags, so a run on `main` could not deploy anyway, and the newest release's `wrangler.jsonc` names every Durable Object migration production carries.
2. A second job, in the `production` environment, reads the version with `wrangler versions view`, then runs `scripts/check-rollback-target.mjs`. It refuses a version that carries no commit SHA as its tag, which every version a release deploys carries, and a version deployed before the newest Durable Object migration in the run's `wrangler.jsonc` (below). It names the version's commit when it allows it.
3. The same job runs `wrangler rollback` to that version, then the smoke check against the version's commit.

To roll back, find the version a release deployed. `wrangler versions list` shows each recent version's ID, its tag (the commit) and its message (the release tag):

```sh
pnpm --filter @phon/server exec wrangler versions list
```

Roll back no further than `server-2026-12-23.2`. A server from before it sends no client ID back, so the app shows each text message it stored a second time, as not sent, and sending that one again stores it twice.

Then run the workflow on the newest release's tag, which `gh release list --repo nick-vogel/phon --limit 1` shows:

```sh
gh workflow run rollback.yml --repo nick-vogel/phon --ref server-2026-12-06.2 -f version-id=<version-id>
```

Production then runs the older commit until the next release, which returns it to `main`. When the newest server tag never deployed (a pre-release, or a release whose run failed before `wrangler deploy` ran), it can name a migration production never received, and the workflow refuses a rollback Cloudflare would allow: delete that release and its tag, then run it on the release before.

When a bad release broke the workflow or its scripts on its own tag, the workflow cannot run. Then check that no Release or Rollback run is in progress (`gh run list --repo nick-vogel/phon`), and work from an up-to-date `main` in your own checkout. Its `wrangler.jsonc` may hold a migration not yet released, in which case the refusal turns down a rollback Cloudflare would allow. Run the refusal, and only when it allows the version and prints its commit, roll back and smoke-check that commit:

```sh
pnpm --filter @phon/server exec wrangler versions view <version-id> --json > "${TMPDIR:-/tmp}/version.json"
node scripts/check-rollback-target.mjs --version-id <version-id> --version-file "${TMPDIR:-/tmp}/version.json" --config apps/server/wrangler.jsonc
pnpm --filter @phon/server exec wrangler rollback <version-id>
node scripts/smoke-check.mjs --origin https://api.phon.chat --commit <commit>
```

A rollback does not change a resource the Worker binds: Durable Object storage, R2 objects and rate-limit counts stay as the newer version left them, so the older code must read what the newer one wrote. The older version also comes back with the secret values it was deployed with: Wrangler asks before a rollback across a changed secret, and the workflow's Wrangler answers yes, so a rollback across a rotated secret brings the old value back. See Cloudflare's [Rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) and its 2024-06-20 [Workers changelog](https://developers.cloudflare.com/workers/platform/changelog/) entry.

#### The Durable Object migration limit

Cloudflare cannot roll back across a Durable Object migration: once a release has deployed a new entry in `migrations` in `apps/server/wrangler.jsonc`, no version from before it can serve production again ([Rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/), "Bindings"). A release carries the migrations its commit's `wrangler.jsonc` lists, so the refusal reads that file at the version's commit and requires the newest tag of the run's `wrangler.jsonc` in it. Cloudflare would refuse such a rollback itself, and the check refuses it first, naming the migration, before anything changes.

When a bad release carried a migration, the release itself is the oldest version production can return to, so fix forward: a new release that keeps the migration and fixes the code. Never remove or reorder an entry in `migrations` to undo one, since Cloudflare has applied it already. To keep a migration from blocking a later rollback, give it a Worker Preview first (below), and release it on its own: the commit that adds the migration and its class, with no other change, as Cloudflare advises for Durable Object lifecycle changes ([Gradual deployments with Durable Objects](https://developers.cloudflare.com/workers/versions-and-deployments/gradual-deployments/with-durable-objects/)). A later bad release can then roll back to that one.

The refusal reads only the `migrations` array. Should `wrangler.jsonc` move to the `exports` field for Durable Objects, which carries no tags, it refuses every rollback until it learns that field.

## Worker Previews

A risky Worker change runs first on a Worker Preview: the branch's Worker on real Cloudflare, at a URL of its own, with test resources only. Installed apps always call production, so one bad deploy breaks every one of them at once. Give a change a Preview before it merges when it adds or changes a Durable Object migration, or changes the shape of a route the app calls (a route, a request or response body, a socket frame).

`wrangler preview` deploys the Worker's code from the current branch, with the `previews` block of `apps/server/wrangler.jsonc` and none of its top-level bindings. That block binds:

- the three Durable Object classes, in namespaces Cloudflare makes for each Preview, so a Preview starts with no church and its migrations never touch production's storage;
- the bucket `phon-images-preview`, shared by every Preview, never `phon-images`;
- the three caller limits at production's limits, in namespaces of their own;
- the send-email binding, allowed to send only to `previews@phon.chat`, an Email Routing address that forwards to the maintainer;
- `FLAG_OPS_GIF_SEARCH` off, so testing never spends the KLIPY quota.

`apps/server/test/config/previews.test.ts` fails when the block leaves out a binding production declares (the Preview would fail with error 1101 when the Worker reads it), names a production bucket, holds a rate limit to another limit than production's or counts it in a namespace another limit uses, lets email go anywhere but one phon.chat address, or turns GIF search on. A Preview runs no Cron Trigger, so the roster sync never runs there. It holds only the secrets set on it by name (see "Signing in to a Preview" below), so email code sign-in never works there, and Planning Center sign-in works only on the `sign-in` Preview.

To deploy one, from the branch:

```sh
pnpm --filter @phon/server preview --name <preview-name>
```

The `preview` script runs `wrangler preview --ignore-base-config`, so a new Preview takes its settings from `wrangler.jsonc` alone, never from the account's Preview base config in the dashboard. A binding set there would escape the test above, and a secret set there would reach every new Preview. `previews.test.ts` fails when the script drops the flag.

It answers with the Preview URL, `https://<preview-name>-phon-server.<subdomain>.workers.dev`, which always serves the Preview's latest deploy. Running it again with the same name updates that Preview. `preview_urls` in `wrangler.jsonc` serves Previews on `workers.dev`, which sends `X-Robots-Tag: noindex`. Keep the Preview URL out of the repository, since the subdomain is the account's.

To point a Simulator dev build at it, start Expo with the Preview URL as `EXPO_PUBLIC_PHON_API_URL`, and open the app in the iOS Simulator from T3 Code's Device panel. Call Expo directly, not through `pnpm dev:app`: the wrapper's secrets repo file wins over the shell, so it would bundle the local address instead.

```sh
EXPO_PUBLIC_PHON_API_URL=https://<preview-name>-phon-server.<subdomain>.workers.dev pnpm --filter @phon/app exec expo start
```

Delete the Preview once its change has merged or been dropped. Deleting it deletes its Durable Object storage and its secrets. The objects it wrote stay in `phon-images-preview`.

```sh
pnpm --filter @phon/server exec wrangler preview delete --name <preview-name> --skip-confirmation
```

### Signing in to a Preview

A Preview starts with no church, and production's Planning Center OAuth application redirects only to `api.phon.chat`. So a second OAuth application, the test app, holds the Preview's redirect URLs, and one Preview name, `sign-in`, is the only one it knows. A Preview's URL comes from its name alone, so `sign-in` keeps the same URL through every redeploy and after it is deleted and made again.

The test app belongs to the maintainer's own Planning Center account, whose organization holds invented people only. It lives at [api.planningcenteronline.com/oauth/applications](https://api.planningcenteronline.com/oauth/applications) with two callback URLs, `https://sign-in-phon-server.<subdomain>.workers.dev/auth/callback` and `https://sign-in-phon-server.<subdomain>.workers.dev/connect/callback`. An OAuth application holds several callback URLs, and Planning Center redirects only to one of them.

To sign in to a change on a Preview, deploy the branch as `sign-in`, then set the test app's client ID and secret on that Preview alone:

```sh
pnpm --filter @phon/server preview --name sign-in
pnpm --filter @phon/server exec wrangler preview secret put PCO_CLIENT_ID --name sign-in
pnpm --filter @phon/server exec wrangler preview secret put PCO_CLIENT_SECRET --name sign-in
```

Each prompts for its value. A secret set on a Preview carries into every later deploy of it, so a redeploy of `sign-in` needs neither again, until the Preview is deleted. The test app's values never go in the Preview base config, which would hand them to every new Preview, and never on production. Only one branch holds `sign-in` at a time: deploying another branch under that name replaces its code and keeps its storage.

Then point a Simulator dev build at the `sign-in` Preview URL, as above. "Connect your church" makes the maintainer the admin of the Preview's church, and a sign-in after that signs in to it.

## Tests

The server's tests run inside Cloudflare's Vitest integration (`@cloudflare/vitest-plugin`), against the Worker's public surface: its HTTP routes and its WebSockets. Every outgoing fetch goes through one recorder, `apps/server/test/support/network.ts`, which answers only the calls a test stubs and fails the test on any other. The R2 bucket is Miniflare's local simulation: the `IMAGES` binding in `wrangler.jsonc` has no `remote` key, and `apps/server/vitest.config.ts` replaces it with a local bucket in any case, so no test reaches a real one. The configuration tests (`apps/server/test/config/*.test.ts`) and pure unit tests (`apps/server/test/unit/*.test.ts`) run with `node --test` instead, because they read `wrangler.jsonc` with wrangler in Node or test pure server logic without booting Miniflare. Repo, release, and privacy script tests (`scripts/**/*.test.mjs`), and those of the evals (`evals/**/*.test.mjs`), run through `pnpm test:scripts` (and in CI's `test-scripts` job) so default `pnpm test` stays focused on the app and server packages.

The tests run against a test entry, `apps/server/test/support/test-worker.ts`, which accepts seeded test identities and has a seed route. The deployed entry, `apps/server/src/index.ts`, has neither. The sign-in, connect and roster sync tests drive the deployed entry against a fake Planning Center, `apps/server/test/support/planning-center.ts`, fake Services and Groups APIs, `apps/server/test/support/services.ts` and `apps/server/test/support/groups.ts`, which page and throttle the same way through `apps/server/test/support/json-api.ts`, and a fake People API for birthdate reads and writes, `apps/server/test/support/people.ts`. The GIF search tests run against a fake KLIPY, `apps/server/test/support/klipy.ts`, which records every search's query. The roster sync tests run the deployed entry's `scheduled` handler, and assert only on what people can list and open afterwards and on the recorded Planning Center calls. In the fakes and the seed, a person whose fixture names no birthdate has an adult's (`ADULT_BIRTHDATE` in `apps/server/test/support/people.ts`), and `null` is none on file.

The app has two kinds of test, and `pnpm test` runs both. Its plain functions are tested with `node --test`, from `apps/app/test/*.test.ts`. Its router tests run in Jest with the `jest-expo` preset, from `apps/app/test/router/*.test.tsx`: each one starts the real root layout and the real screens with `renderRouter` from `expo-router/testing-library`, through `startApp` in `apps/app/test/router/start-app.ts`, and finds what a person would see. They fake only what the layout and the screens call, all in `apps/app/test/router/fakes.ts`: the device's secure store (empty, so the app starts signed out), the push module, the server (`fetch`, which answers only the routes a test gives it), the Planning Center auth session, the links that reach the running app, and the native alert. The link rewrite in `apps/app/app/+native-intent.ts` also has a `node --test` test, because `renderRouter` hands it a path and never the full `phon://` URL a phone does. To run the router tests alone:

```sh
pnpm --filter @phon/app exec jest
```

The router tests cannot observe a real Planning Center auth session, the Expo development client or a release build. A walk in the Simulator on a development build covers those.

## License

Phon is source-available under the Functional Source License, version 1.1, with Apache 2.0 as its future license (FSL-1.1-ALv2). The full terms are in [LICENSE.md](LICENSE.md). Copyright 2026 NLVogel, LLC.

You can read the code, run it, change it and share it, for any purpose except a competing use. Running Phon for your own church or organization is fine. So is non-commercial education or research, and so is setting it up or supporting it for a church that runs it under these terms.

A competing use is offering Phon, or something built from it, to others as a commercial product or service that does the job Phon does. It is also a competing use to offer one that replaces another NLVogel, LLC product built on Phon, if that product exists when the version of Phon is published. You cannot host a copy of Phon and charge churches for it.

Two years after each version of Phon is published, that version is also yours under the Apache License, Version 2.0, with no competing-use limit.

FSL is not an OSI-approved open source license. Phon takes no outside code contributions for now.
