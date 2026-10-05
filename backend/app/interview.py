"""AstraView 면접 세션: 질문 계획, RAG 꼬리질문, 리포트."""

import time
import uuid
from typing import Any

from fastapi import HTTPException

from . import db, rag
from .engines import get_engine
from .meta import DIFFICULTIES, QUESTION_TYPES, build_plan, pick_professor
from .prompts import format_known_faults

# 한국어 발화 속도(음절/분) 적정 구간
PACE_LOW, PACE_HIGH = 220, 400

FAULT_DIFFICULTIES = {"chaos", "zarathustra"}


def _load(session_id: str) -> dict[str, Any]:
    session = db.get("session", session_id)
    if not session:
        raise HTTPException(404, "면접 세션을 찾을 수 없습니다.")
    return session


def _record(record_id: str) -> dict[str, Any]:
    record = db.get("record", record_id)
    if not record:
        raise HTTPException(404, "생기부 데이터를 찾을 수 없습니다. 다시 업로드해 주세요.")
    return record


def _public_question(session: dict[str, Any], turn: dict[str, Any]) -> dict[str, Any]:
    return {
        "index": turn["index"],
        "total": len(session["plan"]),
        "type": turn["type"],
        "professor": turn["professor"],
        "text": turn["question"],
        "is_followup": turn["is_followup"],
    }


def _ask(session: dict[str, Any], record: dict[str, Any]) -> dict[str, Any]:
    turns = session["turns"]
    index = len(turns)
    qtype = session["plan"][index]
    professor = pick_professor(qtype, index, turns[-1]["professor"] if turns else None)

    if turns:
        query = f"{turns[-1]['question']} {turns[-1].get('answer') or ''}"
    else:
        query = f"{record['department']} {QUESTION_TYPES[qtype]}"
    chunks = rag.search(record["id"], query, k=5)

    # 허점을 파고드는 난이도에서만, AstraBook 대시보드에서 찾아 둔 허점을 질문 재료로 넘긴다.
    known_faults = ""
    if session["difficulty"] in FAULT_DIFFICULTIES:
        known_faults = format_known_faults(db.list_prefix("dash", f"{record['id']}:"))

    result = get_engine().next_question(record, session, qtype, professor, chunks, known_faults)
    turn = {
        "index": index,
        "type": qtype,
        "professor": professor,
        "question": result["question"].strip(),
        "is_followup": bool(result["is_followup"]) and index > 0,
        "intent": result["intent"],
        "evidence": result["evidence"],
        "answer": None,
        "metrics": None,
    }
    turns.append(turn)
    db.put("session", session["id"], session)
    return turn


def start(record_id: str, difficulty: str, total: int) -> dict[str, Any]:
    if difficulty not in DIFFICULTIES:
        raise HTTPException(400, "알 수 없는 난이도입니다.")
    record = _record(record_id)
    session = {
        "id": uuid.uuid4().hex[:12],
        "record_id": record_id,
        "difficulty": difficulty,
        "plan": build_plan(difficulty, total),
        "turns": [],
        "status": "active",
        "created_at": time.time(),
        "report": None,
    }
    turn = _ask(session, record)
    return {"session_id": session["id"], "question": _public_question(session, turn)}


def answer(session_id: str, text: str, metrics: dict[str, Any]) -> dict[str, Any]:
    session = _load(session_id)
    if session["status"] != "active":
        raise HTTPException(409, "이미 종료된 면접입니다.")
    current = session["turns"][-1]
    # 답변은 저장됐는데 다음 질문 생성이 실패했던 경우, 재시도는 질문 생성만 다시 한다.
    if current["answer"] is None:
        current["answer"] = text.strip()
        current["metrics"] = metrics
        db.put("session", session_id, session)

    if len(session["turns"]) >= len(session["plan"]):
        return {"done": True, "question": None}
    turn = _ask(session, _record(session["record_id"]))
    return {"done": False, "question": _public_question(session, turn)}


def _nonverbal(turns: list[dict[str, Any]], final: dict[str, Any]) -> dict[str, Any]:
    spoken = [t["metrics"] for t in turns if t.get("metrics") and t["metrics"].get("spoken")]
    seconds = sum(m["duration_sec"] for m in spoken)
    syllables = sum(m["syllables"] for m in spoken)
    fillers = sum(t["metrics"]["fillers"] for t in turns if t.get("metrics"))
    gaze_away = sum(t["metrics"]["gaze_away"] for t in turns if t.get("metrics"))
    pace = round(syllables / seconds * 60) if seconds >= 5 else None

    camera, mic = bool(final.get("camera")), bool(final.get("mic")) and bool(spoken)
    detail = {
        "camera": camera,
        "mic": mic,
        "gaze_away": gaze_away,
        "fillers": fillers,
        "pace": pace,
        "pace_label": None
        if pace is None
        else "느림" if pace < PACE_LOW else "빠름" if pace > PACE_HIGH else "적정",
        "speaking_seconds": round(seconds),
    }
    if not camera and not mic:
        return {"score": None, **detail}

    score = 100.0
    if camera:
        score -= min(36, gaze_away * 4)
    if mic:
        minutes = max(seconds / 60, 0.5)
        score -= min(30, fillers / minutes * 3)
        if pace is not None:
            if pace < PACE_LOW:
                score -= min(20, (PACE_LOW - pace) / 4)
            elif pace > PACE_HIGH:
                score -= min(20, (pace - PACE_HIGH) / 4)
    return {"score": max(0, round(score)), **detail}


def _clamp(value: Any) -> int:
    try:
        return max(0, min(100, int(value)))
    except (TypeError, ValueError):
        return 0


def finish(session_id: str, final: dict[str, Any]) -> dict[str, Any]:
    session = _load(session_id)
    if session["report"]:
        return session["report"]
    record = _record(session["record_id"])

    last = final.get("last_answer")
    current = session["turns"][-1]
    if last and last["answer"].strip() and current["answer"] is None:
        current["answer"] = last["answer"].strip()
        current["metrics"] = last["metrics"]

    # 질문만 받고 답하지 않은 마지막 문항은 평가에서 뺀다.
    turns = [t for t in session["turns"] if t["answer"] is not None]
    if not turns:
        raise HTTPException(400, "답변한 문항이 없어 리포트를 만들 수 없습니다.")
    session["turns"] = turns

    engine = get_engine()
    query = " ".join(t["answer"] for t in turns)[:2000]
    result = engine.report(record, session, rag.search(record["id"], query, k=8))

    by_index = {a["index"]: a for a in result["answers"]}
    nonverbal = _nonverbal(turns, final)
    scores = {
        "logic": _clamp(result["scores"]["logic"]),
        "consistency": _clamp(result["scores"]["consistency"]),
        "nonverbal": nonverbal["score"],
        "depth": _clamp(result["scores"]["depth"]),
    }
    graded = [v for v in scores.values() if v is not None]
    difficulty = DIFFICULTIES[session["difficulty"]]

    report = {
        "session_id": session_id,
        "engine": engine.name,
        "created_at": time.time(),
        "record": {k: record[k] for k in ("university", "department", "admission_type")},
        "difficulty": {k: difficulty[k] for k in ("id", "name", "ko", "concept", "feedback")},
        "scores": scores,
        "overall": round(sum(graded) / len(graded)),
        "summary": result["summary"],
        "strengths": result["strengths"],
        "improvements": result["improvements"],
        "contradictions": [
            c for c in result["contradictions"] if 0 <= c["answer_index"] < len(turns)
        ],
        "nonverbal": nonverbal,
        "turns": [
            {
                **t,
                "score": _clamp(by_index.get(t["index"], {}).get("score")),
                "feedback": by_index.get(t["index"], {}).get("feedback", ""),
                "better_answer": by_index.get(t["index"], {}).get("better_answer", ""),
            }
            for t in turns
        ],
        "events": final.get("events", []),
        "duration_sec": final.get("duration_sec", 0),
    }
    session["status"] = "finished"
    session["report"] = report
    db.put("session", session_id, session)
    return report


def get_report(session_id: str) -> dict[str, Any]:
    report = _load(session_id)["report"]
    if not report:
        raise HTTPException(404, "아직 리포트가 생성되지 않았습니다.")
    return report
