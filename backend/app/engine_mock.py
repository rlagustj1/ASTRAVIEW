"""API 키 없이 화면 흐름을 확인하기 위한 데모 엔진.

LLM을 흉내 내지 않는다. 생기부 청크에 고정 문형을 끼워 넣을 뿐이므로
질문·평가의 품질은 실제 엔진과 비교할 수 없다. 응답에는 항상 engine="mock"이 붙는다.
"""

import re
import time
from collections.abc import Iterator
from typing import Any

from . import rag
from .config import MODEL
from .sample import SAMPLE_BOOK

_PREFERRED = {
    "basic": ("창의적 체험활동", "행동특성 및 종합의견"),
    "deep": ("창의적 체험활동", "교과 세특"),
    "major": ("교과 세특", "창의적 체험활동"),
}

_TEMPLATES = {
    "basic": [
        "생활기록부에 {snippet} 라는 기록이 있습니다. 이 활동을 시작하게 된 계기와 본인이 맡은 역할을 구체적으로 말씀해 주세요.",
        "{snippet} 라는 기록과 관련해서, 활동 과정에서 가장 기억에 남는 순간과 그 이유를 설명해 주세요.",
    ],
    "deep": [
        "{snippet} 라고 적혀 있습니다. 그 과정에서 가장 어려웠던 지점은 무엇이었고, 다른 방법 대신 그 방법을 고른 이유는 무엇입니까?",
        "기록에 {snippet} 라고 되어 있는데, 그 결과를 어떤 기준으로 확인했는지, 그리고 한계는 무엇이었는지 말씀해 주세요.",
    ],
    "major": [
        "{snippet} 라는 활동에 쓰인 핵심 개념 하나를 골라, {department} 전공 관점에서 원리를 설명해 주세요.",
        "{snippet} 라는 탐구의 조건을 하나 바꾼다면 결과가 어떻게 달라질지, 근거를 들어 추론해 보세요.",
    ],
}


def _sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if len(s.strip()) > 8]


def _snippet(text: str, limit: int = 58) -> str:
    first = _sentences(text)[0] if _sentences(text) else text
    first = re.sub(r"^[^:]{1,14}:\s*", "", first).rstrip(".")
    return first if len(first) <= limit else first[:limit].rstrip() + "…"


class MockEngine:
    name = "mock"
    model = f"demo (키 연결 시 {MODEL})"

    def next_question(
        self,
        record: dict[str, Any],
        session: dict[str, Any],
        qtype: str,
        professor: int,
        chunks: list[dict[str, Any]],
    ) -> dict[str, Any]:
        turns = session["turns"]
        index = len(turns)
        last = turns[-1] if turns else None

        if index == 0 and qtype == "basic":
            return {
                "question": f"먼저 간단한 자기소개와 함께, {record['department']}에 지원한 동기를 생기부 활동 하나와 연결해서 말씀해 주세요.",
                "is_followup": False,
                "intent": "지원 동기가 생기부 활동과 자연스럽게 이어지는지 확인",
                "evidence": "",
            }

        if (
            last
            and not last.get("is_followup")
            and session["difficulty"] != "apollon"
            and len(last.get("answer") or "") < 40
        ):
            return {
                "question": "방금 답변은 다소 추상적으로 들립니다. 실제로 했던 과정이나 수치를 들어 다시 설명해 주시겠습니까?",
                "is_followup": True,
                "intent": "짧은 답변에 대해 구체적 근거를 요구",
                "evidence": "",
            }

        used = {t.get("evidence") for t in turns}
        pool = rag.all_chunks(record["id"])
        ranked = sorted(
            pool,
            key=lambda c: (
                _PREFERRED[qtype].index(c["section"]) if c["section"] in _PREFERRED[qtype] else 9,
                -c.get("grade", 0),
            ),
        )
        chunk = next((c for c in ranked if _snippet(c["text"]) not in used), ranked[0] if ranked else None)
        if chunk is None:
            return {
                "question": "생기부에서 가장 의미 있었던 활동 하나를 골라 설명해 주세요.",
                "is_followup": False,
                "intent": "대표 활동 확인",
                "evidence": "",
            }
        snippet = _snippet(chunk["text"])
        template = _TEMPLATES[qtype][index % len(_TEMPLATES[qtype])]
        return {
            "question": template.format(snippet=snippet, department=record["department"]),
            "is_followup": False,
            "intent": {
                "basic": "기재된 활동을 실제로 수행했는지, 동기와 역할을 설명할 수 있는지 확인",
                "deep": "과정의 판단 근거와 한계 인식을 확인",
                "major": "활동에 쓰인 개념을 전공 관점에서 이해하고 있는지 확인",
            }[qtype],
            "evidence": snippet,
        }

    def report(
        self, record: dict[str, Any], session: dict[str, Any], chunks: list[dict[str, Any]]
    ) -> dict[str, Any]:
        record_tokens = set(re.findall(r"[가-힣A-Za-z]{2,}", record["text"]))
        answers = []
        for t in session["turns"]:
            answer = t.get("answer") or ""
            tokens = set(re.findall(r"[가-힣A-Za-z]{2,}", answer))
            overlap = len(tokens & record_tokens)
            score = max(10, min(95, 25 + len(answer) // 5 + overlap * 3)) if answer else 0
            answers.append(
                {
                    "index": t["index"],
                    "score": score,
                    "feedback": (
                        "답변이 입력되지 않았습니다."
                        if not answer
                        else f"데모 엔진은 내용을 평가하지 못합니다. 답변 길이 {len(answer)}자, 생기부와 겹치는 표현 {overlap}개를 기준으로 한 참고 점수입니다."
                    ),
                    "better_answer": "API 키를 연결하면 생기부 근거로 구성한 모범 답변 뼈대가 여기에 표시됩니다.",
                }
            )
        mean = round(sum(a["score"] for a in answers) / len(answers)) if answers else 0
        return {
            "scores": {"logic": mean, "consistency": mean, "depth": max(0, mean - 8)},
            "summary": "데모 엔진으로 생성한 리포트입니다. 점수는 답변 길이와 생기부 표현 겹침만으로 계산한 참고값이며, 논리성·정합성·학술적 깊이에 대한 실제 평가는 API 키를 연결해야 제공됩니다.",
            "strengths": ["면접을 끝까지 완주했습니다."],
            "improvements": ["backend/.env 에 OPENAI_API_KEY 를 넣고 다시 진행하면 문항별 피드백을 받을 수 있습니다."],
            "contradictions": [],
            "answers": answers,
        }

    def book(self, record: dict[str, Any], chunks: list[dict[str, Any]]) -> dict[str, Any]:
        if record.get("sample"):
            return SAMPLE_BOOK

        category_of = {"동아리활동": "동아리", "자율활동": "자율", "진로활동": "진로", "봉사활동": "봉사"}
        cards = []
        for c in rag.all_chunks(record["id"]):
            if c["section"] not in ("창의적 체험활동", "교과 세특"):
                continue
            s = _sentences(c["text"])
            if len(s) < 2:
                continue
            missing = "데모 엔진은 이 항목을 분리하지 못했습니다"
            cards.append(
                {
                    "title": _snippet(c["text"], 26),
                    "grade": c.get("grade", 0),
                    "category": category_of.get(c.get("area", ""), "세특" if c["section"] == "교과 세특" else "기타"),
                    "subject": c.get("area") or c["section"],
                    "situation": s[0],
                    "task": s[1] if len(s) > 3 else missing,
                    "action": " ".join(s[2:-1]) if len(s) > 3 else s[1] if len(s) > 2 else missing,
                    "result": s[-1] if len(s) > 2 else missing,
                    "learning": "API 키를 연결하면 배운 점과 한계 인식을 정리해 드립니다.",
                    "keywords": [],
                    "expected_questions": [f"{_snippet(c['text'], 30)} — 이 활동에서 본인의 역할은 무엇이었습니까?"],
                }
            )
            if len(cards) >= 12:
                break
        cards.sort(key=lambda card: card["grade"])
        links = [
            {"source": i, "target": i + 1, "label": "다음 학년으로 이어짐"}
            for i in range(len(cards) - 1)
            if 0 < cards[i]["grade"] < cards[i + 1]["grade"]
        ]
        return {"cards": cards, "links": links}

    def tutor_stream(
        self,
        record: dict[str, Any],
        card: dict[str, Any],
        chunks: list[dict[str, Any]],
        summary: str | None,
        messages: list[dict[str, str]],
    ) -> Iterator[str]:
        question = messages[-1]["content"]
        if "비유" in question:
            body = f"'{card['title']}'을 비유로 풀면 이렇습니다. {card['action']} — 이것을 일상적인 장면에 빗대어 설명하는 연습을 해 보세요."
        elif "압박" in question or "방어" in question:
            body = f"압박 질문은 보통 결과의 근거를 겨냥합니다. '{card['result']}'를 어떻게 확인했는지, 그리고 '{card['learning']}'을 한계 인식으로 먼저 꺼내면 방어하기 쉽습니다."
        elif "꼬리질문" in question or "예상" in question:
            body = "이 카드에서 나올 만한 질문은 다음과 같습니다. " + " / ".join(card.get("expected_questions") or ["예상 질문이 아직 없습니다."])
        else:
            body = f"이 활동의 핵심은 '{card['learning']}'입니다. 방금 말씀하신 내용을 상황, 과제, 행동, 결과 순서로 다시 정리해서 말해 보시겠어요?"
        reply = "[데모 응답] " + body
        for token in re.findall(r"\S+\s*", reply):
            time.sleep(0.03)
            yield token

    def summarize(self, prior: str | None, messages: list[dict[str, Any]]) -> str:
        lines = [prior] if prior else []
        lines += [f"- 학생 질문: {m['content'][:60]}" for m in messages if m["role"] == "user"]
        return "\n".join(lines)
