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

async function run() {
  try {
    const authClient = new TwitterApi({
      clientId: process.env.X_CLIENT_ID,
      clientSecret: process.env.X_CLIENT_SECRET,
    });

    const { client: loggedClient, refreshToken: newRefreshToken } =
      await authClient.refreshOAuth2Token(process.env.X_REFRESH_TOKEN);

    console.log('Xトークン自動更新成功');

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
