const { GoogleGenAI } = require('@google/genai');
const { TwitterApi } = require('twitter-api-v2');
const fs = require('fs');

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function generatePost() {
  const response = await ai.models.generateContent({
    model: 'gemini-3.5-flash-lite',
    contents: 'AI・最新テクノロジー・業務効率化に関する有益なノウハウや気づきを、X（旧Twitter）で多くの「いいね」や「リポスト」を獲得できる130文字以内の投稿文（テキストのみ、ハッシュタグ1〜2個）として1つ作成してください。前置きや解説は不要です。',
    config: { temperature: 0.8 },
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
