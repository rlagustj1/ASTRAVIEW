"""SQLite 저장소. 레코드/세션/카드는 JSON 블롭으로, 튜터 대화는 행 단위로 둔다."""

import json
import sqlite3
import threading
import time
from typing import Any

from .config import DATA_DIR

_DB_PATH = DATA_DIR / "astra.db"
_lock = threading.Lock()
_conn = sqlite3.connect(_DB_PATH, check_same_thread=False)
_conn.row_factory = sqlite3.Row
_conn.executescript(
    """
    CREATE TABLE IF NOT EXISTS docs (
        kind TEXT NOT NULL,
        id TEXT NOT NULL,
        data TEXT NOT NULL,
        updated_at REAL NOT NULL,
        PRIMARY KEY (kind, id)
    );
    CREATE TABLE IF NOT EXISTS chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        record_id TEXT NOT NULL,
        card_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        compressed INTEGER NOT NULL DEFAULT 0,
        created_at REAL NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_chat ON chat_messages (record_id, card_id, id);
    CREATE TABLE IF NOT EXISTS chat_summaries (
        record_id TEXT NOT NULL,
        card_id TEXT NOT NULL,
        summary TEXT NOT NULL,
        compressed_count INTEGER NOT NULL,
        after_message_id INTEGER NOT NULL,
        PRIMARY KEY (record_id, card_id)
    );
    """
)


def put(kind: str, id: str, data: dict[str, Any]) -> None:
    with _lock:
        _conn.execute(
            "INSERT INTO docs (kind, id, data, updated_at) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(kind, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at",
            (kind, id, json.dumps(data, ensure_ascii=False), time.time()),
        )
        _conn.commit()


def get(kind: str, id: str) -> dict[str, Any] | None:
    with _lock:
        row = _conn.execute(
            "SELECT data FROM docs WHERE kind = ? AND id = ?", (kind, id)
        ).fetchone()
    return json.loads(row["data"]) if row else None


def count(kind: str) -> int:
    with _lock:
        return int(_conn.execute("SELECT COUNT(*) FROM docs WHERE kind = ?", (kind,)).fetchone()[0])


def exists(kind: str, id: str) -> bool:
    with _lock:
        row = _conn.execute("SELECT 1 FROM docs WHERE kind = ? AND id = ?", (kind, id)).fetchone()
    return row is not None


def delete(kind: str, id: str) -> None:
    with _lock:
        _conn.execute("DELETE FROM docs WHERE kind = ? AND id = ?", (kind, id))
        _conn.commit()


def list_prefix(kind: str, prefix: str) -> list[dict[str, Any]]:
    """id가 prefix로 시작하는 문서들. id는 16진수·영숫자뿐이라 LIKE 이스케이프가 필요 없다."""
    with _lock:
        rows = _conn.execute(
            "SELECT data FROM docs WHERE kind = ? AND id LIKE ? ORDER BY id", (kind, prefix + "%")
        ).fetchall()
    return [json.loads(row["data"]) for row in rows]


def delete_prefix(kind: str, prefix: str) -> None:
    with _lock:
        _conn.execute("DELETE FROM docs WHERE kind = ? AND id LIKE ?", (kind, prefix + "%"))
        _conn.commit()


# --- 튜터 대화 ---------------------------------------------------------------


def chat_add(record_id: str, card_id: str, role: str, content: str) -> int:
    with _lock:
        cur = _conn.execute(
            "INSERT INTO chat_messages (record_id, card_id, role, content, created_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (record_id, card_id, role, content, time.time()),
        )
        _conn.commit()
        return int(cur.lastrowid)


def chat_all(record_id: str, card_id: str) -> list[dict[str, Any]]:
    with _lock:
        rows = _conn.execute(
            "SELECT id, role, content, compressed FROM chat_messages "
            "WHERE record_id = ? AND card_id = ? ORDER BY id",
            (record_id, card_id),
        ).fetchall()
    return [dict(r) for r in rows]


def chat_active(record_id: str, card_id: str) -> list[dict[str, Any]]:
    return [m for m in chat_all(record_id, card_id) if not m["compressed"]]


def chat_summary(record_id: str, card_id: str) -> dict[str, Any] | None:
    with _lock:
        row = _conn.execute(
            "SELECT summary, compressed_count, after_message_id FROM chat_summaries "
            "WHERE record_id = ? AND card_id = ?",
            (record_id, card_id),
        ).fetchone()
    return dict(row) if row else None


def chat_compress(
    record_id: str, card_id: str, message_ids: list[int], summary: str, total_compressed: int
) -> None:
    with _lock:
        _conn.executemany(
            "UPDATE chat_messages SET compressed = 1 WHERE id = ?", [(i,) for i in message_ids]
        )
        _conn.execute(
            "INSERT INTO chat_summaries (record_id, card_id, summary, compressed_count, after_message_id) "
            "VALUES (?, ?, ?, ?, ?) ON CONFLICT(record_id, card_id) DO UPDATE SET "
            "summary = excluded.summary, compressed_count = excluded.compressed_count, "
            "after_message_id = excluded.after_message_id",
            (record_id, card_id, summary, total_compressed, max(message_ids)),
        )
        _conn.commit()


def chat_clear(record_id: str, card_id: str | None = None) -> None:
    where, args = "record_id = ?", [record_id]
    if card_id is not None:
        where += " AND card_id = ?"
        args.append(card_id)
    with _lock:
        _conn.execute(f"DELETE FROM chat_messages WHERE {where}", args)
        _conn.execute(f"DELETE FROM chat_summaries WHERE {where}", args)
        _conn.commit()
