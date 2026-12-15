const { GoogleGenAI } = require('@google/genai');
const { TwitterApi } = require('twitter-api-v2');
const fs = require('fs');

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function generatePost() {
  const patterns = [
    '【プロンプトのビフォーアフター】ダメな指示（例：「要約して」）と、神指示（例：「中学生向けに3行の箇条書きで要約して」）を対比させ、出力がどう変わるかを具体的に示す',
    '【そのまま使える実例】メール返信・議事録・企画出しなど特定の場面で、AIに投げる『具体的な指示文』と、実際に返ってくる『出力イメージ』をセットで見せる',
    '【機能×具体例】ChatGPT・Gemini・Claude・NotebookLMなどの特定機能を使い、どんな入力をするとどんなアウトプットが一瞬で作れるかを実例で示す',
    '【最新AIニュース×活用例】ここ数日の最新AIアップデートや新ツールを1つ挙げ、「〇〇を入力すると△△が作れる」という具体的な使用例を示す'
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
      tools: [{ googleSearch: {} }],
      temperature: 0.8,
    },
  });
  return response.text.trim();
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
  return {
    accessToken: data.access_token,
    newRefreshToken: data.refresh_token,
  };
}

async function run() {
  try {
    const { accessToken, newRefreshToken } = await refreshXToken();
    console.log('Xトークン自動更新成功！');

    const loggedClient = new TwitterApi(accessToken);

    const postText = await generatePost();
    console.log('--- 生成された投稿文 ---');
    console.log(postText);
    console.log('------------------------');

    if (postText.length > 140) {
      throw new Error(`文字数オーバー: ${postText.length}文字`);
    }

    const res = await loggedClient.v2.tweet(postText);
    console.log('Xへの投稿成功！ ID:', res.data.id);

    if (process.env.GITHUB_OUTPUT && newRefreshToken) {
      fs.appendFileSync(process.env.GITHUB_OUTPUT, `new_refresh_token=${newRefreshToken}\n`);
    }
  } catch (error) {
    console.error('エラー:', error);
    process.exit(1);
  }
}

run();
