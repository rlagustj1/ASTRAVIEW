"""생기부 텍스트를 항목(섹션)·학년·영역 메타데이터가 붙은 청크로 나눈다.

PDF에서 뽑은 텍스트는 표 구조가 깨져 있으므로 헤더/학년 탐지는 best-effort다.
"""

import re
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Any

SECTIONS: list[tuple[str, re.Pattern[str]]] = [
    ("인적·학적사항", re.compile(r"인적\s*[·ㆍ.]?\s*학적\s*사항|인\s*적\s*사\s*항|학\s*적\s*사\s*항")),
    ("출결상황", re.compile(r"출\s*결\s*상\s*황")),
    ("수상경력", re.compile(r"수\s*상\s*경\s*력")),
    ("봉사활동실적", re.compile(r"봉사\s*활동\s*실적")),
    ("자격증", re.compile(r"자격증\s*및\s*인증")),
    ("창의적 체험활동", re.compile(r"창의적\s*체험\s*활동\s*상황")),
    ("교과 세특", re.compile(r"교과\s*학습\s*발달\s*상황|세부\s*능력\s*및\s*특기\s*사항")),
    ("독서활동", re.compile(r"독서\s*활동\s*상황")),
    ("행동특성 및 종합의견", re.compile(r"행동\s*특성\s*및\s*종합\s*의견")),
]
# 개인정보뿐이라 면접 질문 근거로 쓸 일이 없는 항목은 색인하지 않는다.
SKIP_SECTIONS = {"인적·학적사항", "출결상황", "봉사활동실적"}

AREAS = ("자율활동", "동아리활동", "봉사활동", "진로활동")
_GRADE_LINE = re.compile(r"^\W*([1-3])\s*학년\W*$")
_GRADE_INLINE = re.compile(r"(?:^|\s|\[|\()([1-3])\s*학년")
# 나이스 양식은 "(1학기)체육: 내용"처럼 학기 표시가 과목 앞에 붙는다.
_SUBJECT_LINE = re.compile(r"^(\(\s*[12]\s*학기\s*\))?\s*([가-힣A-Za-zⅠⅡ·\s]{1,14}?)\s*:\s*")
_GRADE_AREA = re.compile(rf"^\s*([1-3])\s+({'|'.join(AREAS)})")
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


# 세특 칸 안에 과목 이름 없이 들어가는 나이스 항목. 앞 과목의 글에 붙어 나오므로 따로 떼어 낸다.
_AUTONOMY = "수업량 유연화에 따른"
AUTONOMY_TITLE = "학교 자율적 교육활동"


def _lines(text: str) -> Iterator[str]:
    for raw in text.splitlines():
        for part in re.split(rf"(?={_AUTONOMY})", raw):
            line = re.sub(r"\s+", " ", part).strip()
            if line:
                yield line


def _segments(text: str) -> Iterator[tuple[str, int, str, str]]:
    """텍스트를 (섹션, 학년, 영역·과목, 본문) 묶음으로 끊어 순서대로 내놓는다."""
    section, grade, area = "기타", 0, ""
    buf: list[str] = []
    # 학년 줄 바로 뒤에 섹션 제목이 오는 양식이 있다("[2학년]" 다음에 "세부능력 및 특기사항").
    # 방금 읽은 학년은 섹션이 바뀌어도 버리지 않는다.
    fresh_grade = False

    def flush() -> Iterator[tuple[str, int, str, str]]:
        body = " ".join(buf).strip()
        buf.clear()
        if len(body) >= 12 and section not in SKIP_SECTIONS:
            yield section, grade, area, body

    lines = list(_lines(text))
    for i, line in enumerate(lines):
        new_section = _detect_section(line)
        if new_section:
            yield from flush()
            # 섹션이 바뀌면 학년/영역은 다시 탐지한다. 세특 표 안에서 같은 헤더가 반복되면 유지.
            if new_section != section:
                section, grade, area = new_section, grade if fresh_grade else 0, ""
            continue

        m = _GRADE_LINE.match(line) or _GRADE_AREA.match(line)
        if not m and len(line) < 30:
            m = _GRADE_INLINE.search(line)
        if m:
            new_grade = int(m.group(1))
            # 세특 표의 '학기' 칸(1, 2)이 학년 줄로 잘못 옮겨지는 일이 있다. 세특은 1학년부터 차례로
            # 적히고 학년 제목 뒤에는 표나 과목이 오므로, 거꾸로 가거나 연달아 나오는 학년 줄은 버린다.
            neighbors = lines[max(i - 1, 0) : i] + lines[i + 1 : i + 2]
            spurious = section == "교과 세특" and (
                0 < new_grade < grade or any(_GRADE_LINE.match(n) for n in neighbors)
            )
            if not spurious and new_grade != grade:
                yield from flush()
                grade = new_grade
            if _GRADE_LINE.match(line):
                fresh_grade = not spurious
                continue

        for name in AREAS:
            if re.match(rf"^(?:[1-3]\s+)?{name}", line):
                if name != area:
                    yield from flush()
                    area = name
                break
        else:
            # 세특은 "과목명: 내용" 줄마다 과목이 바뀐다.
            subject = _SUBJECT_LINE.match(line) if section == "교과 세특" else None
            if section == "교과 세특" and line.startswith(_AUTONOMY):
                yield from flush()
                area = AUTONOMY_TITLE
            elif subject:
                semester, name = subject.group(1), subject.group(2).strip()
                rest = line[subject.end() :]
                body = f"{semester} {rest}" if semester else rest
                if name == area and buf:
                    # 같은 과목의 다음 학기 기록. 과목 이름은 이미 있으니 내용만 잇는다.
                    line = body
                else:
                    if name != area:
                        yield from flush()
                        area = name
                    line = f"{name}: {body}"

        buf.append(line)
        fresh_grade = False

    yield from flush()


def chunk_record(text: str) -> list[Chunk]:
    """검색용. 긴 본문은 겹치는 조각으로 자른다."""
    return [
        Chunk(text=piece, section=section, grade=grade, area=area)
        for section, grade, area, body in _segments(text)
        for piece in _split(body)
    ]


# 대시보드를 만들 만한 내용이 있는 섹션. 수상·자격증·독서는 목록뿐이라 뺀다.
ENTRY_SECTIONS = ("창의적 체험활동", "교과 세특", "행동특성 및 종합의견")


def _strip_label(body: str, area: str) -> str:
    """본문 맨 앞의 "과목명: " 머리말은 제목과 겹치므로 뗀다."""
    if not area:
        return body
    label = re.match(rf"^(?:[1-3]\s+)?{re.escape(area)}\s*:\s*", body)
    return body[label.end() :] if label else body


def segment_record(text: str) -> list[dict[str, Any]]:
    """AstraBook 항목. 학년·과목(영역) 하나가 항목 하나이고, 본문은 자르지 않는다."""
    entries: dict[tuple[str, int, str], dict[str, Any]] = {}
    for section, grade, area, body in _segments(text):
        if section not in ENTRY_SECTIONS:
            continue
        key = (section, grade, area)
        body = _strip_label(body, area)
        if key in entries:
            # 표가 쪽을 넘어가며 같은 과목이 다시 나온 경우
            entries[key]["text"] += " " + body
            continue
        title = area or ("행동특성 및 종합의견" if section.startswith("행동특성") else section)
        entries[key] = {"grade": grade, "section": section, "title": title, "text": body}

    # 학년 제목이 적힌 쪽이 빠진 스캔본이면 첫 세특 묶음의 학년을 알 수 없다.
    # 그다음에 나오는 학년 제목의 바로 앞 학년으로 본다.
    subjects = [e for e in entries.values() if e["section"] == "교과 세특"]
    first_known = next((e["grade"] for e in subjects if e["grade"]), 0)
    for entry in subjects:
        if entry["grade"]:
            break
        entry["grade"] = max(first_known - 1, 0)
    ordered = sorted(
        entries.values(), key=lambda e: (e["grade"] or 9, ENTRY_SECTIONS.index(e["section"]))
    )
    return [{"id": f"e{i}", **entry} for i, entry in enumerate(ordered)]
