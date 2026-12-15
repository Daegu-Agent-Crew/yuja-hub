워크플로 파일은 `.github/workflows/build-apk.yml`로 옮겨 커밋하면 GitHub Actions가 켜집니다.
(`workflows` 권한이 있는 계정/토큰으로 커밋해야 합니다.)

이 저장소는 `workflows` 권한이 있는 **Classic PAT**로 푸시했기 때문에 `.github/workflows/build-apk.yml`도
함께 들어가 있을 수 있습니다. 없다면 아래처럼 웹 편집기로 옮기면 됩니다.

1. 저장소 → Actions → New workflow → "set up a workflow yourself"
2. `ci/build-apk.yml` 내용을 그대로 붙여넣고 `.github/workflows/build-apk.yml`로 커밋

워크플로가 도는 동안에도 Pages(`docs/`)는 그대로 서비스됩니다 — 앱 목록은 APK와 무관하게 갱신됩니다.
