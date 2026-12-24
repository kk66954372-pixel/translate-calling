# 우리 집 새 배치 3D

`house-plan/plan.js`의 평면으로 벽, 문, 창을 세우고 "지금"과 "새 배치"를 비교해 보는 페이지입니다. 빌드 없이 돌아갑니다.

- `shell.js` 벽·문·창·바닥, `furnish.js` 가구와 마감, `info.js` 설명과 예산, `app.js` 화면
- 가구 부품과 재질은 `room-3d/`의 `kit.js`, `materials.js`, `rooms.js`를 함께 씁니다.
- 저장소 맨 위에서 정적 서버를 켜고 `/house-3d/`를 엽니다. 한 폴더로 올릴 때는 `./bundle.sh <폴더>`로 모읍니다.
