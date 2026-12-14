const { GoogleGenAI } = require('@google/genai');
const { TwitterApi } = require('twitter-api-v2');

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const client = new TwitterApi(process.env.X_ACCESS_TOKEN);

async function run() {
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: 'AI・業務効率化に関する最新トレンドをGoogle検索し、130文字以内のX投稿文（テキストのみ）を1つ作成してください。',
      config: { tools: [{ googleSearch: {} }], temperature: 0.7 },
    });
    const postText = response.text.trim();
    console.log('投稿文:', postText);
    const res = await client.v2.tweet(postText);
    console.log('投稿成功 ID:', res.data.id);
  } catch (error) {
    console.error('エラー:', error);
    process.exit(1);
  }
}
run();
