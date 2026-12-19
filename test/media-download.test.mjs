import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describeErrorCause, downloadMedia } from '../utils/media.js'

test('describeErrorCause incluye el código y el mensaje de la causa', () => {
  const error = new Error('fetch failed')
  error.cause = { code: 'ECONNRESET', message: 'socket hang up' }

  assert.equal(describeErrorCause(error), ' (causa: ECONNRESET: socket hang up)')
  assert.equal(describeErrorCause(new Error('sin causa')), '')
})

test('downloadMedia reintenta tras un fallo de red y devuelve el buffer', async () => {
  let calls = 0

  const buffer = await downloadMedia(
    {},
    {
      retryDelayMs: 1,
      downloader: async () => {
        calls += 1
        if (calls === 1) {
          const error = new Error('fetch failed')
          error.cause = { code: 'ECONNRESET', message: 'socket hang up' }
          throw error
        }
        return Buffer.from('media')
      },
    },
  )

  assert.equal(calls, 2)
  assert.equal(buffer.toString(), 'media')
})

test('downloadMedia se rinde tras los reintentos y conserva el error original', async () => {
  const original = new Error('fetch failed')
  original.cause = { code: 'ETIMEDOUT', message: 'connect timeout' }
  let calls = 0

  await assert.rejects(
    downloadMedia(
      {},
      {
        retries: 1,
        retryDelayMs: 1,
        downloader: async () => {
          calls += 1
          throw original
        },
      },
    ),
    (error) => error === original,
  )

  assert.equal(calls, 2)
})

test('downloadMedia corta una descarga colgada con el timeout', async () => {
  // AbortSignal.timeout usa un timer unref: sin otro handle, el runner podría
  // terminar antes de que dispare.
  const keepAlive = setTimeout(() => {}, 200)

  try {
    await assert.rejects(
      downloadMedia(
        {},
        {
          timeoutMs: 25,
          retries: 0,
          downloader: (target, type, options) =>
            new Promise((resolve, reject) => {
              options.signal.addEventListener('abort', () => reject(options.signal.reason), {
                once: true,
              })
            }),
        },
      ),
      (error) => error?.name === 'TimeoutError',
    )
  } finally {
    clearTimeout(keepAlive)
  }
})

test('downloadMedia trata un buffer vacío como fallo', async () => {
  let calls = 0

  await assert.rejects(
    downloadMedia(
      {},
      {
        retries: 0,
        downloader: async () => {
          calls += 1
          return Buffer.alloc(0)
        },
      },
    ),
    /vacío/,
  )

  assert.equal(calls, 1)
})
