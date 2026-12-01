# 위키북스 도서 판매 대시보드 (GitHub Pages)

아이디와 비밀번호로 로그인해서 보는 정적 판매 대시보드입니다.

## 보안 방식

- 저장소에는 **암호화된 데이터만** 올라갑니다(`data/*.enc`). 원본 CSV는 커밋하지 않습니다(`.gitignore`).
- 데이터는 무작위 데이터 키(AES-256-GCM)로 암호화합니다. 데이터 키는 아이디+비밀번호에서 만든 키(PBKDF2-SHA256, 600,000회)로 감싸 `data/keys.json`에 저장합니다.
- 브라우저에서 아이디/비밀번호가 맞아야 데이터 키를 풀 수 있습니다. 공개 저장소에서 파일을 내려받아도 비밀번호 없이는 숫자를 볼 수 없습니다.
- 페이지 코드(`index.html`, `assets/`)는 공개됩니다. 숫자는 들어 있지 않습니다.

## 구성

| 경로 | 내용 |
|---|---|
| `index.html` | 로그인 화면, 복호화, 대시보드 틀 |
| `assets/dashboard-body.html` | 대시보드 본문(차트·표 코드) |
| `assets/dash.js` | 본문이 쓰는 데이터·필터 기능 |
| `assets/d3.min.js` | d3 v7.9.0 |
| `data/*.enc`, `data/keys.json` | 암호화된 데이터와 계정별로 감싼 데이터 키 |
| `tools/bsd_crypto.mjs` | 암호화·계정 관리 도구(Node 18+, 추가 설치 없음) |
| `tools/update_from_supabase.mjs` | Supabase에서 받아 바뀐 파일만 다시 암호화하는 도구 |
| `.github/workflows/update-data.yml` | 매일 자동 갱신 |

## 매일 자동 갱신

1. Supabase가 매일 09:00(한국 시간)에 판매 데이터를 수집합니다(`collect-book-sales-daily`).
2. GitHub Actions가 매일 09:20과 15:20에 `update_from_supabase.mjs`를 실행합니다.
3. 이 도구는 Supabase 함수 `export_dashboard_for`로 CSV 5개를 받아, 바뀐 파일만 `data/*.enc`로 암호화해 커밋합니다.
4. 커밋되면 GitHub Pages가 사이트를 다시 만듭니다.

바뀐 데이터가 없으면 커밋하지 않습니다. 머리글이 다르거나, 데이터 행이 없거나, 마지막 판매일이 거꾸로 가거나,
행 수가 10% 넘게 줄면 아무 파일도 바꾸지 않고 실패로 끝납니다.

필요한 설정(저장소 Settings → Secrets and variables → Actions):

| 종류 | 이름 | 값 |
|---|---|---|
| Secret | `BSD_DATA_KEY` | 데이터 키 |
| Secret | `BSD_EXPORT_TOKEN` | Supabase `private.export_tokens`에 해시를 등록한 토큰 |
| Variable | `SUPABASE_URL` | `https://<프로젝트>.supabase.co` |
| Variable | `SUPABASE_ANON_KEY` | Supabase 공개 키(publishable) |

바로 갱신하려면 Actions 탭 → "판매 데이터 갱신" → Run workflow 를 누릅니다.
데이터 키를 `new-key`로 바꾸면 `BSD_DATA_KEY` 비밀 값도 함께 바꿔야 합니다.

## 계정 관리

```
export BSD_DATA_KEY=<데이터 키>
BSD_PASSWORD='<새 비밀번호>' node tools/bsd_crypto.mjs add-user <아이디>   # 계정 추가
node tools/bsd_crypto.mjs remove-users                                    # 전부 삭제(비밀번호 변경 시 먼저)
```

비밀번호를 바꿀 때는 `remove-users` 후 `add-user`로 다시 만들고 `data/keys.json`을 커밋합니다.
다만 예전 비밀번호를 아는 사람이 예전 `keys.json`(커밋 기록)으로 데이터 키를 얻었을 수 있으니,
완전히 끊으려면 `new-key`로 데이터 키도 새로 만들어 다시 암호화하세요.
