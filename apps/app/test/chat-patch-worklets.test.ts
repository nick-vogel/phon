import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'

// The chat library patch (phon#15, #17, #18) hands callbacks to Gesture Handler and Reanimated,
// which run them on the UI thread and throw for any that is not a worklet. Jest never sees that,
// because it does not enforce worklets, so a plain function there hid every message in a channel
// with reactions on, and only the Simulator showed it (phon#13 close-out, 2026-12-01). This test
// compiles each patched file the way Metro does and reads what the Worklets plugin made of it.

const appRoot = join(import.meta.dirname, '..')
const appRequire = createRequire(join(appRoot, 'package.json'))
// The app has no Babel config of its own, so Metro compiles it, the chat library included, with
// Expo's preset, and the preset adds the Worklets plugin.
const presetPath = createRequire(appRequire.resolve('expo/package.json')).resolve(
  'babel-preset-expo',
)
const babel = createRequire(presetPath)('@babel/core')
const chatRoot = dirname(appRequire.resolve('@kesha-antonov/react-native-chat/package.json'))
const patch = readFileSync(
  join(appRoot, '..', '..', 'patches', '@kesha-antonov__react-native-chat@7.2.0.patch'),
  'utf8',
)
const patchedFiles = [...patch.matchAll(/^diff --git a\/(\S+\.js) /gm)].map(([, file]) => file)

/** A Gesture Handler hook that takes a gesture's config: `useTapGesture`, `useLongPressGesture`. */
const GESTURE_HOOK = /^use[A-Z]\w*Gesture$/
/** Reanimated's calls and hooks that run their first argument on the UI thread. */
const UI_THREAD_CALLS = new Set([
  'runOnUI',
  'scheduleOnUI',
  'runOnUISync',
  'runOnUIAsync',
  'useAnimatedStyle',
  'useAnimatedProps',
  'useDerivedValue',
  'useFrameCallback',
])

// biome-ignore lint/suspicious/noExplicitAny: a Babel NodePath, from a package with no types here
type NodePath = any

/** The name a call is made by, through Babel's `(0, _module.name)(...)` form too. */
function calleeName(callee: NodePath): string | undefined {
  const node = callee.isSequenceExpression() ? callee.node.expressions.at(-1) : callee.node
  if (node.type === 'Identifier') return node.name
  if (node.type === 'MemberExpression' && node.property.type === 'Identifier') {
    return node.property.name
  }
  return undefined
}

/**
 * Every expression a value can be: through a variable's initial value and each later assignment
 * (the React Compiler's `t7 = {...}`), both arms of a condition, and what a `useMemo` returns.
 */
function possibleValues(path: NodePath): NodePath[] {
  if (path.isIdentifier()) {
    const binding = path.scope.getBinding(path.node.name)
    if (!binding) return [path]
    const values: NodePath[] = []
    if (binding.path.isVariableDeclarator() && binding.path.node.init) {
      values.push(...possibleValues(binding.path.get('init')))
    }
    for (const write of binding.constantViolations) {
      if (write.isAssignmentExpression({ operator: '=' })) {
        values.push(...possibleValues(write.get('right')))
      }
    }
    // A parameter or a destructured prop: nothing here says it is a worklet.
    return values.length > 0 ? values : [path]
  }
  if (
    path.isMemberExpression({ computed: true }) &&
    path.get('object').isIdentifier({ name: '$' })
  ) {
    // The React Compiler's cache, `t4 = $[6]`: it holds a value one of the other writes made.
    return []
  }
  if (path.isConditionalExpression()) {
    return [...possibleValues(path.get('consequent')), ...possibleValues(path.get('alternate'))]
  }
  if (path.isCallExpression() && calleeName(path.get('callee')) === 'useMemo') {
    const factory = path.get('arguments.0')
    if (!factory.get('body').isBlockStatement()) return possibleValues(factory.get('body'))
    const returned: NodePath[] = []
    factory.traverse({
      enter: (inner: NodePath) => {
        if (inner.isFunction()) inner.skip()
        else if (inner.isReturnStatement()) returned.push(...possibleValues(inner.get('argument')))
      },
    })
    return returned
  }
  return [path]
}

/** A function the Worklets plugin converted: its factory sets the `__workletHash` Reanimated checks. */
function isWorklet(path: NodePath) {
  if (!path.isCallExpression() || !path.get('callee').isFunctionExpression()) return false
  let hasHash = false
  path.get('callee').traverse({
    enter: (name: NodePath) => {
      if (name.isIdentifier({ name: '__workletHash' })) hasHash = true
    },
  })
  return hasHash
}

type Callback = { name: string; isWorklet: boolean }

/** Every callback the file hands to a Gesture Handler hook or to the UI thread, as Metro builds it. */
function uiThreadCallbacks(file: string): Callback[] {
  const filename = join(chatRoot, file)
  const { ast } = babel.transformSync(readFileSync(filename, 'utf8'), {
    filename,
    cwd: appRoot,
    babelrc: false,
    configFile: false,
    presets: [presetPath],
    caller: { name: 'metro', bundler: 'metro', platform: 'ios', isDev: true, projectRoot: appRoot },
    ast: true,
    code: false,
  })
  const callbacks: Callback[] = []
  babel.traverse(ast, {
    // A visitor named for the node type reads to Biome as a React component, so this one is not.
    enter: (call: NodePath) => {
      if (!call.isCallExpression()) return
      const name = calleeName(call.get('callee'))
      if (name === undefined || call.node.arguments.length === 0) return
      const line = call.node.loc?.start.line
      if (UI_THREAD_CALLS.has(name)) {
        for (const value of possibleValues(call.get('arguments.0'))) {
          callbacks.push({ name: `${name} at line ${line}`, isWorklet: isWorklet(value) })
        }
      }
      if (!GESTURE_HOOK.test(name)) return
      for (const config of possibleValues(call.get('arguments.0'))) {
        assert.ok(config.isObjectExpression(), `${file}: ${name}'s config at line ${line} is read`)
        const testID = config.node.properties.find(
          (property: NodePath) => property.key?.name === 'testID',
        )?.value.value
        const gesture = `${name}(${testID ?? `line ${line}`})`
        for (const property of config.get('properties')) {
          const key = property.node.key?.name
          if (typeof key !== 'string' || !/^on[A-Z]/.test(key)) continue
          const values = property.isObjectMethod()
            ? [property]
            : possibleValues(property.get('value'))
          for (const value of values) {
            callbacks.push({ name: `${gesture}.${key}`, isWorklet: isWorklet(value) })
          }
        }
      }
    },
  })
  return callbacks
}

describe("the chat library patch's UI-thread callbacks, as Metro compiles them", () => {
  it('finds the patched files and the double tap', () => {
    assert.ok(patchedFiles.includes('lib/Bubble/PressableBubbleRow.js'))
    assert.ok(patchedFiles.includes('lib/Bubble/BubbleMenu.js'))
    const names = uiThreadCallbacks('lib/Bubble/PressableBubbleRow.js').map(({ name }) => name)
    for (const key of ['onBegin', 'onTouchesDown', 'onActivate']) {
      assert.ok(names.includes(`useTapGesture(message-double-tap).${key}`), key)
    }
    for (const key of ['onBegin', 'onActivate']) {
      assert.ok(names.includes(`useLongPressGesture(message-long-press).${key}`), key)
    }
  })

  for (const file of patchedFiles) {
    it(`${file}: every callback a gesture or the UI thread runs is a worklet`, () => {
      const notWorklets = uiThreadCallbacks(file)
        .filter(({ isWorklet }) => !isWorklet)
        .map(({ name }) => name)
      assert.deepEqual(notWorklets, [])
    })
  }
})
