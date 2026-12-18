import type { IncomingMessage, ServerResponse } from 'node:http'
import { redactProxyUrl } from './proxy-url.ts'
import type { SystemProxy } from './system-proxy.ts'

export const STATUS_PATH = '/api/dsh-proxy/proxy-status'

function isSameOriginRequest(req: IncomingMessage): boolean {
  try {
    if (req.headers['sec-fetch-site'] === 'cross-site') return false
    const host = new URL(`http://${req.headers.host ?? ''}`)
    return req.headers.origin === undefined || new URL(req.headers.origin).host === host.host
  } catch { return false }
}

/** Match the free-search bridge's loopback and same-origin checks. */
export function isLocalRequest(req: IncomingMessage): boolean {
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')) return false
  try {
    const host = new URL(`http://${req.headers.host ?? ''}`)
    if (!['localhost', '127.0.0.1', '[::1]'].includes(host.hostname)) return false
  } catch { return false }
  return isSameOriginRequest(req)
}

/**
 * Admission for the status bridge. Hosts that pass an authenticated peer as
 * the handler's third argument only reach the handler after authentication
 * (see `auth: 'required'` below), so peer requests need just the same-origin
 * check — this keeps LAN-bound GUIs (`dsh web --host <ip>`) working. Peers
 * are absent on older hosts and for unauthenticated callers; those keep the
 * loopback-only bridge checks.
 */
export function isAllowedRequest(req: IncomingMessage, peer?: object): boolean {
  return peer ? isSameOriginRequest(req) : isLocalRequest(req)
}

export function statusRoute(detect: () => Promise<SystemProxy | null>) {
  return {
    kind: 'exact' as const,
    path: STATUS_PATH,
    auth: 'required' as const,
    async handler(req: IncomingMessage, res: ServerResponse, peer?: object) {
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        res.end(JSON.stringify(body))
      }
      if (!isAllowedRequest(req, peer)) return send(403, { ok: false })
      if (req.method !== 'POST') return send(405, { ok: false })
      const system = await detect()
      send(200, { ok: true, value: { system: system ? { ...system, url: redactProxyUrl(new URL(system.url)) } : null } })
    },
  }
}
