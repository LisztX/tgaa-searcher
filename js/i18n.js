export const STRINGS = {
  zh: {
    title: '剧情档案库',
    subtitle: '文本检索 · 时间线 · 角色台词 · 证物',
    importJson: '导入 JSON',
    loadDefault: '加载默认数据',
    dataStatus: '未加载数据',
    dataLoaded: '{chapters} 章 · {characters} 角色 · {scenes} 场景 · {evidence} 证物',
    modePlot: '剧情模式',
    modeTimeline: '时间线模式',
    modeSearch: '检索中心',
    modeEvidence: '证物列表',
    chapter: '章节',
    timelineHint: '按故事内时间顺序浏览（第一年 11 月 → 第二年各月）',
    year1: '第一年',
    year2: '第二年',
    searchHint: '角色与关键词可单独或组合使用（组合时为 AND）',
    characterOptional: '角色（可选）',
    allCharacters: '全部角色…',
    keywordOptional: '关键词（可选）',
    keywordPlaceholder: '如 gun、koban、证物名…',
    search: '检索',
    searchResults: '检索结果',
    backToReader: '返回阅读',
    jumpToSource: '跳转到原文',
    noResults: '未找到匹配结果。',
    totalResults: '共 {n} 条',
    paginationRange: '第 {start}–{end} 条，共 {total} 条',
    firstPage: '首页',
    prevPage: '上一页',
    nextPage: '下一页',
    lastPage: '末页',
    propEvent: '证物事件',
    scene: '场景',
    needSearchInput: '请至少选择角色或输入关键词。',
    loadFailed: '加载默认数据失败，请先运行 scripts/parse_transcripts.py。',
    parseFailed: 'JSON 文件解析失败，请检查格式。',
    noData: '暂无数据，请导入 JSON 或点击右上角「加载默认数据」。',
    evidenceHint: '本章出现的全部证物及其加入、使用记录',
    evidenceChapter: '查看章节',
    evidenceEmpty: '本章未检测到证物记录。',
    evidenceNone: '暂无证物数据，请重新运行解析脚本。',
    evtInventory: '初始携带 / 检视',
    evtAdded: '加入法庭记录',
    evtUpdated: '记录更新',
    evtUsed: '出示 / 使用',
    evidenceEvents: '事件记录',
    langSwitch: 'EN',
  },
  en: {
    title: 'Story Archive',
    subtitle: 'Search · Timeline · Dialogue · Evidence',
    importJson: 'Import JSON',
    loadDefault: 'Load Default',
    dataStatus: 'No data loaded',
    dataLoaded: '{chapters} ch. · {characters} chars · {scenes} scenes · {evidence} evidence',
    modePlot: 'Plot Mode',
    modeTimeline: 'Timeline',
    modeSearch: 'Search',
    modeEvidence: 'Evidence',
    chapter: 'Chapter',
    timelineHint: 'Story chronology (Year 1 Nov → Year 2 months)',
    year1: 'Year 1',
    year2: 'Year 2',
    searchHint: 'Use character and/or keyword (combined = AND)',
    characterOptional: 'Character (optional)',
    allCharacters: 'All characters…',
    keywordOptional: 'Keyword (optional)',
    keywordPlaceholder: 'e.g. gun, koban, evidence name…',
    search: 'Search',
    searchResults: 'Search Results',
    backToReader: 'Back to Reader',
    jumpToSource: 'Jump to source',
    noResults: 'No matches found.',
    totalResults: '{n} results',
    paginationRange: '{start}–{end} of {total}',
    firstPage: 'First',
    prevPage: 'Prev',
    nextPage: 'Next',
    lastPage: 'Last',
    propEvent: 'Evidence Event',
    scene: 'Scene',
    needSearchInput: 'Select a character or enter a keyword.',
    loadFailed: 'Failed to load default data. Run scripts/parse_transcripts.py first.',
    parseFailed: 'Invalid JSON file.',
    noData: 'No data yet. Import JSON or click Load Default (top right).',
    evidenceHint: 'All evidence in this chapter — acquired, updated, and used',
    evidenceChapter: 'Chapter',
    evidenceEmpty: 'No evidence found in this chapter.',
    evidenceNone: 'No evidence data. Re-run the parser script.',
    evtInventory: 'Starting / Examined',
    evtAdded: 'Added to Court Record',
    evtUpdated: 'Record Updated',
    evtUsed: 'Presented / Used',
    evidenceEvents: 'Event log',
    langSwitch: '中',
  },
};

let currentLang = localStorage.getItem('story-archive-lang') || 'zh';

export function getLang() {
  return currentLang;
}

export function setLang(lang) {
  currentLang = lang;
  localStorage.setItem('story-archive-lang', lang);
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
}

export function t(key, vars = {}) {
  let str = STRINGS[currentLang]?.[key] ?? STRINGS.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) {
    str = str.replace(`{${k}}`, String(v));
  }
  return str;
}

export function eventTypeLabel(type) {
  const map = {
    inventory: 'evtInventory',
    added: 'evtAdded',
    updated: 'evtUpdated',
    used: 'evtUsed',
  };
  return t(map[type] || type);
}
