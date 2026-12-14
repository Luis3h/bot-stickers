import test from 'node:test'
import assert from 'node:assert/strict'
import {
  audioEffectFlags,
  buildAudioFilterChain,
  hasAudioEffects,
  parseAudioArgs,
} from '../utils/audioEffects.js'

const EARRAPE = 'volume=20dB,acrusher=level_in=1:level_out=1:bits=4:mode=log:aa=1'
const BASS = 'bass=g=22:f=110:w=0.6'
const ECHO = 'aecho=0.8:0.9:1000:0.3'
const REVERSE = 'areverse'

test('parseAudioArgs: efectos en cualquier orden, con o sin guiones', () => {
  const options = parseAudioArgs('bass --echo -reverse')
  assert.equal(options.bass, true)
  assert.equal(options.echo, true)
  assert.equal(options.reverse, true)
  assert.equal(options.earrape, false)
  assert.deepEqual(options.flags, ['bass', 'echo', 'reverse'])

  // El orden no cambia el resultado.
  const reordered = parseAudioArgs('reverse echo bass')
  assert.deepEqual(reordered.flags, options.flags)
})

test('parseAudioArgs: aliases de saturación, eco y reversa', () => {
  for (const alias of ['earrape', 'saturate', 'distort']) {
    assert.equal(parseAudioArgs(alias).earrape, true, alias)
  }
  for (const alias of ['echo', 'reverb']) {
    assert.equal(parseAudioArgs(alias).echo, true, alias)
  }
  for (const alias of ['bass', 'bassboost']) {
    assert.equal(parseAudioArgs(alias).bass, true, alias)
  }
})

test('parseAudioArgs: pitch y speed con valor inline o separado', () => {
  const spaced = parseAudioArgs('pitch 1.4 speed 0.75')
  assert.equal(spaced.pitch, 1.4)
  assert.equal(spaced.speed, 0.75)

  const inline = parseAudioArgs('--pitch=1.25 -tempo:1.5')
  assert.equal(inline.pitch, 1.25)
  assert.equal(inline.speed, 1.5)

  const aliases = parseAudioArgs('chipmunk high deep demon low')
  assert.equal(aliases.pitch, 0.75)

  assert.equal(parseAudioArgs('chipmunk').pitch, 1.4)
  assert.equal(parseAudioArgs('high').pitch, 1.4)
  assert.equal(parseAudioArgs('deep').pitch, 0.75)
  assert.equal(parseAudioArgs('demon').pitch, 0.75)
  assert.equal(parseAudioArgs('low').pitch, 0.75)

  assert.equal(parseAudioArgs('fast').speed, 1.4)
  assert.equal(parseAudioArgs('slow').speed, 0.75)
  assert.equal(parseAudioArgs('speed 1,2').speed, 1.2)
})

test('parseAudioArgs: valores fuera de rango se ajustan y los inválidos se ignoran', () => {
  assert.equal(parseAudioArgs('pitch 9').pitch, 2)
  assert.equal(parseAudioArgs('speed 0.1').speed, 0.5)
  assert.equal(parseAudioArgs('pitch abc').pitch, null)
  assert.equal(parseAudioArgs('pitch').pitch, null)
  // "pitch" sin valor no debe comerse el siguiente flag.
  assert.equal(parseAudioArgs('pitch echo').echo, true)
})

test('audioEffectFlags / hasAudioEffects', () => {
  assert.deepEqual(audioEffectFlags(parseAudioArgs('')), [])
  assert.equal(hasAudioEffects(parseAudioArgs('')), false)
  assert.equal(hasAudioEffects(parseAudioArgs('nada de esto')), false)
  assert.equal(hasAudioEffects(parseAudioArgs('echo')), true)
  assert.equal(hasAudioEffects(parseAudioArgs('pitch 1')), false)
  assert.equal(hasAudioEffects(parseAudioArgs('pitch 1.2')), true)
})

test('buildAudioFilterChain: filtros base de cada efecto', () => {
  assert.equal(buildAudioFilterChain(parseAudioArgs('')), null)
  assert.equal(buildAudioFilterChain(parseAudioArgs('bass')), BASS)
  assert.equal(buildAudioFilterChain(parseAudioArgs('echo')), ECHO)
  assert.equal(buildAudioFilterChain(parseAudioArgs('reverse')), REVERSE)
  assert.equal(buildAudioFilterChain(parseAudioArgs('earrape')), EARRAPE)
})

test('buildAudioFilterChain: pitch compensa la velocidad con atempo', () => {
  assert.equal(
    buildAudioFilterChain(parseAudioArgs('chipmunk')),
    'asetrate=44100*1.4,aresample=44100,atempo=0.714',
  )
  assert.equal(
    buildAudioFilterChain(parseAudioArgs('slow')),
    'asetrate=44100*1,aresample=44100,atempo=0.750',
  )
  // pitch y speed juntos: la velocidad final queda en 1.4 (1.4 / 1.4 = 1.000).
  assert.equal(
    buildAudioFilterChain(parseAudioArgs('pitch 1.4 speed 1.4')),
    'asetrate=44100*1.4,aresample=44100,atempo=1.000',
  )
})

test('buildAudioFilterChain: fuera de rango de atempo se encadenan varios', () => {
  assert.equal(
    buildAudioFilterChain(parseAudioArgs('pitch 0.5 speed 2')),
    'asetrate=44100*0.5,aresample=44100,atempo=2.000,atempo=2.000',
  )
  assert.equal(
    buildAudioFilterChain(parseAudioArgs('pitch 2 speed 0.5')),
    'asetrate=44100*2,aresample=44100,atempo=0.500,atempo=0.500',
  )
})
