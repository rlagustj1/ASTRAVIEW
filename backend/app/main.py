import logging
import time
import uuid
from collections import Counter
from contextlib import asynccontextmanager
from typing import Any, Literal

import openai
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from . import book, db, interview, rag
from .chunker import chunk_record
from .config import MAX_RECORD_CHARS
from .engines import get_engine
from .errors import EngineError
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


class SampleIn(BaseModel):
    university: str | None = Field(default=None, max_length=60)
    department: str | None = Field(default=None, max_length=60)
    admission_type: str | None = Field(default=None, max_length=30)


def _record_view(record: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in record.items() if k != "text"}


def _create_record(text: str, meta: dict[str, Any], sample: bool) -> dict[str, Any]:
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
        "created_at": time.time(),
    }
    rag.index_record(record["id"], chunks)
    db.put("record", record["id"], record)
    return _record_view(record)


@app.post("/api/records")
def create_record(body: RecordIn) -> dict[str, Any]:
    text = body.text.strip()
    if len(text) < 200:
        raise HTTPException(
            400, "추출된 텍스트가 너무 짧습니다. 스캔 이미지로 된 PDF는 텍스트를 읽을 수 없습니다."
        )
    if len(text) > MAX_RECORD_CHARS:
        raise HTTPException(413, "생기부 텍스트가 너무 깁니다.")
    return _create_record(text, body.model_dump(exclude={"text"}), sample=False)


@app.post("/api/records/sample")
def create_sample(body: SampleIn) -> dict[str, Any]:
    meta = {**SAMPLE_META, **{k: v for k, v in body.model_dump().items() if v}}
    return _create_record(SAMPLE_RECORD, meta, sample=True)


@app.get("/api/records/{record_id}")
def get_record(record_id: str) -> dict[str, Any]:
    record = db.get("record", record_id)
    if not record:
        raise HTTPException(404, "생기부 데이터를 찾을 수 없습니다.")
    return _record_view(record)


@app.delete("/api/records/{record_id}")
def delete_record(record_id: str) -> dict[str, bool]:
    """생기부 원문, 벡터 인덱스, 카드, 튜터 대화를 모두 지운다."""
    rag.delete_record(record_id)
    db.delete("record", record_id)
    db.delete("book", record_id)
    db.chat_clear(record_id)
    return {"ok": True}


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


@app.get("/api/book/{record_id}")
def book_get(record_id: str) -> dict[str, Any]:
    return book.get_book(record_id)


@app.post("/api/book/{record_id}/regenerate")
def book_regenerate(record_id: str) -> dict[str, Any]:
    return book.get_book(record_id, regenerate=True)


@app.get("/api/book/{record_id}/chat/{card_id}")
def book_chat_history(record_id: str, card_id: str) -> dict[str, Any]:
    return book.chat_history(record_id, card_id)


@app.delete("/api/book/{record_id}/chat/{card_id}")
def book_chat_reset(record_id: str, card_id: str) -> dict[str, Any]:
    return book.chat_reset(record_id, card_id)


@app.post("/api/book/{record_id}/chat/{card_id}")
def book_chat(record_id: str, card_id: str, body: ChatIn) -> StreamingResponse:
    # 스트림을 시작하기 전에 404를 정상적인 HTTP 오류로 돌려준다.
    book._record(record_id)
    book._card(record_id, card_id)
    return StreamingResponse(
        book.chat_stream(record_id, card_id, body.message.strip()),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
