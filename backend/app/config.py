import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

DATA_DIR = Path(os.getenv("ASTRA_DATA_DIR", BASE_DIR / "data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)

MODEL = os.getenv("ASTRA_MODEL", "gpt-6-sol")
LLM_MODE = os.getenv("ASTRA_LLM", "auto").lower()
# 빈 문자열이면 reasoning_effort 를 보내지 않는다 (추론 모델이 아닌 경우).
EFFORT_LIVE = os.getenv("ASTRA_EFFORT_LIVE", "low")
EFFORT_DEEP = os.getenv("ASTRA_EFFORT_DEEP", "medium")

EMBEDDER = os.getenv("ASTRA_EMBEDDER", "auto").lower()
EMBED_MODEL = os.getenv(
    "ASTRA_EMBED_MODEL", "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
)

COMPRESS_AFTER = int(os.getenv("ASTRA_COMPRESS_AFTER", "8"))
COMPRESS_KEEP = int(os.getenv("ASTRA_COMPRESS_KEEP", "2"))

# 생기부 전문이 이 길이 이하면 시스템 프롬프트 맨 앞에 통째로 넣고(프롬프트 캐싱 대상),
# 넘으면 RAG 검색 결과만 사용한다.
FULL_CONTEXT_MAX_CHARS = int(os.getenv("ASTRA_FULL_CONTEXT_MAX_CHARS", "200000"))
MAX_RECORD_CHARS = int(os.getenv("ASTRA_MAX_RECORD_CHARS", "600000"))

# 선착순 정원. 서버에 저장된 생기부(샘플 포함)가 이 수에 이르면 새로 받지 않는다. 0이면 제한 없음.
MAX_RECORDS = int(os.getenv("ASTRA_MAX_RECORDS", "30"))


def has_llm_credentials() -> bool:
    return bool(os.getenv("OPENAI_API_KEY"))
