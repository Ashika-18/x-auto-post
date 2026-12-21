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
const FONT_STACK = "'Noto Sans CJK JP', 'Noto Sans JP', sans-serif";
const VISUAL_TYPES = [
  'table_change',
  'search_box',
  'bar_chart',
  'prompt_diff',
  'shortcut_key',
  'status_badge',
];
const GENRES = [
  {
    id: 'ai_prompt',
    label: '生成AI（ChatGPT / Claude / Gemini）の最新神プロンプト・活用術',
    searchQuery: 'ChatGPT Claude Gemini 最新 プロンプト 活用術 話題',
  },
  {
    id: 'web_design',
    label: 'Web制作・デザイン・UI/UXの現場で使える小技・便利ツール',
    searchQuery: 'Web制作 デザイン UI UX 便利ツール 最新 話題',
  },
  {
    id: 'workspace',
    label: 'Notion / Slack / Google Workspace などの業務効率化・自動化',
    searchQuery: 'Notion Slack Google Workspace 業務効率化 自動化 最新',
  },
  {
    id: 'ai_agent',
    label: 'AIエージェント・最新テクノロジーのトレンド解説',
    searchQuery: 'AIエージェント 最新テクノロジー トレンド 話題',
  },
  {
    id: 'excel',
    label: 'Excel / スプレッドシートの関数・時短テクニック',
    searchQuery: 'Excel スプレッドシート 新機能 関数 時短 最新',
  },
];
const BANNED_TOPIC_PATTERN = /PCショートカット|Windowsのキー操作|ショートカットキーだけ|Windowsショートカット|キーボードショートカット集/i;

function selectGenre(now = new Date()) {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const dayNumber = Math.floor(Date.UTC(
    jst.getUTCFullYear(),
    jst.getUTCMonth(),
    jst.getUTCDate(),
  ) / 86400000);
  const mainGenres = GENRES.filter((genre) => genre.id !== 'excel');
  if (dayNumber % 6 === 5) {
    return GENRES.find((genre) => genre.id === 'excel');
  }
  return mainGenres[dayNumber % mainGenres.length];
}

async function fetchTrendNotes(genre) {
  const prompt = `
Google検索を使って、直近でXやWebで話題・バズっている「${genre.label}」のネタを調べてください。
検索の起点: ${genre.searchQuery}

定番の操作説明より、今話題の新しい機能・ツール・ワークフローを優先してください。
PCショートカットやWindowsのキー操作だけの話題は除外してください。

出力は次の短いメモだけにしてください。
- 話題の機能・ツール名
- 何が新しいか
- すぐ使える具体例を3〜6個
`;

  let lastError;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const response = await getAi().models.generateContent({
        model: 'gemini-3.5-flash-lite',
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
    }
  }

  console.error('トレンド検索を使えなかったため、指定ジャンルだけで生成します:', lastError && lastError.message);
  return '検索結果なし。指定ジャンルの中で、定番すぎない新しい機能・ツール・ワークフローを優先すること。';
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

投稿本文と、保存版チートシート用の図解データを作ってください。
図解は1テーマを縦に解説する文章カードではなく、6つのテクニックを一目で見比べられる図鑑にしてください。
定番のショートカット紹介ではなく、直近で話題の新しい機能・ツール・ワークフローを優先してください。

【禁止事項】
- 「PCショートカット」「Windowsのキー操作」だけの回は作らない
- 6枠すべてをキーボード操作やショートカットにしない
- Excel / スプレッドシート以外のジャンルなのに、Excel関数やWindowsキー操作へ逃げない

【投稿本文のルール】
- 140文字以内（ハッシュタグは1個まで）
- 1行目は「保存必須。今日から使える〇〇6選まとめ」のように、保存を促すフックにする
- 続けて6つの概要を短く並べる
- 最後に「詳細は画像にまとめました。」と書く
- 数式や長い手順は本文に詰め込まない
- 「意識が大事」「成果が10倍」などの抽象的な精神論は書かない
- 例:
保存必須。今日から使えるClaude活用6選まとめ
役割指定 / 出力形式 / 比較表 / 下書き / 校正 / 要約
詳細は画像にまとめました。 #Claude

【図解データのルール】
- title: 「最新Claude活用術 6選」「Notion自動化 6選」のように、今回のジャンルが分かる大見出し。18文字以内
- items: ちょうど6件
- 各 item.title: 8文字以内。例「役割を固定」「比較表で出す」「下書き自動化」
- 各 item.visualType: 次から内容に合うものを1つ
  - table_change: 表やセルの変化を見せるとき
  - search_box: 検索・抽出・絞り込みのとき
  - bar_chart: 時間・件数・効果の差を見せるとき
  - prompt_diff: ダメな指示と良い指示を比べるとき
  - shortcut_key: どうしてもキー操作を1つだけ見せるとき
  - status_badge: 状態・判定・完了/未完了を見せるとき
- visualType は table_change / search_box / bar_chart / prompt_diff / status_badge を中心に、最低3種類を混ぜる
- shortcut_key は1画像につき最大1件まで。0件でもよい
- beforeLabel / afterLabel: ミニ図解に入れる超短い文字列や数値。各6文字以内。shortcut_key の afterLabel だけは Ctrl+Shift+L のように14文字以内
- catchCopy: 20文字前後のメリット文。例「半日の集計が一瞬で終わる」「100箇所の変更も一瞬」
- 1文字だけ次の行に落ちる長い単語や文は使わない

【出力形式】
次のJSONだけを出力してください。前置き、解説、Markdownのコードフェンスは不要です。

{
  "postText": "投稿するテキスト",
  "graphic": {
    "title": "最新Claude活用術 6選",
    "items": [
      {
        "title": "役割を固定",
        "visualType": "prompt_diff",
        "beforeLabel": "要約して",
        "afterLabel": "編集者で",
        "catchCopy": "欲しい視点で答えが返る"
      }
    ]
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
  assertTopicAllowed(postText, graphic);
  return { postText, graphic };
}

function normalizeGraphic(graphic) {
  if (!graphic || typeof graphic !== 'object') {
    throw new Error('図解データがありません');
  }

  const items = Array.isArray(graphic.items) ? graphic.items.slice(0, 6) : [];
  if (items.length !== 6) {
    throw new Error('図解データの items は6件必要です');
  }

  const normalizedItems = items.map((item, index) => {
    const title = clipText(item.title);
    const beforeLabel = clipText(item.beforeLabel);
    const afterLabel = clipText(item.afterLabel);
    return {
      num: index + 1,
      title,
      visualType: VISUAL_TYPES.includes(item.visualType)
        ? item.visualType
        : inferVisualType(`${title} ${beforeLabel} ${afterLabel}`),
      beforeLabel,
      afterLabel,
      catchCopy: clipText(item.catchCopy),
    };
  });

  return {
    title: clipText(graphic.title),
    items: rebalanceVisualTypes(normalizedItems),
  };
}

function rebalanceVisualTypes(items) {
  let shortcutCount = 0;
  const balanced = items.map((item) => {
    if (item.visualType !== 'shortcut_key') return item;
    shortcutCount += 1;
    if (shortcutCount <= 1) return item;
    return {
      ...item,
      visualType: inferVisualType(`${item.title} ${item.beforeLabel} ${item.afterLabel}`.replace(/ショートカット|Ctrl|Alt|キー/gi, '')),
    };
  });

  const uniqueTypes = new Set(balanced.map((item) => item.visualType));
  if (uniqueTypes.size < 3) {
    throw new Error('visualType の種類が不足しています');
  }
  return balanced;
}

function assertTopicAllowed(postText, graphic) {
  const combined = [
    postText,
    graphic.title,
    ...graphic.items.flatMap((item) => [item.title, item.beforeLabel, item.afterLabel, item.catchCopy]),
  ].join(' ');

  if (BANNED_TOPIC_PATTERN.test(combined)) {
    throw new Error('禁止テーマ（PCショートカット / Windowsのキー操作）が含まれています');
  }

  const shortcutItems = graphic.items.filter((item) => item.visualType === 'shortcut_key').length;
  if (shortcutItems > 1) {
    throw new Error('shortcut_key が多すぎます');
  }
}

function clipText(value) {
  const text = String(value || '').trim();
  if (!text) {
    throw new Error('図解データに空の項目があります');
  }
  return text;
}

function inferVisualType(text) {
  const value = String(text || '');
  if (/検索|抽出|絞り|XLOOKUP|VLOOKUP|フィルタ/i.test(value)) return 'search_box';
  if (/時間|件|効果|比較|速い|短縮/.test(value)) return 'bar_chart';
  if (/プロンプト|指示|要約|依頼/.test(value)) return 'prompt_diff';
  if (/完了|状態|判定|OK|未/.test(value)) return 'status_badge';
  return 'table_change';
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
  const tokens = String(text || '').match(/[A-Za-z0-9]+(?:[._'+-][A-Za-z0-9]+)*|\s+|[^A-Za-z0-9\s]/g) || [];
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

  if (lines.length >= 2 && textLength(lines[lines.length - 1]) === 1) {
    const prev = [...lines[lines.length - 2]];
    if (prev.length > 2) {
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

function shortLabel(value, maxChars) {
  const chars = [...String(value || '')];
  return chars.slice(0, maxChars).join('');
}

function drawArrow(x, y) {
  return `
    <path d="M${x} ${y} L${x + 28} ${y}" stroke="#f97316" stroke-width="5" fill="none" stroke-linecap="round"/>
    <polygon points="${x + 28},${y - 8} ${x + 42},${y} ${x + 28},${y + 8}" fill="#f97316"/>
  `;
}

function drawMiniTable(x, y, label, tone) {
  const header = tone === 'after' ? '#1d4ed8' : '#94a3b8';
  const fill = tone === 'after' ? '#dbeafe' : '#fee2e2';
  const stroke = tone === 'after' ? '#93c5fd' : '#fecaca';
  const text = shortLabel(label, 6);
  return `
    <rect x="${x}" y="${y}" width="132" height="92" rx="10" fill="#ffffff" stroke="${stroke}" stroke-width="2"/>
    <rect x="${x}" y="${y}" width="132" height="24" rx="10" fill="${header}"/>
    <rect x="${x}" y="${y + 14}" width="132" height="10" fill="${header}"/>
    <text x="${x + 66}" y="${y + 17}" text-anchor="middle" fill="#ffffff" font-size="13" font-weight="700" font-family="${FONT_STACK}">${tone === 'after' ? 'After' : 'Before'}</text>
    <rect x="${x + 10}" y="${y + 34}" width="52" height="22" fill="${fill}" stroke="${stroke}"/>
    <rect x="${x + 62}" y="${y + 34}" width="60" height="22" fill="${fill}" stroke="${stroke}"/>
    <rect x="${x + 10}" y="${y + 56}" width="52" height="22" fill="#ffffff" stroke="${stroke}"/>
    <rect x="${x + 62}" y="${y + 56}" width="60" height="22" fill="#ffffff" stroke="${stroke}"/>
    <text x="${x + 66}" y="${y + 86}" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="700" font-family="${FONT_STACK}">${escapeXml(text)}</text>
  `;
}

function drawVisual(item, x, y, width, height) {
  const cx = x + width / 2;
  const cy = y + height / 2;
  const before = shortLabel(item.beforeLabel, 6);
  const after = shortLabel(item.afterLabel, 6);

  if (item.visualType === 'search_box') {
    return `
      <rect x="${x + 24}" y="${y + 28}" width="${width - 48}" height="46" rx="23" fill="#ffffff" stroke="#93c5fd" stroke-width="3"/>
      <circle cx="${x + 52}" cy="${y + 51}" r="10" fill="none" stroke="#1d4ed8" stroke-width="3"/>
      <line x1="${x + 59}" y1="${y + 58}" x2="${x + 68}" y2="${y + 67}" stroke="#1d4ed8" stroke-width="3" stroke-linecap="round"/>
      <text x="${x + 82}" y="${y + 57}" fill="#0f172a" font-size="18" font-weight="700" font-family="${FONT_STACK}">${escapeXml(before)}</text>
      ${drawArrow(cx - 20, y + 104)}
      <rect x="${x + 70}" y="${y + 128}" width="${width - 140}" height="52" rx="12" fill="#ecfdf5" stroke="#34d399" stroke-width="2"/>
      <text x="${cx}" y="${y + 161}" text-anchor="middle" fill="#047857" font-size="20" font-weight="700" font-family="${FONT_STACK}">${escapeXml(after)}</text>
    `;
  }

  if (item.visualType === 'bar_chart') {
    return `
      <line x1="${x + 48}" y1="${y + 168}" x2="${x + width - 48}" y2="${y + 168}" stroke="#cbd5e1" stroke-width="3"/>
      <rect x="${x + 90}" y="${y + 88}" width="70" height="80" rx="8" fill="#fca5a5"/>
      <rect x="${x + width - 160}" y="${y + 36}" width="70" height="132" rx="8" fill="#2563eb"/>
      <text x="${x + 125}" y="${y + 196}" text-anchor="middle" fill="#b91c1c" font-size="16" font-weight="700" font-family="${FONT_STACK}">${escapeXml(before)}</text>
      <text x="${x + width - 125}" y="${y + 196}" text-anchor="middle" fill="#1d4ed8" font-size="16" font-weight="700" font-family="${FONT_STACK}">${escapeXml(after)}</text>
    `;
  }

  if (item.visualType === 'prompt_diff') {
    return `
      <rect x="${x + 18}" y="${y + 28}" width="168" height="120" rx="14" fill="#fff1f2" stroke="#fb7185" stroke-width="2"/>
      <text x="${x + 102}" y="${y + 54}" text-anchor="middle" fill="#be123c" font-size="14" font-weight="700" font-family="${FONT_STACK}">Before</text>
      <text x="${x + 102}" y="${y + 96}" text-anchor="middle" fill="#0f172a" font-size="18" font-weight="700" font-family="${FONT_STACK}">${escapeXml(before)}</text>
      ${drawArrow(cx - 20, cy)}
      <rect x="${x + width - 186}" y="${y + 28}" width="168" height="120" rx="14" fill="#eff6ff" stroke="#60a5fa" stroke-width="2"/>
      <text x="${x + width - 102}" y="${y + 54}" text-anchor="middle" fill="#1d4ed8" font-size="14" font-weight="700" font-family="${FONT_STACK}">After</text>
      <text x="${x + width - 102}" y="${y + 96}" text-anchor="middle" fill="#0f172a" font-size="18" font-weight="700" font-family="${FONT_STACK}">${escapeXml(after)}</text>
    `;
  }

  if (item.visualType === 'shortcut_key') {
    const keys = String(item.afterLabel || item.beforeLabel)
      .split(/[+＋\s]/)
      .map((key) => key.trim())
      .filter(Boolean)
      .slice(0, 3);
    const shown = keys.length ? keys : [after];
    const keyWidth = 78;
    const gap = 18;
    const total = shown.length * keyWidth + (shown.length - 1) * gap;
    const startX = cx - total / 2;
    const keySvg = shown.map((key, index) => {
      const kx = startX + index * (keyWidth + gap);
      return `
        <rect x="${kx}" y="${y + 58}" width="${keyWidth}" height="64" rx="12" fill="#0f172a"/>
        <rect x="${kx + 4}" y="${y + 62}" width="${keyWidth - 8}" height="48" rx="10" fill="#1e293b"/>
        <text x="${kx + keyWidth / 2}" y="${y + 94}" text-anchor="middle" fill="#ffffff" font-size="18" font-weight="700" font-family="${FONT_STACK}">${escapeXml(shortLabel(key, 5))}</text>
        ${index < shown.length - 1 ? `<text x="${kx + keyWidth + 9}" y="${y + 96}" text-anchor="middle" fill="#f97316" font-size="22" font-weight="700" font-family="${FONT_STACK}">+</text>` : ''}
      `;
    }).join('');
    return `
      <text x="${cx}" y="${y + 40}" text-anchor="middle" fill="#64748b" font-size="16" font-family="${FONT_STACK}">${escapeXml(before)}</text>
      ${keySvg}
      <text x="${cx}" y="${y + 160}" text-anchor="middle" fill="#1d4ed8" font-size="18" font-weight="700" font-family="${FONT_STACK}">${escapeXml(item.afterLabel)}</text>
    `;
  }

  if (item.visualType === 'status_badge') {
    return `
      <rect x="${x + 36}" y="${y + 58}" width="150" height="64" rx="32" fill="#fee2e2"/>
      <circle cx="${x + 68}" cy="${y + 90}" r="12" fill="#ef4444"/>
      <text x="${x + 118}" y="${y + 97}" text-anchor="middle" fill="#b91c1c" font-size="18" font-weight="700" font-family="${FONT_STACK}">${escapeXml(before)}</text>
      ${drawArrow(cx - 20, y + 90)}
      <rect x="${x + width - 186}" y="${y + 58}" width="150" height="64" rx="32" fill="#dcfce7"/>
      <circle cx="${x + width - 154}" cy="${y + 90}" r="12" fill="#16a34a"/>
      <text x="${x + width - 104}" y="${y + 97}" text-anchor="middle" fill="#166534" font-size="18" font-weight="700" font-family="${FONT_STACK}">${escapeXml(after)}</text>
    `;
  }

  return `
    ${drawMiniTable(x + 28, y + 36, before, 'before')}
    ${drawArrow(cx - 20, y + 82)}
    ${drawMiniTable(x + width - 160, y + 36, after, 'after')}
  `;
}

function buildCheatsheetSvg(graphic) {
  const titleLines = wrapLine(graphic.title, 16);
  const gridTop = 168;
  const gridLeft = 36;
  const gapX = 18;
  const gapY = 16;
  const cardWidth = Math.floor((SLIDE_WIDTH - gridLeft * 2 - gapX) / 2);
  const cardHeight = 360;
  const accents = ['#2563eb', '#f97316', '#dc2626', '#0f766e', '#7c3aed', '#0369a1'];

  const cards = graphic.items.map((item, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const x = gridLeft + col * (cardWidth + gapX);
    const y = gridTop + row * (cardHeight + gapY);
    const accent = accents[index];
    const catchLines = wrapLine(item.catchCopy, 16);
    return `
      <rect x="${x}" y="${y}" width="${cardWidth}" height="${cardHeight}" rx="22" fill="#ffffff" stroke="#e2e8f0" stroke-width="2"/>
      <rect x="${x}" y="${y}" width="10" height="${cardHeight}" rx="5" fill="${accent}"/>
      <circle cx="${x + 42}" cy="${y + 36}" r="18" fill="${accent}"/>
      <text x="${x + 42}" y="${y + 42}" text-anchor="middle" fill="#ffffff" font-size="18" font-weight="700" font-family="${FONT_STACK}">${item.num}</text>
      <text x="${x + 70}" y="${y + 43}" fill="#0f172a" font-size="24" font-weight="700" font-family="${FONT_STACK}">${escapeXml(item.title)}</text>
      ${drawVisual(item, x + 16, y + 58, cardWidth - 32, 210)}
      ${svgLines(catchLines, x + 28, y + 300, 26, `fill="#334155" font-size="20" font-weight="700" font-family="${FONT_STACK}"`)}
    `;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" viewBox="0 0 ${SLIDE_WIDTH} ${SLIDE_HEIGHT}">
  <rect width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" fill="#f8fafc"/>
  <rect x="0" y="0" width="${SLIDE_WIDTH}" height="148" fill="#0f172a"/>
  <rect x="0" y="148" width="${SLIDE_WIDTH}" height="8" fill="#f97316"/>
  <text x="40" y="52" fill="#fdba74" font-size="18" font-weight="700" font-family="${FONT_STACK}">保存版チートシート</text>
  ${svgLines(titleLines, 40, 108, 40, `fill="#ffffff" font-size="36" font-weight="700" font-family="${FONT_STACK}"`)}
  ${cards}
  <text x="1040" y="1328" text-anchor="end" fill="#64748b" font-size="18" font-weight="700" font-family="${FONT_STACK}">${escapeXml('@Usagino63（AshikaWorks）')}</text>
</svg>`;
}

async function generateSlidePng(graphic) {
  const svg = buildCheatsheetSvg(graphic);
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
    title: '時短できるExcelテク 6選',
    items: [
      {
        title: '重複の削除',
        visualType: 'table_change',
        beforeLabel: '重複あり',
        afterLabel: '一意',
        catchCopy: '同じ行を一瞬で消せる',
      },
      {
        title: 'XLOOKUP',
        visualType: 'search_box',
        beforeLabel: '商品ID',
        afterLabel: '単価表示',
        catchCopy: '隣の列をすぐ取り出せる',
      },
      {
        title: '条件付き集計',
        visualType: 'bar_chart',
        beforeLabel: '手作業',
        afterLabel: '関数',
        catchCopy: '半日の集計が一瞬で終わる',
      },
      {
        title: '指示の具体化',
        visualType: 'prompt_diff',
        beforeLabel: '要約して',
        afterLabel: '3行で',
        catchCopy: '欲しい形で答えが返る',
      },
      {
        title: 'フィルター',
        visualType: 'shortcut_key',
        beforeLabel: '一覧操作',
        afterLabel: 'Ctrl+Shift+L',
        catchCopy: '絞り込みを一瞬で出せる',
      },
      {
        title: '入力規則',
        visualType: 'status_badge',
        beforeLabel: '自由入力',
        afterLabel: '選択式',
        catchCopy: '表記ゆれを最初から防ぐ',
      },
    ],
  };
}

async function preview() {
  const graphic = normalizeGraphic(previewSample());
  const outputDir = path.join(__dirname, 'preview');
  fs.mkdirSync(outputDir, { recursive: true });
  const outputPath = path.join(outputDir, 'infographic-cheatsheet.png');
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
