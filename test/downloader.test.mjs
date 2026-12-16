import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import config from '../config.js'
import {
  downloadMedia,
  downloadPinterestImage,
  downloadXPhotos,
  extractDownloadUrl,
} from '../utils/downloader.js'
import { isAllowedDownloadUrl } from '../utils/url.js'

// Pruebas puras: no llaman a yt-dlp, no usan red y no tocan data/.
// fetch se mockea por prueba para simular FxEmbed y el HTML de Pinterest.

const realFetch = globalThis.fetch
const TINY_PNG = await sharp({
  create: { width: 2, height: 2, channels: 3, background: { r: 255, g: 0, b: 0 } },
})
  .png()
  .toBuffer()

afterEach(() => {
  globalThis.fetch = realFetch
})

function jsonResponse(value) {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

function htmlResponse(html) {
  return new Response(html, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  })
}

function imageResponse() {
  return new Response(TINY_PNG, {
    status: 200,
    headers: { 'content-type': 'image/png', 'content-length': String(TINY_PNG.length) },
  })
}

test('extractDownloadUrl reconoce YouTube, TikTok y las plataformas nuevas', () => {
  assert.equal(extractDownloadUrl('mira https://youtu.be/dQw4w9WgXcQ').site, 'YouTube')
  assert.equal(extractDownloadUrl('https://www.tiktok.com/@user/video/123').site, 'TikTok')
  assert.equal(extractDownloadUrl('https://www.pinterest.com/pin/123/').site, 'Pinterest')
  assert.equal(extractDownloadUrl('https://pin.it/abc').site, 'Pinterest')
  assert.equal(extractDownloadUrl('https://www.facebook.com/reel/123').site, 'Facebook')
  assert.equal(extractDownloadUrl('https://fb.watch/abc').site, 'Facebook')
  assert.equal(extractDownloadUrl('https://x.com/user/status/123').site, 'X')
  assert.equal(extractDownloadUrl('https://twitter.com/user/status/123').site, 'X')
  assert.equal(extractDownloadUrl('https://www.instagram.com/reel/abc/').site, 'Instagram')
})

test('extractDownloadUrl limpia puntuacion y texto alrededor', () => {
  const found = extractDownloadUrl('Mira este pin: <https://www.pinterest.com/pin/123/>.')

  assert.deepEqual(found, {
    site: 'Pinterest',
    url: 'https://www.pinterest.com/pin/123/',
  })
})

test('extractDownloadUrl ignora dominios parecidos o no soportados', () => {
  assert.equal(extractDownloadUrl('https://pinterest.com.evil.example/pin/1/'), null)
  assert.equal(extractDownloadUrl('https://notpinterest.com/pin/1/'), null)
  assert.equal(extractDownloadUrl('https://evil-instagram.com/reel/1/'), null)
  assert.equal(extractDownloadUrl('hola, sin enlaces'), null)
  assert.equal(extractDownloadUrl(''), null)
})

test('allowedDownloadHosts cubre las plataformas nuevas sin abrir la puerta a otros hosts', () => {
  assert.equal(isAllowedDownloadUrl('https://www.pinterest.com/pin/123/'), true)
  assert.equal(isAllowedDownloadUrl('https://pin.it/abc'), true)
  assert.equal(isAllowedDownloadUrl('https://i.pinimg.com/736x/a.jpg'), true)
  assert.equal(isAllowedDownloadUrl('https://m.facebook.com/watch/?v=1'), true)
  assert.equal(isAllowedDownloadUrl('https://fb.watch/abc'), true)
  assert.equal(isAllowedDownloadUrl('https://x.com/user/status/1'), true)
  assert.equal(isAllowedDownloadUrl('https://twitter.com/user/status/1'), true)
  assert.equal(isAllowedDownloadUrl('https://api.fxtwitter.com/status/1'), true)
  assert.equal(isAllowedDownloadUrl('https://pbs.twimg.com/media/a.jpg'), true)
  assert.equal(isAllowedDownloadUrl('https://www.instagram.com/reel/abc/'), true)

  assert.equal(isAllowedDownloadUrl('https://evil.example/video'), false)
  assert.equal(isAllowedDownloadUrl('https://evil-cdn.example/a.jpg'), false)
  assert.equal(isAllowedDownloadUrl('https://pinterest.com.evil.example/pin/1/'), false)
  assert.equal(isAllowedDownloadUrl('http://127.0.0.1:8787/x'), false)
})

test('downloadMedia rechaza un host no permitido antes de llamar a yt-dlp', async () => {
  await assert.rejects(downloadMedia('https://evil.example/video.mp4'), { code: 'BAD_URL' })
})

test('downloadXPhotos: carrusel de fotos usa FxEmbed y respeta maxFiles', async () => {
  const photos = Array.from({ length: 6 }, (_, index) => ({
    url: `https://pbs.twimg.com/media/foto${index}?name=small`,
  }))
  const seen = []

  globalThis.fetch = async (input) => {
    const url = String(input)
    seen.push(url)

    if (url === 'https://api.fxtwitter.com/status/123') {
      return jsonResponse({ code: 200, tweet: { media: { photos } } })
    }
    if (url.startsWith('https://pbs.twimg.com/media/foto')) return imageResponse()

    throw new Error(`fetch inesperado: ${url}`)
  }

  const files = await downloadXPhotos('https://x.com/NASA/status/123', {
    maxBytes: 1024 * 1024,
    maxFiles: 5,
  })

  assert.equal(files.length, 5)
  assert.ok(files.every((file) => file.kind === 'image'))
  assert.ok(files.every((file) => file.ext === 'png'))
  assert.ok(seen.some((url) => url.includes('name=orig')))
})

test('downloadMedia: un tweet de fotos no llega a yt-dlp', async () => {
  const originalYtDlp = config.ytDlpPath
  config.ytDlpPath = 'no-such-yt-dlp-binary'

  try {
    globalThis.fetch = async (input) => {
      const url = String(input)
      if (url === 'https://api.fxtwitter.com/status/456') {
        return jsonResponse({
          code: 200,
          tweet: {
            media: {
              photos: [
                { url: 'https://pbs.twimg.com/media/uno?name=small' },
                { url: 'https://pbs.twimg.com/media/dos?name=small' },
              ],
            },
          },
        })
      }
      if (url.startsWith('https://pbs.twimg.com/media/')) return imageResponse()

      throw new Error(`fetch inesperado: ${url}`)
    }

    const result = await downloadMedia('https://x.com/NASA/status/456', {
      maxBytes: 1024 * 1024,
      maxFiles: 2,
    })

    assert.equal(result.site, 'X')
    assert.equal(result.files.length, 2)
  } finally {
    config.ytDlpPath = originalYtDlp
  }
})

test('downloadMedia: un pin de imagen de Pinterest se resuelve por HTML sin yt-dlp', async () => {
  const originalYtDlp = config.ytDlpPath
  config.ytDlpPath = 'no-such-yt-dlp-binary'

  const page = 'https://www.pinterest.com/pin/321/'
  const image = 'https://i.pinimg.com/736x/aa/bb/cc.jpg'
  const calls = []

  try {
    globalThis.fetch = async (input) => {
      const url = String(input)
      calls.push(url)

      if (url === page) {
        return htmlResponse(`<meta property="og:image" content="${image}">`)
      }
      if (url === image) return imageResponse()

      throw new Error(`fetch inesperado: ${url}`)
    }

    const result = await downloadMedia(page, { maxBytes: 1024 * 1024 })

    assert.equal(result.site, 'Pinterest')
    assert.equal(result.files.length, 1)
    assert.equal(result.files[0].kind, 'image')
    assert.deepEqual(calls, [page, image])
  } finally {
    config.ytDlpPath = originalYtDlp
  }
})

test('downloadMedia: un pin con video_list no devuelve la portada y pasa a yt-dlp', async () => {
  const originalYtDlp = config.ytDlpPath
  config.ytDlpPath = 'no-such-yt-dlp-binary'

  const page = 'https://www.pinterest.com/pin/323/'
  const poster = 'https://i.pinimg.com/736x/portada.jpg'
  const calls = []

  try {
    globalThis.fetch = async (input) => {
      const url = String(input)
      calls.push(url)

      if (url === page) {
        return htmlResponse(
          `<meta property="og:image" content="${poster}">` +
            '<script>{"video_list":{"V_720P":{"url":"https://v.pinimg.com/videos/abc.mp4"}}}</script>',
        )
      }
      if (url === poster) return imageResponse()

      throw new Error(`fetch inesperado: ${url}`)
    }

    // Sin og:video: la senal de video esta solo en el JSON embebido.
    await assert.rejects(downloadMedia(page, { maxBytes: 1024 * 1024 }), {
      code: 'NEEDS_LOGIN',
    })
    assert.deepEqual(calls, [page])
  } finally {
    config.ytDlpPath = originalYtDlp
  }
})

test('downloadPinterestImage: un pin con og:video no devuelve su miniatura', async () => {
  const page = 'https://www.pinterest.com/pin/322/'
  const calls = []

  globalThis.fetch = async (input) => {
    calls.push(String(input))
    return htmlResponse(
      '<meta property="og:video" content="https://v.pinimg.com/video.mp4">' +
        '<meta property="og:image" content="https://i.pinimg.com/736x/miniatura.jpg">',
    )
  }

  await assert.rejects(downloadPinterestImage(page), { code: 'NEEDS_LOGIN' })
  assert.deepEqual(calls, [page])
})

test('downloadPinterestImage: extrae og:image y valida la imagen', async () => {
  const page = 'https://www.pinterest.com/pin/123/'
  const image = 'https://i.pinimg.com/736x/aa/bb/cc.jpg'

  globalThis.fetch = async (input) => {
    const url = String(input)
    if (url === page) {
      return htmlResponse(
        `<!doctype html><html><head><meta property="og:image" content="${image}"></head></html>`,
      )
    }
    if (url === image) return imageResponse()

    throw new Error(`fetch inesperado: ${url}`)
  }

  const file = await downloadPinterestImage(page, { maxBytes: 1024 * 1024 })

  assert.equal(file.kind, 'image')
  assert.equal(file.ext, 'png')
})

test('downloadPinterestImage: un CDN no permitido se ignora sin pedirlo', async () => {
  const page = 'https://www.pinterest.com/pin/124/'
  const calls = []

  globalThis.fetch = async (input) => {
    const url = String(input)
    calls.push(url)

    if (url === page) {
      return htmlResponse(
        '<meta property="og:image" content="https://evil.example/foto.jpg">' +
          '<script>{"origUrl":"https://evil.example/original.jpg"}</script>',
      )
    }

    throw new Error(`fetch inesperado: ${url}`)
  }

  await assert.rejects(downloadPinterestImage(page), { code: 'NO_MEDIA' })
  assert.deepEqual(calls, [page])
})

test('downloadPinterestImage: rechaza un HTML que no es una imagen', async () => {
  const page = 'https://www.pinterest.com/pin/125/'
  const image = 'https://i.pinimg.com/736x/aa/bb/cc.jpg'

  globalThis.fetch = async (input) => {
    const url = String(input)
    if (url === page) return htmlResponse(`<meta property="og:image" content="${image}">`)
    if (url === image) {
      return new Response('<!doctype html><html>inicia sesion</html>', {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      })
    }

    throw new Error(`fetch inesperado: ${url}`)
  }

  await assert.rejects(downloadPinterestImage(page), { code: 'NO_MEDIA' })
})

test('downloadPinterestImage: rechaza una redireccion a un host privado', async () => {
  globalThis.fetch = async () =>
    new Response(null, {
      status: 302,
      headers: { location: 'http://127.0.0.1:8787/panel' },
    })

  await assert.rejects(downloadPinterestImage('https://pin.it/abc'), { code: 'BAD_URL' })
})
