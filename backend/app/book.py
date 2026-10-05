"""AstraBook: 학년·과목별 항목, 항목 대시보드, 개념으로 이어지는 그래프, 컨텍스트 압축이 있는 튜터."""

import json
import logging
import threading
import time
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from fastapi import HTTPException

from . import db
from .chunker import segment_record
from .config import COMPRESS_AFTER, COMPRESS_KEEP
from .engines import get_engine
from .errors import EngineError
from .prompts import LENS_COUNT, entry_label, lens_name

log = logging.getLogger("astra.book")

OPENER_NOTE = "(학생이 이 기록의 튜터 대화를 열었다.)"

# 지금 대시보드를 만들고 있는 항목. 화면을 나갔다 돌아와도 같은 분석을 두 번 돌리지 않는다.
_running: set[str] = set()
_running_lock = threading.Lock()


def _record(record_id: str) -> dict[str, Any]:
    record = db.get("record", record_id)
    if not record:
        raise HTTPException(404, "생기부 데이터를 찾을 수 없습니다. 다시 업로드해 주세요.")
    return record


def _entries(record: dict[str, Any]) -> list[dict[str, Any]]:
    """항목 목록은 LLM 없이 텍스트 구조만으로 만든다. 예전에 올린 기록은 처음 열 때 채운다."""
    if "entries" not in record:
        record["entries"] = segment_record(record["text"])
        db.put("record", record["id"], record)
    return record["entries"]


def _entry(record: dict[str, Any], entry_id: str) -> dict[str, Any]:
    entry = next((e for e in _entries(record) if e["id"] == entry_id), None)
    if not entry:
        raise HTTPException(404, "항목을 찾을 수 없습니다.")
    return entry


def _key(record_id: str, entry_id: str) -> str:
    return f"{record_id}:{entry_id}"


def _norm(name: str) -> str:
    return "".join(name.split()).lower()


def _josa(word: str, with_final: str, without_final: str) -> str:
    """받침 유무에 맞는 조사를 고른다. 한글로 끝나지 않으면 받침 없는 쪽을 쓴다."""
    last = word[-1] if word else ""
    has_final = "가" <= last <= "힣" and (ord(last) - 0xAC00) % 28 != 0
    return with_final if has_final else without_final


# --- 목록과 그래프 ------------------------------------------------------------


def _graph(entries: list[dict[str, Any]], dashboards: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """분석한 항목만 노드가 되고, 같은 개념을 다룬 항목끼리 이어진다."""
    nodes = []
    for entry in entries:
        dash = dashboards.get(entry["id"])
        if dash:
            nodes.append(
                {
                    "id": entry["id"],
                    "grade": entry["grade"],
                    "title": entry["title"],
                    "section": entry["section"],
                    "concepts": {_norm(c["name"]): c["name"] for c in dash["concepts"]},
                }
            )
    links = []
    for i, earlier in enumerate(nodes):
        for later in nodes[i + 1 :]:
            shared = [name for key, name in earlier["concepts"].items() if key in later["concepts"]]
            if shared:
                links.append({"source": earlier["id"], "target": later["id"], "concepts": shared})
    return {
        "nodes": [{**n, "concepts": list(n["concepts"].values())} for n in nodes],
        "links": links,
    }


def overview(record_id: str) -> dict[str, Any]:
    record = _record(record_id)
    entries = _entries(record)
    dashboards = {d["entry_id"]: d for d in db.list_prefix("dash", f"{record_id}:")}
    with _running_lock:
        running = set(_running)

    listing = []
    for entry in entries:
        dash = dashboards.get(entry["id"])
        listing.append(
            {
                "id": entry["id"],
                "grade": entry["grade"],
                "section": entry["section"],
                "title": entry["title"],
                "chars": len(entry["text"]),
                "status": "ready" if dash else "running" if _key(record_id, entry["id"]) in running else "new",
                "concepts": len(dash["concepts"]) if dash else 0,
                "faults": len(dash["faults"]) if dash else 0,
            }
        )
    scanned = _scan_view(record_id, running)
    risk_of = {r["entry_id"]: r for r in scanned["risks"]}
    for item in listing:
        risk = risk_of.get(item["id"])
        item["risk"] = risk["level"] if risk else None
        item["risk_reason"] = risk["reason"] if risk else ""
    return {
        "record_id": record_id,
        "engine": get_engine().name,
        "entries": listing,
        "graph": _graph(entries, dashboards),
        "scan": {"status": scanned["status"], "conflicts": scanned["conflicts"]},
    }


def detail(record_id: str, entry_id: str) -> dict[str, Any]:
    record = _record(record_id)
    entry = _entry(record, entry_id)
    key = _key(record_id, entry_id)
    dashboard = db.get("dash", key)
    with _running_lock:
        running = key in _running
    return {
        "entry": entry,
        "status": "ready" if dashboard else "running" if running else "new",
        "dashboard": dashboard,
        "star": db.get("star", key),
        # 이 항목이 다른 항목과 어긋난다고 전체 훑기에서 짚인 곳
        "conflicts": [
            c
            for c in (db.get("scan", record_id) or {}).get("conflicts", [])
            if entry_id in (c["a_entry"], c["b_entry"])
        ],
    }


# --- 대시보드 생성 ------------------------------------------------------------

_STEM_HINTS = (
    "수학", "미적", "기하", "확률", "통계", "물리", "화학", "생명", "생물", "지구", "과학", "정보",
    "공학", "로봇", "인공지능", "프로그래", "코딩", "전자", "기계", "의학", "약학", "간호", "컴퓨터",
    "데이터", "건축",
)  # fmt: skip
_HUMANITIES_HINTS = (
    "국어", "문학", "사회", "경제", "정치", "법", "윤리", "역사", "철학", "심리", "경영", "교육",
    "언어", "영어", "지리", "미디어", "행정", "사상", "문화",
)  # fmt: skip

_QUOTES = str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"'})


def detect_track(record: dict[str, Any], entry: dict[str, Any]) -> str:
    """과목명과 본문에 나온 낱말로 계열을 고르고, 가릴 수 없으면 지원 학과를 따른다."""
    text = f"{entry['title']} {entry['text']}"
    stem = sum(hint in text for hint in _STEM_HINTS)
    humanities = sum(hint in text for hint in _HUMANITIES_HINTS)
    if stem != humanities:
        return "stem" if stem > humanities else "humanities"
    return "stem" if any(hint in record["department"] for hint in _STEM_HINTS) else "humanities"


def _locate(text: str, phrase: str) -> list[list[int]]:
    """phrase가 text에 나오는 위치들. 공백과 따옴표 모양 차이는 무시하고 원문 좌표로 돌려준다."""
    index = [i for i, ch in enumerate(text) if not ch.isspace()]
    flat = "".join(text[i] for i in index).translate(_QUOTES)
    needle = "".join(phrase.split()).translate(_QUOTES)
    spans: list[list[int]] = []
    if len(needle) < 2:
        return spans
    start = 0
    while (pos := flat.find(needle, start)) != -1:
        spans.append([index[pos], index[pos + len(needle) - 1] + 1])
        start = pos + len(needle)
    return spans


def _marks(items: list[dict[str, Any]], text: str, label: str) -> list[dict[str, Any]]:
    """원문에서 실제로 찾은 구절만 남기고, 원문에 나오는 순서대로 정렬한다."""
    found: dict[str, dict[str, Any]] = {}
    for item in items:
        spans = _locate(text, item["phrase"])
        if not spans:
            continue
        key = _norm(item[label])
        if key in found:
            # 같은 개념을 다른 표현으로 다시 짚은 경우 표시 위치만 합친다.
            found[key]["spans"] += [s for s in spans if s not in found[key]["spans"]]
        else:
            found[key] = {**{k: v for k, v in item.items() if k != "phrase"}, "spans": spans}
    ordered = sorted(found.values(), key=lambda m: min(s[0] for s in m["spans"]))
    return [{"n": i + 1, **mark, "spans": sorted(mark["spans"])} for i, mark in enumerate(ordered)]


MAX_QUESTIONS = 6
_CONFIDENCE_RANK = {"high": 0, "medium": 1, "low": 2}


def _same_fault_groups(found: list[dict[str, Any]]) -> list[list[int]]:
    """같은 문제를 짚은 허점끼리 묶는다.

    문장 유사도로는 '같은 지적'과 '같은 구절에 대한 다른 지적'이 갈리지 않아 엔진에 맡긴다.
    묶기에 실패하면 합치지 않고 모두 남긴다. 겹쳐 보이는 편이 지적을 잃는 것보다 낫다.
    """
    alone = [[i] for i in range(len(found))]
    if len(found) < 2:
        return alone
    try:
        groups = get_engine().same_faults(found)
    except Exception:
        log.exception("허점 묶기 실패 - 합치지 않고 모두 남깁니다")
        return alone
    seen = [i for group in groups for i in group]
    if sorted(seen) != list(range(len(found))):
        log.warning("허점 묶기 결과가 번호와 맞지 않아 합치지 않습니다: %s", groups)
        return alone
    return groups


def _merge_reviews(
    reviews: list[dict[str, Any]], lens_names: list[str], entry_text: str, record_text: str
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], int]:
    """관점별 검토를 하나로 합친다. 돌려주는 값은 (허점, 질문, 인용을 확인할 수 없어 버린 허점 수)."""
    found: list[dict[str, Any]] = []
    asked: list[dict[str, Any]] = []
    dropped = 0
    for review, lens in zip(reviews, lens_names):
        # 원문에 실제로 있는 구절을 인용한 허점만 남긴다. 지어낸 인용은 지적 자체를 믿을 수 없다.
        position: dict[int, int] = {}
        for i, fault in enumerate(review["faults"]):
            if _locate(entry_text, fault["quote"]) or _locate(record_text, fault["quote"]):
                position[i] = len(found)
                found.append({**fault, "lens": lens})
            else:
                dropped += 1
        for q in review["questions"]:
            index = q["fault_index"]
            if index in position:
                asked.append({**q, "fault_index": position[index], "lens": lens})
            elif not 0 <= index < len(review["faults"]):
                asked.append({**q, "fault_index": -1, "lens": lens})
            # 버려진 허점을 겨냥한 질문은 근거가 사라졌으므로 함께 뺀다.

    # 여러 관점이 같은 허점을 짚었으면 확신이 가장 높은 것 하나만 남기고, 관점 이름은 합친다.
    merged: list[tuple[dict[str, Any], list[int]]] = []
    for group in _same_fault_groups(found):
        best = min(group, key=lambda i: (_CONFIDENCE_RANK[found[i]["confidence"]], i))
        lenses = list(dict.fromkeys(found[i]["lens"] for i in sorted(group)))
        merged.append(({**found[best], "lens": "·".join(lenses)}, group))
    merged.sort(key=lambda m: (_CONFIDENCE_RANK[m[0]["confidence"]], min(m[1])))
    faults = [fault for fault, _ in merged]
    new_index = {old: new for new, (_, group) in enumerate(merged) for old in group}

    # 질문은 남은 허점에 다시 잇고, 허점마다 하나씩 돌아가며 고른다. 한 허점에 질문이 몰리지 않게 한다.
    per_fault: list[list[dict[str, Any]]] = [[] for _ in faults]
    unattached = []
    wordings: set[str] = set()
    for q in asked:
        if q["question"] in wordings:
            continue
        wordings.add(q["question"])
        if q["fault_index"] >= 0:
            per_fault[new_index[q["fault_index"]]].append({**q, "fault_index": new_index[q["fault_index"]]})
        else:
            unattached.append(q)
    rounds = max((len(qs) for qs in per_fault), default=0)
    questions = [qs[r] for r in range(rounds) for qs in per_fault if r < len(qs)] + unattached
    return faults, questions[:MAX_QUESTIONS], dropped


def analyze(record_id: str, entry_id: str, track: str | None) -> dict[str, Any]:
    record = _record(record_id)
    entry = _entry(record, entry_id)
    key = _key(record_id, entry_id)
    with _running_lock:
        if key in _running:
            raise HTTPException(409, "이 항목은 이미 분석하고 있습니다.")
        _running.add(key)
    try:
        return _analyze(record, entry, track or detect_track(record, entry))
    finally:
        with _running_lock:
            _running.discard(key)


def _analyze(record: dict[str, Any], entry: dict[str, Any], track: str) -> dict[str, Any]:
    record_id, key = record["id"], _key(record["id"], entry["id"])
    # 다른 항목에서 이미 쓴 개념 이름을 알려 줘야 같은 개념이 같은 이름으로 이어진다.
    known = sorted(
        {
            c["name"]
            for d in db.list_prefix("dash", f"{record_id}:")
            if d["entry_id"] != entry["id"]
            for c in d["concepts"]
        }
    )

    # 원문 읽기와 관점별 비평 셋은 서로 기다릴 필요가 없어 동시에 돌린다.
    # 기다리는 시간은 가장 오래 걸리는 호출 하나만큼이다.
    engine = get_engine()
    with ThreadPoolExecutor(max_workers=1 + LENS_COUNT) as pool:
        reading = pool.submit(engine.reading, record, entry, known)
        pending = [pool.submit(engine.critique, record, entry, track, lens) for lens in range(LENS_COUNT)]
        result = reading.result()
        reviews = [r.result() for r in pending]
    # 총평·정체·면접관의 말은 첫 번째 검토가 쓴다.
    result.update({k: reviews[0][k] for k in ("identity", "critique", "remarks")})

    concepts = _marks(result["concepts"], entry["text"], "name")
    topics = _marks(result["topics"], entry["text"], "title")
    faults, questions, dropped = _merge_reviews(
        reviews, [lens_name(track, lens) for lens in range(LENS_COUNT)], entry["text"], record["text"]
    )

    dashboard = {
        "record_id": record_id,
        "entry_id": entry["id"],
        "title": entry_label(entry),
        "engine": engine.name,
        "track": track,
        "concepts": concepts,
        "topics": topics,
        "activity": result["activity"],
        "identity": result["identity"],
        "critique": result["critique"],
        "remarks": result["remarks"],
        "faults": faults,
        "questions": questions,
        "dropped": dropped,
        "created_at": time.time(),
    }
    db.put("dash", key, dashboard)
    return dashboard


def star(record_id: str, entry_id: str) -> dict[str, Any]:
    record = _record(record_id)
    entry = _entry(record, entry_id)
    engine = get_engine()
    result = {"engine": engine.name, "items": engine.star(record, entry)["items"]}
    db.put("star", _key(record_id, entry_id), result)
    return result


# --- 생기부 전체 훑기 ----------------------------------------------------------


def _scan_view(record_id: str, running: set[str]) -> dict[str, Any]:
    saved = db.get("scan", record_id)
    if not saved:
        return {"status": "running" if f"{record_id}:scan" in running else "new", "risks": [], "conflicts": []}
    return {"status": "ready", **saved}


def scan(record_id: str) -> dict[str, Any]:
    """생기부 전체를 한 번에 읽어 항목 사이의 모순과 먼저 볼 항목을 찾는다."""
    record = _record(record_id)
    entries = _entries(record)
    key = f"{record_id}:scan"
    with _running_lock:
        if key in _running:
            raise HTTPException(409, "이미 생기부 전체를 훑고 있습니다.")
        _running.add(key)
    try:
        engine = get_engine()
        result = engine.scan(record, entries)
        by_id = {e["id"]: e for e in entries}

        conflicts = []
        for c in result["conflicts"]:
            a, b = by_id.get(c["a_entry"]), by_id.get(c["b_entry"])
            # 두 구절이 각 항목의 원문에 실제로 있어야 믿을 수 있는 지적이다.
            if a and b and a is not b and _locate(a["text"], c["a_quote"]) and _locate(b["text"], c["b_quote"]):
                conflicts.append({**c, "a_label": entry_label(a), "b_label": entry_label(b)})
        risks = [r for r in result["risks"] if r["entry_id"] in by_id]

        saved = {"engine": engine.name, "risks": risks, "conflicts": conflicts, "created_at": time.time()}
        db.put("scan", record_id, saved)
        return {"status": "ready", **saved}
    finally:
        with _running_lock:
            _running.discard(key)


def purge(record_id: str) -> None:
    """생기부를 지울 때 그에 딸린 분석과 대화를 모두 지운다."""
    for kind in ("dash", "star", "faults"):
        db.delete_prefix(kind, f"{record_id}:")
    db.delete("book", record_id)
    db.delete("scan", record_id)
    db.chat_clear(record_id)
    # 스캔본을 옮겨 적은 글도 생기부 원문이다. 어느 기록의 것인지 따로 묶지 않으므로 함께 비운다.
    db.delete_prefix("ocr", "")


# --- 튜터 --------------------------------------------------------------------


def _history(record_id: str, entry_id: str) -> dict[str, Any]:
    summary = db.chat_summary(record_id, entry_id)
    return {
        "messages": [
            {"id": m["id"], "role": m["role"], "content": m["content"], "compressed": bool(m["compressed"])}
            for m in db.chat_all(record_id, entry_id)
        ],
        "compression": (
            {"count": summary["compressed_count"], "after_message_id": summary["after_message_id"]}
            if summary
            else None
        ),
    }


def chat_history(record_id: str, entry_id: str) -> dict[str, Any]:
    entry = _entry(_record(record_id), entry_id)
    if not db.chat_all(record_id, entry_id):
        dashboard = db.get("dash", _key(record_id, entry_id))
        concept = dashboard["concepts"][0]["name"] if dashboard and dashboard["concepts"] else None
        opener = (
            f"{entry_label(entry)} 기록을 같이 살펴봐요. 먼저 ‘{concept}’{_josa(concept, '이', '가')} 무엇인지 아는 만큼 설명해 보거나, 궁금한 것을 물어보세요."
            if concept
            else f"{entry_label(entry)} 기록을 같이 살펴봐요. 이 활동에서 무엇을 했는지 말해 보거나, 궁금한 것을 물어보세요."
        )
        db.chat_add(record_id, entry_id, "assistant", opener)
    return _history(record_id, entry_id)


def chat_reset(record_id: str, entry_id: str) -> dict[str, Any]:
    db.chat_clear(record_id, entry_id)
    return chat_history(record_id, entry_id)


def _sse(payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _compress(record_id: str, entry_id: str) -> dict[str, Any] | None:
    """활성 대화가 임계치를 넘으면 요약 메모리로 접고 최신 KEEP개만 남긴다."""
    active = db.chat_active(record_id, entry_id)
    if len(active) <= COMPRESS_AFTER:
        return None
    stale = active[:-COMPRESS_KEEP]
    prior = db.chat_summary(record_id, entry_id)
    summary = get_engine().summarize(prior["summary"] if prior else None, stale)
    total = (prior["compressed_count"] if prior else 0) + len(stale)
    ids = [m["id"] for m in stale]
    db.chat_compress(record_id, entry_id, ids, summary, total)
    return {"count": total, "after_message_id": max(ids), "compressed_ids": ids}


def check_chat(record_id: str, entry_id: str) -> None:
    """스트림을 시작하기 전에 404를 정상적인 HTTP 오류로 돌려주기 위한 확인."""
    _entry(_record(record_id), entry_id)


def chat_stream(record_id: str, entry_id: str, text: str) -> Iterator[str]:
    record = _record(record_id)
    entry = _entry(record, entry_id)
    engine = get_engine()

    user_id = db.chat_add(record_id, entry_id, "user", text)
    yield _sse({"type": "start", "user_message_id": user_id})

    messages = [
        {"role": m["role"], "content": m["content"]} for m in db.chat_active(record_id, entry_id)
    ]
    if messages[0]["role"] == "assistant":
        messages.insert(0, {"role": "user", "content": OPENER_NOTE})
    summary = db.chat_summary(record_id, entry_id)

    parts: list[str] = []
    try:
        for delta in engine.tutor_stream(
            record,
            entry,
            db.get("dash", _key(record_id, entry_id)),
            summary["summary"] if summary else None,
            messages,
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

    assistant_id = db.chat_add(record_id, entry_id, "assistant", "".join(parts))
    compression = None
    try:
        compression = _compress(record_id, entry_id)
    except Exception:
        # 압축 실패는 대화를 막지 않는다. 다음 턴에 다시 시도된다.
        log.exception("컨텍스트 압축 실패")
    yield _sse({"type": "done", "message_id": assistant_id, "compression": compression})
