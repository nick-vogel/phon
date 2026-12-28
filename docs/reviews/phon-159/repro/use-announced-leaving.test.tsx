import { render } from '@testing-library/react-native'
import { useEffect, useState } from 'react'
import { AccessibilityInfo, Text, View } from 'react-native'
import { SectionFooter } from '../../../../apps/app/src/ui/section-header'
import { useAnnounced } from '../../../../apps/app/src/use-announced'

const announce = AccessibilityInfo.announceForAccessibility as jest.Mock

beforeEach(() => {
  announce.mockClear()
})

function Line({ text }: { text: string | null }) {
  useAnnounced(text)
  return text === null ? null : <Text>{text}</Text>
}

test('two useAnnounced cleanups in the same commit overwrite leaving', async () => {
  function Harness({ moved }: { moved: boolean }) {
    if (!moved) {
      return (
        <View>
          <Line key="a" text="First" />
          <Line key="b" text="Second" />
        </View>
      )
    }
    return (
      <View>
        <View>
          <Line key="a-moved" text="First" />
        </View>
      </View>
    )
  }

  const { rerender } = await render(<Harness moved={false} />)
  expect(announce.mock.calls).toEqual([['First'], ['Second']])

  await rerender(<Harness moved={true} />)
  expect(announce.mock.calls).toEqual([['First'], ['Second']])
})

test('synchronous follow-up commit before microtask drains swallows re-announcement', async () => {
  function Harness({ triggerReset }: { triggerReset: boolean }) {
    const [text, setText] = useState<string | null>('Failed')
    const [phase, setPhase] = useState<'initial' | 'cleared' | 'reappeared'>('initial')

    useEffect(() => {
      if (triggerReset && phase === 'initial') {
        setText(null)
        setPhase('cleared')
      }
    }, [triggerReset, phase])

    useEffect(() => {
      if (phase === 'cleared') {
        setText('Failed')
        setPhase('reappeared')
      }
    }, [phase])

    useAnnounced(text)
    return text === null ? null : <Text>{text}</Text>
  }

  const { rerender } = await render(<Harness triggerReset={false} />)
  expect(announce.mock.calls).toEqual([['Failed']])

  await rerender(<Harness triggerReset={true} />)
  expect(announce.mock.calls).toEqual([['Failed'], ['Failed']])
})

test('live SectionFooter with empty string announces nothing', async () => {
  await render(<SectionFooter live text="" />)
  expect(announce).not.toHaveBeenCalled()
})
