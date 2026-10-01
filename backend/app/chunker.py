"""생기부 텍스트를 항목(섹션)·학년·영역 메타데이터가 붙은 청크로 나눈다.

PDF에서 뽑은 텍스트는 표 구조가 깨져 있으므로 헤더/학년 탐지는 best-effort다.
"""

import re
from dataclasses import dataclass

SECTIONS: list[tuple[str, re.Pattern[str]]] = [
    ("인적·학적사항", re.compile(r"인적\s*[·ㆍ.]?\s*학적\s*사항|인\s*적\s*사\s*항|학\s*적\s*사\s*항")),
    ("출결상황", re.compile(r"출\s*결\s*상\s*황")),
    ("수상경력", re.compile(r"수\s*상\s*경\s*력")),
    ("자격증", re.compile(r"자격증\s*및\s*인증")),
    ("창의적 체험활동", re.compile(r"창의적\s*체험\s*활동\s*상황")),
    ("교과 세특", re.compile(r"교과\s*학습\s*발달\s*상황|세부\s*능력\s*및\s*특기\s*사항")),
    ("독서활동", re.compile(r"독서\s*활동\s*상황")),
    ("행동특성 및 종합의견", re.compile(r"행동\s*특성\s*및\s*종합\s*의견")),
]
# 개인정보뿐이라 면접 질문 근거로 쓸 일이 없는 항목은 색인하지 않는다.
SKIP_SECTIONS = {"인적·학적사항", "출결상황"}

AREAS = ("자율활동", "동아리활동", "봉사활동", "진로활동")
_GRADE_LINE = re.compile(r"^\W*([1-3])\s*학년\W*$")
_GRADE_INLINE = re.compile(r"(?:^|\s|\[|\()([1-3])\s*학년")
_SUBJECT_LINE = re.compile(r"^([가-힣A-Za-zⅠⅡ·\s]{1,14}?)\s*:\s")
_GRADE_AREA =re.compile(rf"^\s*([1-3])\s+({'|'.join(AREAS)})")
CHUNK_SIZE = 520
CHUNK_OVERLAP = 90


@dataclass
class Chunk:
    text: str
    section: str
    grade: int  # 0 = 알 수 없음
    area: str


def _detect_section(line: str) -> str | None:
    if len(line) > 48:
        return None
    for name, pattern in SECTIONS:
        if pattern.search(line):
            return name
    return None


def _split(text: str) -> list[str]:
    if len(text) <= CHUNK_SIZE:
        return [text]
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if s.strip()]
    chunks: list[str] = []
    buf = ""
    for sentence in sentences:
        # 문장 하나가 청크보다 길면 강제로 자른다.
        while len(sentence) > CHUNK_SIZE:
            if buf:
                chunks.append(buf)
                buf = ""
            chunks.append(sentence[:CHUNK_SIZE])
            sentence = sentence[CHUNK_SIZE - CHUNK_OVERLAP :]
        if len(buf) + len(sentence) + 1 > CHUNK_SIZE and buf:
            chunks.append(buf)
            buf = buf[-CHUNK_OVERLAP:] + " " + sentence
        else:
            buf = f"{buf} {sentence}".strip()
    if buf:
        chunks.append(buf)
    return chunks


def chunk_record(text: str) -> list[Chunk]:
    chunks: list[Chunk] = []
    section, grade, area = "기타", 0, ""
    buf: list[str] = []

    def flush() -> None:
        body = " ".join(buf).strip()
        buf.clear()
        if len(body) < 12 or section in SKIP_SECTIONS:
            return
        for piece in _split(body):
            chunks.append(Chunk(text=piece, section=section, grade=grade, area=area))

    for raw in text.splitlines():
        line = re.sub(r"\s+", " ", raw).strip()
        if not line:
            continue

        new_section = _detect_section(line)
        if new_section:
            flush()
            # 섹션이 바뀌면 학년/영역은 다시 탐지한다. 세특 표 안에서 같은 헤더가 반복되면 유지.
            if new_section != section:
                section, grade, area = new_section, 0, ""
            continue

        m = _GRADE_LINE.match(line) or _GRADE_AREA.match(line)
        if not m and len(line) < 30:
            m = _GRADE_INLINE.search(line)
        if m:
            new_grade = int(m.group(1))
            if new_grade != grade:
                flush()
                grade = new_grade
            if _GRADE_LINE.match(line):
                continue

        for name in AREAS:
            if re.match(rf"^(?:[1-3]\s+)?{name}", line):
                if name != area:
                    flush()
                    area = name
                break
        else:
            # 세특은 "과목명: 내용" 줄마다 과목이 바뀐다.
            subject = _SUBJECT_LINE.match(line) if section == "교과 세특" else None
            if subject:
                flush()
                area = subject.group(1).strip()

        buf.append(line)

    flush()
    return chunks
