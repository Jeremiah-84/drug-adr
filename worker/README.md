# 급여체크 AI 삭감 위험 판정 서버

「메디스캔 프로 급여체크」(웹 `/criteria/`, 확장 프로그램)의 **AI 삭감 위험 판정** 버튼이 부르는 작은 중계 서버입니다. Cloudflare Workers(무료 요금제)에서 돌아갑니다.

- 브라우저 → 이 서버: 고른 기준의 key(최대 5개)와 환자 상태(상병·증상·이전 검사·결과 등)만 보냄.
- 이 서버 → Claude(`claude-opus-5-5`): 기준 **원문은 서버가 공개 자료(`data/crit/<연월>.json` 조각)에서 직접 꺼내** 붙임. 그래서 이 서버로 아무 질문이나 할 수 없음.
- 답: 인정 가능성(높음/애매/삭감 위험), 근거 원문 인용(원문에 실제로 있는지 서버가 다시 확인), 빠진 조건, 차트 문구, 주의점.
- 주민번호·전화·이메일·「이름:」 같은 개인정보가 보이면 브라우저와 서버 둘 다 보내지 않음. 요청 내용은 기록하지 않음.
- 비용 보호: IP당 1분 6회 제한. 사용자가 본인 API 키를 넣으면 그 키로 판정(경우 님 비용 없음).

## 처음 한 번 설정 (경우 님이 할 일)

1. **Anthropic API 키**: https://console.anthropic.com 가입 → Billing에서 카드 등록·충전 → **Limits에서 월 사용 한도**(예: $20)를 꼭 걸기 → API Keys에서 키 만들기(`sk-ant-…`).
2. **Cloudflare**: https://dash.cloudflare.com 무료 가입 → 오른쪽 위 계정 → *Account ID* 복사 → *My Profile → API Tokens → Create Token → "Edit Cloudflare Workers" 템플릿*으로 토큰 만들기. 처음이면 Workers 메뉴에서 workers.dev 하위 도메인 이름을 한 번 정해야 함.
3. **GitHub 저장소 → Settings → Secrets and variables → Actions → New repository secret** 으로 세 개 등록:
   - `ANTHROPIC_API_KEY`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
4. **Actions → "급여체크 AI 판정 서버 배포" → Run workflow**. 끝나면 로그에 `https://mediscan-coverage-ai.<내이름>.workers.dev` 주소가 나옴.
5. 그 주소를 `build_criteria.py`의 `AI_URL`에 넣고 다시 빌드하면 웹·확장에 AI 판정 칸이 나타남 (주소가 비어 있으면 칸이 숨겨짐).

키는 GitHub Secrets와 Cloudflare 비밀값에만 있고, 저장소·웹 페이지·확장 프로그램 안에는 들어가지 않습니다.

## 개발

```
cd worker && npm ci
npx tsc                                   # 타입 검사
npx wrangler dev --var MOCK:1             # AI 없이 예시 답으로 화면 시험
```

하루 횟수 제한(IP당 `DAILY_LIMIT`, 전체 `DAILY_TOTAL`)을 쓰려면 `npx wrangler kv namespace create KV`로 저장소를 만들고 `wrangler.toml`의 KV 부분 주석을 풀면 됩니다. 없으면 분당 제한과 Anthropic 콘솔의 월 한도로만 막습니다.
