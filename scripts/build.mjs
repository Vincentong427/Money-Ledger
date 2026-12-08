import { createHash } from 'node:crypto'
import { cp, mkdir, readdir, copyFile, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'

const modules = 'node_modules'
await mkdir('dist/ocr', { recursive: true })
await mkdir('dist/vendor', { recursive: true })
await cp('src', 'dist', { recursive: true, force: true })

// Keep the entry point and its imports under the same versioned URL so a
// browser cannot combine cached form code with a different release of sync.
const moduleFiles = (await readdir('src', { recursive: true, withFileTypes: true }))
  .filter((file) => file.isFile() && /\.m?js$/.test(file.name))
  .map((file) => relative('src', join(file.parentPath, file.name)))
  .sort()
const moduleContents = await Promise.all(moduleFiles.map((file) => readFile(join('src', file))))
const moduleHash = createHash('sha256')
for (const [index, file] of moduleFiles.entries()) {
  moduleHash.update(file).update('\0').update(moduleContents[index]).update('\0')
}
const moduleVersion = moduleHash.digest('hex').slice(0, 16)
const moduleDirectory = join('dist', 'modules', moduleVersion)
for (const [index, file] of moduleFiles.entries()) {
  const output = join(moduleDirectory, file)
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, moduleContents[index])
}
const html = await readFile('src/index.html', 'utf8')
await writeFile('dist/index.html', html.replace('./app.js', `./modules/${moduleVersion}/app.js`))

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
console.log('Money Ledger built in dist.')

