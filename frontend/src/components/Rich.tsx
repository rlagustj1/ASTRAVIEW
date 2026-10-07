import katex from 'katex'
import 'katex/dist/katex.min.css'
import { Fragment, useMemo, type ReactNode } from 'react'

// \( \) · \[ \] · $$ $$ · $ $ 로 감싼 LaTeX. 금액 표기($5)와 헷갈리지 않게 한 줄짜리 $…$는 양 끝이 공백이 아닐 때만 수식으로 본다.
const MATH = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?=\S)[^$\n]{0,118}\S\$)/g

function Tex({ source }: { source: string }) {
  const html = useMemo(() => {
    const display = source.startsWith('$$') || source.startsWith('\\[')
    const edge = source.startsWith('$') && !source.startsWith('$$') ? 1 : 2
    try {
      return katex.renderToString(source.slice(edge, -edge), { displayMode: display, throwOnError: false })
    } catch {
      return null
    }
  }, [source])
  // 그리지 못한 식은 받은 글자 그대로 보여 준다.
  return html ? <span dangerouslySetInnerHTML={{ __html: html }} /> : <>{source}</>
}

/** 글 속의 LaTeX 수식을 그려 준다. 수식이 아닌 부분은 rest 로 넘긴다. */
export function math(text: string, rest: (plain: string, key: number) => ReactNode = (plain) => plain): ReactNode {
  if (!text.includes('$') && !text.includes('\\')) return rest(text, 0)
  return text
    .split(MATH)
    .map((part, i) => (i % 2 ? <Tex key={i} source={part} /> : <Fragment key={i}>{rest(part, i)}</Fragment>))
}

/** 튜터가 쓰는 **굵게**·*기울임* 강조만 풀어서 보여 준다. 그 밖의 마크다운은 글자 그대로 둔다. */
function emphasis(text: string): ReactNode {
  return text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4)
      return (
        <strong key={i} className="font-semibold text-amber">
          {part.slice(2, -2)}
        </strong>
      )
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) return <em key={i}>{part.slice(1, -1)}</em>
    return part
  })
}

/** 수식과 강조를 함께 푼다. 수식 안의 별표는 건드리지 않는다. */
export function rich(text: string): ReactNode {
  return math(text, emphasis)
}
