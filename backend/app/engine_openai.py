"""OpenAI API로 동작하는 엔진."""

import json
from collections.abc import Iterator
from typing import Any

from openai import OpenAI

from . import prompts
from .config import EFFORT_DEEP, EFFORT_LIVE, MODEL
from .errors import EngineError


class OpenAIEngine:
    name = "openai"
    model = MODEL

    def __init__(self) -> None:
        self.client = OpenAI()

    # --- 공통 호출부 ---------------------------------------------------------

    @staticmethod
    def _options(effort: str) -> dict[str, Any]:
        return {"reasoning_effort": effort} if effort else {}

    @staticmethod
    def _check(finish_reason: str | None, refusal: str | None) -> None:
        if refusal or finish_reason == "content_filter":
            raise EngineError("모델이 이 요청에 응답하기를 거절했습니다. 내용을 바꿔 다시 시도해 주세요.")
        if finish_reason == "length":
            raise EngineError("응답이 길이 제한에 걸려 끝까지 생성되지 않았습니다.")

    def _complete(self, *, system: str, user: str, effort: str, **kwargs: Any) -> str:
        completion = self.client.chat.completions.create(
            model=MODEL,
            messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
            **self._options(effort),
            **kwargs,
        )
        choice = completion.choices[0]
        self._check(choice.finish_reason, choice.message.refusal)
        return choice.message.content or ""

    def _json(
        self, *, name: str, system: str, user: str, schema: dict[str, Any], effort: str
    ) -> dict[str, Any]:
        text = self._complete(
            system=system,
            user=user,
            effort=effort,
            response_format={
                "type": "json_schema",
                "json_schema": {"name": name, "schema": schema, "strict": True},
            },
        )
        return json.loads(text)

    # --- 과업 ---------------------------------------------------------------

    def next_question(
        self,
        record: dict[str, Any],
        session: dict[str, Any],
        qtype: str,
        professor: int,
        chunks: list[dict[str, Any]],
        known_faults: str = "",
    ) -> dict[str, Any]:
        return self._json(
            name="interview_question",
            system=prompts.interviewer_system(record, session["difficulty"]),
            user=prompts.question_user(session, qtype, professor, chunks, known_faults),
            schema=prompts.QUESTION_SCHEMA,
            effort=EFFORT_LIVE,
        )

    def report(
        self, record: dict[str, Any], session: dict[str, Any], chunks: list[dict[str, Any]]
    ) -> dict[str, Any]:
        return self._json(
            name="interview_report",
            system=prompts.report_system(record, session["difficulty"]),
            user=prompts.report_user(session, chunks),
            schema=prompts.REPORT_SCHEMA,
            effort=EFFORT_DEEP,
        )

    def reading(
        self, record: dict[str, Any], entry: dict[str, Any], known_concepts: list[str]
    ) -> dict[str, Any]:
        return self._json(
            name="entry_reading",
            system=prompts.reading_system(record),
            user=prompts.dashboard_user(entry, known_concepts),
            schema=prompts.READING_SCHEMA,
            effort=EFFORT_LIVE,
        )

    def critique(
        self, record: dict[str, Any], entry: dict[str, Any], track: str, lens: int
    ) -> dict[str, Any]:
        return self._json(
            name="entry_critique",
            system=prompts.critique_system(record, track, lens),
            user=prompts.dashboard_user(entry, []),
            schema=prompts.CRITIQUE_SCHEMA if lens == 0 else prompts.FAULTS_SCHEMA,
            effort=EFFORT_DEEP,
        )

    def same_faults(self, faults: list[dict[str, Any]]) -> list[list[int]]:
        return self._json(
            name="same_faults",
            system=prompts.SAME_FAULTS_SYSTEM,
            user=prompts.same_faults_user(faults),
            schema=prompts.SAME_FAULTS_SCHEMA,
            effort=EFFORT_LIVE,
        )["groups"]

    def scan(self, record: dict[str, Any], entries: list[dict[str, Any]]) -> dict[str, Any]:
        return self._json(
            name="record_scan",
            system=prompts.scan_system(record),
            user=prompts.scan_user(entries),
            schema=prompts.SCAN_SCHEMA,
            effort=EFFORT_DEEP,
        )

    def star(self, record: dict[str, Any], entry: dict[str, Any]) -> dict[str, Any]:
        return self._json(
            name="star_l",
            system=prompts.star_system(record),
            user=prompts.star_user(entry),
            schema=prompts.STAR_SCHEMA,
            effort=EFFORT_LIVE,
        )

    def tutor_stream(
        self,
        record: dict[str, Any],
        entry: dict[str, Any],
        dashboard: dict[str, Any] | None,
        summary: str | None,
        messages: list[dict[str, str]],
    ) -> Iterator[str]:
        stream = self.client.chat.completions.create(
            model=MODEL,
            messages=[
                {
                    "role": "system",
                    "content": prompts.tutor_system(record, entry, dashboard, summary),
                },
                *messages,
            ],
            stream=True,
            **self._options(EFFORT_LIVE),
        )
        finish_reason, refused = None, False
        for chunk in stream:
            if not chunk.choices:
                continue
            choice = chunk.choices[0]
            if choice.delta.refusal:
                refused = True
            if choice.delta.content:
                yield choice.delta.content
            finish_reason = choice.finish_reason or finish_reason
        self._check(finish_reason, "refused" if refused else None)

    def ocr(self, image_url: str) -> str:
        """스캔한 생기부 한 쪽(data URL)을 학년·과목 구조에 맞춘 글로 옮긴다."""
        completion = self.client.chat.completions.create(
            model=MODEL,
            messages=[
                {"role": "system", "content": prompts.OCR_SYSTEM},
                {
                    "role": "user",
                    "content": [
                        {"type": "image_url", "image_url": {"url": image_url, "detail": "high"}},
                        {"type": "text", "text": "이 쪽을 형식에 맞춰 옮겨 적어라."},
                    ],
                },
            ],
            **self._options(EFFORT_LIVE),
        )
        choice = completion.choices[0]
        self._check(choice.finish_reason, choice.message.refusal)
        return (choice.message.content or "").strip()

    def summarize(self, prior: str | None, messages: list[dict[str, Any]]) -> str:
        return self._complete(
            system=prompts.SUMMARY_SYSTEM,
            user=prompts.summary_user(prior, messages),
            effort=EFFORT_LIVE,
        ).strip()
