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
const SLIDE_HEIGHT = 1500;
const ITEM_COUNT = 12;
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
- すぐ使える具体例を8〜12個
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
図解は1テーマを縦に解説する文章カードではなく、12個のテクニックを一目で見比べられる高密度な図鑑にしてください。
定番のショートカット紹介ではなく、直近で話題の新しい機能・ツール・ワークフローを優先してください。

【禁止事項】
- 「PCショートカット」「Windowsのキー操作」だけの回は作らない
- 12枠の大半をキーボード操作やショートカットにしない
- Excel / スプレッドシート以外のジャンルなのに、Excel関数やWindowsキー操作へ逃げない

【投稿本文のルール】
- 140文字以内（ハッシュタグは1個まで）
- 1行目は「保存必須。知らないと損する〇〇12選まとめ」のように、保存を促す強いフックにする
- 続けて代表的な3〜4個だけを短く紹介する
- 最後に「一覧は画像にまとめました。」と書く
- 12個すべてを本文に並べない
- 数式や長い手順は本文に詰め込まない
- 「意識が大事」「成果が10倍」などの抽象的な精神論は書かない
- 例:
保存必須。知らないと損するClaude活用12選まとめ
役割固定 / 比較表 / 下書き自動化 / 校正指示
一覧は画像にまとめました。 #Claude

【図解データのルール】
- title: 「最新Claude活用術 12選」「Notion自動化 12選」のように、今回のジャンルが分かる大見出し。20文字以内
- items: ちょうど12件
- 各 item.title: 10文字以内。例「役割を固定」「比較表で出す」「下書き自動化」
- 各 item.visualType: 次から内容に合うものを1つ
  - table_change: 表やセルの変化を見せるとき
  - search_box: 検索・抽出・絞り込みのとき
  - bar_chart: 時間・件数・効果の差を見せるとき
  - prompt_diff: ダメな指示と良い指示を比べるとき
  - shortcut_key: どうしてもキー操作を見せるとき
  - status_badge: 状態・判定・完了/未完了を見せるとき
- visualType は table_change / search_box / bar_chart / prompt_diff / status_badge を中心に、最低4種類を混ぜる
- shortcut_key は1画像につき最大2件まで。連続させない。0件でもよい
- beforeLabel / afterLabel: ミニ図解に入れる超短い文字列や数値。各6文字以内。shortcut_key の afterLabel だけは Ctrl+Shift+L のように14文字以内
- catchCopy: 15〜18文字以内のメリット文。例「半日の集計が一瞬で終わる」「100箇所の変更も一瞬」
- 1文字だけ次の行に落ちる長い単語や文は使わない

【出力形式】
次のJSONだけを出力してください。前置き、解説、Markdownのコードフェンスは不要です。

{
  "postText": "投稿するテキスト",
  "graphic": {
    "title": "最新Claude活用術 12選",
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

function normalizeGraphic(graphic) {
  if (!graphic || typeof graphic !== 'object') {
    throw new Error('図解データがありません');
  }

  const items = Array.isArray(graphic.items) ? graphic.items.slice(0, ITEM_COUNT) : [];
  if (items.length !== ITEM_COUNT) {
    throw new Error('図解データの items は12件必要です');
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
  const balanced = items.map((item, index) => {
    if (item.visualType !== 'shortcut_key') return item;
    const prevIsShortcut = index > 0 && items[index - 1].visualType === 'shortcut_key';
    shortcutCount += 1;
    if (shortcutCount <= 2 && !prevIsShortcut) return item;
    return {
      ...item,
      visualType: inferVisualType(`${item.title} ${item.beforeLabel} ${item.afterLabel}`.replace(/ショートカット|Ctrl|Alt|キー/gi, '')),
    };
  });

  const uniqueTypes = new Set(balanced.map((item) => item.visualType));
  if (uniqueTypes.size < 4) {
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
  if (shortcutItems > 2) {
    throw new Error('shortcut_key が多すぎます');
  }

  for (let index = 1; index < graphic.items.length; index += 1) {
    if (
      graphic.items[index].visualType === 'shortcut_key'
      && graphic.items[index - 1].visualType === 'shortcut_key'
    ) {
      throw new Error('shortcut_key が連続しています');
    }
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
    <rect x="${x}" y="${y}" width="108" height="86" rx="10" fill="#ffffff" stroke="${stroke}" stroke-width="2"/>
    <rect x="${x}" y="${y}" width="108" height="22" rx="10" fill="${header}"/>
    <rect x="${x}" y="${y + 12}" width="108" height="10" fill="${header}"/>
    <text x="${x + 54}" y="${y + 16}" text-anchor="middle" fill="#ffffff" font-size="12" font-weight="700" font-family="${FONT_STACK}">${tone === 'after' ? 'After' : 'Before'}</text>
    <rect x="${x + 8}" y="${y + 30}" width="42" height="18" fill="${fill}" stroke="${stroke}"/>
    <rect x="${x + 50}" y="${y + 30}" width="50" height="18" fill="${fill}" stroke="${stroke}"/>
    <rect x="${x + 8}" y="${y + 48}" width="42" height="18" fill="#ffffff" stroke="${stroke}"/>
    <rect x="${x + 50}" y="${y + 48}" width="50" height="18" fill="#ffffff" stroke="${stroke}"/>
    <text x="${x + 54}" y="${y + 80}" text-anchor="middle" fill="#0f172a" font-size="13" font-weight="700" font-family="${FONT_STACK}">${escapeXml(text)}</text>
  `;
}

function drawVisual(item, x, y, width, height) {
  const cx = x + width / 2;
  const cy = y + height / 2;
  const before = shortLabel(item.beforeLabel, 6);
  const after = shortLabel(item.afterLabel, 6);

  if (item.visualType === 'search_box') {
    return `
      <rect x="${x + 16}" y="${y + 18}" width="${width - 32}" height="40" rx="20" fill="#ffffff" stroke="#93c5fd" stroke-width="3"/>
      <circle cx="${x + 40}" cy="${y + 38}" r="8" fill="none" stroke="#1d4ed8" stroke-width="3"/>
      <line x1="${x + 46}" y1="${y + 44}" x2="${x + 54}" y2="${y + 52}" stroke="#1d4ed8" stroke-width="3" stroke-linecap="round"/>
      <text x="${x + 64}" y="${y + 44}" fill="#0f172a" font-size="16" font-weight="700" font-family="${FONT_STACK}">${escapeXml(before)}</text>
      ${drawArrow(cx - 20, y + 82)}
      <rect x="${x + 48}" y="${y + 104}" width="${width - 96}" height="44" rx="12" fill="#ecfdf5" stroke="#34d399" stroke-width="2"/>
      <text x="${cx}" y="${y + 132}" text-anchor="middle" fill="#047857" font-size="18" font-weight="700" font-family="${FONT_STACK}">${escapeXml(after)}</text>
    `;
  }

  if (item.visualType === 'bar_chart') {
    const leftBarX = x + 58;
    const rightBarX = x + width - 112;
    return `
      <line x1="${x + 28}" y1="${y + 132}" x2="${x + width - 28}" y2="${y + 132}" stroke="#cbd5e1" stroke-width="3"/>
      <rect x="${leftBarX}" y="${y + 72}" width="54" height="60" rx="8" fill="#fca5a5"/>
      <rect x="${rightBarX}" y="${y + 28}" width="54" height="104" rx="8" fill="#2563eb"/>
      <text x="${leftBarX + 27}" y="${y + 154}" text-anchor="middle" fill="#b91c1c" font-size="14" font-weight="700" font-family="${FONT_STACK}">${escapeXml(before)}</text>
      <text x="${rightBarX + 27}" y="${y + 154}" text-anchor="middle" fill="#1d4ed8" font-size="14" font-weight="700" font-family="${FONT_STACK}">${escapeXml(after)}</text>
    `;
  }

  if (item.visualType === 'prompt_diff') {
    const boxW = 118;
    return `
      <rect x="${x + 10}" y="${y + 22}" width="${boxW}" height="108" rx="14" fill="#fff1f2" stroke="#fb7185" stroke-width="2"/>
      <text x="${x + 10 + boxW / 2}" y="${y + 46}" text-anchor="middle" fill="#be123c" font-size="13" font-weight="700" font-family="${FONT_STACK}">Before</text>
      <text x="${x + 10 + boxW / 2}" y="${y + 84}" text-anchor="middle" fill="#0f172a" font-size="16" font-weight="700" font-family="${FONT_STACK}">${escapeXml(before)}</text>
      ${drawArrow(cx - 20, cy)}
      <rect x="${x + width - boxW - 10}" y="${y + 22}" width="${boxW}" height="108" rx="14" fill="#eff6ff" stroke="#60a5fa" stroke-width="2"/>
      <text x="${x + width - boxW / 2 - 10}" y="${y + 46}" text-anchor="middle" fill="#1d4ed8" font-size="13" font-weight="700" font-family="${FONT_STACK}">After</text>
      <text x="${x + width - boxW / 2 - 10}" y="${y + 84}" text-anchor="middle" fill="#0f172a" font-size="16" font-weight="700" font-family="${FONT_STACK}">${escapeXml(after)}</text>
    `;
  }

  if (item.visualType === 'shortcut_key') {
    const keys = String(item.afterLabel || item.beforeLabel)
      .split(/[+＋\s]/)
      .map((key) => key.trim())
      .filter(Boolean)
      .slice(0, 3);
    const shown = keys.length ? keys : [after];
    const keyWidth = 62;
    const gap = 14;
    const total = shown.length * keyWidth + (shown.length - 1) * gap;
    const startX = cx - total / 2;
    const keySvg = shown.map((key, index) => {
      const kx = startX + index * (keyWidth + gap);
      return `
        <rect x="${kx}" y="${y + 46}" width="${keyWidth}" height="52" rx="10" fill="#0f172a"/>
        <rect x="${kx + 3}" y="${y + 49}" width="${keyWidth - 6}" height="40" rx="8" fill="#1e293b"/>
        <text x="${kx + keyWidth / 2}" y="${y + 75}" text-anchor="middle" fill="#ffffff" font-size="15" font-weight="700" font-family="${FONT_STACK}">${escapeXml(shortLabel(key, 5))}</text>
        ${index < shown.length - 1 ? `<text x="${kx + keyWidth + 7}" y="${y + 76}" text-anchor="middle" fill="#f97316" font-size="18" font-weight="700" font-family="${FONT_STACK}">+</text>` : ''}
      `;
    }).join('');
    return `
      <text x="${cx}" y="${y + 28}" text-anchor="middle" fill="#64748b" font-size="14" font-family="${FONT_STACK}">${escapeXml(before)}</text>
      ${keySvg}
      <text x="${cx}" y="${y + 128}" text-anchor="middle" fill="#1d4ed8" font-size="15" font-weight="700" font-family="${FONT_STACK}">${escapeXml(item.afterLabel)}</text>
    `;
  }

  if (item.visualType === 'status_badge') {
    return `
      <rect x="${x + 12}" y="${y + 52}" width="118" height="52" rx="26" fill="#fee2e2"/>
      <circle cx="${x + 34}" cy="${y + 78}" r="10" fill="#ef4444"/>
      <text x="${x + 78}" y="${y + 84}" text-anchor="middle" fill="#b91c1c" font-size="15" font-weight="700" font-family="${FONT_STACK}">${escapeXml(before)}</text>
      ${drawArrow(cx - 20, y + 78)}
      <rect x="${x + width - 130}" y="${y + 52}" width="118" height="52" rx="26" fill="#dcfce7"/>
      <circle cx="${x + width - 108}" cy="${y + 78}" r="10" fill="#16a34a"/>
      <text x="${x + width - 64}" y="${y + 84}" text-anchor="middle" fill="#166534" font-size="15" font-weight="700" font-family="${FONT_STACK}">${escapeXml(after)}</text>
    `;
  }

  return `
    ${drawMiniTable(x + 18, y + 28, before, 'before')}
    ${drawArrow(cx - 20, y + 70)}
    ${drawMiniTable(x + width - 126, y + 28, after, 'after')}
  `;
}

function buildCheatsheetSvg(graphic) {
  const titleLines = wrapLine(graphic.title, 18);
  const gridTop = 156;
  const gridLeft = 24;
  const gapX = 12;
  const gapY = 12;
  const cols = 3;
  const cardWidth = Math.floor((SLIDE_WIDTH - gridLeft * 2 - gapX * (cols - 1)) / cols);
  const cardHeight = 318;
  const accents = ['#2563eb', '#f97316', '#dc2626', '#0f766e', '#7c3aed', '#0369a1', '#c2410c', '#1d4ed8', '#be123c', '#047857', '#6d28d9', '#0e7490'];

  const cards = graphic.items.map((item, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    const x = gridLeft + col * (cardWidth + gapX);
    const y = gridTop + row * (cardHeight + gapY);
    const accent = accents[index];
    const catchLines = wrapLine(item.catchCopy, 14);
    const numLabel = String(item.num).padStart(2, '0');
    return `
      <rect x="${x}" y="${y}" width="${cardWidth}" height="${cardHeight}" rx="18" fill="#ffffff" stroke="#e2e8f0" stroke-width="2"/>
      <rect x="${x}" y="${y}" width="8" height="${cardHeight}" rx="4" fill="${accent}"/>
      <rect x="${x + 20}" y="${y + 16}" width="42" height="28" rx="14" fill="${accent}"/>
      <text x="${x + 41}" y="${y + 36}" text-anchor="middle" fill="#ffffff" font-size="14" font-weight="700" font-family="${FONT_STACK}">${numLabel}</text>
      <text x="${x + 70}" y="${y + 36}" fill="#0f172a" font-size="20" font-weight="700" font-family="${FONT_STACK}">${escapeXml(item.title)}</text>
      ${drawVisual(item, x + 12, y + 50, cardWidth - 24, 190)}
      ${svgLines(catchLines, x + 22, y + 268, 22, `fill="#334155" font-size="16" font-weight="700" font-family="${FONT_STACK}"`)}
    `;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" viewBox="0 0 ${SLIDE_WIDTH} ${SLIDE_HEIGHT}">
  <rect width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" fill="#f8fafc"/>
  <rect x="0" y="0" width="${SLIDE_WIDTH}" height="136" fill="#0f172a"/>
  <rect x="0" y="136" width="${SLIDE_WIDTH}" height="8" fill="#f97316"/>
  <text x="32" y="46" fill="#fdba74" font-size="18" font-weight="700" font-family="${FONT_STACK}">保存版チートシート</text>
  ${svgLines(titleLines, 32, 100, 36, `fill="#ffffff" font-size="34" font-weight="700" font-family="${FONT_STACK}"`)}
  ${cards}
  <text x="1168" y="1480" text-anchor="end" fill="#64748b" font-size="18" font-weight="700" font-family="${FONT_STACK}">${escapeXml('@Usagino63（AshikaWorks）')}</text>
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
    title: '時短できるExcelテク 12選',
    items: [
      { title: '重複の削除', visualType: 'table_change', beforeLabel: '重複あり', afterLabel: '一意', catchCopy: '同じ行を一瞬で消せる' },
      { title: 'XLOOKUP', visualType: 'search_box', beforeLabel: '商品ID', afterLabel: '単価表示', catchCopy: '隣の列をすぐ取り出せる' },
      { title: '条件付き集計', visualType: 'bar_chart', beforeLabel: '手作業', afterLabel: '関数', catchCopy: '半日の集計が一瞬で終わる' },
      { title: '指示の具体化', visualType: 'prompt_diff', beforeLabel: '要約して', afterLabel: '3行で', catchCopy: '欲しい形で答えが返る' },
      { title: 'フィルター', visualType: 'shortcut_key', beforeLabel: '一覧操作', afterLabel: 'Ctrl+Shift+L', catchCopy: '絞り込みを一瞬で出せる' },
      { title: '入力規則', visualType: 'status_badge', beforeLabel: '自由入力', afterLabel: '選択式', catchCopy: '表記ゆれを最初から防ぐ' },
      { title: '空白行削除', visualType: 'table_change', beforeLabel: '空白あり', afterLabel: '詰める', catchCopy: '抜けた行をまとめて消す' },
      { title: '部分一致検索', visualType: 'search_box', beforeLabel: '東京', afterLabel: '該当行', catchCopy: 'あいまい検索ですぐ出る' },
      { title: '作業時間比較', visualType: 'bar_chart', beforeLabel: '30分', afterLabel: '3分', catchCopy: '同じ集計が短時間で終わる' },
      { title: '出力形式指定', visualType: 'prompt_diff', beforeLabel: '書いて', afterLabel: '表で', catchCopy: '欲しい形で結果が返る' },
      { title: '置換の確認', visualType: 'status_badge', beforeLabel: '未確認', afterLabel: '反映済', catchCopy: '直し漏れをその場で防ぐ' },
      { title: 'ウィンドウ枠', visualType: 'table_change', beforeLabel: '見出し消', afterLabel: '固定', catchCopy: '長い表でも項目が見える' },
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
