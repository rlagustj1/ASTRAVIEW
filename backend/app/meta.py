"""난이도·면접관 정의. 프론트엔드는 /api/meta로 받아 그대로 그린다."""

from typing import Any

QUESTION_TYPES = {
    "basic": "기본 질문 — 생기부 기재 내용의 진위와 동기·역할을 확인",
    "deep": "심층 질문 — 과정·판단 근거·한계를 파고들고 생기부와의 불일치를 검증",
    "major": "전공 질문 — 지원 학과의 개념·원리와 연결해 학술적 깊이를 검증",
}

DIFFICULTIES: dict[str, dict[str, Any]] = {
    "apollon": {
        "id": "apollon",
        "name": "Apollon",
        "ko": "아폴론",
        "concept": "이성과 질서",
        "description": "기본 진위 검증",
        "ratio": {"basic": 70, "deep": 30, "major": 0},
        "feedback": "답변 유효성, 목소리 톤 점검",
        "tone": (
            "차분하고 정돈된 태도로 묻는다. 지원자가 생기부에 적힌 활동을 실제로 했는지, "
            "동기와 역할을 스스로 설명할 수 있는지 확인하는 데 집중한다. 압박하지 않는다."
        ),
        "report_focus": "답변이 질문에 맞게 유효했는지, 전달(말의 속도·군말·시선)이 안정적이었는지",
    },
    "chaos": {
        "id": "chaos",
        "name": "Chaos",
        "ko": "카오스",
        "concept": "혼돈과 균열",
        "description": "생기부 허점 파헤치기",
        "ratio": {"basic": 40, "deep": 40, "major": 20},
        "feedback": "논리적 모순, 생기부 일치도 분석",
        "tone": (
            "생기부 기록의 빈틈을 찾는다. 수치·성과·역할이 과장되었을 가능성, 활동 간 앞뒤가 "
            "맞지 않는 지점, 답변과 기록이 어긋나는 지점을 정확히 짚어 묻는다."
        ),
        "report_focus": "답변 안의 논리적 모순과, 답변이 생기부 기록과 얼마나 일치했는지",
    },
    "zarathustra": {
        "id": "zarathustra",
        "name": "Zarathustra",
        "ko": "자라투스트라",
        "concept": "우상의 파괴",
        "description": "압박 & 돌발 질문",
        "ratio": {"basic": 20, "deep": 50, "major": 30},
        "feedback": "꼬리질문 방어력, 압박 대응력",
        "tone": (
            "압박 면접이다. 답변을 그대로 받아들이지 않고 '왜', '정말', '반대로 생각하면'으로 "
            "되묻는다. 직전 답변의 가장 약한 고리를 잡아 꼬리질문을 잇고, 예상하기 어려운 "
            "돌발 질문을 섞는다. 무례하지는 않되 짧고 단호하게 말한다."
        ),
        "report_focus": "꼬리질문이 이어질 때 논리를 지켜냈는지, 압박 속에서 침착하게 대응했는지",
    },
    "ubermensch": {
        "id": "ubermensch",
        "name": "Übermensch",
        "ko": "위버멘쉬",
        "concept": "극복과 초월",
        "description": "전공 한계 극복",
        "ratio": {"basic": 0, "deep": 40, "major": 60},
        "feedback": "학술적 깊이, 돌발 논리 검증",
        "tone": (
            "전공 구술 면접에 가깝다. 생기부 활동에 쓰인 개념의 원리·가정·한계를 묻고, 고교 "
            "과정을 한 단계 넘어서는 상황으로 확장해 지원자가 스스로 추론하게 만든다."
        ),
        "report_focus": "개념을 정확히 이해하고 있는지, 낯선 조건에서도 논리를 세워 추론했는지",
    },
}

# 3x3 격자 순서. style 은 꼬리질문 프롬프트에 그대로 들어간다.
PROFESSORS: list[dict[str, Any]] = [
    {"id": 0, "name": "서윤 교수", "role": "입학사정관", "style": "온화하고 경청하는 말투", "types": ["basic"]},
    {"id": 1, "name": "도현 교수", "role": "전공 교수", "style": "원리부터 따지는 꼼꼼한 말투", "types": ["major", "deep"]},
    {"id": 2, "name": "하린 교수", "role": "학과장", "style": "핵심만 짧게 묻는 단호한 말투", "types": ["deep"]},
    {"id": 3, "name": "준서 교수", "role": "전공 교수", "style": "수식과 정의를 요구하는 엄밀한 말투", "types": ["major"]},
    {"id": 4, "name": "지안 교수", "role": "위원장", "style": "차분하게 전체 흐름을 정리하는 말투", "types": ["basic", "deep"]},
    {"id": 5, "name": "민재 교수", "role": "입학사정관", "style": "기록과 답변을 대조하는 날카로운 말투", "types": ["deep"]},
    {"id": 6, "name": "수아 교수", "role": "교양 교수", "style": "뜻밖의 관점을 던지는 호기심 많은 말투", "types": ["basic", "deep"]},
    {"id": 7, "name": "태윤 교수", "role": "전공 교수", "style": "반례를 들어 되묻는 도전적인 말투", "types": ["major", "deep"]},
    {"id": 8, "name": "은호 교수", "role": "입학사정관", "style": "동기와 가치관을 묻는 따뜻한 말투", "types": ["basic"]},
]

ADMISSION_TYPES = ["학생부종합", "학생부교과", "특기자", "기회균형", "기타"]


def build_plan(difficulty: str, total: int) -> list[str]:
    """질문 비율을 총 문항 수에 맞춰 최대잉여법으로 배분하고 기본→심층→전공 순으로 나열한다."""
    ratio = DIFFICULTIES[difficulty]["ratio"]
    order = ["basic", "deep", "major"]
    exact = {t: total * ratio[t] / 100 for t in order}
    counts = {t: int(exact[t]) for t in order}
    remainder = total - sum(counts.values())
    for t in sorted(order, key=lambda t: exact[t] - counts[t], reverse=True)[:remainder]:
        counts[t] += 1
    return [t for t in order for _ in range(counts[t])]


def pick_professor(qtype: str, index: int, previous: int | None) -> int:
    candidates = [p["id"] for p in PROFESSORS if qtype in p["types"]]
    choice = candidates[index % len(candidates)]
    if choice == previous and len(candidates) > 1:
        choice = candidates[(index + 1) % len(candidates)]
    return choice
