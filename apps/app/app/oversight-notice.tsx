import { useState } from 'react'
import { Text } from 'react-native'
import { acknowledgeNotice } from '../src/oversight-notice'
import { useTheme } from '../src/theme/use-theme'
import { Button } from '../src/ui/button'
import { NoticeScreen, useNoticeBodyStyle } from '../src/ui/notice-screen'
import { ONE_TIME_SCREEN_COLOURS } from '../src/ui/screen-colours'

/**
 * The oversight notice, shown once to every person before their first channel. Its button records
 * with the server that they saw it, and the layout's guards then show the channel list.
 */
export default function OversightNotice() {
  const { tokens } = useTheme()
  const body = useNoticeBodyStyle()
  const failedStyle = {
    color: tokens[ONE_TIME_SCREEN_COLOURS.failed],
    fontSize: tokens.type.subheadline,
  }
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const acknowledge = async () => {
    setBusy(true)
    setFailed(false)
    try {
      await acknowledgeNotice()
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }

  return (
    <NoticeScreen title="Before you start">
      <Text style={body}>
        Your church's admins can read every channel in Phon, including private channels, and they
        can see messages that were deleted.
      </Text>
      <Text style={body}>
        When an admin opens a private channel they are not in, Phon records it, and the other admins
        can see that record.
      </Text>
      <Button label="I understand" busy={busy} onPress={() => void acknowledge()} />
      {failed && (
        <Text style={failedStyle} accessibilityLiveRegion="polite">
          That did not go through. Please try again.
        </Text>
      )}
    </NoticeScreen>
  )
}
