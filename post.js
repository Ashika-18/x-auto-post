const { GoogleGenAI } = require('@google/genai');
const { TwitterApi } = require('twitter-api-v2');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

function getAi() {
  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
}

const SLIDE_WIDTH = 1080;
const SLIDE_HEIGHT = 1350;
const FONT_STACK = "'Noto Sans CJK JP', 'Noto Sans JP', 'Yu Gothic', 'Meiryo', sans-serif";

async function generatePost() {
  const patterns = [
    '【プロンプトのビフォーアフター】ダメな指示（例：「要約して」）と、神指示（例：「中学生向けに3行の箇条書きで要約して」）を対比させ、出力がどう変わるかを具体的に示す',
    '【そのまま使える実例】メール返信・議事録・企画出しなど特定の場面で、AIに投げる『具体的な指示文』と、実際に返ってくる『出力イメージ』をセットで見せる',
    '【機能×具体例】ChatGPT・Gemini・Claude・NotebookLMなどの特定機能を使い、どんな入力をするとどんなアウトプットが一瞬で作れるかを実例で示す',
    '【時短テクニック×具体例】Excel関数・スプレッドシート・PCショートカット・AI連携で、作業時間を劇的に減らす具体的な手順と出力結果を示す'
  ];
  const selectedPattern = patterns[Math.floor(Math.random() * patterns.length)];

  const prompt = `
あなたはX（旧Twitter）で保存数が伸びるAI・業務効率化アカウントの運用者です。
今回の切り口：「${selectedPattern}」

投稿本文と、画像用の図解データを別々に作ってください。
図解は投稿本文の繰り返しではなく、画像だけ見ても内容が分かるインフォグラフィックにしてください。

【投稿本文のルール】
- 130文字以内（ハッシュタグは1個まで）
- 「質が劇的に上がる」「成果が10倍変わる」「意識が大事」などの抽象的なまとめ・精神論は書かない
- 必ず「実際の入力例（『』で囲む）」と「それによって得られる具体的な変化・出力結果（→で繋ぐ）」の両方を入れる
- 読んだ人がそのままコピペして試せる具体性を持たせる

【図解JSONのルール】
- badge: カテゴリラベル（例：Excel・業務効率化）。12文字以内
- title: インパクトのある短い大見出し。14〜16文字。1文字だけ次の行に送らない
- compare.beforeTitle / afterTitle: 各8文字以内
- compare.beforeText / afterText: 各36文字以内。従来のやり方と新しいやり方の違いが分かる具体例
- steps: ちょうど3件。num は 1, 2, 3。heading は12文字以内、detail は28文字以内
- tips: 2〜3件。各28文字以内
- summary: 下部に置く短い1文。18文字以内。省略記号で切らない
- 投稿本文と同じ文章を図解にそのまま貼らない

【出力形式】
次のJSONだけを出力してください。前置き、解説、Markdownのコードフェンスは不要です。
{
  "postText": "投稿するテキスト",
  "graphic": {
    "badge": "Excel・業務効率化",
    "title": "短い大見出し",
    "compare": {
      "beforeTitle": "従来",
      "beforeText": "従来のやり方",
      "afterTitle": "改善後",
      "afterText": "新しいやり方"
    },
    "steps": [
      { "num": 1, "heading": "手順1", "detail": "具体的な操作" },
      { "num": 2, "heading": "手順2", "detail": "具体的な操作" },
      { "num": 3, "heading": "手順3", "detail": "具体的な操作" }
    ],
    "tips": ["注意点1", "注意点2"],
    "summary": "1行まとめ"
  }
}
`;

  const response = await getAi().models.generateContent({
    model: 'gemini-3.5-flash-lite',
    contents: prompt,
    config: {
      temperature: 0.8,
      responseMimeType: 'application/json',
    },
  });

  return parseGeneratedPayload(response.text);
}

function parseGeneratedPayload(raw) {
  const cleaned = String(raw || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1) {
    throw new Error('図解JSONを読み取れませんでした');
  }

  const data = JSON.parse(cleaned.slice(start, end + 1));
  const postText = String(data.postText || '').trim();
  const graphic = normalizeGraphic(data.graphic);
  if (!postText) {
    throw new Error('投稿文が空です');
  }
  return { postText, graphic };
}

function normalizeGraphic(graphic) {
  if (!graphic || typeof graphic !== 'object') {
    throw new Error('図解データがありません');
  }

  const compare = graphic.compare || {};
  const steps = Array.isArray(graphic.steps) ? graphic.steps.slice(0, 3) : [];
  const tips = Array.isArray(graphic.tips)
    ? graphic.tips.map((tip) => String(tip).trim()).filter(Boolean).slice(0, 3)
    : [];

  if (steps.length !== 3 || tips.length < 2) {
    throw new Error('図解データの steps または tips が不足しています');
  }

  return {
    badge: clipText(graphic.badge, 12),
    title: clipText(graphic.title, 16),
    compare: {
      beforeTitle: clipText(compare.beforeTitle || '従来', 8),
      beforeText: clipText(compare.beforeText, 36),
      afterTitle: clipText(compare.afterTitle || '改善後', 8),
      afterText: clipText(compare.afterText, 36),
    },
    steps: steps.map((step, index) => ({
      num: index + 1,
      heading: clipText(step.heading, 12),
      detail: clipText(step.detail, 28),
    })),
    tips: tips.map((tip) => clipText(tip, 28)),
    summary: clipText(graphic.summary, 18),
  };
}

function clipText(value, maxChars) {
  const chars = [...String(value || '').trim()];
  if (!chars.length) {
    throw new Error('図解データに空の項目があります');
  }
  if (chars.length <= maxChars) return chars.join('');
  return `${chars.slice(0, maxChars - 1).join('')}…`;
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function textLength(value) {
  return [...String(value)].length;
}

function wrapLine(text, maxChars, maxLines) {
  const tokens = String(text || '').match(/[A-Za-z0-9]+(?:[._'-][A-Za-z0-9]+)*|\s+|[^A-Za-z0-9\s]/g) || [];
  const lines = [];
  let current = '';

  const pushCurrent = () => {
    const line = current.trim();
    if (line) lines.push(line);
    current = '';
  };

  for (const token of tokens) {
    if (/^\s+$/.test(token)) {
      if (current && textLength(current) + 1 <= maxChars) current += ' ';
      continue;
    }

    if (textLength(current + token) <= maxChars) {
      current += token;
      continue;
    }

    pushCurrent();
    if (textLength(token) <= maxChars) {
      current = token;
      continue;
    }

    const chars = [...token];
    for (let index = 0; index < chars.length; index += maxChars) {
      const chunk = chars.slice(index, index + maxChars).join('');
      if (textLength(chunk) === maxChars && index + maxChars < chars.length) {
        lines.push(chunk);
      } else {
        current = chunk;
      }
    }
  }
  pushCurrent();

  if (!lines.length) return [''];
  if (lines.length <= maxLines) return lines;

  const clipped = lines.slice(0, maxLines);
  const last = [...clipped[maxLines - 1]];
  clipped[maxLines - 1] = `${last.slice(0, Math.max(last.length - 1, 0)).join('')}…`;
  return clipped;
}

function svgLines(lines, x, y, lineHeight, attrs) {
  return lines.map((line, index) => (
    `<text x="${x}" y="${y + index * lineHeight}" ${attrs}>${escapeXml(line)}</text>`
  )).join('');
}

function buildInfographicSvg(graphic) {
  const titleLines = wrapLine(graphic.title, 16, 1);
  const beforeLines = wrapLine(graphic.compare.beforeText, 14, 4);
  const afterLines = wrapLine(graphic.compare.afterText, 14, 4);
  const summaryLines = wrapLine(graphic.summary, 18, 1);

  const stepCards = graphic.steps.map((step, index) => {
    const y = 590 + index * 118;
    const detailLines = wrapLine(step.detail, 28, 2);
    return `
      <rect x="48" y="${y}" width="984" height="104" rx="20" fill="#ffffff" stroke="#dbe4f0" stroke-width="2"/>
      <circle cx="108" cy="${y + 52}" r="28" fill="#1d4ed8"/>
      <text x="108" y="${y + 60}" text-anchor="middle" fill="#ffffff" font-size="26" font-weight="700" font-family="${FONT_STACK}">${step.num}</text>
      <text x="160" y="${y + 42}" fill="#0f2744" font-size="28" font-weight="700" font-family="${FONT_STACK}">${escapeXml(step.heading)}</text>
      ${svgLines(detailLines, 160, y + 78, 28, `fill="#334155" font-size="22" font-family="${FONT_STACK}"`)}
    `;
  }).join('');

  const tipItems = graphic.tips.map((tip, index) => {
    const y = 1046 + index * 36;
    return `
      <circle cx="84" cy="${y - 8}" r="6" fill="#eab308"/>
      <text x="106" y="${y}" fill="#1e293b" font-size="24" font-family="${FONT_STACK}">${escapeXml(tip)}</text>
    `;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" viewBox="0 0 ${SLIDE_WIDTH} ${SLIDE_HEIGHT}">
  <rect width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" fill="#f4f7fb"/>
  <rect x="0" y="0" width="${SLIDE_WIDTH}" height="16" fill="#1d4ed8"/>
  <rect x="48" y="48" width="${Math.max(180, [...graphic.badge].length * 28 + 48)}" height="46" rx="23" fill="#1d4ed8"/>
  <text x="${48 + Math.max(180, [...graphic.badge].length * 28 + 48) / 2}" y="79" text-anchor="middle" fill="#ffffff" font-size="22" font-weight="700" font-family="${FONT_STACK}">${escapeXml(graphic.badge)}</text>
  ${svgLines(titleLines, 48, 148, 52, `fill="#0f2744" font-size="42" font-weight="700" font-family="${FONT_STACK}"`)}

  <rect x="48" y="188" width="430" height="230" rx="24" fill="#ffffff" stroke="#fecaca" stroke-width="3"/>
  <rect x="48" y="188" width="430" height="58" rx="24" fill="#fee2e2"/>
  <rect x="48" y="222" width="430" height="24" fill="#fee2e2"/>
  <text x="263" y="228" text-anchor="middle" fill="#b91c1c" font-size="26" font-weight="700" font-family="${FONT_STACK}">${escapeXml(graphic.compare.beforeTitle)}</text>
  ${svgLines(beforeLines, 76, 288, 36, `fill="#334155" font-size="24" font-family="${FONT_STACK}"`)}

  <circle cx="540" cy="303" r="34" fill="#eab308"/>
  <text x="540" y="314" text-anchor="middle" fill="#0f2744" font-size="32" font-weight="700" font-family="${FONT_STACK}">→</text>

  <rect x="602" y="188" width="430" height="230" rx="24" fill="#ffffff" stroke="#93c5fd" stroke-width="3"/>
  <rect x="602" y="188" width="430" height="58" rx="24" fill="#dbeafe"/>
  <rect x="602" y="222" width="430" height="24" fill="#dbeafe"/>
  <text x="817" y="228" text-anchor="middle" fill="#1d4ed8" font-size="26" font-weight="700" font-family="${FONT_STACK}">${escapeXml(graphic.compare.afterTitle)}</text>
  ${svgLines(afterLines, 630, 288, 36, `fill="#334155" font-size="24" font-family="${FONT_STACK}"`)}

  <text x="48" y="558" fill="#0f2744" font-size="32" font-weight="700" font-family="${FONT_STACK}">3ステップ</text>
  ${stepCards}

  <rect x="48" y="964" width="984" height="${graphic.tips.length === 3 ? 188 : 152}" rx="24" fill="#fffbeb" stroke="#facc15" stroke-width="2"/>
  <text x="76" y="1008" fill="#92400e" font-size="24" font-weight="700" font-family="${FONT_STACK}">知っておきたいポイント</text>
  ${tipItems}

  <rect x="0" y="1254" width="${SLIDE_WIDTH}" height="96" fill="#0f2744"/>
  ${svgLines(summaryLines, 40, 1310, 28, `fill="#ffffff" font-size="22" font-weight="700" font-family="${FONT_STACK}"`)}
  <text x="1040" y="1310" text-anchor="end" fill="#fde68a" font-size="20" font-weight="700" font-family="${FONT_STACK}">${escapeXml('@Usagino63（AshikaWorks）')}</text>
</svg>`;
}

async function generateSlidePng(graphic) {
  const svg = buildInfographicSvg(graphic);
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function refreshXToken() {
  const clientId = process.env.X_CLIENT_ID.trim();
  const clientSecret = process.env.X_CLIENT_SECRET.trim();
  const refreshToken = process.env.X_REFRESH_TOKEN.trim();

  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const params = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });

  const res = await fetch('https://api.x.com/2/oauth2/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `Basic ${basicAuth}`,
    },
    body: params.toString(),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(`トークン更新失敗 (${res.status}): ${JSON.stringify(data)}`);
  }

  if (data.refresh_token && process.env.GH_TOKEN) {
    execSync('gh secret set X_REFRESH_TOKEN', {
      input: data.refresh_token,
      stdio: ['pipe', 'inherit', 'inherit'],
    });
    console.log('次回用X_REFRESH_TOKENを即座に保存完了！');
  }

  return data.access_token;
}

async function run() {
  try {
    const accessToken = await refreshXToken();
    console.log('Xトークン自動更新成功！');

    const loggedClient = new TwitterApi(accessToken);

    const { postText, graphic } = await generatePost();
    console.log('--- 生成された投稿文 ---');
    console.log(postText);
    console.log('------------------------');
    console.log('--- 図解データ ---');
    console.log(JSON.stringify(graphic, null, 2));
    console.log('------------------');

    if (postText.length > 140) {
      throw new Error(`文字数オーバー: ${postText.length}文字`);
    }

    const imageBuffer = await generateSlidePng(graphic);
    const mediaId = await loggedClient.v2.uploadMedia(imageBuffer, { media_type: 'image/png' });
    const res = await loggedClient.v2.tweet({ text: postText, media: { media_ids: [mediaId] } });
    console.log('Xへの投稿成功！ ID:', res.data.id);
  } catch (error) {
    console.error('エラー:', error);
    process.exit(1);
  }
}

async function preview() {
  const sample = {
    badge: 'Excel・業務効率化',
    title: '議事録作成を秒速化する手順',
    compare: {
      beforeTitle: '従来',
      beforeText: '「要約して」だけだと、長い文章がそのまま返る',
      afterTitle: '改善後',
      afterText: '結論とNextActionを指定すると会議資料になる',
    },
    steps: [
      { num: 1, heading: '結論を先に', detail: '最初の1行で結論を書くよう指定する' },
      { num: 2, heading: '理由は3つ', detail: '理由を3つまでに絞って箇条書きにする' },
      { num: 3, heading: '次の行動', detail: '最後に次のアクションを1つ書かせる' },
    ],
    tips: [
      '文字数の上限を先に書く',
      '読み手を「会議の参加者」と指定する',
      '出力形式を箇条書きに固定する',
    ],
    summary: '指定すれば会議ですぐ使える資料になる',
  };

  let graphic = sample;
  let postText = '（サンプル図解）';

  if (process.env.GEMINI_API_KEY) {
    const generated = await generatePost();
    graphic = generated.graphic;
    postText = generated.postText;
  }

  const outputDir = path.join(__dirname, 'preview');
  const outputPath = path.join(outputDir, 'infographic-test.png');
  fs.mkdirSync(outputDir, { recursive: true });
  const imageBuffer = await generateSlidePng(graphic);
  fs.writeFileSync(outputPath, imageBuffer);
  console.log('投稿文:', postText);
  console.log('図解データ:', JSON.stringify(graphic, null, 2));
  console.log('保存先:', outputPath);
}

if (require.main === module) {
  if (process.argv.includes('--preview')) {
    preview().catch((error) => {
      console.error('エラー:', error);
      process.exit(1);
    });
  } else {
    run();
  }
}

module.exports = {
  generateSlidePng,
  parseGeneratedPayload,
};
