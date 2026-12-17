// Baileys devuelve el canal con la forma cruda de la consulta: el nombre vive
// en thread_metadata.name.text. Tambien acepta la forma plana (name string).
export function channelFromMetadata(metadata) {
  const thread = metadata?.thread_metadata || metadata || {}
  const rawName = thread.name?.text ?? thread.name ?? ''

  return {
    jid: String(metadata?.id || '').trim(),
    name: String(rawName).trim(),
  }
}
