const { GoogleGenAI } = require('@google/genai');
const { TwitterApi } = require('twitter-api-v2');
const { execSync } = require('child_process');
const sharp = require('sharp');

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const SLIDE_WIDTH = 1200;
const SLIDE_HEIGHT = 675;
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

【絶対ルール】
- 130文字以内（ハッシュタグは1個まで）
- 「質が劇的に上がる」「成果が10倍変わる」「意識が大事」などの抽象的なまとめ・精神論は【1文字も書かないこと】
- 必ず「実際の入力例（『』で囲む）」と「それによって得られる具体的な変化・出力結果（→で繋ぐ）」の両方を投稿文に入れること
- 読んだ人がそのままコピペして試せる具体性を持たせること
- 出力は「投稿するテキストのみ」とし、前置きや解説は一切書かないこと

【理想的な投稿イメージ（この具体度・密度で作ること）】
AIに「要約して」と投げるのは損。
『結論→理由3つ→次のアクションの順で、各30字以内でまとめて』と投げるだけで、そのまま会議で使える報告資料が一発で返ってくる。 #ChatGPT
`;

  const response = await ai.models.generateContent({
    model: 'gemini-3.5-flash-lite',
    contents: prompt,
    config: {
      temperature: 0.8,
    },
  });
  return response.text.trim();
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function stripHashtags(text) {
  return text.replace(/#[^\s#]+/g, '').replace(/[ \t]+\n/g, '\n').trim();
}

function wrapLine(text, maxChars) {
  const chars = [...text];
  const lines = [];
  for (let i = 0; i < chars.length; i += maxChars) {
    lines.push(chars.slice(i, i + maxChars).join(''));
  }
  return lines.length ? lines : [''];
}

function buildSlideLines(postText) {
  const body = stripHashtags(postText);
  const sourceLines = body.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const headingSource = sourceLines[0] || body;
  const restSource = sourceLines.slice(1);

  const headingLines = wrapLine(headingSource, 22);
  const bodyLines = restSource.flatMap((line) => wrapLine(line, 28));
  const combined = [
    ...headingLines.map((text) => ({ text, heading: true })),
    ...bodyLines.map((text) => ({ text, heading: false })),
  ];

  if (combined.length <= 7) return combined;

  const clipped = combined.slice(0, 7);
  const last = clipped[6];
  const chars = [...last.text];
  clipped[6] = {
    ...last,
    text: `${chars.slice(0, Math.max(chars.length - 1, 0)).join('')}…`,
  };
  return clipped;
}

function buildGridLines() {
  const lines = [];
  for (let x = 0; x <= SLIDE_WIDTH; x += 40) {
    lines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${SLIDE_HEIGHT}" />`);
  }
  for (let y = 0; y <= SLIDE_HEIGHT; y += 40) {
    lines.push(`<line x1="0" y1="${y}" x2="${SLIDE_WIDTH}" y2="${y}" />`);
  }
  return lines.join('');
}

function buildSlideSvg(postText) {
  const lines = buildSlideLines(postText);
  const textNodes = lines.map((line, index) => {
    const y = 210 + index * 52;
    const fill = line.heading ? '#38bdf8' : '#f8fafc';
    const weight = line.heading ? '700' : '500';
    const size = line.heading ? 40 : 32;
    return `<text x="88" y="${y}" fill="${fill}" font-size="${size}" font-weight="${weight}" font-family="${FONT_STACK}">${escapeXml(line.text)}</text>`;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" viewBox="0 0 ${SLIDE_WIDTH} ${SLIDE_HEIGHT}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b192c"/>
      <stop offset="100%" stop-color="#112a46"/>
    </linearGradient>
  </defs>
  <rect width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" fill="url(#bg)"/>
  <g stroke="#38bdf8" stroke-opacity="0.08" stroke-width="1">${buildGridLines()}</g>
  <rect x="0" y="0" width="12" height="${SLIDE_HEIGHT}" fill="#38bdf8"/>
  <rect x="88" y="48" width="248" height="42" rx="21" fill="#0f2744" stroke="#38bdf8" stroke-width="1.5"/>
  <text x="212" y="76" text-anchor="middle" fill="#38bdf8" font-size="20" font-weight="700" font-family="${FONT_STACK}">${escapeXml('AI活用・業務効率化')}</text>
  ${textNodes}
  <text x="88" y="632" fill="#94a3b8" font-size="22" font-weight="700" font-family="${FONT_STACK}">${escapeXml('AshikaWorks')}</text>
  <text x="1112" y="632" text-anchor="end" fill="#94a3b8" font-size="20" font-family="${FONT_STACK}">${escapeXml('WEB制作・WordPress・タグ計測')}</text>
</svg>`;
}

async function generateSlidePng(postText) {
  const svg = buildSlideSvg(postText);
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

    const postText = await generatePost();
    console.log('--- 生成された投稿文 ---');
    console.log(postText);
    console.log('------------------------');

    if (postText.length > 140) {
      throw new Error(`文字数オーバー: ${postText.length}文字`);
    }

    const imageBuffer = await generateSlidePng(postText);
    const mediaId = await loggedClient.v2.uploadMedia(imageBuffer, { media_type: 'image/png' });
    const res = await loggedClient.v2.tweet({ text: postText, media: { media_ids: [mediaId] } });
    console.log('Xへの投稿成功！ ID:', res.data.id);
  } catch (error) {
    console.error('エラー:', error);
    process.exit(1);
  }
}

run();
