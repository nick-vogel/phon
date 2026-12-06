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

const SYSTEM_CATEGORIES = new Set([
  'app.lifecycle',
  'ui.lifecycle',
  'device.event',
  'device.orientation',
  'network.event',
])
const REQUEST_CATEGORIES = new Set(['xhr', 'fetch', 'http'])

/**
 * The breadcrumbs a report keeps: the app's requests, with their method, status and path without
 * IDs, and what the operating system did to the app. Everything else goes, the console first,
 * since a log line may quote a message or a name.
 */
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
    data: {
      method,
      status_code,
      url: typeof url === 'string' ? withoutIdsOrQueries(url) : undefined,
    },
  }
}

/**
 * The report as it leaves the phone. It drops each field the SDK or a library can fill with a
 * person or their words, since the app itself sets none: the user, the request, the extra data,
 * and the device's name (an iPhone's name is often its owner's). It keeps the kept breadcrumbs
 * only, and takes the IDs and the query out of every URL in its message and its errors: the
 * client's errors name the path they called, a path such as `/people/<id>/role` names a person,
 * and the GIF search sends the words a person typed as `?q=`.
 */
function withoutPersonalContent(event: ReportEvent): ReportEvent {
  delete event.user
  delete event.request
  delete event.extra
  if (event.contexts?.device !== undefined) delete event.contexts.device.name
  if (event.breadcrumbs !== undefined) {
    event.breadcrumbs = event.breadcrumbs.flatMap((breadcrumb) => keptBreadcrumb(breadcrumb) ?? [])
  }
  if (event.message !== undefined) event.message = withoutIdsOrQueries(event.message)
  if (event.logentry?.message !== undefined) {
    event.logentry.message = withoutIdsOrQueries(event.logentry.message)
  }
  for (const exception of event.exception?.values ?? []) {
    if (exception.value !== undefined) exception.value = withoutIdsOrQueries(exception.value)
  }
  return event
}

/**
 * Each path or URL in the text without its query or fragment, and with each segment that holds a
 * digit, which is an ID such as a person's, as `:id`: `/people/4821/role?x=1` is `/people/:id/role`.
 */
function withoutIdsOrQueries(text: string): string {
  return text.replace(/(\/[^\s?#]*)(?:[?#]\S*)?/g, (_match, path: string) =>
    path
      .split('/')
      .map((segment) => (/\d/.test(segment) ? ':id' : segment))
      .join('/'),
  )
}
