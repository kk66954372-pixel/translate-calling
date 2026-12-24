// First guess of the house, read from the photos. Metres; x goes right, y goes down.
// Openings and furniture belong to a room (r) and are placed relative to its top-left corner.
// st: ok = confirmed, guess = estimated, unk = position unknown.
window.START_PLAN = {
  v: 1, done: false, ts: 0,
  info: { people: '', pain: '', scope: '', keep: '' },
  rooms: [
    { id: 'my', name: '내 방', x: 0, y: 0, w: 3.4, d: 3, h: 2.4, st: 'ok', memo: '', why: '지난번 3D로 만든 방이에요. 침대 머리 쪽 창과 맞은편 창은 알려주신 대로 두었습니다. 크기는 사진으로 어림한 값이에요.' },
    { id: 'hall', name: '큰 거실', x: 0, y: 3, w: 3.4, d: 5.6, h: 2.4, st: 'guess', memo: '', why: '내 방 문을 열면 바로 보이는 곳이에요. LP장과 책장은 내 방 쪽 벽, 노래방 TV는 그 맞은편 벽에 있습니다. 세로 길이는 확실하지 않아요.' },
    { id: 'entry', name: '현관', x: 0, y: 8.6, w: 1.8, d: 1.5, h: 2.2, st: 'guess', memo: '', why: '큰 거실 끝의 장미 무늬 유리문과 신발장 뒤 장미 유리가 같은 무늬라서 여기에 붙였어요.' },
    { id: 'maru', name: '마루', x: 3.4, y: 3.8, w: 1.2, d: 2.4, h: 2.3, st: 'guess', memo: '', why: '생수를 쌓아둔 나무 바닥 공간이에요. 큰 거실의 불투명 유리문과 안쪽 거실 사이로 짐작했습니다.' },
    { id: 'in', name: '안쪽 거실', x: 4.6, y: 3.6, w: 2.6, d: 2.6, h: 2.3, st: 'guess', memo: '', why: '공기청정기와 청소기가 있는 공간이에요. 마루에서 돌 문턱을 넘어 들어오고, 정면으로 주방이 보입니다.' },
    { id: 'kit', name: '주방', x: 7.2, y: 3.4, w: 2.8, d: 2.8, h: 2.3, st: 'guess', memo: '', why: '김치냉장고, 냉장고, 싱크대의 서로 간 위치는 사진에서 확인했어요. 크기와 창문은 확인하지 못했습니다.' },
    { id: 'map', name: '지도 있는 방', x: 4, y: 6.2, w: 3.2, d: 3.2, h: 2.3, st: 'guess', memo: '', why: '방문 바로 옆에 공기청정기가 보여서 안쪽 거실에 붙였어요. 책상, 문, 책장, 침대, 창문의 순서는 사진에서 확인했습니다.' },
    { id: 'tv', name: 'TV 있는 방', x: 4.6, y: .8, w: 2.6, d: 2.8, h: 2.3, st: 'unk', memo: '', why: '벽걸이 족자와 흰색 TV장이 있는 곳이에요. 다른 공간과 이어지는 모습이 사진에 없어서 위치는 모릅니다. 안쪽 거실의 한쪽일 수도 있어요.' },
    { id: 'bath', name: '화장실', x: 7.2, y: 1.2, w: 1.8, d: 2.2, h: 2.2, st: 'unk', memo: '', why: '문밖이 보이는 사진이 없어서 위치를 모릅니다. 맞는 자리로 옮겨 주세요.' }
  ],
  ops: [
    { id: 'o1', r: 'my', side: 'S', p: .85, len: .8, t: 'slide', f: 0 },
    { id: 'o2', r: 'my', side: 'W', p: .3, len: 1.5, t: 'win', f: 0 },
    { id: 'o3', r: 'my', side: 'E', p: .85, len: 1.5, t: 'win', f: 0 },
    { id: 'o4', r: 'hall', side: 'E', p: 1.2, len: 1.5, t: 'slide', f: 0 },
    { id: 'o5', r: 'hall', side: 'E', p: 4.2, len: 1, t: 'slide', f: 0 },
    { id: 'o6', r: 'hall', side: 'S', p: .3, len: .9, t: 'slide', f: 0 },
    { id: 'o7', r: 'hall', side: 'S', p: 1.6, len: 1.4, t: 'win', f: 0 },
    { id: 'o8', r: 'entry', side: 'S', p: .4, len: .9, t: 'slide', f: 0 },
    { id: 'o9', r: 'in', side: 'W', p: .6, len: 1.6, t: 'open', f: 0 },
    { id: 'o10', r: 'in', side: 'E', p: .2, len: 1.4, t: 'open', f: 0 },
    { id: 'o11', r: 'map', side: 'N', p: 2, len: .9, t: 'slide', f: 0 },
    { id: 'o12', r: 'map', side: 'W', p: .7, len: 1.5, t: 'win', f: 0 }
  ],
  items: [
    { id: 'i1', r: 'my', name: '침대', x: 1.25, y: .05, w: 2.1, d: 1.2 },
    { id: 'i2', r: 'my', name: '행거', x: .15, y: .05, w: 1.05, d: .45 },
    { id: 'i3', r: 'my', name: '책상', x: 2.02, y: 2.4, w: 1.32, d: .58 },
    { id: 'i4', r: 'hall', name: 'LP장', x: 1.75, y: .05, w: .5, d: .35 },
    { id: 'i5', r: 'hall', name: '책장', x: 2.25, y: .05, w: 1.05, d: .35 },
    { id: 'i6', r: 'hall', name: '좌탁', x: 1.9, y: .55, w: 1.4, d: .7 },
    { id: 'i7', r: 'hall', name: '긴 책장', x: .05, y: .9, w: .35, d: 2.6 },
    { id: 'i8', r: 'hall', name: '철봉', x: .5, y: 4, w: .9, d: .8 },
    { id: 'i9', r: 'hall', name: '나무 소파', x: 2.6, y: 2.8, w: .75, d: 1.9 },
    { id: 'i10', r: 'hall', name: '노래방 기기', x: 1.8, y: 5.05, w: .6, d: .45 },
    { id: 'i11', r: 'hall', name: '에어컨', x: 2.95, y: 5.15, w: .4, d: .4 },
    { id: 'i12', r: 'kit', name: '김치냉장고', x: .25, y: .05, w: .8, d: .75 },
    { id: 'i13', r: 'kit', name: '냉장고', x: 2, y: .15, w: .75, d: .9 },
    { id: 'i14', r: 'kit', name: '싱크대', x: 2.2, y: 1.05, w: .55, d: 1.65 },
    { id: 'i15', r: 'kit', name: '낮은 상', x: .1, y: 1.7, w: .7, d: .9 },
    { id: 'i16', r: 'in', name: '공기청정기', x: 2.2, y: 2.15, w: .35, d: .35 },
    { id: 'i17', r: 'map', name: '책상', x: .1, y: .05, w: 1.2, d: .6 },
    { id: 'i18', r: 'map', name: '서랍장', x: 1.35, y: .05, w: .45, d: .5 },
    { id: 'i19', r: 'map', name: '행거', x: 2.65, y: .5, w: .5, d: 1.1 },
    { id: 'i20', r: 'map', name: '책장', x: 2.8, y: 1.75, w: .35, d: 1.4 },
    { id: 'i21', r: 'map', name: '침대', x: .1, y: 1.8, w: 2.1, d: 1.35 },
    { id: 'i22', r: 'tv', name: 'TV장', x: .8, y: .05, w: 1.2, d: .4 },
    { id: 'i23', r: 'bath', name: '세면대', x: 1.3, y: .8, w: .45, d: .5 },
    { id: 'i24', r: 'bath', name: '샤워기', x: .3, y: .03, w: .4, d: .15 },
    { id: 'i25', r: 'entry', name: '신발장', x: 1.4, y: .1, w: .35, d: .7 }
  ]
};
