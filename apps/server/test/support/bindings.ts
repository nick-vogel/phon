import { createExecutionContext, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { type Channel, channelObjectName } from '../../src/channel.ts'
import { REGISTRY_NAME } from '../../src/registry-name.ts'
import { createWorker } from '../../src/worker.ts'
import { withCaller } from './callers.ts'
import { json, testIdentity } from './church.ts'
import { refusingMailer } from './mailer.ts'
import { testIdentities } from './test-worker.ts'

/**
 * The Worker's bindings with stand-ins, and a Worker that runs a request on them. A test reaches a
 * failure inside a Durable Object call this way, through the route a person calls.
 */

/** The given bindings, with one binding replaced. */
function envWith(
  base: Env,
  name: 'CHANNEL' | 'CHURCH_DIRECTORY' | 'CHURCH_REGISTRY',
  binding: object,
): Env {
  return { ...base, [name]: binding } as Env
}

/** The Worker's bindings, or the given ones, with one church's directory answered by a stub. */
export function envWithDirectory(churchId: string, directory: object, base: Env = env): Env {
  const directories = new Proxy(base.CHURCH_DIRECTORY, {
    get: (target, property) =>
      property === 'getByName'
        ? (name: string) => (name === churchId ? directory : target.getByName(name))
        : Reflect.get(target, property),
  })
  return envWith(base, 'CHURCH_DIRECTORY', directories)
}

/**
 * The Worker's bindings, with each new stub of one church's directory quicker than the one before
 * it. Calls on one stub keep their order and calls on two do not, which is all Cloudflare promises.
 */
export function envWithUnorderedDirectoryStubs(churchId: string): Env {
  let delay = 200
  const directories = new Proxy(env.CHURCH_DIRECTORY, {
    get: (target, property) => {
      if (property !== 'getByName') return Reflect.get(target, property)
      return (name: string) => {
        const stub = target.getByName(name)
        if (name !== churchId) return stub
        delay = Math.max(0, delay - 40)
        const wait = delay
        return passThrough(stub, {
          openChannel: async (...args) => {
            await new Promise((resolve) => setTimeout(resolve, wait))
            return Reflect.apply(stub.openChannel, stub, args)
          },
        })
      }
    },
  })
  return envWith(env, 'CHURCH_DIRECTORY', directories)
}

/**
 * A Durable Object stub that answers the given calls itself and passes every other call through to
 * the real object.
 */
export function passThrough(
  real: object,
  overrides: Record<string, (...args: never[]) => Promise<unknown>>,
): object {
  return new Proxy(real, {
    get: (target, property) => {
      if (typeof property === 'string' && property in overrides) return overrides[property]
      const value = Reflect.get(target, property)
      // `Reflect.apply`: an RPC method is not a plain function, and has no `apply` of its own.
      return typeof value === 'function'
        ? (...args: unknown[]) => Reflect.apply(value, target, args)
        : value
    },
  })
}

/** The Worker's bindings, or the given ones, with one channel object answered by the given stub. */
export function envWithChannel(objectName: string, channel: object, base: Env = env): Env {
  const channels = new Proxy(base.CHANNEL, {
    get: (target, property) =>
      property === 'getByName'
        ? (name: string) => (name === objectName ? channel : target.getByName(name))
        : Reflect.get(target, property),
  })
  return envWith(base, 'CHANNEL', channels)
}

/** The Worker's bindings, with every `evict` on one channel object failing like a reset object. */
export function envWithFailingEvict(objectName: string): Env {
  return envWithChannel(objectName, {
    evict: async () => {
      throw new Error('Durable Object reset')
    },
  })
}

/**
 * Swaps the bindings a channel object itself uses, and answers what puts the real ones back. The
 * Worker's own bindings stay as they are.
 */
export async function swapChannelEnv(
  churchId: string,
  channelId: string,
  swapped: (real: Env) => Env,
): Promise<() => Promise<void>> {
  const channel = env.CHANNEL.getByName(channelObjectName(churchId, channelId))
  let real: Env | undefined
  await runInDurableObject(channel, (instance: Channel) => {
    const holder = instance as unknown as { env: Env }
    real = holder.env
    holder.env = swapped(real)
  })
  return () =>
    runInDurableObject(channel, (instance: Channel) => {
      if (real !== undefined) (instance as unknown as { env: Env }).env = real
    })
}

/**
 * Holds the first call of one method of the stub given to `on` until the test opens it, and lets
 * every later one through. `reached` resolves once that call is waiting. Both sides poll: the call
 * runs in the calling object's context, and a test resumed from there could not touch its own
 * sockets.
 */
function holdFirst(method: string) {
  let waiting = false
  let opened = false
  const until = async (done: () => boolean) => {
    const deadline = Date.now() + 4000
    while (!done()) {
      if (Date.now() >= deadline) throw new Error(`The held ${method} call waited too long`)
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
  }
  return {
    /** The stub with that call held. A stub works only in the object that made it. */
    on: (real: object) =>
      passThrough(real, {
        [method]: async (...args: never[]) => {
          if (!waiting) {
            waiting = true
            await until(() => opened)
          }
          return Reflect.apply(Reflect.get(real, method), real, args) as Promise<unknown>
        },
      }),
    reached: () => until(() => waiting),
    open: () => {
      opened = true
    },
  }
}

/** Holds the first of a kind of call a channel object makes to its church directory. */
export async function holdDirectoryCall(
  churchId: string,
  channelId: string,
  method: 'openersOf' | 'postAccess',
) {
  const held = holdFirst(method)
  const restore = await swapChannelEnv(churchId, channelId, (real) =>
    envWithDirectory(churchId, held.on(real.CHURCH_DIRECTORY.getByName(churchId)), real),
  )
  return { ...held, restore }
}

/** Holds the first `ownedBy` a channel object asks the registry, before it sends pushes. */
export async function holdOwnedBy(churchId: string, channelId: string) {
  const held = holdFirst('ownedBy')
  const restore = await swapChannelEnv(churchId, channelId, (real) =>
    envWithRegistry(held.on(real.CHURCH_REGISTRY.getByName(REGISTRY_NAME)), real),
  )
  return { ...held, restore }
}

/** The Worker's bindings, or the given ones, with the registry answered by the given stub. */
export function envWithRegistry(registry: object, base: Env = env): Env {
  const registries = new Proxy(base.CHURCH_REGISTRY, {
    get: (target, property) =>
      property === 'getByName' ? () => registry : Reflect.get(target, property),
  })
  return envWith(base, 'CHURCH_REGISTRY', registries)
}

/**
 * The real registry, with some of its calls answered by stand-ins. Every other call goes through
 * to the registry itself.
 */
function registryWith(overrides: Record<string, (...args: never[]) => Promise<unknown>>): object {
  return passThrough(env.CHURCH_REGISTRY.getByName(REGISTRY_NAME), overrides)
}

/**
 * The Worker's bindings, with every `claimDevice` on the registry failing: before it takes effect,
 * or once it has.
 */
export function envWithFailingClaim(when: 'before' | 'after'): Env {
  const registry = env.CHURCH_REGISTRY.getByName(REGISTRY_NAME)
  return envWithRegistry(
    registryWith({
      claimDevice: async (token: string, churchId: string) => {
        if (when === 'after') await registry.claimDevice(token, churchId)
        throw new Error('Durable Object reset')
      },
    }),
  )
}

/**
 * The Worker's bindings, with every `claimDevice` on the registry held until the test opens it:
 * `reached` resolves once a claim is waiting, and `open` lets it through.
 */
export function envWithHeldClaim() {
  const registry = env.CHURCH_REGISTRY.getByName(REGISTRY_NAME)
  const { promise: reached, resolve: reach } = Promise.withResolvers<void>()
  const { promise: opened, resolve: open } = Promise.withResolvers<void>()
  const bindings = envWithRegistry(
    registryWith({
      claimDevice: async (token: string, churchId: string) => {
        reach()
        await opened
        return registry.claimDevice(token, churchId)
      },
    }),
  )
  return { bindings, reached, open }
}

/** Runs one request as a person of a church, through a Worker running on the given bindings. */
export async function requestWith(
  bindings: Env,
  churchId: string,
  personId: string,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const worker = createWorker({ authenticate: testIdentities, mailer: refusingMailer })
  const headers = withCaller(init.headers)
  headers.set('authorization', testIdentity(churchId, personId))
  const request = new Request(`https://phon.test${path}`, {
    ...init,
    headers,
  }) as Request<unknown, IncomingRequestCfProperties>
  const response = await worker.fetch?.(request, bindings, createExecutionContext())
  if (response === undefined) throw new Error('The Worker has no fetch handler')
  return response
}

/** Registers a person's device through a Worker running on the given bindings. */
export function registerDeviceWith(
  bindings: Env,
  churchId: string,
  personId: string,
  token: string,
): Promise<Response> {
  return requestWith(bindings, churchId, personId, '/devices', json('POST', { token }))
}
