# Label Chips for Gmail

**한국어** | [English](README.md)

Gmail/Google Workspace IMAP 계정의 메일을 열면, 그 메일에 붙은 Gmail 라벨을 본문 맨 위에 칩으로 보여 주는 Thunderbird 확장.

- 설치: [Thunderbird 부가 기능 (addons.thunderbird.net)](https://addons.thunderbird.net/addon/label-chips-for-gmail/), 또는 Thunderbird 부가 기능 관리자에서 "Label Chips for Gmail" 검색
- Thunderbird 121 이상
- 요구사항 명세: [docs/REQUIREMENTS.ko.md](docs/REQUIREMENTS.ko.md) (한국어 번역본. 기준 문서는 영문 [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md))

## 사용 방법

### 동작 원리

이 확장은 Gmail 서버에 직접 묻지 않고, Thunderbird가 내려받은 폴더들에서 같은 메일(같은 `Message-ID`)을 찾아 그 폴더 이름을 라벨로 보여 줍니다. 따라서 **Thunderbird가 아직 동기화하지 않은 라벨 폴더의 라벨은 표시되지 않습니다.** 전체보관함·스팸·휴지통은 기본적으로 라벨로 표시하지 않습니다(지금 열어 본 폴더인 경우에만 표시).

- 지금 메일을 보고 있는 폴더는 회색 칩으로 맨 앞에, 나머지 라벨은 보라색 칩으로 표시됩니다.
- Google 계정이 아니면(POP3, 다른 메일 서비스, 로컬 폴더) 아무것도 표시하지 않습니다.
- 한 폴더에서 메일을 읽으면 다른 라벨 폴더에 있는 사본도 읽음으로 표시되어, 그 폴더에서 더는 안 읽은 메일로 세지 않습니다. 다시 안 읽음으로 바꾸는 것은 전파하지 않습니다.

### 권장 설정: 모든 폴더에서 새 메일 확인

Thunderbird는 기본적으로 받은편지함만 새 메일을 확인합니다. Gmail 필터로 자동 분류된 라벨이 새 메일에 바로 보이게 하려면 다음 중 하나를 설정하세요.

**방법 A — 모든 폴더 (권장)**

1. Thunderbird **설정 → 일반** 맨 아래의 **설정 편집기**를 엽니다.
2. `mail.server.default.check_all_folders_for_new`를 검색합니다.
3. 값을 `true`로 바꿉니다.
4. Thunderbird를 재시작합니다.

> 폴더가 많은 계정에서는 새 메일 확인 시간이 늘어날 수 있습니다.

**방법 B — 특정 라벨 폴더만**

1. 폴더 창에서 라벨 폴더를 오른쪽 클릭 → **속성**.
2. **새 메시지를 받을 때 항상 이 폴더 확인**(영문: *When getting new messages for this account, always check this folder*)을 켭니다.
3. 필요한 라벨 폴더마다 반복합니다.

### 설정

**부가 기능 관리자 → 확장 → Label Chips for Gmail → 설정** 탭에서 바꿀 수 있습니다. 값을 바꾸면 바로 저장되고, Thunderbird를 재시작하지 않아도 **다음에 메일을 열 때부터** 적용됩니다(이미 표시된 칩은 바뀌지 않음). **기본값으로 되돌리기** 버튼은 모든 항목을 기본값으로 저장합니다. 설정 화면은 Thunderbird UI 언어가 한국어나 일본어면 그 언어로, 그 밖에는 영어로 표시됩니다.

| 항목 | 설명 | 기본값 | 주의 |
|---|---|---|---|
| 전체보관함 제외 | 전체보관함(`[Gmail]/All Mail`)을 라벨 검색에서 뺍니다. | 켜짐 | 끄면 메일을 열 때마다 전체보관함을 검색하므로 Thunderbird가 느려지거나 잠시 멈출 수 있습니다. |
| 스팸 제외 | 스팸 폴더를 라벨 검색에서 뺍니다. | 켜짐 | |
| 휴지통 제외 | 휴지통 폴더를 라벨 검색에서 뺍니다. | 켜짐 | |
| 라벨 캐시 유지 시간 (분) | 한 번 찾은 라벨을 다시 검색하지 않고 보여 주는 시간. | 30 | 1–1440 사이 정수만 저장됩니다. 범위를 벗어나면 오류가 표시되고 이전 값이 유지됩니다. |

메일 복사·이동·삭제, 새 메일 수신, 폴더 변경, 설정 변경이 있으면 캐시 시간과 관계없이 다시 검색합니다.

## 문제 해결

| 증상 | 원인 | 해결 |
|---|---|---|
| 새 메일에 현재 폴더 라벨만 보이고 자동 분류 라벨이 안 보임 | 라벨 폴더가 아직 동기화되지 않음 | 위의 "권장 설정"을 적용하세요. 당장은 해당 라벨 폴더를 한 번 클릭한 뒤 메일을 다시 엽니다. |
| 방금 Gmail 웹에서 붙인 라벨이 안 보임 | 위와 같음 (서버 변경이 아직 동기화되지 않음) | 위와 같음 |
| 라벨이 전혀 표시되지 않음 | Google 계정으로 판별되지 않음 (POP3 계정, IMAP이 아닌 계정, 도메인 MX 조회 실패) | IMAP 계정인지 확인하세요. 네트워크 문제였다면 5분 뒤 메일을 다시 엽니다. |
| 전체보관함/스팸/휴지통이 라벨로 안 보임 | 기본 설정에서 제외됨 | 필요하면 설정에서 제외를 끕니다 (전체보관함은 느려질 수 있음). |
| 한 폴더에서 읽은 메일이 다른 폴더에서는 계속 안 읽음으로 보임 | 그 폴더가 설정에서 제외되어 있거나(전체보관함/스팸/휴지통), 아직 동기화되지 않았거나, 한 번에 50개가 넘는 메일을 읽음으로 표시함 | 그 폴더를 한 번 열거나, 거기서 메일을 읽음으로 표시합니다. |
| 열려 있는 메일의 라벨이 바뀌지 않음 | 이미 표시된 라벨은 Thunderbird에서 그 메일이 복사·이동·삭제·수신될 때만 갱신됩니다. 폴더·설정 변경으로는 갱신하지 않습니다 | 다른 메일을 선택했다가 다시 엽니다. |

## 개인정보

- 외부 통신은 `[Gmail]` 폴더가 없고 메일 주소가 `gmail.com`/`googlemail.com`이 아닌 계정의 **도메인**을 `dns.google`에 MX 조회하는 것뿐입니다.
- 저장하는 것은 위 설정값뿐입니다. 메일에 가하는 변경은 읽은 메일의 다른 사본을 읽음으로 표시하는 것 하나뿐이며, 메일을 이동·복사·삭제하지 않고 폴더도 수정하지 않습니다.

## 빌드

```powershell
./deploy.ps1
```

`.deploy/label-chips-<version>.xpi`가 생성된다.

## 테스트

Node.js 22 이상의 내장 테스트 러너를 쓴다(외부 패키지·`package.json` 없음).

```powershell
node --test "tests/*.test.mjs"
```

- `tests/helpers/fake-browser.mjs`가 Thunderbird API(`messages`, `folders`, `accounts`, `messageDisplay`, `tabs`, `storage`, `fetch`)를 메모리에서 흉내 내고, 백그라운드 모듈은 실제 파일을 그대로 불러온다.
- `tests/`는 `extension/` 밖에 있으므로 xpi에 들어가지 않는다.
- 실제 Thunderbird에서만 확인할 수 있는 항목(이미 열린 메일 탭 주입, 다크 모드, 스크롤 고정, 설치)은 명세 15절로 수동 확인한다.

## 개발 중 설치

Thunderbird → 부가 기능 및 테마 → 톱니바퀴 → 부가 기능 디버그 → 임시 부가 기능 로드 → `extension/manifest.json` 선택.

- 코드를 고친 뒤에는 같은 화면에서 **새로 고침**을 누른다. **검사**를 누르면 백그라운드 콘솔이 열린다.
- 임시 부가 기능은 Thunderbird를 재시작하면 사라지므로, 재시작할 때마다 다시 로드한다.

### 배포 버전과 따로 테스트하기

부가 기능 ID가 고정돼 있어서, 배포 버전이 설치된 프로필에서 임시 로드하면 Thunderbird를 재시작할 때까지 로컬 버전이 배포 버전을 대체하고 저장된 설정도 함께 쓴다. 둘을 분리하려면 개발용 프로필을 따로 만들어 거기서 로컬 버전을 로드한다.

프로필 생성(한 번만):

```powershell
& "C:\Program Files\Mozilla Thunderbird\thunderbird.exe" -CreateProfile dev
```

평소 쓰는 Thunderbird와 동시에 실행:

```powershell
& "C:\Program Files\Mozilla Thunderbird\thunderbird.exe" -P dev -no-remote
```

개발용 프로필에 Gmail 계정(IMAP)을 한 번 추가하고, 폴더가 나타날 때까지 기다린 뒤 위와 같이 임시 부가 기능을 로드한다.

## 라이선스

[MIT](LICENSE)
