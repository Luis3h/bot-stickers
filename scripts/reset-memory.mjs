import '../utils/env.js'
import { resetMemory } from '../utils/memory.js'
import { resetStyleProfile } from '../utils/style.js'

const result = resetMemory()
const style = resetStyleProfile()
console.log('[RESET] Memoria de IA reseteada (fábrica).', { ...result, style })
