import { test } from 'node:test'
import assert from 'node:assert/strict'
import { channelFromMetadata } from '../scripts/channel-metadata.mjs'

test('channelFromMetadata lee el nombre de thread_metadata.name.text', () => {
  const metadata = {
    id: '120363000000000009@newsletter',
    thread_metadata: { name: { id: '1', text: 'Canal de prueba' } },
  }

  assert.deepEqual(channelFromMetadata(metadata), {
    jid: '120363000000000009@newsletter',
    name: 'Canal de prueba',
  })
})

test('channelFromMetadata acepta la forma plana con name string', () => {
  const metadata = { id: '1203@newsletter', name: '  Mi canal  ' }

  assert.deepEqual(channelFromMetadata(metadata), {
    jid: '1203@newsletter',
    name: 'Mi canal',
  })
})

test('channelFromMetadata no rompe si faltan datos', () => {
  assert.deepEqual(channelFromMetadata(null), { jid: '', name: '' })
  assert.deepEqual(channelFromMetadata({}), { jid: '', name: '' })
  assert.deepEqual(channelFromMetadata({ thread_metadata: {} }), { jid: '', name: '' })
})
