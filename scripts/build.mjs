import { cp, mkdir, readdir, copyFile } from 'node:fs/promises'
import { join } from 'node:path'

const modules = 'node_modules'
await mkdir('dist/ocr', { recursive: true })
await mkdir('dist/vendor', { recursive: true })
await cp('src', 'dist', { recursive: true, force: true })

const library = join(modules, 'tesseract.js', 'dist')
await copyFile(join(library, 'tesseract.min.js'), 'dist/ocr/tesseract.min.js')
await copyFile(join(library, 'worker.min.js'), 'dist/ocr/worker.min.js')
const core = join(modules, 'tesseract.js-core')
for (const name of await readdir(core)) {
  if (/^tesseract-core-.*lstm\.wasm\.js$|^tesseract-core-lstm\.wasm\.js$/.test(name)) {
    await copyFile(join(core, name), join('dist/ocr', name))
  }
}
for (const language of ['eng', 'msa']) {
  const file = language + '.traineddata.gz'
  await copyFile(join(modules, '@tesseract.js-data', language, '4.0.0_best_int', file), join('dist/ocr', file))
}
await copyFile(join(modules, 'papaparse', 'papaparse.min.js'), 'dist/vendor/papaparse.js')
await mkdir('dist/licenses', { recursive: true })
for (const [name, file] of [['tesseract.js', 'LICENSE.md'], ['tesseract.js-core', 'LICENSE'], ['papaparse', 'LICENSE']]) {
  await copyFile(join(modules, name, file), join('dist/licenses', name + '.txt'))
}
console.log('Ringgit Ledger built in dist.')

