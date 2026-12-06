import * as Sentry from '@sentry/react-native'

type ReportOptions = NonNullable<Parameters<typeof Sentry.init>[0]>
type ReportEvent = Parameters<NonNullable<ReportOptions['beforeSend']>>[0]
type ReportBreadcrumb = Parameters<NonNullable<ReportOptions['beforeBreadcrumb']>>[0]

/**
 * Starts crash reporting to GlitchTip, through the Sentry React Native SDK (8.28, the version Expo
 * SDK 58 pins). A build reports only when it carries `EXPO_PUBLIC_GLITCHTIP_DSN`, an EAS
 * environment variable of the preview and production builds: the DSN names the maintainer's own
 * host, so it never lands in this repository, and a local build without it reports nothing.
 *
 * The SDK names the release on its own, from the native app: `chat.phon.app@<version>+<build>`,
 * with the build as the dist (`nativeReleaseIntegration`, 8.28.1).
 */
export function startCrashReporting(): void {
  const dsn = process.env.EXPO_PUBLIC_GLITCHTIP_DSN
  if (dsn === undefined || dsn === '') return
  Sentry.init({
    dsn,
    sendDefaultPii: false,
    // GlitchTip's React Native page turns sessions off: GlitchTip does not track them.
    enableAutoSessionTracking: false,
    // iOS records each request's full URL natively, query included, where `beforeBreadcrumb`
    // never sees it. The JavaScript `xhr` breadcrumbs already record every request to the Worker.
    enableNetworkBreadcrumbs: false,
    // iOS's native touch and screen breadcrumbs, and the accessibility identifiers they carry,
    // reach a native crash report without passing `beforeSend`.
    enableAutoBreadcrumbTracking: false,
    reportAccessibilityIdentifier: false,
    beforeBreadcrumb: keptBreadcrumb,
    beforeSend: withoutPersonalContent,
  })
}

/**
 * The breadcrumbs a report keeps: the app's requests, with their method, status and path only,
 * and what the operating system did to the app. Everything else goes, the console first, since a
 * log line may quote a message or a name.
 */
const SYSTEM_CATEGORIES = new Set([
  'app.lifecycle',
  'ui.lifecycle',
  'device.event',
  'device.orientation',
  'network.event',
])
const REQUEST_CATEGORIES = new Set(['xhr', 'fetch', 'http'])

function keptBreadcrumb(breadcrumb: ReportBreadcrumb): ReportBreadcrumb | null {
  const category = breadcrumb.category ?? ''
  if (SYSTEM_CATEGORIES.has(category)) return breadcrumb
  if (!REQUEST_CATEGORIES.has(category)) return null
  const { method, status_code, url } = breadcrumb.data ?? {}
  return {
    type: breadcrumb.type,
    category,
    level: breadcrumb.level,
    timestamp: breadcrumb.timestamp,
    data: { method, status_code, url: typeof url === 'string' ? withoutQueries(url) : undefined },
  }
}

/**
 * The report as it leaves the phone: no person, no device name (an iPhone's name is often its
 * owner's), the kept breadcrumbs only, and every URL in an error without its query, since the GIF
 * search sends the words a person typed as `?q=` and the client's errors name the path they called.
 */
function withoutPersonalContent(event: ReportEvent): ReportEvent {
  delete event.user
  if (event.contexts?.device !== undefined) delete event.contexts.device.name
  if (event.breadcrumbs !== undefined) {
    event.breadcrumbs = event.breadcrumbs.flatMap((breadcrumb) => keptBreadcrumb(breadcrumb) ?? [])
  }
  if (event.message !== undefined) event.message = withoutQueries(event.message)
  for (const exception of event.exception?.values ?? []) {
    if (exception.value !== undefined) exception.value = withoutQueries(exception.value)
  }
  return event
}

/** Each path or URL in the text without its query or fragment: `/gifs?q=hi&page=1` is `/gifs`. */
function withoutQueries(text: string): string {
  return text.replace(/(\/[^\s?#]*)[?#]\S*/g, '$1')
}
