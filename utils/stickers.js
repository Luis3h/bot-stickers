import { Sticker, setFfmpegPath } from 'wa-sticker-formatter'
import config from '../config.js'

if (config.ffmpegPath) {
  setFfmpegPath(config.ffmpegPath)
}

export async function createStickerMedia(buffer) {
  const sticker = new Sticker(buffer, {
    pack: config.pack,
    author: config.author,
    type: config.sticker.type,
    maxSize: config.sticker.maxSize,
    maxDuration: config.sticker.maxDuration,
    fps: config.sticker.fps,
    quality: config.sticker.quality,
  })

  return sticker.toMessage()
}
