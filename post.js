const { GoogleGenAI } = require('@google/genai');
const { TwitterApi } = require('twitter-api-v2');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

function getAi() {
  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
}

const SLIDE_WIDTH = 1200;
const SLIDE_HEIGHT = 675;
const FONT_STACK = 'Noto Sans CJK JP, Noto Sans JP, sans-serif';
const ALLOWED_SVG_TAGS = new Set([
  'svg',
  'g',
  'defs',
  'tspan',
  'rect',
  'circle',
  'path',
  'line',
  'polygon',
  'text',
]);

async function generatePost() {
  const patterns = [
    '【プロンプトのビフォーアフター】ダメな指示（例：「要約して」）と、神指示（例：「中学生向けに3行の箇条書きで要約して」）を対比させ、出力がどう変わるかを具体的に示す',
    '【そのまま使える実例】メール返信・議事録・企画出しなど特定の場面で、AIに投げる『具体的な指示文』と、実際に返ってくる『出力イメージ』をセットで見せる',
    '【機能×具体例】ChatGPT・Gemini・Claude・NotebookLMなどの特定機能を使い、どんな入力をするとどんなアウトプットが一瞬で作れるかを実例で示す',
    '【時短テクニック×具体例】Excel関数・スプレッドシート・PCショートカット・AI連携で、作業時間を劇的に減らす具体的な手順と出力結果を示す',
  ];
  const selectedPattern = patterns[Math.floor(Math.random() * patterns.length)];

  const prompt = `
あなたはX（旧Twitter）で保存数が伸びるAI・業務効率化アカウントの運用者です。
今回の切り口：「${selectedPattern}」

投稿本文と、テーマを直感的に理解できる本物の図解SVGを作ってください。
図解はテキストカードの羅列ではなく、画像だけ見ても内容が分かるイラスト・図にしてください。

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

【図解SVGの内容】
テーマに合わせて、次のような本物の図解を描いてください。
- Excelの関数なら、実際の表（A列・B列・C列のセル）と矢印・ハイライトを描く
- 業務フローやAI活用なら、アイコン＋矢印のフローチャート、または Before/After の比較イラストを描く
- プロンプト改善なら、入力文と出力結果を左右に並べ、変化が目で分かるようにする
単なる説明文のカードを並べるだけの図は禁止です。図形・矢印・表・アイコンで関係が分かるようにしてください。
アイコンは circle / rect / path / polygon / line を組み合わせて描いてください。

【SVGの厳格なルール】
- ルートは必ず次の形にする:
  <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
- すべての text に font-family="Noto Sans CJK JP, Noto Sans JP, sans-serif" を指定する
- 文字数は極力短くする。1つのラベルは12文字以内、見出しは16文字以内
- テキストが枠からはみ出さないよう、十分な余白（padding）を取る。端から24px以上空ける
- 閉じ括弧だけが次の行に送られないよう、短いフレーズで書く。長い文は複数の短い text に分ける
- 背景は白または薄いグレー（#f8fafc）のフラットデザイン
- アクセントカラーはネイビー（#0f172a）、ブルー（#2563eb）、アンバー（#f59e0b）
- プロが作った図解のように、余白・整列・対比を整える
- 外部画像（<image>）と <script> は禁止
- 描画に使ってよい要素は svg / g / defs / tspan / rect / circle / path / line / polygon / text のみ
- 右下に小さく @Usagino63（AshikaWorks） を入れる

【出力形式】
次のJSONだけを出力してください。前置き、解説、Markdownのコードフェンスは不要です。
svg の値は、改行を含む完全なSVG文字列にしてください。

{
  "postText": "投稿するテキスト",
  "svg": "<svg xmlns=\\"http://www.w3.org/2000/svg\\" width=\\"1200\\" height=\\"675\\" viewBox=\\"0 0 1200 675\\">...</svg>"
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

function stripCodeFence(raw) {
  const text = String(raw || '').trim();
  const fenced = text.match(/```(?:json|svg|xml)?\s*([\s\S]*?)```/i);
  return (fenced ? fenced[1] : text)
    .replace(/^```(?:json|svg|xml)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function parseGeneratedPayload(raw) {
  const cleaned = stripCodeFence(raw);
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1) {
    console.error('生成JSONを読み取れませんでした。生テキスト:');
    console.error(raw);
    throw new Error('生成JSONを読み取れませんでした');
  }

  let data;
  try {
    data = JSON.parse(cleaned.slice(start, end + 1));
  } catch (error) {
    console.error('生成JSONの解析に失敗しました。生テキスト:');
    console.error(raw);
    throw error;
  }

  const postText = String(data.postText || '').trim();
  if (!postText) {
    throw new Error('投稿文が空です');
  }

  try {
    const svg = normalizeSvg(data.svg);
    return { postText, svg };
  } catch (error) {
    console.error('生成SVGが無効です。生テキスト:');
    console.error(raw);
    throw error;
  }
}

function extractSvg(value) {
  const cleaned = stripCodeFence(value);
  const start = cleaned.search(/<svg[\s>]/i);
  const end = cleaned.toLowerCase().lastIndexOf('</svg>');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('SVGコードが見つかりません');
  }
  return cleaned.slice(start, end + 6).trim();
}

function normalizeSvg(value) {
  const svg = extractSvg(value);
  validateSvg(svg);
  if (svg.startsWith('<?xml')) return svg;
  return `<?xml version="1.0" encoding="UTF-8"?>\n${svg}`;
}

function validateSvg(svg) {
  if (!/<svg[\s>]/i.test(svg) || !/<\/svg>/i.test(svg)) {
    throw new Error('SVGのルート要素がありません');
  }
  if (!/\bwidth\s*=\s*["']1200["']/.test(svg) || !/\bheight\s*=\s*["']675["']/.test(svg)) {
    throw new Error('SVGサイズが width="1200" height="675" ではありません');
  }
  if (!/\bviewBox\s*=\s*["']0 0 1200 675["']/.test(svg)) {
    throw new Error('SVGの viewBox が "0 0 1200 675" ではありません');
  }
  if (!/Noto Sans CJK JP/.test(svg) || !/Noto Sans JP/.test(svg)) {
    throw new Error('SVGに指定フォントがありません');
  }
  if (/<script[\s>]/i.test(svg) || /<image[\s>]/i.test(svg) || /<foreignObject[\s>]/i.test(svg)) {
    throw new Error('SVGに禁止要素が含まれています');
  }
  if (/\son[a-z]+\s*=/i.test(svg) || /javascript:/i.test(svg) || /xlink:href\s*=/i.test(svg) || /\bhref\s*=/i.test(svg)) {
    throw new Error('SVGに危険な属性が含まれています');
  }

  const tags = [...svg.matchAll(/<\/?([A-Za-z][\w:-]*)/g)].map((match) => match[1].toLowerCase());
  const blocked = tags.filter((tag) => !ALLOWED_SVG_TAGS.has(tag));
  if (blocked.length) {
    throw new Error(`SVGに許可されていない要素があります: ${[...new Set(blocked)].join(', ')}`);
  }
}

async function generateSlidePng(svg) {
  try {
    const image = sharp(Buffer.from(svg), { density: 144 });
    const metadata = await image.metadata();
    if (!metadata.width || !metadata.height) {
      throw new Error('SVGから画像サイズを取得できませんでした');
    }
    return image
      .resize(SLIDE_WIDTH, SLIDE_HEIGHT, { fit: 'fill' })
      .png()
      .toBuffer();
  } catch (error) {
    console.error('SVGをPNGに変換できませんでした。SVG:');
    console.error(svg);
    throw new Error(`SVGのPNG変換に失敗しました: ${error.message}`);
  }
}

async function generatePostWithImage() {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const generated = await generatePost();
      const imageBuffer = await generateSlidePng(generated.svg);
      return { ...generated, imageBuffer };
    } catch (error) {
      lastError = error;
      console.error(`投稿文または図解SVGの生成に失敗しました (${attempt}/3):`, error.message);
    }
  }
  throw lastError;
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

    const { postText, svg, imageBuffer } = await generatePostWithImage();
    console.log('--- 生成された投稿文 ---');
    console.log(postText);
    console.log('------------------------');
    console.log('--- 生成されたSVG ---');
    console.log(svg);
    console.log('---------------------');

    if (postText.length > 140) {
      throw new Error(`文字数オーバー: ${postText.length}文字`);
    }

    const mediaId = await loggedClient.v2.uploadMedia(imageBuffer, { media_type: 'image/png' });
    const res = await loggedClient.v2.tweet({ text: postText, media: { media_ids: [mediaId] } });
    console.log('Xへの投稿成功！ ID:', res.data.id);
  } catch (error) {
    console.error('エラー:', error);
    process.exit(1);
  }
}

function previewSampleSvg() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
  <rect width="1200" height="675" fill="#f8fafc"/>
  <rect x="0" y="0" width="1200" height="12" fill="#2563eb"/>
  <text x="48" y="64" fill="#0f172a" font-size="32" font-weight="700" font-family="${FONT_STACK}">SUMIFで営業売上だけ合計</text>
  <text x="48" y="100" fill="#2563eb" font-size="18" font-family="${FONT_STACK}">A列の条件に合うB列だけを足す</text>

  <rect x="48" y="132" width="520" height="280" rx="16" fill="#ffffff" stroke="#dbe4f0" stroke-width="2"/>
  <rect x="48" y="132" width="520" height="48" rx="16" fill="#0f172a"/>
  <rect x="48" y="164" width="520" height="16" fill="#0f172a"/>
  <text x="88" y="164" fill="#ffffff" font-size="18" font-weight="700" font-family="${FONT_STACK}">A</text>
  <text x="248" y="164" fill="#ffffff" font-size="18" font-weight="700" font-family="${FONT_STACK}">B</text>
  <text x="408" y="164" fill="#ffffff" font-size="18" font-weight="700" font-family="${FONT_STACK}">C</text>

  <rect x="64" y="196" width="150" height="44" fill="#f8fafc" stroke="#cbd5e1"/>
  <rect x="214" y="196" width="150" height="44" fill="#f8fafc" stroke="#cbd5e1"/>
  <rect x="364" y="196" width="188" height="44" fill="#f8fafc" stroke="#cbd5e1"/>
  <text x="80" y="224" fill="#0f172a" font-size="18" font-family="${FONT_STACK}">部署</text>
  <text x="230" y="224" fill="#0f172a" font-size="18" font-family="${FONT_STACK}">売上</text>
  <text x="380" y="224" fill="#0f172a" font-size="18" font-family="${FONT_STACK}">結果</text>

  <rect x="64" y="240" width="150" height="44" fill="#dbeafe" stroke="#2563eb"/>
  <rect x="214" y="240" width="150" height="44" fill="#dbeafe" stroke="#2563eb"/>
  <rect x="364" y="240" width="188" height="44" fill="#ffffff" stroke="#cbd5e1"/>
  <text x="80" y="268" fill="#0f172a" font-size="18" font-family="${FONT_STACK}">営業</text>
  <text x="230" y="268" fill="#0f172a" font-size="18" font-family="${FONT_STACK}">120</text>
  <text x="380" y="268" fill="#64748b" font-size="18" font-family="${FONT_STACK}">対象</text>

  <rect x="64" y="284" width="150" height="44" fill="#ffffff" stroke="#cbd5e1"/>
  <rect x="214" y="284" width="150" height="44" fill="#ffffff" stroke="#cbd5e1"/>
  <rect x="364" y="284" width="188" height="44" fill="#ffffff" stroke="#cbd5e1"/>
  <text x="80" y="312" fill="#0f172a" font-size="18" font-family="${FONT_STACK}">開発</text>
  <text x="230" y="312" fill="#0f172a" font-size="18" font-family="${FONT_STACK}">80</text>
  <text x="380" y="312" fill="#94a3b8" font-size="18" font-family="${FONT_STACK}">除外</text>

  <rect x="64" y="328" width="150" height="44" fill="#dbeafe" stroke="#2563eb"/>
  <rect x="214" y="328" width="150" height="44" fill="#dbeafe" stroke="#2563eb"/>
  <rect x="364" y="328" width="188" height="44" fill="#fef3c7" stroke="#f59e0b" stroke-width="2"/>
  <text x="80" y="356" fill="#0f172a" font-size="18" font-family="${FONT_STACK}">営業</text>
  <text x="230" y="356" fill="#0f172a" font-size="18" font-family="${FONT_STACK}">90</text>
  <text x="380" y="356" fill="#0f172a" font-size="18" font-weight="700" font-family="${FONT_STACK}">210</text>

  <path d="M590 272 L690 272" stroke="#2563eb" stroke-width="6" fill="none"/>
  <polygon points="690,260 718,272 690,284" fill="#2563eb"/>

  <rect x="740" y="180" width="412" height="184" rx="20" fill="#0f172a"/>
  <text x="768" y="228" fill="#f59e0b" font-size="18" font-weight="700" font-family="${FONT_STACK}">入力する式</text>
  <text x="768" y="280" fill="#ffffff" font-size="28" font-weight="700" font-family="${FONT_STACK}">=SUMIF(A:A,"営業",B:B)</text>
  <text x="768" y="324" fill="#cbd5e1" font-size="18" font-family="${FONT_STACK}">営業の売上だけが残る</text>

  <rect x="48" y="444" width="1104" height="148" rx="20" fill="#ffffff" stroke="#dbe4f0" stroke-width="2"/>
  <circle cx="108" cy="518" r="28" fill="#2563eb"/>
  <text x="108" y="526" text-anchor="middle" fill="#ffffff" font-size="22" font-weight="700" font-family="${FONT_STACK}">1</text>
  <text x="152" y="512" fill="#0f172a" font-size="22" font-weight="700" font-family="${FONT_STACK}">条件列を決める</text>
  <text x="152" y="544" fill="#334155" font-size="18" font-family="${FONT_STACK}">A列の部署を見る</text>

  <circle cx="468" cy="518" r="28" fill="#2563eb"/>
  <text x="468" y="526" text-anchor="middle" fill="#ffffff" font-size="22" font-weight="700" font-family="${FONT_STACK}">2</text>
  <text x="512" y="512" fill="#0f172a" font-size="22" font-weight="700" font-family="${FONT_STACK}">合計列を指定</text>
  <text x="512" y="544" fill="#334155" font-size="18" font-family="${FONT_STACK}">B列の売上を足す</text>

  <circle cx="828" cy="518" r="28" fill="#f59e0b"/>
  <text x="828" y="526" text-anchor="middle" fill="#0f172a" font-size="22" font-weight="700" font-family="${FONT_STACK}">3</text>
  <text x="872" y="512" fill="#0f172a" font-size="22" font-weight="700" font-family="${FONT_STACK}">結果を確認</text>
  <text x="872" y="544" fill="#334155" font-size="18" font-family="${FONT_STACK}">C列に210が出る</text>

  <text x="1152" y="644" text-anchor="end" fill="#64748b" font-size="16" font-family="${FONT_STACK}">@Usagino63（AshikaWorks）</text>
</svg>`;
}

async function preview() {
  const outputDir = path.join(__dirname, 'preview');
  fs.mkdirSync(outputDir, { recursive: true });

  if (process.env.GEMINI_API_KEY) {
    const generated = await generatePostWithImage();
    svg = generated.svg;
    const outputPath = path.join(outputDir, 'infographic-dynamic.png');
    fs.writeFileSync(outputPath, generated.imageBuffer);
    console.log('投稿文:', generated.postText);
    console.log('保存先:', outputPath);
    return;
  }

  const svg = normalizeSvg(previewSampleSvg());
  const imageBuffer = await generateSlidePng(svg);
  const outputPath = path.join(outputDir, 'infographic-dynamic.png');
  fs.writeFileSync(outputPath, imageBuffer);
  console.log('GEMINI_API_KEY がないため、変換確認用のサンプルSVGを使いました。');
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
  normalizeSvg,
};
