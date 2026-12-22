# 급여체크 AI 삭감 위험 판정 서버

「메디스캔 프로 급여체크」(웹 `/criteria/`, 확장 프로그램)의 **AI 삭감 위험 판정** 버튼이 부르는 작은 중계 서버입니다. Cloudflare Workers(무료 요금제)에서 돌아갑니다.

- 브라우저 → 이 서버: 고른 기준의 key(최대 5개)와 환자 상태(상병·증상·이전 검사·결과 등)만 보냄.
- 두 갈래: **키를 넣지 않은 사람 → Cloudflare Workers AI 무료 모델**(`@cf/google/gemma-4-26b-a4b-it`), **본인 Anthropic API 키를 넣은 사람 → 그 키로 Claude**(`claude-opus-5-5`). 서버에는 Anthropic 키가 없음.
- 이 서버 → AI: 기준 **원문은 서버가 공개 자료(`data/crit/<연월>.json` 조각)에서 직접 꺼내** 붙임. 그래서 이 서버로 아무 질문이나 할 수 없음.
- 답: 인정 가능성(높음/애매/삭감 위험), 근거 원문 인용(원문에 실제로 있는지 서버가 다시 확인), 빠진 조건, 차트 문구, 주의점.
- 주민번호·전화·이메일·「이름:」 같은 개인정보가 보이면 브라우저와 서버 둘 다 보내지 않음. 요청 내용은 기록하지 않음.
- 무료 한도: Cloudflare 계정 전체에서 하루 10,000 Neurons(매일 한국 시간 오전 9시 초기화). 그 안에 들도록 IP당 하루 `DAILY_LIMIT`회, 전체 `DAILY_TOTAL`회로 막음. IP당 1분 6회 제한도 있음. 실측 사용량은 한 번에 35~79 Neurons(기준 1~2건). Workers **유료** 요금제 계정이면 10,000을 넘는 만큼 요금이 붙음.

## 처음 한 번 설정 (경우 님이 할 일)

1. **Cloudflare**: https://dash.cloudflare.com 무료 가입 → 오른쪽 위 계정 → *Account ID* 복사 → *My Profile → API Tokens → Create Token → "Edit Cloudflare Workers" 템플릿*으로 토큰 만들기. 처음이면 Workers 메뉴에서 workers.dev 하위 도메인 이름을 한 번 정해야 함.
2. **GitHub 저장소 → Settings → Secrets and variables → Actions → New repository secret** 으로 두 개 등록:
   - `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
3. **Actions → "급여체크 AI 판정 서버 배포" → Run workflow**. 끝나면 로그에 `https://mediscan-coverage-ai.<내이름>.workers.dev` 주소가 나옴.
4. 그 주소를 `build_criteria.py`의 `AI_URL`에 넣고 다시 빌드하면 웹·확장에 AI 판정 칸이 나타남 (주소가 비어 있으면 칸이 숨겨짐).

Cloudflare 토큰은 GitHub Secrets에만 있습니다. 사용자가 넣은 Anthropic 키는 판정할 때만 서버를 거쳐 가고 저장하지 않습니다.

## 개발

```
cd worker && npm ci
npx tsc                                   # 타입 검사
node test/two_track.mjs                    # 두 갈래·한도·오류 시험 (가짜 AI)
node test/free_quality.mjs gemma-fast      # 무료 모델의 실제 답 시험 (지어낸 환자, 하루 무료 한도를 씀). --held-out 을 붙이면 확인용 예시
npx wrangler dev --var MOCK:1             # 예시 답으로 화면 시험 (wrangler 로그인 필요: [ai] 연결은 원격)
```

하루 횟수를 세는 저장소(KV)는 첫 배포 때 wrangler가 자동으로 만듭니다. 횟수를 바꾸려면 `wrangler.toml`의 `DAILY_LIMIT`, `DAILY_TOTAL`을 고치세요. 실제 사용량(Neurons)은 Cloudflare 대시보드의 Workers AI 화면에서 볼 수 있습니다.
