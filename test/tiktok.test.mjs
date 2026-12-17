import test from 'node:test'
import assert from 'node:assert/strict'
import tiktok from '../commands/tiktok.js'
import {
  createSpacedQueue,
  extractTikTokUrl,
  fetchWithRetry,
  isShortTikTokUrl,
  orderMediaCandidates,
} from '../utils/tiktok.js'

test('extractTikTokUrl: normaliza videos a la URL canonica', () => {
  assert.equal(
    extractTikTokUrl('mira https://www.tiktok.com/@alguien/video/7715314370300972309?foo=bar'),
    'https://www.tiktok.com/@_/video/7715314370300972309',
  )
})

test('extractTikTokUrl: normaliza posts de fotos a la URL canonica', () => {
  assert.equal(
    extractTikTokUrl(
      'https://www.tiktok.com/@momazosbocchijeje_67sem/photo/7715314370300972309?_r=1&_t=ZS-9C8tAzkEIvk',
    ),
    'https://www.tiktok.com/@_/photo/7715314370300972309',
  )
})

test('extractTikTokUrl: los enlaces cortos quedan como estan', () => {
  assert.equal(
    extractTikTokUrl('https://vt.tiktok.com/ZSG2EuAXs/'),
    'https://vt.tiktok.com/ZSG2EuAXs/',
  )
  assert.equal(
    extractTikTokUrl('https://vm.tiktok.com/ZMabc123/'),
    'https://vm.tiktok.com/ZMabc123/',
  )
})

test('extractTikTokUrl: sin enlace de TikTok devuelve null', () => {
  assert.equal(extractTikTokUrl('no hay enlace aqui'), null)
  assert.equal(extractTikTokUrl(''), null)
  assert.equal(extractTikTokUrl(null), null)
})

test('.tiktok sin enlace no manda el aviso de "procesando"', async () => {
  const replies = []
  await tiktok.run({
    argsText: 'hola',
    reply: async (text) => replies.push(text),
  })

  assert.equal(replies.length, 1)
  assert.match(replies[0], /Pega un enlace de TikTok/)
  assert.doesNotMatch(replies[0], /Procesando tu video/)
})

test('orderMediaCandidates: CDN de TikTok primero, tikwm al final y sin repetidas', () => {
  const tikwm = 'https://www.tikwm.com/video/media/play/123.mp4'
  const hd = 'https://v16.tiktokcdn-us.com/hd.mp4?x=1'
  const sd = 'https://v16.tiktokcdn-us.com/sd.mp4?x=1'

  assert.deepEqual(orderMediaCandidates([tikwm, hd, sd, hd]), [hd, sd, tikwm])
})

test('fetchWithRetry: un mirror sin TTFB se aborta en un solo intento', async () => {
  let calls = 0
  const hangingFetch = (url, { signal }) =>
    new Promise((resolve, reject) => {
      calls += 1
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })

  const started = Date.now()
  await assert.rejects(
    fetchWithRetry('https://cdn.example/video.mp4', {
      attempts: 1,
      ttfbTimeout: 25,
      timeout: 5000,
      fetchImpl: hangingFetch,
    }),
    (error) => error.code === 'ETIMEDOUT',
  )

  assert.equal(calls, 1, 'no debe reintentar el mismo mirror')
  assert.ok(Date.now() - started < 1000, 'debe fallar rapido')
})

test('fetchWithRetry: un 404 no se reintenta', async () => {
  let calls = 0
  const notFoundFetch = async () => {
    calls += 1
    return new Response('', { status: 404 })
  }

  const response = await fetchWithRetry('https://cdn.example/video.mp4', {
    attempts: 2,
    ttfbTimeout: 1000,
    timeout: 1000,
    fetchImpl: notFoundFetch,
  })

  assert.equal(response.status, 404)
  assert.equal(calls, 1)
})

test('fetchWithRetry: el TTFB no corta una transferencia que ya empezo', async () => {
  const started = Date.now()
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    arrayBuffer: async () => {
      await new Promise((resolve) => setTimeout(resolve, 80))
      return new ArrayBuffer(4)
    },
  })

  const response = await fetchWithRetry('https://cdn.example/video.mp4', {
    attempts: 1,
    ttfbTimeout: 20,
    timeout: 1000,
    fetchImpl,
  })

  assert.equal((await response.arrayBuffer()).byteLength, 4)
  assert.ok(Date.now() - started >= 80)
})

test('fetchWithRetry: el timeout de transferencia corta un cuerpo colgado', async () => {
  // El timer de AbortSignal.timeout va unref'd: este keepalive mantiene vivo el
  // event loop de la prueba mientras esperamos el aborto del cuerpo.
  const keepAlive = setTimeout(() => {}, 500)
  try {
    const fetchImpl = async (url, { signal }) => ({
      ok: true,
      status: 200,
      arrayBuffer: () =>
        new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        }),
    })

    const response = await fetchWithRetry('https://cdn.example/video.mp4', {
      attempts: 1,
      ttfbTimeout: 20,
      timeout: 60,
      fetchImpl,
    })

    await assert.rejects(response.arrayBuffer(), (error) => error?.name === 'TimeoutError')
  } finally {
    clearTimeout(keepAlive)
  }
})

test('fetchWithRetry: reintenta un 5xx hasta agotar los intentos', async () => {
  let calls = 0
  const fetchImpl = async () => {
    calls += 1
    return new Response('', { status: calls === 1 ? 503 : 200 })
  }

  const response = await fetchWithRetry('https://cdn.example/video.mp4', {
    attempts: 2,
    ttfbTimeout: 1000,
    timeout: 1000,
    retryDelayMs: 1,
    fetchImpl,
  })

  assert.equal(response.status, 200)
  assert.equal(calls, 2)
})

test('isShortTikTokUrl: solo vt. y vm. van primero por tikwm', () => {
  assert.equal(isShortTikTokUrl('https://vt.tiktok.com/ZSG2EuAXs/'), true)
  assert.equal(isShortTikTokUrl('https://vm.tiktok.com/ZMabc123/'), true)
  assert.equal(isShortTikTokUrl('https://www.tiktok.com/@_/video/7715314370300972309'), false)
  assert.equal(isShortTikTokUrl('https://www.tiktok.com/@_/photo/7715314370300972309'), false)
  assert.equal(isShortTikTokUrl('no es una url'), false)
})

test('createSpacedQueue: ejecuta en serie y respeta el intervalo minimo', async () => {
  const enqueue = createSpacedQueue(60)
  const starts = []
  let active = 0
  let maxActive = 0

  await Promise.all(
    [1, 2, 3].map(() =>
      enqueue(async () => {
        starts.push(Date.now())
        active += 1
        maxActive = Math.max(maxActive, active)
        await new Promise((resolve) => setTimeout(resolve, 10))
        active -= 1
      }),
    ),
  )

  assert.equal(starts.length, 3)
  assert.equal(maxActive, 1, 'no debe haber dos solicitudes a la vez')
  for (let i = 1; i < starts.length; i += 1) {
    assert.ok(
      starts[i] - starts[i - 1] >= 50,
      `el intervalo entre solicitudes fue de ${starts[i] - starts[i - 1]} ms`,
    )
  }
})

test('createSpacedQueue: un fallo no rompe la fila', async () => {
  const enqueue = createSpacedQueue(1)

  const failed = enqueue(async () => {
    throw new Error('boom')
  })
  const next = enqueue(async () => 'ok')

  await assert.rejects(failed, /boom/)
  assert.equal(await next, 'ok')
})
