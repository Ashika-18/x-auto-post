const { GoogleGenAI } = require('@google/genai');
const { TwitterApi } = require('twitter-api-v2');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

function getAi() {
  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
}

const SLIDE_WIDTH = 1280;
const SLIDE_HEIGHT = 800;
const FONT_STACK = "'Noto Sans CJK JP', 'Noto Sans JP', sans-serif";
const GENRES = [
  {
    id: 'ai_dev',
    label: 'AI活用・開発環境',
    searchQuery: 'AI開発環境 ChatGPT Claude Cursor GitHub ワークフロー 最新',
  },
  {
    id: 'web_publish',
    label: 'Web制作・公開フロー',
    searchQuery: 'Web制作 Figma WordPress 公開フロー 自動化 最新',
  },
  {
    id: 'indie_auto',
    label: '個人開発・自動化',
    searchQuery: '個人開発 GitHub Actions Notion 自動化 最新',
  },
  {
    id: 'sns_content',
    label: 'SNS運用・コンテンツ制作',
    searchQuery: 'SNS運用 コンテンツ制作 Canva Notion 自動化 最新',
  },
];
const BANNED_TOPIC_PATTERN = /Excel|スプレッドシート|表計算|Google.?Sheets|PCショートカット|Windowsのキー操作|ショートカットキーだけ|Windowsショートカット|キーボードショートカット集/i;
const ABSTRACT_PATTERN = /効率化|最適化|シナジー|意識改革|成果が10倍|APIキーは環境変数|設計から公開まで|進捗とプレビューURL/;
const AI_NAME_PATTERN = /Claude(?:\s+\d(?:\.\d)?\s+Sonnet)?|Claude Code|GPT-4o|ChatGPT|Gemini(?:\s+\d(?:\.\d)?\s+Flash)?|NotebookLM|Cursor|GitHub Actions/i;
const PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_MODEL = 'gemini-2.0-flash';
const SEARCH_RETRY_WAIT_MS = 4000;
const GENERATE_RETRY_WAITS_MS = [5000, 10000, 15000];

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function getErrorText(error) {
  return [
    error && error.status,
    error && error.code,
    error && error.message,
    error && error.error && error.error.status,
    error && error.error && error.error.code,
  ].filter(Boolean).join(' ');
}

function isRetryableApiError(error) {
  return /429|503|RESOURCE_EXHAUSTED|UNAVAILABLE/i.test(getErrorText(error));
}

async function generateContentWithRetry(contents, config) {
  let lastError;

  for (let attempt = 0; attempt <= GENERATE_RETRY_WAITS_MS.length; attempt += 1) {
    try {
      return await getAi().models.generateContent({
        model: PRIMARY_MODEL,
        contents,
        config,
      });
    } catch (error) {
      lastError = error;
      if (!isRetryableApiError(error) || attempt === GENERATE_RETRY_WAITS_MS.length) {
        break;
      }
      const waitMs = GENERATE_RETRY_WAITS_MS[attempt];
      console.error(`Gemini APIが混雑または制限中です。${waitMs / 1000}秒待って再試行します (${attempt + 1}/3):`, error.message);
      await sleep(waitMs);
    }
  }

  if (!isRetryableApiError(lastError)) {
    throw lastError;
  }

  console.error(`主モデルでの生成に失敗したため、${FALLBACK_MODEL} で1回試します:`, lastError.message);
  return getAi().models.generateContent({
    model: FALLBACK_MODEL,
    contents,
    config,
  });
}

function selectGenre(now = new Date()) {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const dayNumber = Math.floor(Date.UTC(
    jst.getUTCFullYear(),
    jst.getUTCMonth(),
    jst.getUTCDate(),
  ) / 86400000);
  return GENRES[dayNumber % GENRES.length];
}

async function fetchTrendNotes(genre) {
  const prompt = `
Google検索を使って、直近でXやWebで話題・バズっている「${genre.label}」のネタを調べてください。
検索の起点: ${genre.searchQuery}

定番の操作説明より、今話題の新しい機能・ツール・ワークフローを優先してください。
Excel・スプレッドシート・PCショートカットの話題は出力しないこと。

出力は次の短いメモだけにしてください。
- 話題の機能・ツール名
- 何が新しいか
- すぐ使える具体例を6〜10個
`;

  let lastError;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const response = await getAi().models.generateContent({
        model: PRIMARY_MODEL,
        contents: prompt,
        config: {
          temperature: 0.4,
          tools: [{ googleSearch: {} }],
        },
      });
      const notes = String(response.text || '').trim();
      if (!notes) {
        throw new Error('トレンド検索の結果が空です');
      }
      console.log('--- トレンド検索メモ ---');
      console.log(notes);
      console.log('------------------------');
      return notes;
    } catch (error) {
      lastError = error;
      console.error(`トレンド検索に失敗しました (${attempt}/2):`, error.message);
      if (attempt === 1) {
        console.error(`トレンド検索を${SEARCH_RETRY_WAIT_MS / 1000}秒後に1回だけ再試行します。`);
        await sleep(SEARCH_RETRY_WAIT_MS);
      }
    }
  }

  console.error('トレンド検索を使えなかったため、指定ジャンルだけで生成します:', lastError && lastError.message);
  return '検索結果なし。指定ジャンルの中で、定番すぎない新しい機能・ツール・ワークフローを優先すること。Excel・スプレッドシート・PCショートカットの話題は出力しないこと。';
}

async function generatePost() {
  const genre = selectGenre();
  console.log('今回のジャンル:', genre.label);
  const trendNotes = await fetchTrendNotes(genre);

  const prompt = `
あなたはX（旧Twitter）で保存数が伸びるAI・業務効率化アカウントの運用者です。
今回のジャンルは次に固定です。他ジャンルへずらさないでください。
「${genre.label}」

【トレンド参照メモ】
${trendNotes}

投稿本文と、実務の全体像が1枚で分かる体系図（アーキテクチャ図 / ワークフロー構成図）のデータを作ってください。
同じサイズのカードを並べるチートシートにはしないでください。

【禁止事項】
- Excel・スプレッドシート・PCショートカットの話題は出力しないこと
- 「効率化」「最適化」「シナジー」などの抽象語だけで役割やツールを説明しない
- スラッシュ（/）でツール名を併記しない。悪い例: 「Cursor / Vercel」「Slack / Discord」「Notion / GitHub」「Figma / Canva」
- 1つの役割・1つの欄には、ツール名またはAIモデル名を1つだけ言い切る
- 「APIキーは環境変数で管理」「進捗とプレビューURL」「設計から公開までを完全自動化」のような一般論は書かない

【具体性の必須ルール】
- 図の中に具体的なAIツール・モデル名を最低3つ以上入れる
  - 良い例: 「Claude 3.7 Sonnet」「Gemini 2.5 Flash」「GPT-4o」「Claude Code」「NotebookLM」
- 各AIについて、具体的に何の処理をするかを書く
  - 良い例: 「Claude Code：テスト生成・バグ修正」「Gemini 2.5 Flash：記事要約・JSON生成」「NotebookLM：仕様書の音声解説・検索」
- 各層と運用のポイントには、作業名・数字・ファイル名・ルールのどれかを必ず入れる
  - 良い例: 「毎日9時に自動実行」「PR作成時にESLintと画像圧縮を自動実行」「月間コスト0円（無料枠内）」「.cursorrules でコーディング規約を統一」

【投稿本文のルール】
- 140文字以内（ハッシュタグは1個まで）
- 1行目で体系図のテーマが分かるフックを入れる
- 使うAIモデル名と、その処理内容を短く書く
- 最後に「構成の全体像は画像にまとめました。」と書く
- 例:
保存必須。AI開発環境の全体像です。
Claude 3.7 Sonnetが要約、Claude Codeが修正、Gemini 2.5 FlashがJSON生成。
構成の全体像は画像にまとめました。 #Claude

【体系図データのルール】
- title: 「AI開発環境の体系図」「Web制作の自動化ワークフロー図」のように。22文字以内
- owner.title: 「オーナー」など。14文字以内。スラッシュ禁止
- owner.detail: 「指示・最終判断」など。12文字以内
- roles.left / center / right:
  - title: 役割名。12文字以内。例「設計・レビュー役」「司令塔・実行役」「実装・開発役」
  - tools: AIモデル名またはツール名を1つだけ。22文字以内。例「GPT-4o」「Claude 3.7 Sonnet」「Claude Code」
- arrows.leftToCenter / centerToRight / rightToCenter: 矢印ラベル。8文字以内。例「レビュー依頼」「実装委託」「結果報告」
- layers: ちょうど3件。上から 1.記録・管理 2.共有・連携 3.実行・作業場
  - title: 10文字以内
  - tools: ツール名を1つだけ。22文字以内。例「Notion」「GitHub Actions」「Vercel」
  - detail: 具体的な作業名・数字・ファイル名。22文字以内。例「毎日9時に自動実行」「PRでESLintを実行」
  - tag: 右端タグ。6文字以内
- leftSidebar: 3カテゴリ。各 category 8文字以内、tools は実在ツール名を2〜4個、各18文字以内。各要素は1ツールのみ
- rightSidebar.helpers: 補助ツールを3〜4個。各18文字以内。各要素は1ツールのみ
- rightSidebar.points: 運用ポイントまたは定期実行ジョブを3件。各22文字以内。数字・時刻・ファイル名を入れる
- footer: 運用のまとめ・引き継ぎ方針を1行。36文字以内。抽象語だけで終わらせない
- 1文字だけ次の行に落ちる長い単語は使わない

【出力形式】
次のJSONだけを出力してください。前置き、解説、Markdownのコードフェンスは不要です。

{
  "postText": "投稿するテキスト",
  "graphic": {
    "title": "AI開発環境の体系図",
    "owner": { "title": "オーナー", "detail": "指示・最終判断" },
    "roles": {
      "left": { "title": "設計・レビュー役", "tools": "GPT-4o" },
      "center": { "title": "司令塔・実行役", "tools": "Claude 3.7 Sonnet" },
      "right": { "title": "実装・開発役", "tools": "Claude Code" }
    },
    "arrows": {
      "leftToCenter": "レビュー依頼",
      "centerToRight": "実装委託",
      "rightToCenter": "結果報告"
    },
    "layers": [
      { "title": "記録・管理", "tools": "Notion", "detail": "仕様書を1箇所に集約", "tag": "正本" },
      { "title": "共有・連携", "tools": "GitHub Actions", "detail": "PR作成時にESLint実行", "tag": "連携" },
      { "title": "実行・作業場", "tools": "Vercel", "detail": "main更新で自動公開", "tag": "実行" }
    ],
    "leftSidebar": [
      { "category": "生成AI", "tools": ["Claude 3.7 Sonnet", "Gemini 2.5 Flash", "GPT-4o"] },
      { "category": "開発", "tools": ["Claude Code", "GitHub Actions"] },
      { "category": "保管", "tools": ["Notion", "NotebookLM"] }
    ],
    "rightSidebar": {
      "helpers": ["NotebookLM", "Figma", "Slack"],
      "points": ["毎日9時に自動実行", "PR作成時にESLint実行", ".cursorrulesで規約統一"]
    },
    "footer": "毎日9時にActionsが動き、人は最終判断だけ行う"
  }
}
`;

  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const response = await generateContentWithRetry(prompt, {
      temperature: 0.8,
      responseMimeType: 'application/json',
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
  assertTopicAllowed(postText, graphic);
  return { postText, graphic };
}

function clipText(value) {
  const text = String(value || '').trim();
  if (!text) {
    throw new Error('図解データに空の項目があります');
  }
  return text;
}

function clipList(values, min, max) {
  const list = Array.isArray(values)
    ? values.map((value) => String(value || '').trim()).filter(Boolean).slice(0, max)
    : [];
  if (list.length < min) {
    throw new Error('図解データの一覧項目が不足しています');
  }
  return list;
}

function normalizeGraphic(graphic) {
  if (!graphic || typeof graphic !== 'object') {
    throw new Error('図解データがありません');
  }

  const roles = graphic.roles || {};
  const arrows = graphic.arrows || {};
  const owner = graphic.owner || {};
  const rightSidebar = graphic.rightSidebar || {};
  const layers = Array.isArray(graphic.layers) ? graphic.layers.slice(0, 3) : [];
  const leftSidebar = Array.isArray(graphic.leftSidebar) ? graphic.leftSidebar.slice(0, 3) : [];

  if (layers.length !== 3 || leftSidebar.length !== 3) {
    throw new Error('体系図の layers または leftSidebar が不足しています');
  }

  return {
    title: clipText(graphic.title),
    owner: {
      title: clipText(owner.title || 'オーナー'),
      detail: clipText(owner.detail || '指示・最終判断'),
    },
    roles: {
      left: { title: clipText(roles.left && roles.left.title), tools: clipText(roles.left && roles.left.tools) },
      center: { title: clipText(roles.center && roles.center.title), tools: clipText(roles.center && roles.center.tools) },
      right: { title: clipText(roles.right && roles.right.title), tools: clipText(roles.right && roles.right.tools) },
    },
    arrows: {
      leftToCenter: clipText(arrows.leftToCenter || 'レビュー依頼'),
      centerToRight: clipText(arrows.centerToRight || '実装委託'),
      rightToCenter: clipText(arrows.rightToCenter || '結果報告'),
    },
    layers: layers.map((layer, index) => ({
      num: index + 1,
      title: clipText(layer.title),
      tools: clipText(layer.tools),
      detail: clipText(layer.detail),
      tag: clipText(layer.tag),
    })),
    leftSidebar: leftSidebar.map((group) => ({
      category: clipText(group.category),
      tools: clipList(group.tools, 2, 4),
    })),
    rightSidebar: {
      helpers: clipList(rightSidebar.helpers, 3, 4),
      points: clipList(rightSidebar.points, 3, 3),
    },
    footer: clipText(graphic.footer),
  };
}

function flattenGraphicText(graphic) {
  return [
    graphic.title,
    graphic.owner.title,
    graphic.owner.detail,
    graphic.roles.left.title,
    graphic.roles.left.tools,
    graphic.roles.center.title,
    graphic.roles.center.tools,
    graphic.roles.right.title,
    graphic.roles.right.tools,
    graphic.arrows.leftToCenter,
    graphic.arrows.centerToRight,
    graphic.arrows.rightToCenter,
    ...graphic.layers.flatMap((layer) => [layer.title, layer.tools, layer.detail, layer.tag]),
    ...graphic.leftSidebar.flatMap((group) => [group.category, ...group.tools]),
    ...graphic.rightSidebar.helpers,
    ...graphic.rightSidebar.points,
    graphic.footer,
  ].join(' ');
}

function hasSlashJoin(value) {
  return /\S\s*\/\s*\S/.test(String(value || ''));
}

function assertTopicAllowed(postText, graphic) {
  const combined = `${postText} ${flattenGraphicText(graphic)}`;
  if (BANNED_TOPIC_PATTERN.test(combined)) {
    throw new Error('禁止テーマ（Excel / スプレッドシート / PCショートカット）が含まれています');
  }
  if (ABSTRACT_PATTERN.test(combined)) {
    throw new Error('抽象的な表現が含まれています');
  }

  const toolFields = [
    graphic.owner.title,
    graphic.roles.left.tools,
    graphic.roles.center.tools,
    graphic.roles.right.tools,
    ...graphic.layers.map((layer) => layer.tools),
    ...graphic.leftSidebar.flatMap((group) => group.tools),
    ...graphic.rightSidebar.helpers,
  ];
  if (toolFields.some(hasSlashJoin)) {
    throw new Error('ツール名のスラッシュ併記は禁止です');
  }

  const aiNames = new Set((combined.match(new RegExp(AI_NAME_PATTERN.source, 'gi')) || []).map((name) => name.toLowerCase()));
  if (aiNames.size < 3) {
    throw new Error('具体的なAIツール・モデル名が3つ未満です');
  }

  const specificText = [
    ...graphic.layers.map((layer) => layer.detail),
    ...graphic.rightSidebar.points,
    graphic.footer,
  ].join(' ');
  if (!/\d|毎日|時|PR|\.cursorrules|ファイル|ルール/.test(specificText)) {
    throw new Error('層または運用ポイントに数字・作業名・ファイル名がありません');
  }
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

function wrapLine(text, maxChars) {
  const tokens = String(text || '').match(/[A-Za-z0-9]+(?:[._'+/-][A-Za-z0-9]+)*|\s+|[^A-Za-z0-9\s]/g) || [];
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

  if (lines.length >= 2 && textLength(lines[lines.length - 1]) <= 1) {
    const prev = [...lines[lines.length - 2]];
    if (prev.length > 1) {
      const moved = prev.pop();
      lines[lines.length - 2] = prev.join('');
      lines[lines.length - 1] = moved + lines[lines.length - 1];
    }
  }

  if (!lines.length) return [''];
  return lines;
}

function svgLines(lines, x, y, lineHeight, attrs) {
  return lines.map((line, index) => (
    `<text x="${x}" y="${y + index * lineHeight}" ${attrs}>${escapeXml(line)}</text>`
  )).join('');
}

function drawHArrow(x1, x2, y, color) {
  const dir = x2 >= x1 ? 1 : -1;
  const tip = x2;
  const base = x2 - dir * 10;
  return `
    <line x1="${x1}" y1="${y}" x2="${base}" y2="${y}" stroke="${color}" stroke-width="3"/>
    <polygon points="${tip},${y} ${base},${y - 6} ${base},${y + 6}" fill="${color}"/>
  `;
}

function drawVArrow(x, y1, y2, color) {
  return `
    <line x1="${x}" y1="${y1}" x2="${x}" y2="${y2 - 10}" stroke="${color}" stroke-width="3"/>
    <polygon points="${x},${y2} ${x - 6},${y2 - 10} ${x + 6},${y2 - 10}" fill="${color}"/>
  `;
}

function buildArchitectureSvg(graphic) {
  const titleLines = wrapLine(graphic.title, 18);
  const footerLines = wrapLine(graphic.footer, 36);
  const layerColors = ['#dbeafe', '#dcfce7', '#ffedd5'];
  const layerAccents = ['#2563eb', '#16a34a', '#ea580c'];

  const leftGroups = graphic.leftSidebar.map((group, index) => {
    const y = 168 + index * 168;
    const tools = group.tools.map((tool, toolIndex) => (
      `<text x="44" y="${y + 58 + toolIndex * 24}" fill="#334155" font-size="15" font-family="${FONT_STACK}">・${escapeXml(tool)}</text>`
    )).join('');
    return `
      <text x="40" y="${y + 28}" fill="#1d4ed8" font-size="15" font-weight="700" font-family="${FONT_STACK}">${escapeXml(group.category)}</text>
      ${tools}
    `;
  }).join('');

  const helperItems = graphic.rightSidebar.helpers.map((tool, index) => (
    `<text x="1068" y="${188 + index * 26}" fill="#166534" font-size="15" font-family="${FONT_STACK}">・${escapeXml(tool)}</text>`
  )).join('');

  const pointItems = graphic.rightSidebar.points.map((point, index) => {
    const lines = wrapLine(point, 14);
    return svgLines(lines, 1068, 392 + index * 56, 20, `fill="#92400e" font-size="13" font-family="${FONT_STACK}"`);
  }).join('');

  const roleBoxes = [
    { x: 256, role: graphic.roles.left, fill: '#ffffff', title: '#0f172a', tools: '#2563eb', stroke: '#93c5fd' },
    { x: 540, role: graphic.roles.center, fill: '#0f172a', title: '#ffffff', tools: '#fdba74', stroke: '#0f172a' },
    { x: 824, role: graphic.roles.right, fill: '#ffffff', title: '#0f172a', tools: '#2563eb', stroke: '#93c5fd' },
  ].map((box) => `
    <rect x="${box.x}" y="168" width="200" height="108" rx="16" fill="${box.fill}" stroke="${box.stroke}" stroke-width="2"/>
    ${svgLines(wrapLine(box.role.title, 10), box.x + 14, 204, 22, `fill="${box.title}" font-size="16" font-weight="700" font-family="${FONT_STACK}"`)}
    ${svgLines(wrapLine(box.role.tools, 18), box.x + 14, 248, 20, `fill="${box.tools}" font-size="13" font-weight="700" font-family="${FONT_STACK}"`)}
  `).join('');

  const layers = graphic.layers.map((layer, index) => {
    const y = 318 + index * 128;
    return `
      <rect x="256" y="${y}" width="768" height="104" rx="16" fill="${layerColors[index]}" stroke="${layerAccents[index]}" stroke-width="2"/>
      <circle cx="304" cy="${y + 52}" r="20" fill="${layerAccents[index]}"/>
      <text x="304" y="${y + 58}" text-anchor="middle" fill="#ffffff" font-size="16" font-weight="700" font-family="${FONT_STACK}">${layer.num}</text>
      <text x="340" y="${y + 38}" fill="#0f172a" font-size="18" font-weight="700" font-family="${FONT_STACK}">${escapeXml(layer.title)}</text>
      <text x="340" y="${y + 64}" fill="#1e3a8a" font-size="15" font-weight="700" font-family="${FONT_STACK}">${escapeXml(layer.tools)}</text>
      <text x="340" y="${y + 88}" fill="#334155" font-size="13" font-family="${FONT_STACK}">${escapeXml(layer.detail)}</text>
      <rect x="912" y="${y + 36}" width="88" height="32" rx="16" fill="#ffffff"/>
      <text x="956" y="${y + 58}" text-anchor="middle" fill="${layerAccents[index]}" font-size="14" font-weight="700" font-family="${FONT_STACK}">${escapeXml(layer.tag)}</text>
      ${index < 2 ? drawVArrow(640, y + 104, y + 128, '#64748b') : ''}
    `;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" viewBox="0 0 ${SLIDE_WIDTH} ${SLIDE_HEIGHT}">
  <rect width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" fill="#f8fafc"/>
  ${svgLines(titleLines, 28, 48, 32, `fill="#0f172a" font-size="28" font-weight="700" font-family="${FONT_STACK}"`)}

  <rect x="860" y="16" width="392" height="58" rx="12" fill="#ffffff" stroke="#e2e8f0"/>
  <line x1="876" y1="36" x2="916" y2="36" stroke="#0f172a" stroke-width="3"/>
  <text x="924" y="41" fill="#334155" font-size="13" font-family="${FONT_STACK}">通常運用</text>
  <line x1="1000" y1="36" x2="1040" y2="36" stroke="#2563eb" stroke-width="3" stroke-dasharray="6 4"/>
  <text x="1048" y="41" fill="#334155" font-size="13" font-family="${FONT_STACK}">参照</text>
  <line x1="1104" y1="36" x2="1144" y2="36" stroke="#ea580c" stroke-width="3"/>
  <text x="1152" y="41" fill="#334155" font-size="13" font-family="${FONT_STACK}">自動連携</text>
  <text x="876" y="62" fill="#64748b" font-size="12" font-family="${FONT_STACK}">矢印の意味</text>

  <rect x="20" y="88" width="228" height="640" rx="18" fill="#ffffff" stroke="#e2e8f0"/>
  <rect x="20" y="88" width="228" height="52" rx="18" fill="#0f172a"/>
  <rect x="20" y="118" width="228" height="22" fill="#0f172a"/>
  <text x="40" y="110" fill="#ffffff" font-size="13" font-weight="700" font-family="${FONT_STACK}">接続サービス一覧</text>
  <text x="40" y="128" fill="#cbd5e1" font-size="12" font-family="${FONT_STACK}">利用ツール</text>
  ${leftGroups}

  <rect x="1032" y="88" width="228" height="640" rx="18" fill="#ffffff" stroke="#e2e8f0"/>
  <rect x="1048" y="108" width="196" height="168" rx="14" fill="#ecfdf5" stroke="#86efac"/>
  <text x="1068" y="136" fill="#166534" font-size="15" font-weight="700" font-family="${FONT_STACK}">補助ツール</text>
  ${helperItems}
  <rect x="1048" y="292" width="196" height="412" rx="14" fill="#fffbeb" stroke="#fcd34d"/>
  <text x="1068" y="320" fill="#92400e" font-size="15" font-weight="700" font-family="${FONT_STACK}">運用のポイント</text>
  <text x="1068" y="342" fill="#b45309" font-size="13" font-family="${FONT_STACK}">定期実行ジョブ</text>
  ${pointItems}

  <rect x="530" y="96" width="220" height="52" rx="26" fill="#eff6ff" stroke="#93c5fd"/>
  <text x="640" y="118" text-anchor="middle" fill="#1d4ed8" font-size="14" font-weight="700" font-family="${FONT_STACK}">${escapeXml(graphic.owner.title)}</text>
  <text x="640" y="138" text-anchor="middle" fill="#334155" font-size="13" font-family="${FONT_STACK}">${escapeXml(graphic.owner.detail)}</text>
  ${drawVArrow(640, 148, 168, '#2563eb')}

  ${roleBoxes}
  ${drawHArrow(456, 540, 214, '#0f172a')}
  <text x="498" y="204" text-anchor="middle" fill="#0f172a" font-size="11" font-family="${FONT_STACK}">${escapeXml(graphic.arrows.leftToCenter)}</text>
  ${drawHArrow(740, 824, 214, '#ea580c')}
  <text x="782" y="204" text-anchor="middle" fill="#ea580c" font-size="11" font-family="${FONT_STACK}">${escapeXml(graphic.arrows.centerToRight)}</text>
  ${drawHArrow(824, 740, 250, '#2563eb')}
  <text x="782" y="272" text-anchor="middle" fill="#2563eb" font-size="11" font-family="${FONT_STACK}">${escapeXml(graphic.arrows.rightToCenter)}</text>

  ${layers}

  <rect x="0" y="744" width="${SLIDE_WIDTH}" height="56" fill="#ffedd5"/>
  ${svgLines(footerLines, 28, 778, 22, `fill="#9a3412" font-size="16" font-weight="700" font-family="${FONT_STACK}"`)}
  <text x="1252" y="778" text-anchor="end" fill="#9a3412" font-size="14" font-weight="700" font-family="${FONT_STACK}">${escapeXml('@Usagino63（AshikaWorks）')}</text>
</svg>`;
}

async function generateSlidePng(graphic) {
  const svg = buildArchitectureSvg(graphic);
  try {
    return await sharp(Buffer.from(svg)).png().toBuffer();
  } catch (error) {
    console.error('SVGをPNGに変換できませんでした。SVG:');
    console.error(svg);
    throw error;
  }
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

function previewSample() {
  return {
    title: 'AI開発環境の体系図',
    owner: { title: 'オーナー', detail: '指示・最終判断' },
    roles: {
      left: { title: '設計・レビュー役', tools: 'GPT-4o' },
      center: { title: '司令塔・実行役', tools: 'Claude 3.7 Sonnet' },
      right: { title: '実装・開発役', tools: 'Claude Code' },
    },
    arrows: {
      leftToCenter: 'レビュー依頼',
      centerToRight: '実装委託',
      rightToCenter: '結果報告',
    },
    layers: [
      { title: '記録・管理', tools: 'Notion', detail: '仕様書を1箇所に集約', tag: '正本' },
      { title: '共有・連携', tools: 'GitHub Actions', detail: 'PR作成時にESLint実行', tag: '連携' },
      { title: '実行・作業場', tools: 'Vercel', detail: 'main更新で自動公開', tag: '実行' },
    ],
    leftSidebar: [
      { category: '生成AI', tools: ['Claude 3.7 Sonnet', 'Gemini 2.5 Flash', 'GPT-4o'] },
      { category: '開発', tools: ['Claude Code', 'GitHub Actions'] },
      { category: '保管', tools: ['Notion', 'NotebookLM'] },
    ],
    rightSidebar: {
      helpers: ['NotebookLM', 'Figma', 'Slack'],
      points: ['毎日9時に自動実行', 'PR作成時にESLint実行', '.cursorrulesで規約統一'],
    },
    footer: '毎日9時にActionsが動き、人は最終判断だけ行う',
  };
}

async function preview() {
  const graphic = normalizeGraphic(previewSample());
  const outputDir = path.join(__dirname, 'preview');
  fs.mkdirSync(outputDir, { recursive: true });
  const outputPath = path.join(outputDir, 'infographic-architecture.png');
  const imageBuffer = await generateSlidePng(graphic);
  fs.writeFileSync(outputPath, imageBuffer);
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
