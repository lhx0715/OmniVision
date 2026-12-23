import { fetchWithTimeout } from './httpUtils.js'

// Only the official provider's API key may be sent to this endpoint.
// Never try a third-party proxy key against another host, even when model names match.
function providerKey() {
  const base = process.env.LLM_BASE_URL?.trim().replace(/\/+$/, '')
  if (base !== 'https://api.deepseek.com' && base !== 'https://api.deepseek.com/v1') return ''
  return process.env.LLM_API_KEY?.trim() || ''
}

type Availability = { key: string; blocked: boolean; next: number; pending?: Promise<void> }
let current: Availability | undefined

export function modelUnavailable() {
  return !!current?.blocked && current.key === providerKey()
}

export function recordModelRejection(status: number) {
  if (status !== 402 && status !== 401) return
  const key = providerKey()
  if (key) current = { key, blocked: true, next: Date.now() + 60_000 }
}

async function check(state: Availability) {
  try {
    const response = await fetchWithTimeout('https://api.deepseek.com/user/balance', {
      headers: { Authorization: 'Bearer ' + state.key },
      redirect: 'error',
    }, 2500)
    if (response.ok) {
      const { is_available } = await response.json()
      if (typeof is_available !== 'boolean') return
      state.blocked = !is_available
    } else {
      await response.body?.cancel()
      if (response.status !== 401 && response.status !== 402) return
      state.blocked = true
    }
    state.next = Date.now() + 60_000
  } catch {
    // A failed status check alone does not invalidate a working service.
  } finally {
    state.pending = undefined
  }
}

export async function refreshModelAvailability() {
  const key = providerKey()
  if (!key) return
  if (current?.key !== key) current = { key, blocked: false, next: 0 }
  if (current.pending) return current.pending
  if (Date.now() < current.next) return
  current.next = Date.now() + 15_000
  current.pending = check(current)
  await current.pending
}
