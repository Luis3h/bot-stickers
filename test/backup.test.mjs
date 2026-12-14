import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { backupDirProblem } from '../scripts/backup.mjs'

// Ruta ficticia: las pruebas no tocan el proyecto real ni el disco.
const ROOT = path.resolve('C:/proyecto/bot-stickers')

test('backupDirProblem: acepta una carpeta fuera del proyecto y de OneDrive', () => {
  assert.equal(backupDirProblem(ROOT, 'C:/Users/usuario/AppData/Local/pixelbot/backups'), '')
})

test('backupDirProblem: rechaza la carpeta dentro del proyecto', () => {
  assert.equal(backupDirProblem(ROOT, path.join(ROOT, 'backups')), 'dentro del proyecto')
  assert.equal(backupDirProblem(ROOT, ROOT), 'dentro del proyecto')
  assert.equal(backupDirProblem(ROOT, path.join(ROOT, 'data', 'backups')), 'dentro del proyecto')
})

test('backupDirProblem: rechaza rutas dentro de OneDrive', () => {
  assert.equal(
    backupDirProblem(ROOT, 'C:/Users/usuario/OneDrive/Desktop/bot-stickers/backups'),
    'dentro de OneDrive',
  )
  assert.equal(
    backupDirProblem(ROOT, 'C:/Users/usuario/OneDrive - Personal/backups'),
    'dentro de OneDrive',
  )
})

test('backupDirProblem: no confunde nombres que solo contienen "OneDrive"', () => {
  assert.equal(backupDirProblem(ROOT, 'C:/Users/usuario/OneDriveBackups/pixelbot'), '')
})
