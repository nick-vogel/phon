import {
  Chat,
  type ChatHandle,
  type IMessage,
  type MessageMenuItem,
  type PickedAttachment,
  Send,
  type SendProps,
} from '@kesha-antonov/react-native-chat'
import type { Gif, Member, Message } from '@phon/api-types'
import * as Crypto from 'expo-crypto'
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router'
import Bell from 'lucide-react-native/icons/bell'
import Info from 'lucide-react-native/icons/info'
import WifiOff from 'lucide-react-native/icons/wifi-off'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Alert, AppState, StyleSheet, Text, View } from 'react-native'
import { type ChannelSocket, openChannelSocket } from '../../src/api/channel-socket'
import {
  channelsChanged,
  deleteMessage,
  getChannelPeople,
  getHistory,
  getMe,
  markRead,
  pinMessage,
  removeMessage as removeOnServer,
  reportMessage,
  ServerError,
  unpinMessage,
} from '../../src/api/client'
import { keptImage, localGif, localImage, sendImage } from '../../src/api/images'
import { channelClosed } from '../../src/channel-close'
import {
  applyReactions,
  type ChannelChatMessage,
  channelNames,
  emptyFrameRecord,
  type HistoryReads,
  hasReacted,
  historyReads,
  type MessageMenuAction,
  memberReads,
  mergeHistory,
  mergeMessages,
  messageMenuActions,
  peopleReads,
  recordFrame,
  removeMessage,
  type Schedule,
  toChatMessages,
  unnamedAuthors,
} from '../../src/channel-messages'
import { reconnects } from '../../src/channel-reconnect'
import {
  hideTime,
  renderChannelAvatar,
  renderChannelBubble,
  renderMessageMarks,
} from '../../src/chat-bubbles'
import {
  ComposerNotice,
  chatIcons,
  chatLabels,
  SendOptions,
  sendButtonProps,
} from '../../src/chat-composer'
import { reactionsDisplay } from '../../src/chat-reactions'
import { composerArea } from '../../src/composer-area'
import { GifPicker } from '../../src/gif-picker'
import { imagePickers } from '../../src/image-picker'
import {
  completeMention,
  type MentionablePerson,
  MentionSuggestions,
  mentionedIds,
  mentionPicked,
  mentionQuery,
  mentionSuggestions,
} from '../../src/mention-completion'
import { isTooLong, TOO_LONG_NOTICE } from '../../src/message-limit'
import {
  type ChannelFacts,
  type ChannelNotice,
  noticeBanners,
  OPENING_FACTS,
} from '../../src/notice-banner'
import {
  discard,
  notSent,
  type PendingSend,
  pendingChatMessages,
  sendingAgain,
  sendWaitMs,
  settleByFrame,
  settleByHistory,
  socketDropped,
} from '../../src/pending-sends'
import { PHOTO_VIEWABILITY, photoQueue } from '../../src/photo-queue'
import { reactorNames } from '../../src/reaction-pills'
import { ReactorsSheet } from '../../src/reactors-sheet'
import { READ_MARKER_VIEWABILITY, type ReadMarks, readMarks } from '../../src/read-marker'
import type { ThemeTokens } from '../../src/theme/theme'
import { useTheme } from '../../src/theme/use-theme'
import { Banner } from '../../src/ui/banner'
import { HeaderIconButton } from '../../src/ui/header-icon-button'
import {
  type ReactionTry,
  reactionRefused,
  reactionsLost,
  settleReactions,
  tried,
  withUnsentReactions,
} from '../../src/unsent-reactions'

type Access = 'open' | 'unavailable' | 'not-signed-in'

/**
 * One channel: its history, its live messages, and the composer. It shows what the server sends
 * and decides nothing: a message appears when the server's `message` frame for it arrives, goes
 * when its `removed` frame does, and is replaced by an `updated` frame. Its reactions change when
 * a `reactions` frame arrives, and a posted image shows once it is downloaded. A socket that drops
 * is opened again by itself, and the screen catches up on what was sent while it was down; the
 * Reconnect button and the app coming back to the foreground skip the wait, and take again a read
 * that failed while the socket stayed open, which shows Reconnect too. What is true now shows as a
 * banner just above the composer (`src/notice-banner.ts`), which rises with the keyboard, and any
 * other notice under it. When the server closes
 * the socket because the person was taken out of the channel, the screen empties and shows the
 * channel as not available, and tries no more. As messages come on screen, the newest of them is
 * sent as the member's read marker (`src/read-marker.ts`), except to an admin reading by oversight.
 *
 * A message the member sends shows at once, marked as sending, until the server's answer for it
 * arrives by its client ID (`src/pending-sends.ts`): the stored message takes its place, and an
 * error marks it not sent. One whose socket drops, or whose answer does not come within
 * `sendWaitMs`, shows as not sent, with its text, and the history read on the reconnect settles it
 * when the server stored it after all. A connection found dead as the app comes back leaves it that
 * wait. A not-sent message can be sent again, with the same client ID, so the server stores it once,
 * or discarded. Pending sends stay while the screen is mounted.
 * A reaction that was not sent shows as not sent on its pill, and a tap on it sends it again.
 */
export default function ChannelScreen() {
  const { channelId, name, canPost, oversight, leads, messageId } = useLocalSearchParams<{
    channelId: string
    name?: string
    canPost?: string
    oversight?: string
    leads?: string
    messageId?: string
  }>()
  // The server's answer, passed on by the channel list. Only an explicit "false" makes it
  // read-only: the server refuses a send it does not take anyway.
  const readOnly = canPost === 'false'
  const overseeing = oversight === 'true'
  // The channel list passes the server's word that this person leads the channel's team.
  const leadsTeam = leads === 'true'
  const navigation = useNavigation()
  const router = useRouter()
  // The chat library follows the stored appearance choice, not only the phone's scheme.
  const theme = useTheme()
  const styles = useMemo(() => screenStyles(theme.tokens), [theme.tokens])
  const [me, setMe] = useState<Member | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  // The member's sends the server has not stored yet, oldest first. Not cleared on focus, so a
  // message not sent is still there after a look at another screen.
  const [pending, setPending] = useState<readonly PendingSend[]>([])
  // The member's person ID, for the socket's frames to tell the member's own message apart.
  const meId = useRef<string | null>(null)
  // What cancels each send's wait for its answer, cleared when the screen goes.
  const sendWaits = useRef(new Set<() => void>())
  // The member's reactions the server has not answered yet, or that were not sent. Kept like the
  // pending sends.
  const [reactionTries, setReactionTries] = useState<readonly ReactionTry[]>([])
  const [access, setAccess] = useState<Access>('open')
  // The connection and the reads as they are now, and the latest notice about anything else.
  const [facts, setFacts] = useState<ChannelFacts>(OPENING_FACTS)
  const [notice, setNotice] = useState<ChannelNotice | null>(null)
  const [socket, setSocket] = useState<ChannelSocket | null>(null)
  // What Reconnect does: connect now, and take again a read that failed while the socket was open.
  const retryRef = useRef<(() => void) | null>(null)
  // The composer's text, and the people picked from the @mention list, by person ID, with the name
  // inserted for each. Only those whose `@<name>` is still in the text go with the message. A new
  // focus leaves both, and the two choices below, as they are, so a message not sent yet is still
  // there after a look at Alerts. Another channel opens in a screen of its own, which starts empty.
  const [draft, setDraft] = useState('')
  const [picked, setPicked] = useState<ReadonlyMap<string, string>>(new Map())
  const [people, setPeople] = useState<MentionablePerson[]>([])
  // The same list by person ID, which names each message's author: null until a read of it answers
  // in this opening, and while it fails. An author it does not name has the list read again, once
  // per author per opening, through `rereadPeople`, which the opening sets and clears. The
  // history's reads in this opening name the authors the list leaves out (`channelNames`).
  const [listNames, setListNames] = useState<ReadonlyMap<string, string> | null>(null)
  const [historyAuthors, setHistoryAuthors] = useState<ReadonlyMap<string, string>>(new Map())
  // Each author's photo URL, or null, by person ID, from the history's reads and the live messages
  // in this opening: the people list carries none. The latest wins, so a photo a roster sync changed
  // shows on it.
  const [avatars, setAvatars] = useState<ReadonlyMap<string, string | null>>(new Map())
  const askedAuthors = useRef(new Set<string>())
  const rereadPeople = useRef<(() => void) | null>(null)
  // This opening's read marker, which the opening sets and clears, for the list's viewability
  // handler to send the rows on screen to.
  const readMarker = useRef<ReadMarks | null>(null)
  // What the next send asks to be. The server decides whether either is allowed, and its error
  // frame shows as the notice when not. Both reset after a send, an image pick or a GIF.
  const [asTeamAnnouncement, setAsTeamAnnouncement] = useState(false)
  const [asUrgent, setAsUrgent] = useState(false)
  // Each message image on the device, by image ID, and what gets them there.
  const [localImages, setLocalImages] = useState<ReadonlyMap<string, string>>(new Map())
  const [photos] = useState(() =>
    photoQueue({
      kept: keptImage,
      download: (message) =>
        localImage(message.channelId, message.image, message.authorId === meId.current),
      show: (uris) => setLocalImages((current) => new Map([...current, ...uris])),
      schedule,
    }),
  )
  // The GIF keyboard's sheet is open.
  const [choosingGif, setChoosingGif] = useState(false)
  // The message whose who-reacted sheet is open, by message ID, or null when none is.
  const [reactorsOf, setReactorsOf] = useState<string | null>(null)

  useLayoutEffect(() => {
    navigation.setOptions({
      title: name ? `# ${name}` : `# ${channelId}`,
      // An admin reading by oversight gets no alerts from the channel, so has nothing to set.
      headerRight: overseeing
        ? undefined
        : () => (
            <HeaderIconButton
              icon={Bell}
              label="Alerts"
              onPress={() =>
                router.navigate({
                  pathname: '/channel-alerts',
                  params: { channelId, name: name ?? channelId },
                })
              }
            />
          ),
    })
  }, [navigation, router, name, channelId, overseeing])

  useFocusEffect(
    useCallback(() => {
      let left = false
      // The server took the person out of the channel. A read still in flight is dropped, so the
      // emptied screen stays empty and stays not available.
      let evicted = false
      setMessages([])
      setAccess('open')
      setNotice(null)
      setChoosingGif(false)
      setListNames(null)
      setHistoryAuthors(new Map())
      setAvatars(new Map())
      askedAuthors.current = new Set()
      photos.start()

      // What this opening knows of its connection and its reads, held across its reconnects. Kept
      // here as well as in state, so an event reads what the event before it left.
      let known = OPENING_FACTS
      const learn = (change: Partial<ChannelFacts>) => {
        known = { ...known, ...change }
        setFacts(known)
      }
      learn({})

      // A dropped socket is opened again by itself, after a wait that grows with each try. The
      // channel refusing the person is not a drop, so it ends the tries for good.
      const reconnect = reconnects({ connect: () => connect(), schedule })

      // For a person taken out of the channel: the next focus shows the composer until a read is
      // refused, and it must not show what they wrote here before.
      const emptyComposer = () => {
        setDraft('')
        setPicked(new Map())
        setAsTeamAnnouncement(false)
        setAsUrgent(false)
      }

      const failed = (error: unknown) => {
        if (left || evicted) return
        if (error instanceof ServerError && error.problem === 'not-found') {
          reconnect.stop()
          photos.stop()
          emptyComposer()
          setAccess('unavailable')
        } else if (error instanceof ServerError && error.problem === 'not-signed-in') {
          reconnect.stop()
          photos.stop()
          setAccess('not-signed-in')
        } else {
          stillFailing()
        }
      }

      const member = memberReads({
        read: getMe,
        apply(found) {
          if (left) return
          meId.current = found.personId
          setMe(found)
          learn({ memberFailing: false })
        },
        failed,
      })

      let current: { live: ChannelSocket; history: HistoryReads } | null = null

      // The live socket is open, as its own events say.
      let connected = false

      // A read failed. An older read that fails while a newer one is in flight says nothing yet.
      // The history failing during a drop is the drop's to say, on a channel that is loaded.
      const stillFailing = () => {
        if (member.failing()) learn({ memberFailing: true })
        if (current?.history.failing() && (connected || !known.historyLoaded)) {
          learn({ historyFailing: true })
        }
      }

      // Opens one socket and reads the history for it. The history is read once the socket is
      // open: the server stores a message before it broadcasts it, so a message stored before the
      // read is in the history and one stored after the socket was accepted comes as a frame. The
      // history can still answer after frames that are newer than its copy, so what the socket
      // delivered wins over the history's copy. A socket that never connects still loads the
      // history when it closes, and one whose upgrade is held loads it after historyFallbackMs,
      // then again once it opens. A reconnect keeps the messages on screen: its read brings in
      // what was sent while the socket was down and takes off what went, and the dropped socket's
      // reads are stopped, since they would merge against that socket's frames.
      const connect = () => {
        current?.history.stop()
        current?.live.close()
        let delivered = emptyFrameRecord()
        const history = historyReads({
          read: () => getHistory(channelId),
          apply(read) {
            if (left || evicted) return
            setMessages((shown) => mergeHistory(shown, read.messages, delivered))
            setPending((sends) => settleByHistory(sends, read.messages, meId.current))
            setHistoryAuthors((named) => {
              const next = new Map(named)
              for (const { personId, name } of read.authors) next.set(personId, name)
              return next
            })
            setAvatars((photos) => {
              const next = new Map(photos)
              for (const { personId, avatar } of read.authors) next.set(personId, avatar ?? null)
              return next
            })
            learn({ historyLoaded: true, historyFailing: history.failing() })
          },
          failed,
          schedule,
          failing: known.historyFailing,
        })

        const live = openChannelSocket(channelId, {
          onOpen() {
            if (left) return
            reconnect.opened()
            history.opened()
            connected = true
            learn({ dropped: null })
            setNotice((shown) => (shown?.offline ? null : shown))
            member.retry()
          },
          onFrame(frame) {
            if (left) return
            delivered = recordFrame(delivered, frame)
            setPending((sends) => settleByFrame(sends, frame, meId.current))
            if (frame.type === 'message' && frame.authorAvatar !== undefined) {
              const { message, authorAvatar } = frame
              setAvatars((photos) => new Map(photos).set(message.authorId, authorAvatar))
            }
            if (frame.type === 'message' || frame.type === 'updated') {
              setMessages((shown) => mergeMessages(shown, [frame.message]))
            } else if (frame.type === 'removed') {
              setMessages((shown) => removeMessage(shown, frame.messageId))
            } else if (frame.type === 'reactions') {
              setMessages((shown) => applyReactions(shown, frame.messageId, frame.reactions))
            } else if (frame.clientId !== undefined) {
              setNotice({ text: frame.reason, clientId: frame.clientId })
            } else {
              setNotice({ text: frame.reason, untilNextTry: true })
              setReactionTries(reactionRefused)
            }
          },
          onClose(opened, code, checkingReturn) {
            if (left) return
            connected = false
            const closed = channelClosed(opened, code)
            if (closed.outcome === 'evicted') {
              evicted = true
              reconnect.stop()
              history.stop()
              marks?.stop()
              readMarker.current = null
              photos.stop()
              setMessages([])
              setPending([])
              setReactionTries([])
              emptyComposer()
              setPeople([])
              setListNames(null)
              setHistoryAuthors(new Map())
              setAvatars(new Map())
              peopleList.stop()
              rereadPeople.current = null
              setAccess('unavailable')
              setSocket(null)
              channelsChanged()
              return
            }
            if (!opened) history.neverOpened()
            // The reconnect's history read settles each send the server stored before the drop.
            setPending((sends) => socketDropped(sends, checkingReturn))
            setReactionTries(reactionsLost)
            learn({ dropped: closed.notice })
            // The drop takes the place of an older notice, but a send refused for want of a
            // connection stays true through every try that fails.
            setNotice((shown) => (shown?.offline ? shown : null))
            reconnect.dropped()
          },
        })
        current = { live, history }
        setSocket(live)
      }
      connect()

      // A dropped socket connects now instead of waiting. A socket that stays open reads nothing
      // again by itself, so a read that failed under it is taken again here.
      const retry = () => {
        reconnect.now()
        current?.history.retry()
        member.retry()
      }
      retryRef.current = retry

      // The read marker of this opening. An admin reading by oversight sends none: the server
      // keeps no marker for them. Each marker the server took reloads the channel list, which
      // stays mounted under this screen, so the icon's badge follows the read.
      const marks = overseeing
        ? null
        : readMarks({ send: (id) => markRead(channelId, id), read: () => channelsChanged() })
      marks?.active(AppState.currentState === 'active')
      readMarker.current = marks

      // A phone that slept with the channel open tries again at once when it wakes, rather than
      // waiting out the rest of the wait.
      const foreground = AppState.addEventListener('change', (state) => {
        // A message that comes on screen while the phone is locked waits until it is unlocked.
        marks?.active(state === 'active')
        if (state === 'active') retry()
        if (state === 'active') current?.live.wake()
      })

      // Without the list there is no completion, and a message still sends as typed. A failed read
      // is taken again until one answers, and keeps what an earlier read of this opening gave.
      let listed = false
      const peopleList = peopleReads({
        read: () => getChannelPeople(channelId),
        // Leaving and eviction both stop the reads, so neither an answer nor a failure lands after.
        apply(list) {
          listed = true
          setPeople(list.people)
          setListNames(new Map(list.people.map(({ personId, name }) => [personId, name])))
        },
        failed() {
          if (!listed) setPeople([])
        },
        schedule,
      })
      rereadPeople.current = peopleList.again

      return () => {
        left = true
        reconnect.stop()
        retryRef.current = null
        rereadPeople.current = null
        foreground.remove()
        marks?.stop()
        readMarker.current = null
        photos.stop()
        peopleList.stop()
        current?.history.stop()
        current?.live.close()
        setPending((sends) => notSent(sends))
        setReactionTries(reactionsLost)
        setSocket(null)
      }
    }, [channelId, overseeing, photos]),
  )

  // A tap on a notification leads to its message, once: `listProps` below opens the list there, and
  // this highlights it, or moves an open channel to it. The library's list takes no scroll until it
  // is ready, and one asked for sooner loses to its own opening scroll. A message that is gone never
  // loads, and the channel stays at its newest.
  const chat = useRef<ChatHandle>(null)
  const listReady = useRef(false)
  const openAt = useRef<string | null>(null)
  const loadedIds = useRef<ReadonlySet<string>>(new Set())
  const openAtMessage = useCallback(() => {
    const target = openAt.current
    if (target === null || !listReady.current || !loadedIds.current.has(target)) return
    openAt.current = null
    chat.current?.scrollToMessage(target, { animated: false, isHighlighted: true })
  }, [])
  // On an iPhone a sheet stays over whatever opens behind it, so a tap that leads to another screen,
  // or to another message here, closes the ones this channel has open.
  const closeSheets = useCallback(() => {
    setChoosingGif(false)
    setReactorsOf(null)
  }, [])
  useFocusEffect(useCallback(() => closeSheets, [closeSheets]))
  // The message the person was led to before they left the screen. Coming back is a new opening of
  // the channel, at its newest.
  const [ledTo, setLedTo] = useState<string>()
  useFocusEffect(
    useCallback(
      () => () => {
        if (openAt.current === null) setLedTo(messageId)
      },
      [messageId],
    ),
  )
  useEffect(() => {
    if (messageId !== undefined) closeSheets()
    openAt.current = messageId ?? null
    openAtMessage()
  }, [messageId, openAtMessage, closeSheets])
  useEffect(() => {
    loadedIds.current = new Set(messages.map(({ id }) => id))
    openAtMessage()
  }, [messages, openAtMessage])

  // The rows on screen, as the list reports them after each change: the read marker sends the
  // newest message among them. The list reports a new message in the commit that adds it, before
  // this screen's effects run, so each row's own ID and send time go, not a lookup in `messages`.
  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: { item?: IMessage }[] }) => {
      const rows: IMessage[] = []
      for (const token of viewableItems) {
        // A pending send is no message of the server's, so it is never a read marker.
        const item = token.item as ChannelChatMessage | undefined
        if (item !== undefined && item.delivery === undefined) rows.push(item)
      }
      readMarker.current?.seen(rows)
    },
    [],
  )

  // The photos of the rows on screen go next (`src/photo-queue.ts`).
  const onPhotoRowsChanged = useCallback(
    ({ viewableItems }: { viewableItems: { item?: IMessage }[] }) =>
      photos.onScreen(viewableItems.map(({ item }) => String(item?._id))),
    [photos],
  )
  useEffect(() => {
    photos.update(messages, messageId === ledTo ? undefined : messageId)
  }, [photos, messages, messageId, ledTo])

  const names = useMemo(() => channelNames(listNames, historyAuthors), [listNames, historyAuthors])

  // An author or a reactor the people list does not name, such as a person the roster sync added
  // after the list was read, reads the list again, once per person per opening.
  useEffect(() => {
    if (me === null) return
    const authors = unnamedAuthors(messages, names, me, askedAuthors.current)
    if (authors.length === 0) return
    for (const author of authors) askedAuthors.current.add(author)
    rereadPeople.current?.()
  }, [messages, names, me])

  useEffect(() => {
    if (me === null) return
    setPending((sends) => settleByHistory(sends, messages, me.personId))
    setReactionTries((tries) => settleReactions(tries, messages, me.personId))
  }, [me, messages])

  const chatMessages = useMemo(
    () =>
      me === null
        ? []
        : [
            ...pendingChatMessages(pending, me),
            ...withUnsentReactions(
              toChatMessages(messages, me, names, localImages, avatars),
              reactionTries,
              me.personId,
            ),
          ],
    [pending, reactionTries, messages, me, names, localImages, avatars],
  )

  // The row of the message a tapped notification names. The library takes the messages newest first
  // and draws the newest last. The newest needs no row: the list opens there, and follows its end.
  const newerThanTarget = chatMessages.findIndex(({ _id }) => String(_id) === messageId)
  const openAtRow =
    newerThanTarget > 0 && messageId !== ledTo ? chatMessages.length - 1 - newerThanTarget : null
  // The list draws its first rows at that message, so the newer ones are never on screen, and never
  // marked read, on the way there. The viewability config's own `id` keeps these rows apart from the
  // chat library's pair (READ_MARKER_VIEWABILITY), and the photo queue's pair has an `id` of its own.
  // The library takes either one handler or these pairs, and reads the pairs once, at its mount, so
  // both handlers keep their identity.
  const listProps = useMemo(
    () => ({
      viewabilityConfigCallbackPairs: [
        { viewabilityConfig: READ_MARKER_VIEWABILITY, onViewableItemsChanged },
        { viewabilityConfig: PHOTO_VIEWABILITY, onViewableItemsChanged: onPhotoRowsChanged },
      ],
      onReady: () => {
        listReady.current = true
        openAtMessage()
      },
      ...(openAtRow === null
        ? null
        : {
            initialScrollAtEnd: false,
            initialScrollIndex: { index: openAtRow, viewPosition: 0.5 },
          }),
    }),
    [onViewableItemsChanged, onPhotoRowsChanged, openAtMessage, openAtRow],
  )

  // Cancels every send's wait once the screen goes.
  useEffect(() => {
    const waits = sendWaits.current
    return () => {
      for (const cancel of waits) cancel()
      waits.clear()
    }
  }, [])

  // Sends one pending send's try on the socket, and marks it not sent when the socket is not open
  // or no answer comes within the wait. Answers whether the socket took it.
  const sendOnSocket = useCallback(
    (send: PendingSend): boolean => {
      const taken =
        socket?.send(send.body, {
          mentions: send.mentions,
          teamAnnouncement: send.teamAnnouncement,
          urgent: send.urgent,
          clientId: send.clientId,
        }) === true
      if (!taken) {
        setPending((sends) => notSent(sends, send.clientId))
        setNotice({
          text: 'Not connected. The message was not sent.',
          offline: true,
          clientId: send.clientId,
        })
        return false
      }
      setNotice(withoutLastRefusal)
      const timer = setTimeout(() => {
        sendWaits.current.delete(cancel)
        setPending((sends) => notSent(sends, send.clientId, send.attempt))
      }, sendWaitMs)
      const cancel = () => clearTimeout(timer)
      sendWaits.current.add(cancel)
      return true
    },
    [socket],
  )
  const user = useMemo(() => (me === null ? undefined : { _id: me.personId, name: me.name }), [me])

  // The chat library clears the composer before it calls `onSend`, so a send the socket cannot
  // take is refused here, at the button, and the typed text stays in the composer. A text past the
  // limit is not handed to the button, which then disables itself as with nothing to send, while
  // the field keeps it and the footer's banner says why.
  const renderSend = useCallback(
    (props: SendProps<IMessage>) => (
      <Send
        {...props}
        text={isTooLong(props.text ?? '') ? '' : props.text}
        // Always shown, so the field keeps its place (phon#5). The library (7.2.0) then disables it
        // with nothing to send, as `test/router/channel-composer.test.tsx` checks.
        isSendButtonAlwaysVisible
        sendButtonProps={sendButtonProps}
        onSend={(message, shouldResetInputToolbar) => {
          if (socket?.isOpen() !== true) {
            setNotice({ text: 'Not connected. The message was not sent.', offline: true })
            return
          }
          props.onSend?.(message, shouldResetInputToolbar)
        }}
      />
    ),
    [socket],
  )

  const onSend = useCallback(
    (outgoing: IMessage[]) => {
      // One send frame per message, each with its own client ID. It shows as pending until the
      // server stores it and sends it back to every socket, this one included, with the ID. The
      // server decides who the mentions alert.
      for (const message of outgoing) {
        const send: PendingSend = {
          clientId: Crypto.randomUUID(),
          body: message.text,
          mentions: mentionedIds(message.text, picked),
          teamAnnouncement: asTeamAnnouncement,
          urgent: asUrgent,
          sentAt: Date.now(),
          state: 'sending',
          attempt: 1,
        }
        setPending((sends) => [...sends, send])
        sendOnSocket(send)
      }
      setPicked(new Map())
      setAsTeamAnnouncement(false)
      setAsUrgent(false)
    },
    [sendOnSocket, picked, asTeamAnnouncement, asUrgent],
  )

  // Sends a not-sent message again with its client ID, so the server stores it once even when it
  // stored the earlier try and its answer was lost.
  const sendAgain = useCallback(
    (clientId: string) => {
      const send = pending.find((candidate) => candidate.clientId === clientId)
      if (send === undefined || send.state !== 'not-sent') return
      if (socket?.isOpen() !== true) {
        setNotice({ text: 'Not connected. The message was not sent.', offline: true, clientId })
        return
      }
      setNotice((shown) => (shown?.clientId === clientId ? null : shown))
      setPending((sends) => sendingAgain(sends, clientId))
      sendOnSocket({ ...send, state: 'sending', attempt: send.attempt + 1 })
    },
    [pending, socket, sendOnSocket],
  )

  const query = mentionPicked(draft, picked) ? null : mentionQuery(draft)
  const suggestions = useMemo(
    () => (query === null ? [] : mentionSuggestions(people, query, me?.personId ?? null)),
    [people, query, me],
  )
  // The composer, with the options this person is offered, or why they cannot post, as the
  // server said: a team announcement where they lead the team, and urgent when their role may.
  const canMarkUrgent = me?.canMarkUrgent === true
  const area = useMemo(
    () => composerArea({ overseeing, readOnly, leadsTeam, canMarkUrgent }),
    [overseeing, readOnly, leadsTeam, canMarkUrgent],
  )
  const composing = area.kind === 'compose'
  // The server sends each flag on `GET /me` (phon#49), and a missing one is off. A search answered
  // turned off also ends GIF search here, since the flag can go off after `GET /me` was read.
  const [gifsTurnedOff, setGifsTurnedOff] = useState(false)
  const searchingGifs = composing && me?.flags?.ops_gif_search === true && !gifsTurnedOff
  const openGif = useCallback(() => setChoosingGif(true), [])
  const turnOffGifs = useCallback(() => {
    setChoosingGif(false)
    setGifsTurnedOff(true)
  }, [])
  const toggleTeamAnnouncement = useCallback(() => setAsTeamAnnouncement((on) => !on), [])
  const toggleUrgent = useCallback(() => setAsUrgent((on) => !on), [])
  const banners = useMemo(() => noticeBanners(facts, notice, pending), [facts, notice, pending])
  const tooLong = isTooLong(draft)
  const reconnectNow = useCallback(() => retryRef.current?.(), [])
  const renderChatFooter = useCallback(
    () => (
      <>
        {banners.map((banner) => (
          <Banner
            key={banner.tone}
            icon={banner.tone === 'connection' ? WifiOff : Info}
            text={banner.text}
            action={banner.reconnect ? { label: 'Reconnect', onPress: reconnectNow } : undefined}
          />
        ))}
        {tooLong && composing && <Banner icon={Info} text={TOO_LONG_NOTICE} />}
        <MentionSuggestions
          suggestions={suggestions}
          onPick={(person) => {
            setDraft((current) => completeMention(current, person))
            setPicked((current) => new Map(current).set(person.personId, person.name))
          }}
        />
        <SendOptions
          area={area}
          teamAnnouncement={asTeamAnnouncement}
          urgent={asUrgent}
          onToggleTeamAnnouncement={toggleTeamAnnouncement}
          onToggleUrgent={toggleUrgent}
        />
      </>
    ),
    [
      banners,
      tooLong,
      composing,
      reconnectNow,
      suggestions,
      area,
      asTeamAnnouncement,
      asUrgent,
      toggleTeamAnnouncement,
      toggleUrgent,
    ],
  )

  // A tap on an emoji takes the person's reaction off when the server already lists them under it,
  // and adds it otherwise. Nothing changes here: the server's `reactions` frame does that. Under
  // oversight nothing is sent, whatever reached here: the pills are disabled there as well.
  const onReactionPress = useCallback(
    (message: ChannelChatMessage, emoji: string) => {
      if (me === null || overseeing) return
      const shown = messages.find((candidate) => candidate.id === String(message._id))
      if (shown === undefined) return
      const wanted = !hasReacted(shown, me.personId, emoji)
      const sent =
        (wanted ? socket?.react(shown.id, emoji) : socket?.unreact(shown.id, emoji)) === true
      setReactionTries((tries) =>
        tried(tries, {
          messageId: shown.id,
          emoji,
          wanted,
          state: sent ? 'sending' : 'not-sent',
        }),
      )
      setNotice((current) =>
        sent
          ? withoutLastRefusal(current)
          : { text: 'Not connected. The reaction was not sent.', offline: true },
      )
    },
    [me, messages, socket, overseeing],
  )

  // Uploads each picked image in turn, the caption and the send options with the first, and sends
  // nothing itself: the library is told `null`, and each message shows when the server's `message`
  // frame arrives. The options reset after a pick, as after a send. The library's menu has a caption
  // field only with its photo grid, which `attachments` turns off, so the caption is always empty.
  // Turning the grid on needs the message limit checked here first, with the caption kept.
  const onPick = useCallback(
    (attachments: PickedAttachment[], { caption }: { caption: string }) => {
      const images = attachments.flatMap((attachment) =>
        attachment.type === 'image' ? [attachment] : [],
      )
      const asked = { teamAnnouncement: asTeamAnnouncement, urgent: asUrgent }
      const plain = { teamAnnouncement: false, urgent: false }
      setAsTeamAnnouncement(false)
      setAsUrgent(false)
      void (async () => {
        for (const [index, image] of images.entries()) {
          try {
            await sendImage(
              channelId,
              image,
              index === 0 ? caption : '',
              index === 0 ? asked : plain,
            )
          } catch (error) {
            setNotice({ text: uploadRefusal(error) })
            return
          }
        }
      })()
      return null
    },
    [channelId, asTeamAnnouncement, asUrgent],
  )
  // Posts a GIF picked from the GIF keyboard the way a picked photo is posted: downloaded from
  // KLIPY's CDN, then uploaded as an image with the send options, which then reset. Nothing is
  // appended here: the message shows when the server's `message` frame arrives.
  const onPickGif = useCallback(
    (gif: Gif) => {
      const asked = { teamAnnouncement: asTeamAnnouncement, urgent: asUrgent }
      setAsTeamAnnouncement(false)
      setAsUrgent(false)
      void (async () => {
        try {
          const uri = await localGif(gif)
          await sendImage(channelId, { uri }, '', asked)
        } catch (error) {
          setNotice({ text: uploadRefusal(error) })
        }
      })()
    },
    [channelId, asTeamAnnouncement, asUrgent],
  )
  const attachments = useMemo(
    () =>
      composing
        ? {
            tabs: ['gallery' as const, 'camera' as const],
            isGalleryGridEnabled: false,
            pickers: imagePickers,
            onPick,
          }
        : false,
    [composing, onPick],
  )
  // A long press on a pill, or its screen-reader action, opens the who-reacted sheet.
  const onShowReactors = useCallback((message: ChannelChatMessage) => {
    setReactorsOf(String(message._id))
  }, [])
  // The sheet lists the message's reactions as the screen holds them now, so a `reactions` frame
  // that arrives while it is open changes it. It closes when the message goes, is marked deleted
  // (which only an admin still sees), or has no reactions.
  const reactors = useMemo(() => {
    if (reactorsOf === null || me === null) return null
    const shown = messages.find((candidate) => candidate.id === reactorsOf)
    if (shown === undefined || shown.deleted !== undefined || shown.reactions.length === 0) {
      return null
    }
    return reactorNames(shown.reactions, me, names)
  }, [reactorsOf, me, messages, names])
  // A sheet closed that way is closed for good: a later reaction to the message does not reopen it.
  if (reactorsOf !== null && reactors === null) setReactorsOf(null)
  const closeReactors = useCallback(() => setReactorsOf(null), [])
  // Phon draws the pills under each bubble (`src/chat-reactions.tsx`), in place of the library's.
  const renderReactions = useMemo(
    () => reactionsDisplay({ readOnly: overseeing, onShowReactors }),
    [overseeing, onShowReactors],
  )
  // An admin reading by oversight cannot react: oversight is read only, and the server refuses it.
  // The pills still show, as disabled buttons.
  const reactions = useMemo(
    () => ({ isEnabled: !overseeing, onReactionPress, renderReactions }),
    [overseeing, onReactionPress, renderReactions],
  )

  // In place of the composer when this person reads by oversight or may not post here. The library
  // calls it as a plain function, so it returns an element of `ComposerNotice`, whose hooks run in
  // a component of their own.
  const renderInputToolbar = useMemo(
    () => (area.kind === 'compose' ? undefined : () => <ComposerNotice area={area} />),
    [area],
  )

  // The long-press menu: Delete on the person's own messages, Report on anyone else's, and Remove
  // and Pin or Unpin when the server says this person moderates. Nothing changes here: the
  // server's `removed` or `updated` frame does that, on every screen showing the channel.
  const messageActions = useCallback(
    (message: ChannelChatMessage, defaults: MessageMenuItem[]): MessageMenuItem[] => {
      if (me === null) return defaults
      const messageId = String(message._id)
      const clientId = message.clientId ?? ''
      const notice = (text: string) => setNotice({ text })
      const items: Record<MessageMenuAction, MessageMenuItem> = {
        'send-again': {
          key: 'send-again',
          label: 'Send again',
          onPress: () => sendAgain(clientId),
        },
        discard: {
          key: 'discard',
          label: 'Discard',
          destructive: true,
          onPress: () => {
            setPending((sends) => discard(sends, clientId))
          },
        },
        delete: {
          key: 'delete',
          label: 'Delete',
          destructive: true,
          onPress: () => {
            deleteMessage(channelId, messageId).catch(() =>
              notice('The message could not be deleted.'),
            )
          },
        },
        report: {
          key: 'report',
          label: 'Report',
          onPress: () =>
            confirm(
              'Report this message?',
              'The admins and chat admins will be told.',
              'Report',
              () =>
                reportMessage(channelId, messageId).then(
                  () => notice('Reported. The admins and chat admins have been told.'),
                  () => notice('The message could not be reported. Try again.'),
                ),
            ),
        },
        remove: {
          key: 'remove',
          label: 'Remove',
          destructive: true,
          onPress: () =>
            confirm(
              'Remove this message?',
              'It leaves the channel for everyone. Admins still see it, marked as removed.',
              'Remove',
              () =>
                removeOnServer(channelId, messageId).catch(() =>
                  notice('The message could not be removed.'),
                ),
              true,
            ),
        },
        pin: {
          key: 'pin',
          label: 'Pin',
          onPress: () => {
            pinMessage(channelId, messageId).catch(() => notice('The message could not be pinned.'))
          },
        },
        unpin: {
          key: 'unpin',
          label: 'Unpin',
          onPress: () => {
            unpinMessage(channelId, messageId).catch(() =>
              notice('The message could not be unpinned.'),
            )
          },
        },
      }
      return [...defaults, ...messageMenuActions(message, me).map((action) => items[action])]
    },
    [me, channelId, sendAgain],
  )

  if (access === 'unavailable') {
    return (
      <View style={styles.centered}>
        <Text style={styles.centeredText}>This channel is not available</Text>
      </View>
    )
  }
  // The server no longer takes the session: the client has cleared it, and the layout's guard is
  // taking the member to sign-in.
  if (access === 'not-signed-in') return null

  return (
    <View style={styles.screen}>
      {/* `emptyChatGreeting={null}` drops the empty card's greeting sticker, which posts a wave to
          the whole channel in one tap and bypasses the send gate in `renderSend`.
          `reply={{ isEnabled: false }}` removes swipe-to-reply and the long-press Reply item: a send
          frame carries only text, so a reply would post bare with the quote the member saw dropped.
          The bubbles draw the layout `toChatMessages` decided: `isAvatarVisibleForEveryMessage`
          has the library call `renderAvatar` on every row, which keeps the avatar's space there,
          and the library's own name and time inside the bubble are off, since the bubble draws the
          name, the avatar and the time.
          The GIF control sits in the field's emoji slot (`onPressEmoji`), so the library's emoji
          panel is off; the system keyboard has its own emoji key. `listProps` passes the rows
          on screen to the read marker. */}
      <Chat
        chatRef={chat}
        messages={chatMessages}
        text={draft}
        onDraftChange={setDraft}
        renderChatFooter={renderChatFooter}
        onSend={onSend}
        renderSend={renderSend}
        emptyChatGreeting={null}
        reply={{ isEnabled: false }}
        messageActions={messageActions}
        renderCustomView={renderMessageMarks}
        renderBubble={renderChannelBubble}
        renderAvatar={renderChannelAvatar}
        isAvatarVisibleForEveryMessage
        isUsernameVisible={false}
        listProps={listProps}
        renderTime={hideTime}
        renderInputToolbar={renderInputToolbar}
        onPressEmoji={searchingGifs ? openGif : undefined}
        emojiKeyboard={false}
        icons={chatIcons}
        labels={chatLabels}
        user={user}
        isGroupChat
        attachments={attachments}
        reactions={reactions}
        theme={theme.chat.theme}
        darkTheme={theme.chat.darkTheme}
        colorScheme={theme.mode}
      />
      <ReactorsSheet sections={reactors} onClose={closeReactors} />
      {searchingGifs && (
        <GifPicker
          visible={choosingGif}
          onPick={onPickGif}
          onClose={() => setChoosingGif(false)}
          onTurnedOff={turnOffGifs}
        />
      )}
    </View>
  )
}

const schedule: Schedule = (run, ms) => {
  const timer = setTimeout(run, ms)
  return () => clearTimeout(timer)
}

/** Takes off a server's refusal that names no send, once the member's next try goes out. */
function withoutLastRefusal(shown: ChannelNotice | null): ChannelNotice | null {
  return shown?.untilNextTry ? null : shown
}

/** What the person is told when an image they picked was not posted. */
function uploadRefusal(error: unknown): string {
  const problem = error instanceof ServerError ? error.problem : 'unavailable'
  switch (problem) {
    case 'too-large':
      return 'That image is larger than 10 MB, so it was not posted.'
    case 'unsupported':
      return 'Phon posts JPEG, PNG, WebP and GIF images. That one was not posted.'
    case 'not-allowed':
    case 'not-found':
      return 'You cannot post an image in this channel.'
    default:
      return 'The image could not be posted. Try again.'
  }
}

/**
 * Asks before an action that tells other people or changes the channel for everyone, and runs it
 * only on the confirming button.
 */
function confirm(
  title: string,
  message: string,
  action: string,
  onConfirm: () => void,
  destructive = false,
): void {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style: destructive ? 'destructive' : 'default', onPress: onConfirm },
  ])
}

/** The screen's styles, from the theme's tokens. */
function screenStyles(tokens: ThemeTokens) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: tokens.background },
    centered: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
      backgroundColor: tokens.background,
    },
    centeredText: { fontSize: 16, color: tokens.mutedForeground, textAlign: 'center' },
  })
}
