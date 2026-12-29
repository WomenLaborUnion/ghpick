# ghpick

저장소별 GitHub.com 계정을 기억합니다. 초기 설정 후 각 터미널에서 평소처럼 Git과 GitHub CLI를 사용합니다.

[English](README.en.md) · [설계](ARCHITECTURE.md) · [보안](SECURITY.md)

## 설치

Node.js 22 이상, 최신 Git, `gh auth status --json hosts`와 `gh auth token --user`를 지원하는 GitHub CLI가 필요합니다. 0.1.0은 아직 npm에 공개하지 않았습니다. 소스에서 `pnpm install --frozen-lockfile && npm pack`을 실행하거나 제공된 패키지를 사용하세요. 공개 후에는 `npm install -g ghpick`으로 설치할 수 있습니다.

```sh
npm install -g ./ghpick-0.1.0.tgz
gh auth status
# 누락된 계정마다 gh auth login 실행
ghpick init
# 기본 계정을 선택하고 새 터미널을 엽니다.
ghpick accounts
ghpick doctor
```

`init --shell zsh`, `init --shell bash`, `init --shell fish`로 셸을 지정할 수 있습니다. 각각 .zshrc, .bashrc, fish/conf.d/ghpick.fish에 표시된 블록을 추가합니다. 재시작 후 `type git`과 `type gh`로 확인하세요. Bash 로그인 셸은 .bashrc를 불러와야 합니다. 같은 이름의 기존 별칭이나 함수와 충돌할 수 있습니다.

## 사용 예시

```sh
ghpick add alice --alias personal
ghpick add alice-work --alias company --name "Alice Park" --email me@company.com
ghpick default personal
ghpick bind ~/Developer/company company

cd ~/Developer/company/project
ghpick whoami
git commit -m "feat: add feature"
git push
gh pr create

cd ~/Developer/personal/project
git commit -m "fix: handle empty input"
git push
gh pr create
```

기본 작성자 주소는 GitHub의 검증된 기본 이메일입니다. 비공개 이메일도 커밋에 공개될 수 있습니다. 검증 주소를 읽을 수 없으면 noreply를 씁니다. `--email`은 직접 신뢰하는 별칭을 추가하고 커밋 주소로 지정합니다. 여러 번 등록하면 마지막 주소를 사용합니다.

## 계정 결정 순서

1. `ghpick run company -- gh pr list`로 지정한 일회성 계정
2. `ghpick use [account]`로 저장한 수동 계정. `--worktree`를 붙이면 해당 체크아웃에만 적용합니다.
3. 이미 고정한 최초 계정. 리베이스, 병합, 강제 푸시 후에도 유지합니다. `ghpick reset`으로 수동 선택을 해제합니다. 워크트리 선택은 `reset --worktree`로 해제할 수 있습니다.
4. 로컬 브랜치와 원격 추적 브랜치에서 도달 가능한 커밋 중 본인 이메일과 일치하는 가장 오래된 작성자 시각의 계정. 시각이 같으면 해시 오름차순으로 고릅니다. 검증 주소와 두 종류의 GitHub noreply, 직접 등록한 별칭을 비교합니다. 이름은 사용하지 않습니다. 주소가 겹치면 직접 지정하세요.
5. 가장 가까운 상위 디렉터리 규칙, 기본 계정, 사용자 선택 순으로 적용합니다. 비대화형에서 결정할 수 없으면 중단합니다.

새 저장소에서는 작성자 설정을 먼저 적용하고 커밋 성공 후 실제 기록을 확인합니다. 실패하거나 취소한 커밋은 고정하지 않습니다. 일회성 첫 커밋도 최초 계정이 될 수 있습니다. 일치하는 기록이 없을 때는 브랜치 끝점과 주소 목록이 그대로면 재탐색하지 않습니다. 얕은 복제나 감지한 부분 복제는 경고 후 고정을 유보합니다. 시각 조작, 작성자 사칭, 누락된 브랜치, 분리된 HEAD 및 이력 재작성으로 실제 최초 활동과 다를 수 있습니다.

## 관리 명령

| 명령 | 용도 |
| --- | --- |
| `ghpick login [account]` | gh에서 직접 로그인 후 확인 및 가져오기 |
| `ghpick add [login]` | 기존 gh 계정 가져오기, 별칭과 작성자 및 SSH 키 설정 |
| `ghpick accounts`, `whoami`, `list` | 인증 상태, 현재 계정, 저장소 매핑 조회 |
| `ghpick scan [path]` | 하위 저장소 분석 및 로컬 작성자 적용. `--dry-run`으로 미리 확인하고 `--use company`로 일괄 지정 |
| `ghpick bind <path> <account>`, `unbind <path>` | 디렉터리 규칙 지정 및 해제 |
| `ghpick default <account>` | 기본 계정 지정 |
| `ghpick remove <account>` | 로컬에서 등록 해제. 연결된 저장소는 `--yes` 필요. 삭제된 ID에 고정된 저장소는 재등록 또는 수동 지정 전까지 차단 |
| `ghpick config` | 현재 설정 조회 |
| `ghpick config strict true` | 명시적 작성자 덮어쓰기와 불완전 이력 자동 판별 차단 |
| `ghpick doctor` | 도구 버전, 셸, 인증, SSH, 환경변수 충돌 진단 |

명령에 따라 `--help`, `--version`, `--json`, `--silent`, `--verbose`, `--dry-run`, `--yes`, `--no-interactive`를 지원합니다. NO_COLOR로 색상을 끌 수 있습니다. 진단은 표준 오류로 출력합니다. 자식 명령은 자체 출력 형식을 따릅니다. 미리 보기에서도 gh 조회 시 인증이 갱신될 수 있습니다.

## 인증 방식과 지원 범위

Git includeIf로 작성자를 나누는 기능에 더해 프로세스마다 인증을 선택합니다. 전역 gh 계정을 전환하지 않습니다. 로컬 user.name과 user.email은 변경 전 백업합니다. 워크트리별 선택은 프로세스 설정으로 적용하고 서브모듈은 직접 진입하면 독립 처리합니다.

- HTTPS는 `https://github.com/OWNER/REPO.git`에 한해 해당 명령의 기존 헬퍼를 초기화하고 숫자 계정 ID를 확인합니다.
- SSH는 GitHub에 등록한 키를 `ghpick add alice-work --ssh-key ~/.ssh/id_work`로 연결합니다. 호스트 키를 미리 검증하고 암호화된 키는 에이전트에 로드하세요. `git@github.com:OWNER/REPO.git` 형태를 권장합니다. 연결 인사말에서 계정을 확인합니다. 기존 SSH 설정 파일은 수정하지 않고 해당 연결에서 제외합니다.
- 지원하는 gh 내장 명령은 실행 시점에 GH_TOKEN을 받습니다. 인증 관리 명령과 확장 명령 등은 그대로 실행합니다. run으로 실행하는 일반 프로그램에는 Git 작성자 환경변수만 추가하고 토큰은 주입하지 않습니다.
- 셸에서 첫 인자가 commit, push, pull, fetch, merge, rebase, cherry-pick, revert, tag인 Git 명령을 처리합니다. IDE, 절대 경로 실행, Git 별칭, 앞에 전역 옵션이 붙은 명령, 하위 프로세스와 재귀적 서브모듈 작업은 우회할 수 있습니다. 대상 저장소에서 직접 실행하세요.
- macOS arm64에서 Bash와 zsh, 실제 Git과 모의 gh 및 SSH로 검증했습니다. Linux CI를 구성했습니다. Fish와 WSL은 추가 검증이 필요합니다. 실제 GitHub 전송과 키체인 동작은 아직 검증하지 않았습니다. GitHub Enterprise, SSH 호스트 별칭과 네이티브 PowerShell은 지원하지 않습니다.

## 문제 해결과 삭제

GH_TOKEN, GITHUB_TOKEN, GH_HOST, Git 작성자 및 SSH 환경변수 충돌을 해소하세요. `gh auth status` 후 `ghpick login`으로 인증을 갱신하세요. 이메일 접근 권한을 확인하고 전체 이력을 받아 두세요. 신뢰할 수 없는 저장소의 훅과 원격 주소는 먼저 검토하세요. [보안 안내](SECURITY.md)를 확인하세요.

`ghpick uninstall` 후 `npm uninstall -g ghpick`을 실행하고 셸을 재시작합니다. 설정은 `$XDG_CONFIG_HOME/ghpick/config.json` 또는 `~/.config/ghpick/config.json`에 남습니다. 이동한 저장소는 새 경로에서 whoami 후 복원을 다시 시도하세요. 외부 수정이 감지되면 설정 파일의 backup과 applied를 대조해 직접 정리하세요. 복원을 확인한 뒤에만 설정 폴더를 삭제하세요. gh 로그인과 SSH 키는 유지됩니다.
