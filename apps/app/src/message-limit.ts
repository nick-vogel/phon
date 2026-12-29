import { MAX_MESSAGE_LENGTH } from '@phon/api-types'

/** What the composer says while its text is too long to send. */
export const TOO_LONG_NOTICE = `This message is too long to send. Shorten it to ${MAX_MESSAGE_LENGTH.toLocaleString('en-US')} characters or fewer.`

/**
 * Whether the server would refuse a text for its length. The chat library takes the spaces off
 * both ends as it sends, so they do not count.
 */
export function isTooLong(text: string): boolean {
  return text.trim().length > MAX_MESSAGE_LENGTH
}
