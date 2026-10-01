// pdf.js가 한글 PDF의 글자 매핑(CMap)을 읽을 수 있도록 public/ 으로 복사한다.
// CDN 대신 로컬에서 제공해, 생기부를 여는 동안 외부로 나가는 요청이 없게 한다.
import { cpSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = resolve(root, 'node_modules/pdfjs-dist/cmaps')

if (existsSync(source)) {
  cpSync(source, resolve(root, 'public/cmaps'), { recursive: true })
  console.log('copied pdf.js cmaps -> public/cmaps')
}
