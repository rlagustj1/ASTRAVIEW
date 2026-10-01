from functools import lru_cache

from .config import LLM_MODE, has_llm_credentials


@lru_cache(maxsize=1)
def get_engine():
    use_openai = LLM_MODE == "openai" or (LLM_MODE == "auto" and has_llm_credentials())
    if use_openai:
        from .engine_openai import OpenAIEngine

        return OpenAIEngine()
    from .engine_mock import MockEngine

    return MockEngine()
