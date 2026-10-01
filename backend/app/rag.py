"""생기부 청크를 ChromaDB에 저장하고 검색한다.

임베딩은 직접 계산해 넘긴다. 기본은 fastembed 다국어 모델(ONNX)이고,
모델을 받을 수 없는 환경에서는 문자 n-gram 해시 임베딩으로 내려간다.
"""

import hashlib
import logging
import math
import threading
from typing import Any

import chromadb

from .chunker import Chunk
from .config import DATA_DIR, EMBED_MODEL, EMBEDDER

log = logging.getLogger("astra.rag")


class HashEmbedder:
    """문자 2~3-gram을 해시 버킷에 누적한 벡터. 한국어처럼 교착어에서도 표면형 겹침을 잡는다."""

    name = "hash"
    dims = 768

    def embed(self, texts: list[str]) -> list[list[float]]:
        return [self._one(t) for t in texts]

    def _one(self, text: str) -> list[float]:
        vec = [0.0] * self.dims
        compact = "".join(text.split())
        for n in (2, 3):
            for i in range(len(compact) - n + 1):
                digest = hashlib.blake2b(compact[i : i + n].encode(), digest_size=4).digest()
                bucket = int.from_bytes(digest, "little")
                vec[bucket % self.dims] += 1.0 if bucket & 0x80000000 else -1.0
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        return [v / norm for v in vec]


class FastEmbedEmbedder:
    name = "fastembed"

    def __init__(self) -> None:
        from fastembed import TextEmbedding

        # 기본 캐시는 임시 폴더라 지워질 수 있다. 데이터 폴더에 받아 두고 재사용한다.
        self._model = TextEmbedding(EMBED_MODEL, cache_dir=str(DATA_DIR / "models"))

    def embed(self, texts: list[str]) -> list[list[float]]:
        return [vec.tolist() for vec in self._model.embed(texts)]


_embedder: HashEmbedder | FastEmbedEmbedder | None = None
_embedder_lock = threading.Lock()


def get_embedder() -> HashEmbedder | FastEmbedEmbedder:
    global _embedder
    with _embedder_lock:
        if _embedder is None:
            if EMBEDDER == "hash":
                _embedder = HashEmbedder()
            else:
                try:
                    _embedder = FastEmbedEmbedder()
                except Exception:
                    if EMBEDDER == "fastembed":
                        raise
                    log.exception("fastembed 로드 실패 - 해시 임베딩으로 대체합니다")
                    _embedder = HashEmbedder()
        return _embedder


def embedder_status() -> str:
    return _embedder.name if _embedder else "loading"


def warm_up() -> None:
    threading.Thread(target=get_embedder, daemon=True).start()


_client = chromadb.PersistentClient(path=str(DATA_DIR / "chroma"))


def _collection(record_id: str):
    # 임베더가 바뀌면 차원이 달라지므로 컬렉션 이름에 임베더를 넣는다.
    return _client.get_or_create_collection(
        name=f"rec_{record_id}_{get_embedder().name}", metadata={"hnsw:space": "cosine"}
    )


def index_record(record_id: str, chunks: list[Chunk]) -> None:
    if not chunks:
        return
    collection = _collection(record_id)
    collection.add(
        ids=[f"{record_id}-{i}" for i in range(len(chunks))],
        documents=[c.text for c in chunks],
        embeddings=get_embedder().embed([c.text for c in chunks]),
        metadatas=[
            {"section": c.section, "grade": c.grade, "area": c.area, "order": i}
            for i, c in enumerate(chunks)
        ],
    )


def search(record_id: str, query: str, k: int = 5) -> list[dict[str, Any]]:
    collection = _collection(record_id)
    count = collection.count()
    if count == 0 or not query.strip():
        return []
    res = collection.query(
        query_embeddings=get_embedder().embed([query]), n_results=min(k, count)
    )
    return [
        {"text": doc, "score": round(1 - dist, 4), **meta}
        for doc, meta, dist in zip(res["documents"][0], res["metadatas"][0], res["distances"][0])
    ]


def all_chunks(record_id: str) -> list[dict[str, Any]]:
    res = _collection(record_id).get()
    items = [{"text": doc, **meta} for doc, meta in zip(res["documents"], res["metadatas"])]
    return sorted(items, key=lambda c: c["order"])


def delete_record(record_id: str) -> None:
    for name in ("hash", "fastembed"):
        try:
            _client.delete_collection(f"rec_{record_id}_{name}")
        except Exception:
            pass
