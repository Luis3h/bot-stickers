import test from 'node:test'
import assert from 'node:assert/strict'
import {
  audioEffectFlagsFromText,
  hasAudioEffectIntent,
  hasExtractAudioIntent,
  hasStickerIntent,
  hasMusicIntent,
  hasMusicRequest,
  isSmallTalkRequest,
} from '../utils/intent.js'

test('hasStickerIntent: peticiones directas de sticker', () => {
  assert.equal(hasStickerIntent('hazme un sticker con movimiento'), true)
  assert.equal(hasStickerIntent('hazme un sticker'), true)
  assert.equal(hasStickerIntent('manda un gif'), true)
  assert.equal(hasStickerIntent('hazlo con movimiento'), true)
  assert.equal(hasStickerIntent('es una animación'), true)
})

test('hasStickerIntent: variantes y errores de escritura de "animar"', () => {
  assert.equal(hasStickerIntent('animao https://vt.tiktok.com/ZSabc/'), true)
  assert.equal(hasStickerIntent('animame este video'), true)
  assert.equal(hasStickerIntent('anima este video'), true)
  assert.equal(hasStickerIntent('hazlo animado de este video'), true)
  assert.equal(hasStickerIntent('pasalo a sticker'), true)
})

test('hasStickerIntent: no confunde videos ni enlaces', () => {
  assert.equal(hasStickerIntent('un video animado'), false)
  // Pedir el video tal cual no es pedir un sticker.
  assert.equal(hasStickerIntent('mándame el video animado'), false)
  assert.equal(hasStickerIntent('descarga este video animado'), false)
  // El enlace se ignora: solo cuenta el "con movimiento" de la prosa.
  assert.equal(hasStickerIntent('mira https://www.tiktok.com/@x/video/123 con movimiento'), true)
  assert.equal(hasStickerIntent('descarga esta canción'), false)
  assert.equal(hasStickerIntent('dame un oscar'), false)
  assert.equal(hasStickerIntent(''), false)
})

test('hasMusicIntent: música y canciones', () => {
  assert.equal(hasMusicIntent('descarga esta canción'), true)
  assert.equal(hasMusicIntent('pon música'), true)
  assert.equal(hasMusicIntent('bájame el mp3'), true)
  assert.equal(hasMusicIntent('dame un oscar'), false)
  assert.equal(hasMusicIntent('hazme un sticker con movimiento'), false)
})

test('hasMusicRequest: sin enlace exige música explícita', () => {
  assert.equal(hasMusicRequest('pon música'), true)
  assert.equal(hasMusicRequest('descarga esta canción'), true)
  assert.equal(hasMusicRequest('bájame el mp3'), true)
  assert.equal(hasMusicRequest('play despacito'), true)
  assert.equal(hasMusicRequest('reproduce Bohemian Rhapsody'), true)
  // Verbos genéricos ("dame") no bastan por sí solos.
  assert.equal(hasMusicRequest('dame la bienvenida bro'), false)
  assert.equal(hasMusicRequest('dame una idea'), false)
  assert.equal(hasMusicRequest('dame los buenos días'), false)
  // "reproduce este video" es video, no canción.
  assert.equal(hasMusicRequest('reproduce este video'), false)
})

test('isSmallTalkRequest: saludos y charla que no piden media', () => {
  assert.equal(isSmallTalkRequest('dame la bienvenida bro'), true)
  assert.equal(isSmallTalkRequest('dame los buenos días'), true)
  assert.equal(isSmallTalkRequest('dame una idea'), true)
  assert.equal(isSmallTalkRequest('dame una canción'), false)
  assert.equal(isSmallTalkRequest('pon música'), false)
})

test('hasAudioEffectIntent: peticiones de efectos vs extracción de audio', () => {
  assert.deepEqual(audioEffectFlagsFromText('satura este audio'), ['earrape'])
  assert.deepEqual(audioEffectFlagsFromText('distorsiona esto'), ['earrape'])
  assert.deepEqual(audioEffectFlagsFromText('ponle voz de ardilla y eco'), ['chipmunk', 'echo'])
  assert.deepEqual(audioEffectFlagsFromText('hazlo más lento y grave'), ['deep', 'slow'])
  assert.deepEqual(audioEffectFlagsFromText('al revés con más graves'), ['bass', 'reverse'])
  assert.deepEqual(audioEffectFlagsFromText('más rápido'), ['fast'])
  // Sin pedido de efecto no hay flags: no debe despertar .audio por su cuenta.
  assert.deepEqual(audioEffectFlagsFromText('mándame este audio'), [])
  assert.deepEqual(audioEffectFlagsFromText(''), [])
  assert.equal(hasAudioEffectIntent('satura el audio'), true)
  assert.equal(hasAudioEffectIntent('hola qué tal'), false)
})

test('hasExtractAudioIntent: pide el audio de un video, sticker o audio', () => {
  assert.equal(hasExtractAudioIntent('extrae el audio de este video'), true)
  assert.equal(hasExtractAudioIntent('pásalo a mp3'), true)
  assert.equal(hasExtractAudioIntent('saca el sonido de este sticker'), true)
  assert.equal(hasExtractAudioIntent('convierte este video a audio'), true)
  assert.equal(hasExtractAudioIntent('separa la pista de audio del video'), true)
  assert.equal(hasExtractAudioIntent('quiero el audio de este video'), true)
  assert.equal(hasExtractAudioIntent('mándame el mp3 de este audio'), true)
})

test('hasExtractAudioIntent: no secuestra efectos, stickers, música ni charla', () => {
  assert.equal(hasExtractAudioIntent('satura este audio'), false)
  assert.equal(hasExtractAudioIntent('ponle voz de ardilla y eco'), false)
  assert.equal(hasExtractAudioIntent('mándame este audio'), false)
  assert.equal(hasExtractAudioIntent('pásame este audio a texto'), false)
  // Pedir un sticker manda, aunque mencione el audio del video.
  assert.equal(hasExtractAudioIntent('convierte este video en un sticker con audio'), false)
  assert.equal(hasExtractAudioIntent('descarga esta canción'), false)
  assert.equal(hasExtractAudioIntent('hola qué tal'), false)
  assert.equal(hasExtractAudioIntent(''), false)
  assert.equal(hasExtractAudioIntent(null), false)
})
