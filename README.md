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

## 매일 갱신

Supabase에서 CSV 5개를 받은 뒤:

```
export BSD_DATA_KEY=<데이터 키>        # 저장소에 올리지 않음
node tools/bsd_crypto.mjs encrypt <CSV 폴더>
git add data/*.enc && git commit -m "data: <날짜>" && git push
```

헤더가 다르거나 데이터 행이 없으면 아무 파일도 바꾸지 않고 멈춥니다.

## 계정 관리

```
export BSD_DATA_KEY=<데이터 키>
BSD_PASSWORD='<새 비밀번호>' node tools/bsd_crypto.mjs add-user <아이디>   # 계정 추가
node tools/bsd_crypto.mjs remove-users                                    # 전부 삭제(비밀번호 변경 시 먼저)
```

비밀번호를 바꿀 때는 `remove-users` 후 `add-user`로 다시 만들고 `data/keys.json`을 커밋합니다.
다만 예전 비밀번호를 아는 사람이 예전 `keys.json`(커밋 기록)으로 데이터 키를 얻었을 수 있으니,
완전히 끊으려면 `new-key`로 데이터 키도 새로 만들어 다시 암호화하세요.
