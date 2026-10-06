import hashlib
import logging
import re
import threading
import time
import uuid
from collections import Counter
from contextlib import asynccontextmanager
from typing import Any, Literal

import openai
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from . import book, db, interview, rag
from .chunker import chunk_record, segment_record
from .config import BASE_DIR, MAX_RECORD_CHARS, MAX_RECORDS
from .engines import get_engine
from .errors import EngineError
from .prompts import OCR_SYSTEM
from .meta import ADMISSION_TYPES, DIFFICULTIES, PROFESSORS, QUESTION_TYPES
from .sample import SAMPLE_META, SAMPLE_RECORD

logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(_: FastAPI):
    rag.warm_up()
    yield


app = FastAPI(title="AstraView & AstraBook API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_methods=["*"],
    allow_headers=["*"],
)


def _error(status: int, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"detail": message})


@app.exception_handler(EngineError)
async def _engine_error(_: Request, exc: EngineError):
    return _error(422, str(exc))


@app.exception_handler(openai.AuthenticationError)
async def _auth_error(_: Request, exc: openai.AuthenticationError):
    return _error(502, "OpenAI API 키가 올바르지 않습니다. backend/.env 의 OPENAI_API_KEY 를 확인해 주세요.")


@app.exception_handler(openai.RateLimitError)
async def _rate_error(_: Request, exc: openai.RateLimitError):
    return _error(429, "OpenAI API 사용량 한도에 걸렸습니다. 잠시 후 다시 시도하거나 결제·한도 설정을 확인해 주세요.")


@app.exception_handler(openai.APIConnectionError)
async def _conn_error(_: Request, exc: openai.APIConnectionError):
    return _error(502, "OpenAI API에 연결하지 못했습니다. 네트워크를 확인해 주세요.")


@app.exception_handler(openai.APIStatusError)
async def _status_error(_: Request, exc: openai.APIStatusError):
    return _error(502, f"OpenAI API 오류({exc.status_code}): {exc.message}")


# --- 메타 --------------------------------------------------------------------


@app.get("/api/health")
def health() -> dict[str, Any]:
    engine = get_engine()
    return {"ok": True, "engine": engine.name, "model": engine.model, "embedder": rag.embedder_status()}


@app.get("/api/meta")
def meta() -> dict[str, Any]:
    engine = get_engine()
    return {
        "engine": engine.name,
        "model": engine.model,
        "difficulties": [
            {k: d[k] for k in ("id", "name", "ko", "concept", "description", "ratio", "feedback")}
            for d in DIFFICULTIES.values()
        ],
        "professors": [{k: p[k] for k in ("id", "name", "role")} for p in PROFESSORS],
        "admission_types": ADMISSION_TYPES,
        "question_types": {"basic": "기본", "deep": "심층", "major": "전공"},
        "question_type_descriptions": QUESTION_TYPES,
    }


# --- 생기부 ------------------------------------------------------------------


class RecordIn(BaseModel):
    text: str
    filename: str = Field(default="생기부.pdf", max_length=200)
    university: str = Field(min_length=1, max_length=60)
    department: str = Field(min_length=1, max_length=60)
    admission_type: str = Field(min_length=1, max_length=30)
    # 다시 올리는 경우, 이전에 쓰던 생기부 id. 그 자리를 이어받는다.
    replaces: str | None = Field(default=None, max_length=40)


class SampleIn(BaseModel):
    university: str | None = Field(default=None, max_length=60)
    department: str | None = Field(default=None, max_length=60)
    admission_type: str | None = Field(default=None, max_length=30)
    replaces: str | None = Field(default=None, max_length=40)


def _record_view(record: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in record.items() if k not in ("text", "entries")}


# 정원 확인과 저장 사이에 다른 요청이 끼어들어 정원을 넘기지 않게 한다.
_slot_lock = threading.Lock()


def _holds_slot(record_id: str | None) -> bool:
    return bool(record_id) and db.exists("record", record_id)


def _check_slot(record_id: str | None) -> None:
    """정원이 찼으면 이미 자리를 가진 사람만 통과시킨다."""
    if MAX_RECORDS and db.count("record") >= MAX_RECORDS and not _holds_slot(record_id):
        raise HTTPException(403, f"선착순 {MAX_RECORDS}명이 모두 찼습니다. 지금은 새로 등록할 수 없습니다.")


def _remove_record(record_id: str) -> None:
    rag.delete_record(record_id)
    db.delete("record", record_id)
    book.purge(record_id)


def _create_record(text: str, meta: dict[str, Any], sample: bool, replaces: str | None) -> dict[str, Any]:
    with _slot_lock:
        _check_slot(replaces)
        chunks = chunk_record(text)
        if not chunks:
            raise HTTPException(
                400, "생기부에서 활동 기록을 찾지 못했습니다. 텍스트가 포함된 PDF인지 확인해 주세요."
            )
        record = {
            "id": uuid.uuid4().hex[:12],
            **meta,
            "text": text,
            "sample": sample,
            "chars": len(text),
            "chunks": len(chunks),
            "sections": dict(Counter(c.section for c in chunks)),
            "entries": segment_record(text),
            "created_at": time.time(),
        }
        rag.index_record(record["id"], chunks)
        db.put("record", record["id"], record)
        # 다시 올린 사람이 자리를 둘 차지하지 않도록 이전 생기부를 지운다.
        if _holds_slot(replaces):
            _remove_record(replaces)
    return _record_view(record)


@app.get("/api/slots")
def slots(record_id: str | None = None) -> dict[str, Any]:
    """선착순 정원과 남은 자리. open은 이 사용자가 지금 생기부를 올릴 수 있는지."""
    left = max(MAX_RECORDS - db.count("record"), 0) if MAX_RECORDS else None
    return {"limit": MAX_RECORDS, "left": left, "open": left != 0 or _holds_slot(record_id)}


@app.post("/api/records")
def create_record(body: RecordIn) -> dict[str, Any]:
    text = body.text.strip()
    if len(text) < 200:
        raise HTTPException(
            400, "추출된 텍스트가 너무 짧습니다. 스캔 이미지로 된 PDF는 텍스트를 읽을 수 없습니다."
        )
    if len(text) > MAX_RECORD_CHARS:
        raise HTTPException(413, "생기부 텍스트가 너무 깁니다.")
    return _create_record(text, body.model_dump(exclude={"text", "replaces"}), False, body.replaces)


@app.post("/api/records/sample")
def create_sample(body: SampleIn) -> dict[str, Any]:
    meta = {**SAMPLE_META, **{k: v for k, v in body.model_dump(exclude={"replaces"}).items() if v}}
    return _create_record(SAMPLE_RECORD, meta, True, body.replaces)


@app.get("/api/records/{record_id}")
def get_record(record_id: str) -> dict[str, Any]:
    record = db.get("record", record_id)
    if not record:
        raise HTTPException(404, "생기부 데이터를 찾을 수 없습니다.")
    return _record_view(record)


@app.delete("/api/records/{record_id}")
def delete_record(record_id: str) -> dict[str, bool]:
    """생기부 원문, 벡터 인덱스, 대시보드, 튜터 대화를 모두 지운다."""
    _remove_record(record_id)
    return {"ok": True}


class OcrIn(BaseModel):
    # 가릴 곳을 가린 쪽 이미지 (data URL)
    image: str = Field(max_length=8_000_000)
    # 이미 올려 둔 생기부가 있으면 그 id. 정원이 찬 뒤에도 다시 올릴 수 있게 한다.
    record_id: str | None = Field(default=None, max_length=40)


@app.post("/api/ocr")
def ocr_page(body: OcrIn) -> dict[str, str]:
    """스캔본 한 쪽을 글로 옮긴다. 같은 이미지를 다시 보내면 저장해 둔 결과를 돌려준다."""
    if not re.fullmatch(r"data:image/(jpeg|png);base64,[A-Za-z0-9+/=]+", body.image):
        raise HTTPException(400, "이미지 형식이 올바르지 않습니다.")
    # 등록하지 못할 사람의 스캔본을 읽느라 비용을 쓰지 않는다.
    _check_slot(body.record_id)
    # 옮겨 적는 지침이 바뀌면 예전 결과를 다시 쓰지 않도록 지침도 열쇠에 넣는다.
    key = hashlib.sha256((OCR_SYSTEM + body.image).encode()).hexdigest()
    if cached := db.get("ocr", key):
        return {"text": cached["text"]}
    text = get_engine().ocr(body.image)
    db.put("ocr", key, {"text": text})
    return {"text": text}


# --- AstraView ---------------------------------------------------------------


class StartIn(BaseModel):
    record_id: str
    difficulty: str
    total: int = Field(default=6, ge=3, le=12)


class AnswerMetrics(BaseModel):
    duration_sec: float = Field(default=0, ge=0)
    syllables: int = Field(default=0, ge=0)
    fillers: int = Field(default=0, ge=0)
    gaze_away: int = Field(default=0, ge=0)
    spoken: bool = False


class AnswerIn(BaseModel):
    session_id: str
    answer: str = Field(max_length=8000)
    metrics: AnswerMetrics = AnswerMetrics()


class TimelineEvent(BaseModel):
    t: float = Field(ge=0)
    type: Literal["question", "gaze", "filler"]
    label: str = Field(max_length=200)


class LastAnswer(BaseModel):
    answer: str = Field(max_length=8000)
    metrics: AnswerMetrics = AnswerMetrics()


class FinishIn(BaseModel):
    session_id: str
    camera: bool = False
    mic: bool = False
    duration_sec: float = Field(default=0, ge=0)
    events: list[TimelineEvent] = Field(default_factory=list, max_length=2000)
    # 중도 종료 시 작성 중이던 답변. 다음 질문을 만들지 않고 기록만 한다.
    last_answer: LastAnswer | None = None


@app.post("/api/interview/start")
def interview_start(body: StartIn) -> dict[str, Any]:
    return interview.start(body.record_id, body.difficulty, body.total)


@app.post("/api/interview/answer")
def interview_answer(body: AnswerIn) -> dict[str, Any]:
    return interview.answer(body.session_id, body.answer, body.metrics.model_dump())


@app.post("/api/interview/finish")
def interview_finish(body: FinishIn) -> dict[str, Any]:
    return interview.finish(body.session_id, body.model_dump(exclude={"session_id"}))


@app.get("/api/interview/{session_id}/report")
def interview_report(session_id: str) -> dict[str, Any]:
    return interview.get_report(session_id)


# --- AstraBook ---------------------------------------------------------------


class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=4000)


class AnalyzeIn(BaseModel):
    # 비우면 과목명과 본문으로 계열을 자동 판정한다.
    track: Literal["stem", "humanities"] | None = None


@app.get("/api/book/{record_id}")
def book_overview(record_id: str) -> dict[str, Any]:
    return book.overview(record_id)


@app.post("/api/book/{record_id}/scan")
def book_scan(record_id: str) -> dict[str, Any]:
    return book.scan(record_id)


@app.get("/api/book/{record_id}/entries/{entry_id}")
def book_entry(record_id: str, entry_id: str) -> dict[str, Any]:
    return book.detail(record_id, entry_id)


@app.post("/api/book/{record_id}/entries/{entry_id}/analyze")
def book_analyze(record_id: str, entry_id: str, body: AnalyzeIn) -> dict[str, Any]:
    return book.analyze(record_id, entry_id, body.track)


@app.post("/api/book/{record_id}/entries/{entry_id}/star")
def book_star(record_id: str, entry_id: str) -> dict[str, Any]:
    return book.star(record_id, entry_id)


@app.get("/api/book/{record_id}/chat/{entry_id}")
def book_chat_history(record_id: str, entry_id: str) -> dict[str, Any]:
    return book.chat_history(record_id, entry_id)


@app.delete("/api/book/{record_id}/chat/{entry_id}")
def book_chat_reset(record_id: str, entry_id: str) -> dict[str, Any]:
    return book.chat_reset(record_id, entry_id)


@app.post("/api/book/{record_id}/chat/{entry_id}")
def book_chat(record_id: str, entry_id: str, body: ChatIn) -> StreamingResponse:
    book.check_chat(record_id, entry_id)
    return StreamingResponse(
        book.chat_stream(record_id, entry_id, body.message.strip()),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# --- 프론트엔드 --------------------------------------------------------------
# `npm run build` 결과가 있으면 이 서버가 화면까지 함께 낸다. 주소 하나만 밖으로 열면 되게 하려는 것이다.
# 개발할 때는 Vite 개발 서버(5173)를 쓰므로 빌드 결과가 없어도 된다.

DIST = (BASE_DIR.parent / "frontend" / "dist").resolve()

if (DIST / "index.html").is_file():

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def frontend(path: str) -> FileResponse:
        if path.startswith("api/"):
            raise HTTPException(404, "없는 API입니다.")
        file = (DIST / path).resolve()
        # 빌드 폴더 밖의 파일은 내주지 않는다.
        if path and file.is_file() and DIST in file.parents:
            # 이름에 해시가 붙는 빌드 산출물만 오래 캐시한다.
            cache = "public, max-age=31536000, immutable" if path.startswith("assets/") else "no-cache"
            return FileResponse(file, headers={"Cache-Control": cache})
        # 그 밖의 주소는 화면 쪽 라우터가 처리한다.
        return FileResponse(DIST / "index.html", headers={"Cache-Control": "no-cache"})
