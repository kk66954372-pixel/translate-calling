// Translation model comparison: the same sentences through several Claude models, with latency and cost.
// Runs once at server start when TRANSLATION_COMPARE=1 (so it uses the server's API key), and prints
// one JSON line per result, prefixed with "[compare]", to the log.
import { callModel, PROMPT_V3, PROMPT_V4 } from "./translator.js";

// $ per million tokens: [input, output, cache-read multiplier]. Output includes thinking tokens;
// cache writes (5-minute) cost 1.25x input.
const PRICES = {
  "claude-opus-5-5": [4, 20, 0.05],
  "claude-sonnet-5-5": [2, 10, 0.05],
  "claude-haiku-5-5": [0.1, 0.5, 0.1],
};

// Model + prompt combinations to compare. Round 5 (users found translations stiff): production (v3, low
// effort, no speaker info) against v4 with who-speaks-to-whom, at low and medium effort.
const CONFIGS = [
  { label: "v3-low", model: "claude-sonnet-5-5", system: PROMPT_V3, json: true, effort: "low", who: false },
  { label: "v4-low", model: "claude-sonnet-5-5", system: PROMPT_V4, json: true, effort: "low", who: true },
  { label: "v4-medium", model: "claude-sonnet-5-5", system: PROMPT_V4, json: true, effort: "medium", who: true },
];

const ctx = (speaker, text) => [{ speaker, text }];
const lines = (...pairs) => pairs.map(([speaker, text]) => ({ speaker, text }));
const KO = "현범";
const JA = "さくら";

// Round 5: real-chat situations. Subjects left out, a teacher/student pair, sentence-ending nuance,
// the Japanese "I", names and 오빠/언니, short replies that only make sense with the conversation.
export const CASES_R5 = [
  { from: "ko", speaker: KO, listener: JA, text: "나도 가고 싶었는데 못 갔어 ㅠㅠ", context: lines([JA, "昨日友達とディズニー行ってきた！"]) },
  { from: "ko", speaker: KO, listener: JA, text: "언제 와? 오면 맛있는 거 사줄게", context: lines([JA, "来月ソウル行くかも！"]) },
  { from: "ko", speaker: KO, listener: JA, text: "그거 내가 보낸 거 봤어?", context: lines([KO, "사진 보냈어"], [JA, "ちょっと待ってね"]) },
  { from: "ko", speaker: KO, listener: JA, text: "아 그래서 어제 연락이 없었구나", context: lines([JA, "昨日熱出て寝込んでた…"]) },
  { from: "ko", speaker: KO, listener: JA, text: "선생님, 오늘 수업 정말 감사했습니다. 다음 주에도 잘 부탁드려요!", context: lines([JA, "今日もお疲れ様でした。発音がすごく良くなりましたね。"]) },
  { from: "ko", speaker: KO, listener: JA, text: "혹시 이 표현 자연스러운지 봐주실 수 있나요?", context: lines([JA, "何か質問があればいつでもどうぞ。"]) },
  { from: "ko", speaker: KO, listener: JA, text: "사쿠라 진짜 귀엽다 ㅋㅋ 그 사진 뭐야", context: lines([JA, "見て、昔の写真w"]) },
  { from: "ko", speaker: KO, listener: JA, text: "응 나도", context: lines([JA, "今日すごく楽しかった！"]) },
  { from: "ko", speaker: KO, listener: JA, text: "아니 그게 아니고ㅋㅋ 내 말은 너도 같이 가자는 거지", context: lines([KO, "주말에 부산 갈까 생각 중"], [JA, "いいね！楽しんできて！"]) },
  { from: "ko", speaker: KO, listener: JA, text: "피곤하겠다 오늘은 푹 쉬어", context: lines([JA, "やっと仕事終わった〜12時間働いた"]) },
  { from: "ko", speaker: KO, listener: JA, text: "그건 좀 아닌 것 같은데… 내가 뭐 잘못했어?", context: lines([JA, "別に。なんでもない"]) },
  { from: "ko", speaker: KO, listener: JA, text: "오빠라고 불러도 돼 ㅎㅎ", context: lines([JA, "なんて呼べばいい？"]) },
  { from: "ja", speaker: JA, listener: KO, text: "うん、行ったよ！めっちゃ楽しかった", context: lines([KO, "어제 콘서트 갔어?"]) },
  { from: "ja", speaker: JA, listener: KO, text: "え、知らなかった！いつから？", context: lines([KO, "나 사실 고양이 키워"]) },
  { from: "ja", speaker: JA, listener: KO, text: "だよね〜。私もそう思ってた", context: lines([KO, "그 드라마 결말 좀 별로였어"]) },
  { from: "ja", speaker: JA, listener: KO, text: "今日はここまでにしましょうか。次回までに例文を3つ作ってきてくださいね。", context: lines([KO, "오늘 배운 문법 너무 어려워요"]) },
  { from: "ja", speaker: JA, listener: KO, text: "ヒョンボムくんの韓国語の先生になってあげよっか？笑", context: lines([KO, "일본어 너무 어려워 ㅠㅠ"]) },
  { from: "ja", speaker: JA, listener: KO, text: "ちょっと待って、今電車だから後で電話するね", context: lines([KO, "지금 통화 돼?"]) },
  { from: "ja", speaker: JA, listener: KO, text: "そういうとこ好きだよ", context: lines([KO, "나는 약속 시간 무조건 지켜"]) },
  { from: "ja", speaker: JA, listener: KO, text: "まあね〜でもそれはヒョンボムも同じじゃん", context: lines([KO, "너 진짜 고집 세다 ㅋㅋ"]) },
  { from: "ja", speaker: JA, listener: KO, text: "なんか元気ないね、大丈夫？", context: lines([KO, "응…"], [KO, "그냥 좀 피곤해"]) },
  { from: "ja", speaker: JA, listener: KO, text: "それって何だっけ？前に教えてもらった気がする", context: lines([KO, "눈치 알지?"]) },
  { from: "ja", speaker: JA, listener: KO, text: "会えるの楽しみにしてるね！", context: lines([KO, "다음 달에 오사카 가!"]) },
  { from: "ja", speaker: JA, listener: KO, text: "別に怒ってないけど…ちょっと寂しかっただけ", context: lines([KO, "어제 답장 못 해서 미안해"]) },
];

// Everyday chat and call lines: casual/polite speech, slang, speech-recognition text without
// punctuation, omitted subjects that need the context, numbers and places, culture-bound phrases.
export const CASES = [
  { from: "ko", text: "안녕! 오늘 뭐 했어?" },
  { from: "ko", text: "처음 뵙겠습니다. 잘 부탁드립니다." },
  { from: "ko", text: "어제 친구랑 홍대에서 치맥 했는데 진짜 맛있었어 ㅋㅋ" },
  { from: "ko", text: "그거 완전 대박이다" },
  { from: "ko", text: "나 요즘 일본어 공부하고 있는데 경어가 너무 어려워" },
  { from: "ko", text: "혹시 주말에 시간 괜찮으세요?" },
  { from: "ko", text: "배고파 죽겠다" },
  { from: "ko", text: "다음 달에 도쿄 가는데 추천해 줄 만한 곳 있어?" },
  { from: "ko", text: "아 그게 아니라 내 말은 그러니까 내일 말고 모레 만나자는 거야" },
  { from: "ko", text: "눈치가 없다는 말 들어 본 적 있어?" },
  { from: "ko", text: "어 맞아 맞아 나도 그렇게 생각해" },
  { from: "ko", text: "어디 갔는데? 맛있었어?", context: ctx("ゆうき", "昨日ラーメン食べに行ったよ") },
  { from: "ko", text: "3시 반에 강남역 2번 출구에서 봐" },
  { from: "ko", text: "너무 피곤해서 오늘은 일찍 잘게 🥱" },
  { from: "ko", text: "수고하셨습니다!" },
  { from: "ja", text: "やっほー！元気？" },
  { from: "ja", text: "はじめまして。よろしくお願いします。" },
  { from: "ja", text: "マジで？それヤバくない？" },
  { from: "ja", text: "最近仕事が忙しくて全然寝れてないんだよね" },
  { from: "ja", text: "お疲れ様です。今日の会議の資料を送りました。" },
  { from: "ja", text: "来週の土曜日空いてる？" },
  { from: "ja", text: "韓国のドラマにハマってて、韓国語勉強し始めたんだ" },
  { from: "ja", text: "えっとねそれはちょっと違くてまあいいや後で説明する" },
  { from: "ja", text: "気を使わなくていいよ" },
  { from: "ja", text: "いつ来るの？案内するよ！", context: ctx("민수", "나 다음 달에 도쿄 가!") },
  { from: "ja", text: "推しのライブに行ってきた！最高だった😭" },
  { from: "ja", text: "よろしくね〜" },
  { from: "ja", text: "3時半に渋谷駅のハチ公前で待ち合わせしよう" },
  { from: "ja", text: "なるほど、そういうことか" },
  { from: "ja", text: "いただきます" },
  // Feelings: comfort, sulking, missing someone, teasing, apology, joy, disappointment.
  { from: "ko", text: "괜찮아, 네 잘못 아니야. 너무 자책하지 마" },
  { from: "ko", text: "아 진짜 너무해 ㅠㅠ 나만 빼고 놀러 간 거야?" },
  { from: "ko", text: "보고 싶었어! 왜 이렇게 연락이 없었어" },
  { from: "ko", text: "헐 대박 ㅋㅋㅋ 너 진짜 웃긴다" },
  { from: "ko", text: "미안해… 내가 말이 좀 심했지" },
  { from: "ko", text: "오늘 면접 떨어졌어. 좀 우울하네" },
  { from: "ko", text: "우와 축하해!!! 내 일처럼 기쁘다 🎉" },
  { from: "ko", text: "됐어, 그냥 신경 쓰지 마" },
  { from: "ko", text: "너랑 얘기하면 시간 가는 줄 모르겠어" },
  { from: "ko", text: "진짜? 아 섭섭하다…", context: ctx("ゆうき", "来月日本に帰ることになった") },
  { from: "ja", text: "ごめん、言い過ぎた" },
  { from: "ja", text: "嬉しすぎて泣きそう" },
  { from: "ja", text: "からかわないでよ〜" },
  { from: "ja", text: "え、待って、めっちゃ会いたい！" },
  { from: "ja", text: "大丈夫？無理しないでね" },
  { from: "ja", text: "もう知らない！" },
  { from: "ja", text: "うける笑 それな" },
  { from: "ja", text: "正直ちょっと寂しかったよ" },
  { from: "ja", text: "いつもありがとうね、ほんとに助かってる" },
  { from: "ja", text: "えーすごい！！おめでとう！頑張ってたもんね", context: ctx("민수", "나 이번 시험 붙었어!!") },
];

// Round 5 set, plus a sample of the earlier everyday and emotional lines (said by the same two people).
const RUN = [
  ...CASES_R5,
  ...CASES.filter((_, i) => i % 3 === 0).map((c) => ({ ...c, speaker: c.from === "ko" ? KO : JA, listener: c.from === "ko" ? JA : KO })),
];

export async function runCompare() {
  console.log(`[compare] start ${RUN.length} cases x ${CONFIGS.length} configs`);
  const totals = Object.fromEntries(CONFIGS.map((c) => [c.label, { ms: 0, cost: 0, ok: 0, n: 0 }]));
  for (const [i, c] of RUN.entries()) {
    const to = c.from === "ko" ? "ja" : "ko";
    for (const { label, model, system, json, effort, who } of CONFIGS) {
      const [pin, pout, readMul] = PRICES[model];
      const r = await callModel(model, c.text, c.from, to, c.context ?? [], {
        system,
        json,
        effort,
        ...(who ? { speaker: c.speaker, listener: c.listener } : {}),
      });
      const u = r.usage;
      const cost = u ? (u.input * pin + u.cacheRead * pin * readMul + u.cacheWrite * pin * 1.25 + u.output * pout) / 1e6 : 0;
      const t = totals[label];
      Object.assign(t, { ms: t.ms + r.ms, cost: t.cost + cost, ok: t.ok + (r.ok ? 1 : 0), n: t.n + 1 });
      console.log(
        "[compare] " +
          JSON.stringify({ i, cfg: label, src: c.text, out: r.text, ok: r.ok, error: r.error, ms: r.ms, in: u?.input, cacheRead: u?.cacheRead, cacheWrite: u?.cacheWrite, outTok: u?.output, cost: Number(cost.toFixed(6)) }),
      );
    }
  }
  for (const [model, t] of Object.entries(totals)) {
    console.log(
      "[compare] " +
        JSON.stringify({ summary: model, ok: `${t.ok}/${t.n}`, avgMs: Math.round(t.ms / t.n), avgCost: Number((t.cost / t.n).toFixed(6)), totalCost: Number(t.cost.toFixed(4)) }),
    );
  }
  console.log("[compare] done");
}
