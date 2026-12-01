import { isHiddenFromAccessibility, screen } from 'expo-router/testing-library'

export type HostElement = NonNullable<typeof screen.root>

/**
 * The names of the screen's accessibility elements in the order the app renders them: a control
 * by its label, and a text outside any control by its words. A screen laid out as one column, as
 * the sign-in screen is, renders them top to bottom, which is the order VoiceOver reads them in.
 *
 * What it cannot observe: VoiceOver itself, which sorts elements by where they land on screen. A
 * VoiceOver pass in the Simulator covers that.
 */
export function readingOrder(): string[] {
  const names: string[] = []
  const visit = (element: HostElement) => {
    if (isHiddenFromAccessibility(element)) return
    if (element.props.accessible === true || element.type === 'Text') {
      names.push(element.props.accessibilityLabel ?? textOf(element))
      return
    }
    for (const child of element.children) {
      if (typeof child !== 'string') visit(child)
    }
  }
  if (screen.root !== null) visit(screen.root)
  return names
}

/** Whether `element` sits inside a scroll view, so the screen never cuts it off. */
export function insideScrollView(element: HostElement): boolean {
  for (let at = element.parent; at !== null; at = at.parent) {
    if (at.type === 'RCTScrollView') return true
  }
  return false
}

function textOf(element: HostElement): string {
  return element.children
    .map((child) => (typeof child === 'string' ? child : textOf(child)))
    .join('')
}
