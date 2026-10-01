"""AstraBook: STAR-L 카드, 노드 그래프, 컨텍스트 압축이 있는 인라인 튜터."""

import json
import logging
from collections.abc import Iterator
from typing import Any

from fastapi import HTTPException

from . import db, rag
from .config import COMPRESS_AFTER, COMPRESS_KEEP
from .engines import get_engine
from .errors import EngineError

log = logging.getLogger("astra.book")

OPENER_NOTE = "(학생이 이 카드의 튜터 대화를 열었다.)"


def _record(record_id: str) -> dict[str, Any]:
    record = db.get("record", record_id)
    if not record:
        raise HTTPException(404, "생기부 데이터를 찾을 수 없습니다. 다시 업로드해 주세요.")
    return record


def get_book(record_id: str, regenerate: bool = False) -> dict[str, Any]:
    record = _record(record_id)
    if not regenerate and (cached := db.get("book", record_id)):
        return cached

    engine = get_engine()
    result = engine.book(record, rag.all_chunks(record_id))

    cards = [
        {**card, "id": f"c{i}", "grade": card["grade"] if card["grade"] in (1, 2, 3) else 0}
        for i, card in enumerate(result["cards"])
    ]
    seen: set[tuple[int, int]] = set()
    links = []
    for link in result["links"]:
        s, t = link["source"], link["target"]
        if not (0 <= s < len(cards) and 0 <= t < len(cards)) or s == t or (s, t) in seen:
            continue
        seen.add((s, t))
        links.append({"source": f"c{s}", "target": f"c{t}", "label": link["label"]})

    book = {"record_id": record_id, "engine": engine.name, "cards": cards, "links": links}
    db.put("book", record_id, book)
    if regenerate:
        # 카드 id가 다시 매겨지므로 이전 카드에 묶인 대화는 의미가 없어진다.
        db.chat_clear(record_id)
    return book


def _card(record_id: str, card_id: str) -> dict[str, Any]:
    book = db.get("book", record_id)
    card = next((c for c in (book or {}).get("cards", []) if c["id"] == card_id), None)
    if not card:
        raise HTTPException(404, "카드를 찾을 수 없습니다.")
    return card


def _history(record_id: str, card_id: str) -> dict[str, Any]:
    summary = db.chat_summary(record_id, card_id)
    return {
        "messages": [
            {"id": m["id"], "role": m["role"], "content": m["content"], "compressed": bool(m["compressed"])}
            for m in db.chat_all(record_id, card_id)
        ],
        "compression": (
            {"count": summary["compressed_count"], "after_message_id": summary["after_message_id"]}
            if summary
            else None
        ),
    }


def chat_history(record_id: str, card_id: str) -> dict[str, Any]:
    card = _card(record_id, card_id)
    if not db.chat_all(record_id, card_id):
        questions = card.get("expected_questions") or []
        opener = (
            f"면접관이 이렇게 물을 수 있어요. “{questions[0]}” 지금 아는 만큼 답해 보거나, 궁금한 것을 먼저 물어보세요."
            if questions
            else "이 활동에 대해 궁금한 것을 물어보세요. 면접에서 어떻게 설명할지 같이 정리해 봅시다."
        )
        db.chat_add(record_id, card_id, "assistant", opener)
    return _history(record_id, card_id)


def chat_reset(record_id: str, card_id: str) -> dict[str, Any]:
    db.chat_clear(record_id, card_id)
    return chat_history(record_id, card_id)


def _sse(payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _compress(record_id: str, card_id: str) -> dict[str, Any] | None:
    """활성 대화가 임계치를 넘으면 요약 메모리로 접고 최신 KEEP개만 남긴다."""
    active = db.chat_active(record_id, card_id)
    if len(active) <= COMPRESS_AFTER:
        return None
    stale = active[:-COMPRESS_KEEP]
    prior = db.chat_summary(record_id, card_id)
    summary = get_engine().summarize(prior["summary"] if prior else None, stale)
    total = (prior["compressed_count"] if prior else 0) + len(stale)
    ids = [m["id"] for m in stale]
    db.chat_compress(record_id, card_id, ids, summary, total)
    return {"count": total, "after_message_id": max(ids), "compressed_ids": ids}


def chat_stream(record_id: str, card_id: str, text: str) -> Iterator[str]:
    record = _record(record_id)
    card = _card(record_id, card_id)
    engine = get_engine()

    user_id = db.chat_add(record_id, card_id, "user", text)
    yield _sse({"type": "start", "user_message_id": user_id})

    messages = [
        {"role": m["role"], "content": m["content"]} for m in db.chat_active(record_id, card_id)
    ]
    if messages[0]["role"] == "assistant":
        messages.insert(0, {"role": "user", "content": OPENER_NOTE})
    summary = db.chat_summary(record_id, card_id)
    chunks = rag.search(record_id, f"{card['title']} {text}", k=4)

    parts: list[str] = []
    try:
        for delta in engine.tutor_stream(
            record, card, chunks, summary["summary"] if summary else None, messages
        ):
            parts.append(delta)
            yield _sse({"type": "delta", "text": delta})
    except EngineError as e:
        yield _sse({"type": "error", "message": str(e)})
        return
    except Exception:
        log.exception("튜터 응답 생성 실패")
        yield _sse({"type": "error", "message": "응답을 생성하지 못했습니다. API 키와 네트워크를 확인해 주세요."})
        return

    assistant_id = db.chat_add(record_id, card_id, "assistant", "".join(parts))
    compression = None
    try:
        compression = _compress(record_id, card_id)
    except Exception:
        # 압축 실패는 대화를 막지 않는다. 다음 턴에 다시 시도된다.
        log.exception("컨텍스트 압축 실패")
    yield _sse({"type": "done", "message_id": assistant_id, "compression": compression})
