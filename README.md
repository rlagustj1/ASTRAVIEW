# AstraView & AstraBook

> Per aspera ad astra — 혼돈을 뚫고 마침내 빛나는 너의 별

생기부 기반 대입 면접 대비 서비스.

- **AstraView** — AI 실전 모의면접. 3x3 AI 교수진, 생기부 RAG 꼬리질문, 시선·추임새·발화 속도 실시간 모니터링, 녹화 타임라인이 붙은 피드백 리포트.
- **AstraBook** — 생기부를 STAR-L 카드로 분해하고, 3년간의 활동 연계를 노드 그래프로 보여 주며, 카드마다 인라인 AI 튜터(컨텍스트 자동 압축)를 제공.

## 구조

```
backend/   FastAPI + ChromaDB + OpenAI API
  app/main.py           API 라우트
  app/interview.py      면접 세션 · 질문 계획 · 리포트 (비언어 점수 계산 포함)
  app/book.py           STAR-L 카드 · 튜터 스트리밍 · 컨텍스트 압축
  app/rag.py            임베딩(fastembed 다국어 모델) + ChromaDB 검색
  app/chunker.py        생기부 텍스트 → 항목·학년·영역 메타데이터가 붙은 청크
  app/prompts.py        프롬프트와 구조화 출력 스키마
  app/engine_openai.py  OpenAI 엔진
  app/engine_mock.py    API 키 없이 화면 흐름을 확인하는 데모 엔진
  app/meta.py           난이도(Apollon~Übermensch) · 면접관 정의
frontend/  Vite + React + TypeScript + Tailwind CSS v4 + HeroUI v3
  src/pages/            Home · Setup · Difficulty · Interview · Report · Book
  src/components/       Splash · ProfessorGrid · RadarChart · NodeGraph · TutorChat · ui(HeroUI 래퍼)
  src/lib/              api · pdf(로컬 파싱) · speech(TTS/STT) · gaze(MediaPipe)
```

## 실행

Python 3.12+, Node 20+ 필요.

### 1. 백엔드

```bash
cd backend
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt   # macOS/Linux: .venv/bin/python
cp .env.example .env                                       # OPENAI_API_KEY 입력
.venv/Scripts/python -m uvicorn app.main:app --port 8000
```

- `OPENAI_API_KEY`가 없으면 **데모 엔진**으로 뜹니다. 화면 흐름은 전부 동작하지만 질문·평가는 고정 문형입니다.
- 처음 실행할 때 다국어 임베딩 모델(약 240MB)을 `backend/data/models`에 내려받습니다. 받을 수 없는 환경이면 문자 n-gram 해시 임베딩으로 자동 대체됩니다.
- 모델·추론 강도 등은 `backend/.env.example` 참고. 기본 모델은 `gpt-6-sol`.

### 2. 프론트엔드

```bash
cd frontend
npm install
npm run dev
```

http://localhost:5173 접속. `/api` 요청은 Vite 프록시가 `127.0.0.1:8000`으로 넘깁니다.

카메라·마이크·음성 인식은 **Chrome 또는 Edge**에서 `localhost`(또는 HTTPS)로 접속해야 동작합니다. 아이패드 등 다른 기기에서 접속하려면 HTTPS로 서빙해야 브라우저가 권한을 허용합니다.

## 동작 방식

### 데이터 흐름

1. **PDF 로컬 파싱** — pdf.js가 브라우저 안에서 텍스트를 뽑습니다. PDF 파일 자체는 전송하지 않고, 인적사항 구간·주민번호·전화번호는 업로드 전에 지웁니다.
2. **색인** — 추출된 텍스트를 항목(창체/세특/행특…)·학년·영역 단위로 청크로 나눠 ChromaDB에 저장합니다.
3. **질문 생성** — 직전 문답으로 관련 청크를 검색해 프롬프트에 넣고, 생기부 전문은 시스템 프롬프트 맨 앞에 고정해 프롬프트 캐싱을 탑니다. 난이도별 질문 비율은 최대잉여법으로 문항 수에 배분합니다.
4. **리포트** — 논리성·생기부 정합성·학술적 깊이는 LLM이 채점하고, 비언어적 자세는 시선 이탈·추임새·발화 속도 측정값으로 서버가 계산합니다.

### 개인정보

- 영상은 기기 밖으로 나가지 않습니다. 시선 추적(MediaPipe)과 녹화(MediaRecorder) 모두 브라우저 안에서 이뤄지고, 녹화본은 탭 메모리에만 있습니다.
- 생기부 **텍스트**는 서버(SQLite·ChromaDB, `backend/data/`)에 저장되고 질문 생성을 위해 OpenAI API로 전송됩니다.
- 음성 인식은 브라우저 내장 Web Speech API를 씁니다. Chrome은 음성을 Google 서버로 보내 인식합니다.
- 우측 상단 설정 → 삭제를 누르면 원문·인덱스·카드·튜터 대화가 서버에서 지워집니다.

### 컨텍스트 압축 (AstraBook 튜터)

카드별 대화가 `ASTRA_COMPRESS_AFTER`(기본 8)개를 넘으면, 이전 요약과 오래된 메시지를 합쳐 요약 메모리를 새로 만들고 최신 `ASTRA_COMPRESS_KEEP`(기본 2)개만 원문으로 남깁니다. 화면에는 `⚡ Context Compressed` 표식이 뜨고, 누르면 접힌 대화를 다시 볼 수 있습니다.

## 알려진 한계

- **추임새 집계**: 브라우저 음성 인식기가 "어…", "음…"을 지우고 돌려주는 경우가 많아 실제보다 적게 잡힙니다. 정확히 세려면 Whisper 계열 서버 STT로 바꿔야 합니다.
- **교수진**: 벡터 일러스트 얼굴이며 입 모양은 음성 재생 구간에 맞춰 움직입니다(음소 단위 립싱크 아님).
- **스캔본 PDF**: 이미지로만 된 PDF는 텍스트를 읽지 못합니다(OCR 미포함).
- **인증 없음**: 로컬 단일 사용자 기준입니다. 배포하려면 로그인과 사용자별 데이터 분리가 필요합니다.
- 기획서의 LangChain·파인튜닝은 쓰지 않았습니다. 파이프라인이 "검색 → 프롬프트 → 구조화 출력"으로 단순해 SDK 직접 호출이 더 명료하고, 학과 맞춤은 프롬프트와 검색으로 처리합니다.
