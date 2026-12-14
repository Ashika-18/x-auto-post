const { GoogleGenAI } = require('@google/genai');
const { TwitterApi } = require('twitter-api-v2');
const fs = require('fs');

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const TARGET_GENRE = 'AI・最新テクノロジー・業務効率化';

async function generateBuzzPost() {
  const prompt = `
あなたはX（旧Twitter）の運用プロフェッショナルです。
Google検索を使って、現在日本国内で話題になっている「${TARGET_GENRE}」に関する最新トレンドやニュースを1つ見つけてください。
その話題をもとに、Xで多くの「いいね」や「リポスト」を獲得できる投稿文を1つ作成してください。

【ルール】
- 130文字以内（ハッシュタグは1〜2個まで）
- 1行目に読者の目を引く強いフック（結論や驚き）を入れる
- 専門用語は噛み砕き、わかりやすい言葉にする
- 出力は「投稿するテキストのみ」とし、前置きや解説は一切含めないこと
`;

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
      temperature: 0.7,
    },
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

    console.log('X OAuth 2.0 認証更新成功');

    const postText = await generateBuzzPost();
    console.log('--- 生成された投稿文 ---');
    console.log(postText);
    console.log('------------------------');

    if (postText.length > 140) {
      throw new Error(`文字数が140字を超えています (${postText.length}文字)`);
    }

    const res = await loggedClient.v2.tweet(postText);
    console.log('Xへの投稿成功！ ID:', res.data.id);

    if (process.env.GITHUB_OUTPUT && newRefreshToken) {
      fs.appendFileSync(process.env.GITHUB_OUTPUT, `new_refresh_token=${newRefreshToken}\n`);
    }
  } catch (error) {
    console.error('エラーが発生しました:', error);
    process.exit(1);
  }
}

run();
