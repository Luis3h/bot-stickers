import test from 'node:test'
import assert from 'node:assert/strict'
import tiktok from '../commands/tiktok.js'
import { extractTikTokUrl, isShortTikTokUrl } from '../utils/tiktok.js'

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

test('isShortTikTokUrl: solo vt. y vm. van primero por tikwm', () => {
  assert.equal(isShortTikTokUrl('https://vt.tiktok.com/ZSG2EuAXs/'), true)
  assert.equal(isShortTikTokUrl('https://vm.tiktok.com/ZMabc123/'), true)
  assert.equal(isShortTikTokUrl('https://www.tiktok.com/@_/video/7715314370300972309'), false)
  assert.equal(isShortTikTokUrl('https://www.tiktok.com/@_/photo/7715314370300972309'), false)
  assert.equal(isShortTikTokUrl('no es una url'), false)
})
