# 우리 집 새 구조

새로 짠 집을 방 안에서 360도로 둘러보는 페이지입니다. 빌드 없이 돌아갑니다.

- `index.html`, `view.js` 화면과 360도 보기, `rooms.js` 설명·예산·문 위치, `labels.js` 가구 이름과 크기(자동 생성), `img/` 그림
- 집 모델은 `house-3d/fresh.js`에 있습니다. 벽과 문이 바뀐 평면(`freshPlans`, 1안 `freshA`, 2안 `freshB`, 3안 `freshC`, 4안 `freshD`)과 가구가 들어 있습니다.

그림을 다시 만들 때 (안마다 한 번씩):

1. 브라우저에서 `/house-3d/`를 열고 `house.set({ state: 'freshA' })`(또는 `freshB`, `freshC`, `freshD`)로 모델을 만든 뒤 three.js `GLTFExporter`로 `scene.glb`를, 조명과 가구 목록을 `scene.json`(`{ lights, items }`)으로 저장합니다.
2. `pip install bpy` 후 `python render.py scene.glb shots-a.json <폴더>` (4코어에서 방 하나에 몇 분). `shots.json`의 `a`~`d`를 각각 따로 저장해서 씁니다.
3. `python prep.py <1안 폴더> a.json <2안 폴더> b.json <3안 폴더> c.json <4안 폴더> d.json` 으로 `img/`와 `labels.js`를 만듭니다. `-2`가 붙은 그림이 2안, `-3`이 3안, `-4`가 4안입니다. `top.jpg`는 위에서 본 그림이고, 지금 집 평면은 `rooms.js`의 `NOW`로 그립니다.
