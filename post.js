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
const TEMPLATE_TYPES = ['before_after', 'catalog', 'comparison'];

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
- 1行目は数式や専門用語から始めない。「保存必須」「まだ〇〇してる人必見」のように、読者のメリットが伝わるフックにする
- 2行目以降に、具体的なビフォー/アフターを短く書く
- 詳細な手順や数式は本文に詰め込まず、「図解を見て」と添付画像へ誘導する
- 「質が劇的に上がる」「成果が10倍変わる」「意識が大事」などの抽象的なまとめ・精神論は書かない
- 例:
保存必須。まだ「要約して」とだけ頼んでる人へ。
Before: 長い説明が返る
After: 結論と次の行動が3行で返る
具体例は図解を見て。 #ChatGPT

【図解テンプレートの選び方】
内容に最も合う templateType を1つ選んでください。
- before_after: 従来のやり方と新しいやり方の違い、または3ステップの手順を見せるとき
- catalog: すぐ使える指示例やテクニックを3〜5個並べるとき
- comparison: 2つのツール・方法・選択肢を項目ごとに比べるとき
3つの型はバランスよく使い分け、同じ型ばかりにしないでください。

【全テンプレート共通の制約】
- badge: 12文字以内
- title: 14〜16文字。1文字だけ次の行に送らない
- summary: 15文字以内の短い1文。省略記号で切らない
- example: そのまま真似できる具体例。短い数式、プロンプト、または操作。28文字以内、1〜2行
- 各ボックスの文言は1〜2行に収まる短いフレーズにする
- 「取得」のような熟語や英単語を途中で分けない前提で、短く書く
- 投稿本文と同じ文章を図解にそのまま貼らない

【before_after の追加ルール】
- compare.beforeTitle / afterTitle: 各8文字以内
- compare.beforeText / afterText: 各22文字以内。1〜2行
- steps: ちょうど3件。heading は10文字以内、detail は18文字以内
- steps の detail は、初心者でもそのまま真似できる具体的な操作だけにする
- tips: 2〜3件。各18文字以内

【catalog の追加ルール】
- items: 3〜5件
- heading: 10文字以内
- prompt: 指示例。22文字以内
- flow: A→B→C の流れ。18文字以内
- result: 結果。16文字以内

【comparison の追加ルール】
- leftTitle / rightTitle: 各10文字以内
- rows: 4〜5件。特徴・メリット・向いている人・おすすめ度などを並べる
- label: 8文字以内
- left / right: 各12文字以内。1〜2行
- おすすめ度は ★ の数で表してよい

【出力形式】
選んだ型に対応するJSONだけを出力してください。前置き、解説、Markdownのコードフェンスは不要です。

before_after の例:
{
  "postText": "投稿するテキスト",
  "graphic": {
    "templateType": "before_after",
    "badge": "Excel・業務効率化",
    "title": "短い大見出しです",
    "example": "『結論と次の行動を3行で』",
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
    "summary": "短いまとめ"
  }
}

catalog の例:
{
  "postText": "投稿するテキスト",
  "graphic": {
    "templateType": "catalog",
    "badge": "プロンプト集",
    "title": "すぐ使える指示カタログ",
    "example": "=SUMIF(A:A,\"営業\",B:B)",
    "items": [
      {
        "heading": "議事録",
        "prompt": "『結論と次の行動を3行で』",
        "flow": "メモ→要点→担当",
        "result": "共有用の議事録"
      }
    ],
    "summary": "短いまとめ"
  }
}

comparison の例:
{
  "postText": "投稿するテキスト",
  "graphic": {
    "templateType": "comparison",
    "badge": "AIツール比較",
    "title": "二つのAIの違いを比較",
    "example": "『この表を3行で要約して』",
    "leftTitle": "ChatGPT",
    "rightTitle": "Gemini",
    "rows": [
      { "label": "特徴", "left": "文章作成が得意", "right": "検索連携が得意" },
      { "label": "メリット", "left": "下書きが速い", "right": "最新情報に強い" },
      { "label": "向く人", "left": "文章を書く人", "right": "調べものをする人" },
      { "label": "おすすめ", "left": "★★★★☆", "right": "★★★★☆" }
    ],
    "summary": "短いまとめ"
  }
}
`;

  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const response = await getAi().models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: prompt,
      config: {
        temperature: 0.8,
        responseMimeType: 'application/json',
      },
    });

    try {
      return parseGeneratedPayload(response.text);
    } catch (error) {
      lastError = error;
      console.error(`図解JSONの取得に失敗しました (${attempt}/3):`, error.message);
    }
  }

  throw lastError;
}

function stripCodeFence(raw) {
  const text = String(raw || '').trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return (fenced ? fenced[1] : text)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function parseGeneratedPayload(raw) {
  const cleaned = stripCodeFence(raw);
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1) {
    console.error('図解JSONを読み取れませんでした。生テキスト:');
    console.error(raw);
    throw new Error('図解JSONを読み取れませんでした');
  }

  let data;
  try {
    data = JSON.parse(cleaned.slice(start, end + 1));
  } catch (error) {
    console.error('図解JSONの解析に失敗しました。生テキスト:');
    console.error(raw);
    throw error;
  }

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

  const templateType = TEMPLATE_TYPES.includes(graphic.templateType)
    ? graphic.templateType
    : 'before_after';
  const base = {
    templateType,
    badge: clipText(graphic.badge),
    title: clipText(graphic.title),
    summary: clipText(graphic.summary),
    example: clipText(graphic.example),
  };

  if (templateType === 'catalog') {
    const items = Array.isArray(graphic.items) ? graphic.items.slice(0, 5) : [];
    if (items.length < 3) {
      throw new Error('catalog の items が不足しています');
    }
    return {
      ...base,
      items: items.map((item) => ({
        heading: clipText(item.heading),
        prompt: clipText(item.prompt),
        flow: clipText(item.flow),
        result: clipText(item.result),
      })),
    };
  }

  if (templateType === 'comparison') {
    const rows = Array.isArray(graphic.rows) ? graphic.rows.slice(0, 5) : [];
    if (rows.length < 4) {
      throw new Error('comparison の rows が不足しています');
    }
    return {
      ...base,
      leftTitle: clipText(graphic.leftTitle),
      rightTitle: clipText(graphic.rightTitle),
      rows: rows.map((row) => ({
        label: clipText(row.label),
        left: clipText(row.left),
        right: clipText(row.right),
      })),
    };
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
    ...base,
    compare: {
      beforeTitle: clipText(compare.beforeTitle || '従来'),
      beforeText: clipText(compare.beforeText),
      afterTitle: clipText(compare.afterTitle || '改善後'),
      afterText: clipText(compare.afterText),
    },
    steps: steps.map((step, index) => ({
      num: index + 1,
      heading: clipText(step.heading),
      detail: clipText(step.detail),
    })),
    tips: tips.map((tip) => clipText(tip)),
  };
}

function clipText(value) {
  const text = String(value || '').trim();
  if (!text) {
    throw new Error('図解データに空の項目があります');
  }
  return text;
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

function isKanji(value) {
  return /[\u4e00-\u9fff]/.test(value);
}

function buildExampleBlock(example, y, height) {
  const lines = wrapLine(example, 26);
  const textY = y + Math.floor(height / 2) - (lines.length - 1) * 16 + 8;
  return `
    <rect x="48" y="${y}" width="984" height="${height}" rx="20" fill="#0f2744"/>
    <text x="76" y="${y + 32}" fill="#fde68a" font-size="18" font-weight="700" font-family="${FONT_STACK}">具体例</text>
    ${svgLines(lines, 76, textY + 10, 34, `fill="#ffffff" font-size="28" font-weight="700" font-family="${FONT_STACK}"`)}
  `;
}

function wrapLine(text, maxChars) {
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

    const currentChars = [...current];
    const lastChar = currentChars[currentChars.length - 1] || '';
    if (isKanji(lastChar) && isKanji(token) && currentChars.length > 1) {
      currentChars.pop();
      current = currentChars.join('');
      pushCurrent();
      current = lastChar + token;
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
  return lines;
}

function svgLines(lines, x, y, lineHeight, attrs) {
  return lines.map((line, index) => (
    `<text x="${x}" y="${y + index * lineHeight}" ${attrs}>${escapeXml(line)}</text>`
  )).join('');
}

function buildHeader(graphic) {
  const titleLines = wrapLine(graphic.title, 16);
  const badgeWidth = Math.max(180, [...graphic.badge].length * 28 + 48);
  return `
    <rect width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" fill="#f4f7fb"/>
    <rect x="0" y="0" width="${SLIDE_WIDTH}" height="16" fill="#1d4ed8"/>
    <rect x="48" y="40" width="${badgeWidth}" height="46" rx="23" fill="#1d4ed8"/>
    <text x="${48 + badgeWidth / 2}" y="71" text-anchor="middle" fill="#ffffff" font-size="22" font-weight="700" font-family="${FONT_STACK}">${escapeXml(graphic.badge)}</text>
    ${svgLines(titleLines, 48, 140, 52, `fill="#0f2744" font-size="42" font-weight="700" font-family="${FONT_STACK}"`)}
  `;
}

function buildFooter(summary) {
  const summaryLines = wrapLine(summary, 28);
  const startY = summaryLines.length > 1 ? 1296 : 1310;
  return `
    <rect x="0" y="1254" width="${SLIDE_WIDTH}" height="96" fill="#0f2744"/>
    ${svgLines(summaryLines, 40, startY, 26, `fill="#ffffff" font-size="20" font-weight="700" font-family="${FONT_STACK}"`)}
    <text x="1040" y="1310" text-anchor="end" fill="#fde68a" font-size="20" font-weight="700" font-family="${FONT_STACK}">${escapeXml('@Usagino63（AshikaWorks）')}</text>
  `;
}

function buildBeforeAfterBody(graphic) {
  const beforeLines = wrapLine(graphic.compare.beforeText, 14);
  const afterLines = wrapLine(graphic.compare.afterText, 14);

  const stepCards = graphic.steps.map((step, index) => {
    const y = 516 + index * 96;
    const detailLines = wrapLine(step.detail, 22);
    return `
      <rect x="48" y="${y}" width="984" height="86" rx="20" fill="#ffffff" stroke="#dbe4f0" stroke-width="2"/>
      <circle cx="108" cy="${y + 43}" r="26" fill="#1d4ed8"/>
      <text x="108" y="${y + 51}" text-anchor="middle" fill="#ffffff" font-size="24" font-weight="700" font-family="${FONT_STACK}">${step.num}</text>
      <text x="156" y="${y + 36}" fill="#0f2744" font-size="26" font-weight="700" font-family="${FONT_STACK}">${escapeXml(step.heading)}</text>
      ${svgLines(detailLines, 156, y + 66, 24, `fill="#334155" font-size="20" font-family="${FONT_STACK}"`)}
    `;
  }).join('');

  const tipItems = graphic.tips.map((tip, index) => {
    const y = 900 + index * 34;
    return `
      <circle cx="84" cy="${y - 8}" r="6" fill="#eab308"/>
      <text x="106" y="${y}" fill="#1e293b" font-size="24" font-family="${FONT_STACK}">${escapeXml(tip)}</text>
    `;
  }).join('');

  return `
    <rect x="48" y="168" width="430" height="168" rx="24" fill="#ffffff" stroke="#fecaca" stroke-width="3"/>
    <rect x="48" y="168" width="430" height="52" rx="24" fill="#fee2e2"/>
    <rect x="48" y="196" width="430" height="24" fill="#fee2e2"/>
    <text x="263" y="204" text-anchor="middle" fill="#b91c1c" font-size="24" font-weight="700" font-family="${FONT_STACK}">${escapeXml(graphic.compare.beforeTitle)}</text>
    ${svgLines(beforeLines, 76, 256, 32, `fill="#334155" font-size="22" font-family="${FONT_STACK}"`)}

    <circle cx="540" cy="252" r="30" fill="#eab308"/>
    <text x="540" y="262" text-anchor="middle" fill="#0f2744" font-size="28" font-weight="700" font-family="${FONT_STACK}">→</text>

    <rect x="602" y="168" width="430" height="168" rx="24" fill="#ffffff" stroke="#93c5fd" stroke-width="3"/>
    <rect x="602" y="168" width="430" height="52" rx="24" fill="#dbeafe"/>
    <rect x="602" y="196" width="430" height="24" fill="#dbeafe"/>
    <text x="817" y="204" text-anchor="middle" fill="#1d4ed8" font-size="24" font-weight="700" font-family="${FONT_STACK}">${escapeXml(graphic.compare.afterTitle)}</text>
    ${svgLines(afterLines, 630, 256, 32, `fill="#334155" font-size="22" font-family="${FONT_STACK}"`)}

    ${buildExampleBlock(graphic.example, 352, 112)}

    <text x="48" y="500" fill="#0f2744" font-size="28" font-weight="700" font-family="${FONT_STACK}">3ステップ</text>
    ${stepCards}

    <rect x="48" y="816" width="984" height="${graphic.tips.length === 3 ? 168 : 132}" rx="24" fill="#fffbeb" stroke="#facc15" stroke-width="2"/>
    <text x="76" y="856" fill="#92400e" font-size="24" font-weight="700" font-family="${FONT_STACK}">知っておきたいポイント</text>
    ${tipItems}
  `;
}

function buildCatalogBody(graphic) {
  const top = 168;
  const bottom = 1008;
  const gap = 14;
  const cardHeight = Math.floor((bottom - top - gap * (graphic.items.length - 1)) / graphic.items.length);

  return graphic.items.map((item, index) => {
    const y = top + index * (cardHeight + gap);
    const num = String(index + 1).padStart(2, '0');
    const promptLines = wrapLine(item.prompt, 32);
    const flowLines = wrapLine(item.flow, 32);
    const resultLines = wrapLine(item.result, 28);
    const textTop = y + Math.max(36, Math.floor((cardHeight - 132) / 2) + 28);
    return `
      <rect x="48" y="${y}" width="984" height="${cardHeight}" rx="20" fill="#ffffff" stroke="#dbe4f0" stroke-width="2"/>
      <rect x="48" y="${y}" width="10" height="${cardHeight}" rx="5" fill="#1d4ed8"/>
      <text x="84" y="${textTop}" fill="#1d4ed8" font-size="24" font-weight="700" font-family="${FONT_STACK}">${num}｜${escapeXml(item.heading)}</text>
      ${svgLines(promptLines, 84, textTop + 36, 28, `fill="#0f2744" font-size="22" font-weight="700" font-family="${FONT_STACK}"`)}
      ${svgLines(flowLines, 84, textTop + 68, 28, `fill="#334155" font-size="22" font-family="${FONT_STACK}"`)}
      ${svgLines(resultLines, 84, textTop + 100, 28, `fill="#1d4ed8" font-size="22" font-weight="700" font-family="${FONT_STACK}"`)}
    `;
  }).join('') + buildExampleBlock(graphic.example, 1024, 210);
}

function buildComparisonBody(graphic) {
  const top = 188;
  const headerHeight = 72;
  const rowTop = top + headerHeight;
  const rowHeight = Math.floor((1036 - rowTop) / graphic.rows.length);

  const rows = graphic.rows.map((row, index) => {
    const y = rowTop + index * rowHeight;
    const fill = index % 2 === 0 ? '#ffffff' : '#f8fbff';
    const leftLines = wrapLine(row.left, 14);
    const rightLines = wrapLine(row.right, 14);
    return `
      <rect x="48" y="${y}" width="984" height="${rowHeight}" fill="${fill}" stroke="#dbe4f0" stroke-width="1"/>
      <text x="72" y="${y + rowHeight / 2 + 8}" fill="#1d4ed8" font-size="22" font-weight="700" font-family="${FONT_STACK}">${escapeXml(row.label)}</text>
      ${svgLines(leftLines, 250, y + rowHeight / 2 - (leftLines.length - 1) * 14 + 8, 28, `fill="#0f2744" font-size="22" font-family="${FONT_STACK}"`)}
      ${svgLines(rightLines, 680, y + rowHeight / 2 - (rightLines.length - 1) * 14 + 8, 28, `fill="#0f2744" font-size="22" font-family="${FONT_STACK}"`)}
    `;
  }).join('');

  return `
    <rect x="48" y="${top}" width="984" height="${headerHeight}" rx="18" fill="#0f2744"/>
    <text x="390" y="${top + 46}" text-anchor="middle" fill="#ffffff" font-size="26" font-weight="700" font-family="${FONT_STACK}">${escapeXml(graphic.leftTitle)}</text>
    <text x="820" y="${top + 46}" text-anchor="middle" fill="#fde68a" font-size="26" font-weight="700" font-family="${FONT_STACK}">${escapeXml(graphic.rightTitle)}</text>
    ${rows}
    ${buildExampleBlock(graphic.example, 1052, 182)}
  `;
}

function buildInfographicSvg(graphic) {
  let body = '';
  if (graphic.templateType === 'catalog') body = buildCatalogBody(graphic);
  else if (graphic.templateType === 'comparison') body = buildComparisonBody(graphic);
  else body = buildBeforeAfterBody(graphic);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" viewBox="0 0 ${SLIDE_WIDTH} ${SLIDE_HEIGHT}">
  ${buildHeader(graphic)}
  ${body}
  ${buildFooter(graphic.summary)}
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

function previewSamples() {
  return {
    catalog: {
      templateType: 'catalog',
      badge: 'プロンプト集',
      title: 'すぐ使える指示カタログ',
      example: '=SUMIF(A:A,"営業",B:B)',
      items: [
        {
          heading: '議事録',
          prompt: '『結論とNextActionを3行で』',
          flow: 'メモ→要点→担当',
          result: '共有用の議事録',
        },
        {
          heading: 'メール返信',
          prompt: '『丁寧に3文で返信案を作って』',
          flow: '要件→下書き→確認',
          result: 'そのまま送れる文面',
        },
        {
          heading: '企画出し',
          prompt: '『案を5つ、各20字で出して』',
          flow: '課題→案→優先度',
          result: '比較しやすい企画メモ',
        },
        {
          heading: '要約',
          prompt: '『結論・理由・行動の順で』',
          flow: '長文→要点→次の一手',
          result: '会議で使える要約',
        },
      ],
      summary: '指示を型にすると毎回使える',
    },
    comparison: {
      templateType: 'comparison',
      badge: 'AIツール比較',
      title: '二つのAIの違いを比較',
      example: '『この表を3行で要約して』',
      leftTitle: 'ChatGPT',
      rightTitle: 'Gemini',
      rows: [
        { label: '特徴', left: '文章作成が得意', right: '検索連携が得意' },
        { label: 'メリット', left: '下書きが速い', right: '最新情報に強い' },
        { label: '向く人', left: '文章を書く人', right: '調べものをする人' },
        { label: '使い方', left: '下書きと推敲', right: '調査と要約' },
        { label: 'おすすめ', left: '★★★★☆', right: '★★★★☆' },
      ],
      summary: '用途で使い分けると速い',
    },
  };
}

async function preview() {
  const samples = previewSamples();
  samples.before_after = {
    templateType: 'before_after',
    badge: 'プロンプト改善',
    title: '曖昧な指示を具体化する',
    example: '『結論と次の行動を3行で』',
    compare: {
      beforeTitle: '曖昧な指示',
      beforeText: '要約して、だけだと長くなる',
      afterTitle: '具体的な指示',
      afterText: '結論と次の行動が3行で返る',
    },
    steps: [
      { num: 1, heading: '結論を先に', detail: '1行目に結論を書くと指定' },
      { num: 2, heading: '理由は3つ', detail: '理由は3つまでと指定' },
      { num: 3, heading: '次の行動', detail: 'NextActionを1つ書かせる' },
    ],
    tips: [
      '文字数の上限を先に書く',
      '読み手を会議の参加者と指定',
    ],
    summary: '指示を具体化すると速い',
  };

  const outputDir = path.join(__dirname, 'preview');
  fs.mkdirSync(outputDir, { recursive: true });

  for (const templateType of ['before_after', 'catalog', 'comparison']) {
    const graphic = normalizeGraphic(samples[templateType]);
    const outputPath = path.join(outputDir, `infographic-${templateType}.png`);
    const imageBuffer = await generateSlidePng(graphic);
    fs.writeFileSync(outputPath, imageBuffer);
    console.log('保存先:', outputPath);
  }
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
