/**
 * 생기부 PDF를 텍스트로 바꾼다.
 * 글자가 들어 있는 PDF는 브라우저 안에서만 처리하고, 스캔본은 쪽 이미지를 서버로 보내 읽는다.
 */

interface TextItem {
  str: string
  transform: number[]
}

export interface ParsedPdf {
  text: string
  pages: number
  /** 지운 개인정보 항목 수 (주민번호·전화번호·인적사항 줄) */
  redacted: number
  /** 스캔본이라 쪽 이미지를 보내 읽었는지 */
  scanned: boolean
}

const SECTION_AFTER_PERSONAL = /출\s*결\s*상\s*황|수\s*상\s*경\s*력|자격증|창의적\s*체험|교과\s*학습|독서\s*활동|행동\s*특성/

/** 면접 준비에 필요 없는 개인 식별 정보를 업로드 전에 지운다. */
export function scrubPII(text: string): { text: string; redacted: number } {
  let redacted = 0
  const out: string[] = []
  let inPersonal = false

  for (const line of text.split('\n')) {
    const short = line.length < 48
    if (short && /인적\s*[·ㆍ.]?\s*학적\s*사항|인\s*적\s*사\s*항/.test(line)) {
      inPersonal = true
      continue
    }
    if (inPersonal) {
      if (short && SECTION_AFTER_PERSONAL.test(line)) {
        inPersonal = false
      } else {
        redacted++
        continue
      }
    }
    out.push(
      line
        .replace(/\d{6}\s*-\s*[1-4]\d{6}/g, () => (redacted++, '[주민번호 삭제]'))
        .replace(/01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}/g, () => (redacted++, '[전화번호 삭제]')),
    )
  }
  return { text: out.join('\n'), redacted }
}

async function openPdf(file: File) {
  const pdfjs = await import('pdfjs-dist')
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  return pdfjs.getDocument({
    data: await file.arrayBuffer(),
    // 글꼴을 내장하지 않은 한글 PDF는 CMap이 있어야 글자를 읽을 수 있다. (scripts/copy-assets.mjs)
    cMapUrl: '/cmaps/',
    cMapPacked: true,
  }).promise
}

export async function parsePdf(file: File): Promise<ParsedPdf> {
  const doc = await openPdf(file)
  const pages: string[] = []

  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n)
    const content = await page.getTextContent()
    const items = (content.items as TextItem[]).filter((i) => typeof i.str === 'string' && i.str.trim())

    // 같은 높이(y)에 놓인 조각을 한 줄로 묶어 표의 행을 복원한다.
    const rows: { y: number; cells: { x: number; str: string }[] }[] = []
    for (const item of items) {
      const [x, y] = [item.transform[4], item.transform[5]]
      const row = rows.find((r) => Math.abs(r.y - y) < 3)
      if (row) row.cells.push({ x, str: item.str })
      else rows.push({ y, cells: [{ x, str: item.str }] })
    }
    rows.sort((a, b) => b.y - a.y)
    pages.push(
      rows
        .map((r) =>
          r.cells
            .sort((a, b) => a.x - b.x)
            .map((c) => c.str)
            .join(' '),
        )
        .join('\n'),
    )
  }

  const { text, redacted } = scrubPII(pages.join('\n'))
  return { text, pages: doc.numPages, redacted, scanned: false }
}

/** 글자 층이 없는 스캔본인지. 쪽당 글자가 거의 없으면 스캔본으로 본다. */
export function looksScanned(parsed: ParsedPdf): boolean {
  return parsed.text.replace(/\s/g, '').length < parsed.pages * 40
}

// 긴 변 기준 픽셀 수. 작은 글씨가 읽힐 만큼 크되 전송량은 쪽당 1MB 안쪽으로 유지한다.
const OCR_LONG_SIDE = 2000
const OCR_CONCURRENCY = 4

/**
 * 스캔본을 쪽마다 이미지로 그려 서버(OpenAI)로 보내 글로 옮긴다.
 * 텍스트 PDF와 달리 쪽 이미지가 기기 밖으로 나간다.
 */
export async function ocrPdf(
  file: File,
  read: (image: string) => Promise<string>,
  onProgress: (done: number, total: number) => void,
): Promise<ParsedPdf> {
  const doc = await openPdf(file)
  const total = doc.numPages
  const texts = new Array<string>(total).fill('')
  let next = 1
  let done = 0
  onProgress(0, total)

  const worker = async () => {
    while (next <= total) {
      const n = next++
      const page = await doc.getPage(n)
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: OCR_LONG_SIDE / Math.max(base.width, base.height) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      await page.render({ canvas, viewport }).promise
      texts[n - 1] = await read(canvas.toDataURL('image/jpeg', 0.85))
      // 캔버스 메모리를 바로 돌려준다.
      canvas.width = canvas.height = 0
      onProgress(++done, total)
    }
  }
  await Promise.all(Array.from({ length: Math.min(OCR_CONCURRENCY, total) }, worker))

  const { text, redacted } = scrubPII(texts.join('\n'))
  return { text, pages: total, redacted, scanned: true }
}
