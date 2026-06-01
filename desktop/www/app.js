// KeyGenius Pro v2 - God Mode Standalone Keyword Research Tool
// All 20 features - runs entirely in browser/WebView, no backend needed

// ============ STORAGE (IndexedDB) ============
const DB_NAME = 'keygenius_pro';
const DB_VERSION = 2;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('projects')) {
        db.createObjectStore('projects', { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains('keywords')) {
        const store = db.createObjectStore('keywords', { keyPath: 'id', autoIncrement: true });
        store.createIndex('project_id', 'project_id');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbGetAll(storeName) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbAdd(storeName, item) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).add(item);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbPut(storeName, item) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).put(item);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbDelete(storeName, id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function getKeywordsByProject(projectId) {
  const all = await dbGetAll('keywords');
  return all.filter(k => k.project_id === projectId);
}

// ============ KEYWORD SCRAPERS ============
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz'.split('');

async function scrapeGoogleAutocomplete(query, region = 'com') {
  try {
    const url = `https://suggestqueries.google.com/complete/search?client=chrome&q=${encodeURIComponent(query)}&gl=${region}`;
    const resp = await fetch(url, { mode: 'cors' });
    const text = await resp.text();
    try {
      const data = JSON.parse(text);
      if (Array.isArray(data) && data.length > 1) return data[1].filter(s => typeof s === 'string');
    } catch (_) {
      const match = text.match(/\((.+)\)/s);
      if (match) {
        const data = JSON.parse(match[1]);
        if (Array.isArray(data) && data.length > 1) return data[1].filter(s => typeof s === 'string');
      }
    }
    return [];
  } catch (e) { return []; }
}

async function scrapeGoogleAutocompleteXML(query, region = 'com') {
  try {
    const url = `https://www.google.com/complete/search?output=toolbar&q=${encodeURIComponent(query)}&gl=${region}`;
    const resp = await fetch(url);
    const text = await resp.text();
    const suggestions = [];
    const regex = /data="([^"]+)"/g;
    let m;
    while ((m = regex.exec(text)) !== null) suggestions.push(m[1]);
    return suggestions;
  } catch (e) { return []; }
}

async function scrapeYouTubeAutocomplete(query) {
  try {
    const url = `https://suggestqueries-clients6.youtube.com/complete/search?client=firefox&q=${encodeURIComponent(query)}&ds=yt`;
    const resp = await fetch(url);
    const text = await resp.text();
    try {
      const data = JSON.parse(text);
      if (Array.isArray(data) && data.length > 1) return data[1].filter(s => typeof s === 'string');
    } catch (_) {
      const match = text.match(/\((.+)\)/s);
      if (match) {
        const data = JSON.parse(match[1]);
        if (Array.isArray(data) && data.length > 1) return data[1].map(item => Array.isArray(item) ? item[0] : item).filter(s => typeof s === 'string');
      }
    }
    return [];
  } catch (e) { return []; }
}

async function scrapeBingAutocomplete(query) {
  try {
    const url = `https://api.bing.com/osjson.aspx?query=${encodeURIComponent(query)}`;
    const resp = await fetch(url);
    const text = await resp.text();
    try {
      const data = JSON.parse(text);
      if (Array.isArray(data) && data.length > 1) return data[1];
    } catch (_) {}
    return [];
  } catch (e) { return []; }
}

function generateIdeas(seed) {
  const prefixes = ['best', 'top', 'how to', 'what is', 'why', 'when', 'where', 'who', 'which',
    'can', 'does', 'is', 'are', 'will', 'should', 'vs', 'versus', 'or', 'and',
    'for beginners', 'for students', 'free', 'online', 'near me', 'in 2026', 'tips', 'guide'];
  const suffixes = ['tips', 'tricks', 'guide', 'tutorial', 'course', 'pdf', 'download',
    'online', 'free', 'best', 'review', 'syllabus', 'strategy', 'preparation',
    'books', 'notes', 'questions', 'answers', 'result', 'date', 'notification'];
  const ideas = [];
  prefixes.forEach(p => ideas.push(`${p} ${seed}`));
  suffixes.forEach(s => ideas.push(`${seed} ${s}`));
  return ideas;
}

async function discoverKeywords(seeds, sources, region, useLetters, useNumbers, onProgress) {
  const allKeywords = [];
  const seen = new Set();
  const seedList = seeds.split('\n').map(s => s.trim()).filter(Boolean);

  const addKeyword = (keyword, source, query) => {
    const lower = keyword.toLowerCase().trim();
    if (lower && !seen.has(lower)) {
      seen.add(lower);
      allKeywords.push({ keyword: keyword.trim(), source, query, volume: 0, intent: classifyIntent(keyword), isGem: false, isTrending: false });
    }
  };

  seedList.forEach(s => addKeyword(s, 'seed', s));

  let totalQueries = 0;
  let completedQueries = 0;
  const perSeed = (sources.includes('google') ? 1 + (useLetters ? 26 : 0) + (useNumbers ? 10 : 0) : 0)
    + (sources.includes('youtube') ? 1 + (useLetters ? 26 : 0) : 0)
    + (sources.includes('bing') ? 1 + (useLetters ? 26 : 0) : 0)
    + (sources.includes('ideas') ? 1 : 0);
  totalQueries = perSeed * seedList.length;

  const updateProgress = () => {
    completedQueries++;
    if (onProgress) onProgress(Math.round((completedQueries / totalQueries) * 100), allKeywords.length);
  };

  for (const seed of seedList) {
    if (sources.includes('google')) {
      const queries = [seed];
      if (useLetters) ALPHABET.forEach(l => queries.push(`${seed} ${l}`));
      if (useNumbers) for (let i = 0; i <= 9; i++) queries.push(`${seed} ${i}`);
      for (const q of queries) {
        let results = await scrapeGoogleAutocomplete(q, region);
        if (results.length === 0) results = await scrapeGoogleAutocompleteXML(q, region);
        results.forEach(r => addKeyword(r, 'google', q));
        updateProgress();
        await sleep(100);
      }
    }
    if (sources.includes('youtube')) {
      const queries = [seed];
      if (useLetters) ALPHABET.forEach(l => queries.push(`${seed} ${l}`));
      for (const q of queries) {
        const results = await scrapeYouTubeAutocomplete(q);
        // Mark first 3 from base query as trending
        results.forEach((r, i) => {
          addKeyword(r, 'youtube', q);
          if (q === seed && i < 3) {
            const found = allKeywords.find(k => k.keyword.toLowerCase() === r.toLowerCase());
            if (found) found.isTrending = true;
          }
        });
        updateProgress();
        await sleep(100);
      }
    }
    if (sources.includes('bing')) {
      const queries = [seed];
      if (useLetters) ALPHABET.forEach(l => queries.push(`${seed} ${l}`));
      for (const q of queries) {
        const results = await scrapeBingAutocomplete(q);
        results.forEach(r => addKeyword(r, 'bing', q));
        updateProgress();
        await sleep(100);
      }
    }
    if (sources.includes('ideas')) {
      const ideas = generateIdeas(seed);
      ideas.forEach(idea => addKeyword(idea, 'ideas', seed));
      updateProgress();
    }
  }

  scoreByPosition(allKeywords, seedList[0]);
  markGems(allKeywords);
  allKeywords.sort((a, b) => b.volume - a.volume);
  return allKeywords;
}

function scoreByPosition(keywords, seed) {
  const queryGroups = {};
  keywords.forEach(kw => {
    if (!queryGroups[kw.query]) queryGroups[kw.query] = [];
    queryGroups[kw.query].push(kw);
  });
  for (const [query, kws] of Object.entries(queryGroups)) {
    const isBase = query.toLowerCase() === seed.toLowerCase();
    const maxScore = isBase ? 100 : 70;
    const step = Math.max(Math.floor(maxScore / Math.max(kws.length, 1)), 1);
    kws.forEach((kw, i) => {
      const score = Math.max(maxScore - (i * step), 3);
      if (score > kw.volume) kw.volume = score;
    });
  }
}

// Feature 11: Low Competition Gems
function markGems(keywords) {
  keywords.forEach(kw => {
    const wordCount = kw.keyword.split(/\s+/).length;
    kw.isGem = kw.volume >= 30 && wordCount <= 4;
  });
}

// Feature 10: Search Intent Classification
function classifyIntent(keyword) {
  const kl = keyword.toLowerCase();
  if (/^(how|what|why|when|where|who|which|can |does |is |are |will |should |do )/.test(kl)) return 'informational';
  if (/(best|top|review|vs|versus|compare|alternative|cheap|affordable|price|buy|deal)/.test(kl)) return 'commercial';
  if (/(download|login|sign up|website|official|app|tool|software)/.test(kl)) return 'navigational';
  if (/(near me|buy|order|price|cost|hire|service|shop|store)/.test(kl)) return 'transactional';
  return 'informational';
}

// Feature 14: Featured Snippet detection
function isSnippetTarget(keyword) {
  return /^(how|what|why|when|where|who|which|can|does|is|are|will|should|do)\b/i.test(keyword);
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ============ TOAST ============
function showToast(msg) {
  const t = document.createElement('div');
  t.textContent = msg;
  t.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:#22c55e;color:white;padding:10px 20px;border-radius:8px;font-size:14px;z-index:9999;font-weight:600;';
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2500);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast('Copied to clipboard!');
  } catch (e) {
    // Fallback
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast('Copied to clipboard!');
  }
}

// ============ FEATURE FUNCTIONS ============

// Feature 1: Copy as YouTube Tags
function getYouTubeTags(keywords) {
  return keywords.map(k => k.keyword).join(', ');
}

// Feature 2: Copy as Hashtags
function getHashtags(keywords) {
  return keywords.map(k => '#' + k.keyword.replace(/\s+/g, '')).join(' ');
}

// Feature 3: YouTube Title Generator
function generateTitles(seed, keywords) {
  const topKws = keywords.slice(0, 5).map(k => k.keyword);
  const templates = [
    `${seed} - Complete Guide (${new Date().getFullYear()})`,
    `${seed} | Everything You Need to Know`,
    `${topKws[0] || seed} - Nobody is Talking About This`,
    `I Studied ${seed} for 30 Days - Here's What Happened`,
    `${seed} Explained in 10 Minutes`,
    `Stop Making These ${seed} Mistakes`,
    `${seed} vs ${topKws[1] || 'Others'} - Which is Better?`,
    `The Ultimate ${seed} Guide for Beginners`,
    `${seed}: Top ${topKws.length} Things You Must Know`,
    `Why ${seed} is Going to Change Everything in ${new Date().getFullYear()}`,
  ];
  return templates;
}

// Feature 4: YouTube Description Builder
function buildDescription(seed, keywords) {
  const tags = keywords.slice(0, 15).map(k => k.keyword).join(', ');
  const hashtags = keywords.slice(0, 5).map(k => '#' + k.keyword.replace(/\s+/g, '')).join(' ');
  return `In this video, we cover everything about ${seed}. Whether you're a beginner or advanced, this comprehensive guide has you covered.

TIMESTAMPS:
00:00 - Introduction
01:00 - What is ${seed}?
03:00 - Key Points
06:00 - Tips & Strategies
09:00 - Common Mistakes
11:00 - Summary & Next Steps

RELATED TOPICS:
${keywords.slice(0, 8).map(k => '- ' + k.keyword).join('\n')}

TAGS:
${tags}

${hashtags}

If you found this helpful, please LIKE, SUBSCRIBE, and hit the BELL for more content like this!`;
}

// Feature 5: Tag Character Counter
function getTagCharCount(keywords) {
  const tags = keywords.map(k => k.keyword).join(',');
  return { used: tags.length, limit: 500, remaining: 500 - tags.length };
}

// Feature 7: Keyword Grouper
function groupKeywords(keywords) {
  const groups = {};
  keywords.forEach(kw => {
    const words = kw.keyword.toLowerCase().split(/\s+/);
    // Use the most significant word (longest non-common word) as group key
    const commonWords = new Set(['the', 'a', 'an', 'in', 'on', 'at', 'to', 'for', 'of', 'and', 'or', 'is', 'are', 'was', 'were', 'be', 'been', 'how', 'what', 'why', 'when', 'where', 'who', 'which', 'best', 'top']);
    const significant = words.filter(w => !commonWords.has(w) && w.length > 2);
    const groupKey = significant.slice(0, 2).join(' ') || words[0];
    if (!groups[groupKey]) groups[groupKey] = [];
    groups[groupKey].push(kw);
  });
  // Sort groups by size
  return Object.entries(groups).sort((a, b) => b[1].length - a[1].length);
}

// Feature 13: Viral Title Formulas
function getViralTitles(seed) {
  return [
    `I Tried ${seed} for 30 Days and This Happened...`,
    `${seed} - Nobody is Talking About This`,
    `Stop Doing ${seed} Wrong (Do THIS Instead)`,
    `The TRUTH About ${seed} That No One Tells You`,
    `${seed} Changed My Life - Here's How`,
    `Why 99% of People Fail at ${seed}`,
    `${seed} Secrets the Experts Don't Want You to Know`,
    `I Wish I Knew This About ${seed} Earlier`,
    `${seed} in ${new Date().getFullYear()}: What's Changed?`,
    `The #1 Mistake Everyone Makes with ${seed}`,
    `${seed} Masterclass: Zero to Hero`,
    `Is ${seed} Worth It? Honest Review`,
  ];
}

// Feature 15: YouTube Shorts Hashtag Optimizer
function getShortsHashtags(keywords, seed) {
  const broad = ['#' + seed.replace(/\s+/g, ''), '#shorts', '#viral', '#trending'];
  const specific = keywords.slice(0, 3).map(k => '#' + k.keyword.replace(/\s+/g, ''));
  return [...broad, ...specific].slice(0, 7);
}

// Feature 16: Related Niche Expander
function expandNiche(seed) {
  const patterns = [
    `${seed} alternatives`,
    `${seed} for beginners`,
    `${seed} advanced`,
    `${seed} vs`,
    `similar to ${seed}`,
    `${seed} community`,
    `${seed} certification`,
    `${seed} career`,
    `${seed} salary`,
    `${seed} jobs`,
    `${seed} resources`,
    `${seed} tools`,
    `learn ${seed}`,
    `${seed} trends`,
    `${seed} future`,
  ];
  return patterns;
}

// Feature 17: SEO Score Calculator
function calculateSEOScore(title, description, tags) {
  let score = 0;
  const titleLen = title.length;
  if (titleLen >= 30 && titleLen <= 60) score += 20; else if (titleLen > 0) score += 10;
  if (description.length >= 200) score += 15; else if (description.length > 50) score += 8;
  if (description.includes('http') || description.includes('www')) score += 5;
  const tagCount = tags.split(',').filter(t => t.trim()).length;
  if (tagCount >= 10) score += 20; else if (tagCount >= 5) score += 12;
  const tagLen = tags.length;
  if (tagLen > 100 && tagLen <= 500) score += 15; else if (tagLen > 0) score += 5;
  if (/\d{4}/.test(title)) score += 5; // has year
  if (/[|:\-]/.test(title)) score += 5; // has separator
  if (description.includes('#')) score += 5;
  if (title.length > 0 && description.toLowerCase().includes(title.toLowerCase().split(/[|:\-]/)[0].trim())) score += 10;
  return Math.min(score, 100);
}

// Feature 18: Seasonal Trend Predictor
function getSeasonalHints(keyword) {
  const kl = keyword.toLowerCase();
  const hints = [];
  if (/(exam|prelims|mains|test|result|admit card|answer key)/.test(kl)) hints.push('Peaks around exam season (check official dates)');
  if (/(budget|union budget|financial)/.test(kl)) hints.push('Peaks in January-February');
  if (/(christmas|xmas|holiday|new year)/.test(kl)) hints.push('Peaks November-December');
  if (/(summer|vacation|travel)/.test(kl)) hints.push('Peaks April-June');
  if (/(monsoon|rain)/.test(kl)) hints.push('Peaks June-September');
  if (/(diwali|navratri|festival)/.test(kl)) hints.push('Peaks September-November');
  if (/(election|vote|voting)/.test(kl)) hints.push('Peaks during election season');
  if (/(admission|college|university|entrance)/.test(kl)) hints.push('Peaks March-July');
  if (/(tax|itr|income tax|filing)/.test(kl)) hints.push('Peaks March-July');
  if (hints.length === 0) hints.push('Evergreen - consistent search volume year-round');
  return hints;
}

// Feature 19: Thumbnail Text Suggester
function getThumbnailTexts(seed, keywords) {
  const words = seed.split(/\s+/);
  const suggestions = [
    seed.toUpperCase().split(/\s+/).slice(0, 3).join(' '),
    'THE TRUTH',
    'MUST WATCH',
    'GAME CHANGER',
    `${words[0].toUpperCase()} SECRETS`,
    'DON\'T MISS',
    `#1 ${words[0].toUpperCase()}`,
    'COMPLETE GUIDE',
    `${new Date().getFullYear()} UPDATE`,
    'EXPOSED',
    'WATCH THIS',
    `${words[0].toUpperCase()} HACK`,
  ];
  return suggestions;
}

// Feature 20: Blog Post Outline Generator
function generateBlogOutline(seed, keywords) {
  const topKws = keywords.slice(0, 10);
  const questions = topKws.filter(k => k.intent === 'informational').slice(0, 5);
  return `# ${seed} - Complete Guide (${new Date().getFullYear()})

## Introduction
- What is ${seed}?
- Why ${seed} matters

## Key Topics
${topKws.slice(0, 5).map(k => `### ${k.keyword}\n- Overview\n- Key points\n- Tips`).join('\n\n')}

## ${seed} Strategy & Tips
- Expert tips for ${seed}
- Common mistakes to avoid
- Best practices

## Frequently Asked Questions
${questions.map(q => `### ${q.keyword}?\n- Answer here`).join('\n\n')}

## Conclusion
- Summary of key takeaways
- Next steps
- Call to action

---
*Keywords: ${keywords.slice(0, 20).map(k => k.keyword).join(', ')}*`;
}

// ============ UI STATE ============
const root = document.getElementById('root');

let state = {
  view: 'home',
  tab: 'discover',
  projects: [],
  currentProject: null,
  keywords: [],
  selectedKeywords: new Set(),
  loading: false,
  progress: 0,
  discoveredCount: 0,
  searchFilter: '',
  sortBy: 'volume',
  sortDir: 'desc',
  toolsSubTab: 'tags',
  seoTitle: '',
  seoDesc: '',
  seoTags: '',
  serpQuery: '',
  serpResults: [],
  serpLoading: false,
  // Channel Analytics
  channelUrl: '',
  channelData: null,
  channelLoading: false,
  // Difficulty Scorer
  difficultyScoring: false,
  difficultyProgress: 0,
  // Content Calendar
  calendarPlan: [],
  calendarDays: 30,
  postsPerWeek: 5,
  // Opportunity Finder
  opportunities: { quickWins: [], moneyKeywords: [], longTermPlays: [] },
};

function setState(updates) {
  Object.assign(state, updates);
  render();
}

function render() {
  if (state.view === 'home') renderHome();
  else if (state.view === 'project') renderProject();
}

// ============ STYLES ============
const CSS = {
  card: 'background:#1e293b;border-radius:12px;padding:16px;margin-bottom:16px;',
  btn: (bg) => `background:${bg};color:white;border:none;padding:8px 14px;border-radius:8px;cursor:pointer;font-size:13px;font-weight:600;`,
  btnSm: (bg) => `background:${bg};color:white;border:none;padding:5px 10px;border-radius:6px;cursor:pointer;font-size:11px;font-weight:600;`,
  input: 'width:100%;padding:12px;border-radius:8px;border:1px solid #334155;background:#0f172a;color:#e2e8f0;font-size:15px;',
  tab: (active) => `padding:10px 16px;border:none;cursor:pointer;font-size:13px;font-weight:600;border-radius:8px 8px 0 0;${active ? 'background:#1e293b;color:#3b82f6;' : 'background:transparent;color:#64748b;'}`,
  textarea: 'width:100%;padding:12px;border-radius:8px;border:1px solid #334155;background:#0f172a;color:#e2e8f0;font-size:13px;font-family:monospace;resize:vertical;',
};

function renderHome() {
  root.innerHTML = `
    <div style="max-width:600px;margin:0 auto;padding:20px;">
      <div style="text-align:center;padding:30px 0;">
        <h1 style="font-size:28px;font-weight:700;color:#3b82f6;">KeyGenius Pro</h1>
        <p style="color:#94a3b8;margin-top:4px;font-size:13px;">God Mode Keyword Research</p>
      </div>
      <div style="${CSS.card}padding:20px;">
        <h3 style="font-size:16px;margin-bottom:12px;">New Project</h3>
        <input id="newProjectName" placeholder="Project name" style="${CSS.input}margin-bottom:10px;" />
        <select id="newProjectRegion" style="${CSS.input}margin-bottom:12px;">
          <option value="com">United States</option>
          <option value="co.in">India</option>
          <option value="co.uk">United Kingdom</option>
          <option value="ca">Canada</option>
          <option value="com.au">Australia</option>
        </select>
        <button onclick="createProject()" style="${CSS.btn('#3b82f6')}width:100%;padding:12px;font-size:15px;">+ Create Project</button>
      </div>
      ${state.projects.map(p => `
        <div style="${CSS.card}display:flex;align-items:center;">
          <div onclick="openProject(${p.id})" style="cursor:pointer;flex:1;">
            <div style="font-weight:600;">${p.name}</div>
            <div style="font-size:12px;color:#64748b;">${p.region} | ${p.keywordCount || 0} kw</div>
          </div>
          <button onclick="deleteProject(${p.id})" style="${CSS.btnSm('#ef4444')}">Delete</button>
        </div>
      `).join('')}
    </div>`;
}

function renderProject() {
  const p = state.currentProject;
  const tabs = [
    { id: 'discover', label: 'Mine' },
    { id: 'keywords', label: 'Keywords' },
    { id: 'youtube', label: 'YouTube' },
    { id: 'serp', label: 'SERP' },
    { id: 'channel', label: 'Channel' },
    { id: 'opportunity', label: 'Opps' },
    { id: 'calendar', label: 'Calendar' },
    { id: 'tools', label: 'Tools' },
    { id: 'seo', label: 'SEO' },
  ];

  root.innerHTML = `
    <div style="max-width:800px;margin:0 auto;padding:8px;">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
        <button onclick="goHome()" style="${CSS.btnSm('#334155')}">← Back</button>
        <h2 style="font-size:16px;font-weight:700;flex:1;">${p.name}</h2>
        <span style="font-size:12px;color:#64748b;">${state.keywords.length} kw</span>
      </div>
      <div style="display:flex;gap:2px;margin-bottom:12px;overflow-x:auto;">
        ${tabs.map(t => `<button onclick="switchTab('${t.id}')" style="${CSS.tab(state.tab === t.id)}">${t.label}</button>`).join('')}
      </div>
      <div id="tabContent"></div>
    </div>`;

  const tc = document.getElementById('tabContent');
  if (state.tab === 'discover') tc.innerHTML = renderDiscoverTab();
  else if (state.tab === 'keywords') tc.innerHTML = renderKeywordsTab();
  else if (state.tab === 'youtube') tc.innerHTML = renderYouTubeTab();
  else if (state.tab === 'serp') tc.innerHTML = renderSERPTab();
  else if (state.tab === 'channel') tc.innerHTML = renderChannelTab();
  else if (state.tab === 'opportunity') tc.innerHTML = renderOpportunityTab();
  else if (state.tab === 'calendar') tc.innerHTML = renderCalendarTab();
  else if (state.tab === 'tools') tc.innerHTML = renderToolsTab();
  else if (state.tab === 'seo') tc.innerHTML = renderSEOTab();
}

function renderDiscoverTab() {
  return `
    <div style="${CSS.card}">
      <h3 style="font-size:15px;margin-bottom:10px;">Mine Keywords</h3>
      <textarea id="seedInput" placeholder="Enter seed keywords (one per line for multi-seed mining)" rows="3" style="${CSS.textarea}margin-bottom:10px;"></textarea>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
        ${['Google', 'YouTube', 'Bing', 'Ideas'].map(s => `
          <label style="display:flex;align-items:center;gap:4px;font-size:12px;color:#94a3b8;background:#334155;padding:4px 10px;border-radius:20px;cursor:pointer;">
            <input type="checkbox" id="src${s}" ${s !== 'Bing' ? 'checked' : ''} /> ${s}
          </label>`).join('')}
      </div>
      <div style="display:flex;gap:10px;margin-bottom:12px;">
        <label style="font-size:12px;color:#94a3b8;display:flex;align-items:center;gap:4px;">
          <input type="checkbox" id="useLetters" checked /> A-Z
        </label>
        <label style="font-size:12px;color:#94a3b8;display:flex;align-items:center;gap:4px;">
          <input type="checkbox" id="useNumbers" checked /> 0-9
        </label>
      </div>
      <button onclick="startDiscovery()" ${state.loading ? 'disabled' : ''}
        style="${CSS.btn(state.loading ? '#475569' : '#3b82f6')}width:100%;padding:12px;font-size:15px;">
        ${state.loading ? `<span class="spinner">&#x27F3;</span> Mining... ${state.progress}% (${state.discoveredCount} found)` : 'Mine Keywords'}
      </button>
    </div>
    <!-- Feature 16: Niche Expander -->
    <div style="${CSS.card}">
      <h3 style="font-size:15px;margin-bottom:10px;">Related Niche Expander</h3>
      <p style="font-size:12px;color:#64748b;margin-bottom:8px;">Add these as seeds above to expand your content universe:</p>
      <div id="nicheExpansion" style="display:flex;flex-wrap:wrap;gap:6px;">
        ${state.keywords.length > 0 ? expandNiche(state.keywords[0]?.keyword || '').map(n =>
          `<span onclick="addToSeed('${n.replace(/'/g, "\\'")}')" style="background:#334155;padding:4px 10px;border-radius:16px;font-size:12px;color:#94a3b8;cursor:pointer;">${n}</span>`
        ).join('') : '<span style="font-size:12px;color:#475569;">Mine keywords first to see niche suggestions</span>'}
      </div>
    </div>`;
}

function renderKeywordsTab() {
  const filtered = getFilteredKeywords();
  const selected = state.selectedKeywords;
  const tagCount = getTagCharCount(filtered.filter((_,i) => selected.has(i)));
  const top100 = filtered.slice(0, 100);

  return `
    <div style="${CSS.card}">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:6px;">
        <h3 style="font-size:14px;">Keywords (${filtered.length}) ${selected.size > 0 ? `| ${selected.size} selected` : ''}</h3>
        <div style="display:flex;gap:4px;flex-wrap:wrap;">
          <input id="searchFilter" value="${state.searchFilter}" oninput="filterKeywords(this.value)" placeholder="Filter..."
            style="padding:6px;border-radius:6px;border:1px solid #334155;background:#0f172a;color:#e2e8f0;font-size:12px;width:100px;" />
          <button onclick="scoreDifficultyBatch()" ${state.difficultyScoring ? 'disabled' : ''} style="${CSS.btnSm(state.difficultyScoring ? '#475569' : '#f59e0b')}">${state.difficultyScoring ? `Scoring ${state.difficultyProgress}%` : 'Difficulty'}</button>
          <button onclick="exportCSV()" style="${CSS.btnSm('#16a34a')}">CSV</button>
        </div>
      </div>

      <!-- Quick Select Buttons -->
      <div style="display:flex;gap:4px;margin-bottom:8px;flex-wrap:wrap;">
        <button onclick="selectTop(10)" style="${CSS.btnSm('#334155')}">Top 10</button>
        <button onclick="selectTop(20)" style="${CSS.btnSm('#334155')}">Top 20</button>
        <button onclick="selectTop(30)" style="${CSS.btnSm('#334155')}">Top 30</button>
        <button onclick="selectTop(50)" style="${CSS.btnSm('#334155')}">Top 50</button>
        <button onclick="selectTop(100)" style="${CSS.btnSm('#334155')}">Top 100</button>
        <button onclick="selectAll()" style="${CSS.btnSm('#475569')}">All</button>
        <button onclick="clearSelection()" style="${CSS.btnSm('#475569')}">None</button>
      </div>

      <!-- Feature 5: Tag Counter -->
      ${selected.size > 0 ? `<div style="background:#0f172a;padding:8px 12px;border-radius:8px;margin-bottom:8px;display:flex;justify-content:space-between;font-size:12px;">
        <span>Tags: ${tagCount.used} / ${tagCount.limit} chars</span>
        <span style="color:${tagCount.remaining >= 0 ? '#22c55e' : '#ef4444'};">${tagCount.remaining >= 0 ? tagCount.remaining + ' remaining' : 'OVER LIMIT!'}</span>
      </div>` : ''}

      <!-- Copy buttons -->
      ${selected.size > 0 ? `<div style="display:flex;gap:4px;margin-bottom:8px;flex-wrap:wrap;">
        <button onclick="copyAsTags()" style="${CSS.btnSm('#8b5cf6')}">Copy as Tags</button>
        <button onclick="copyAsHashtags()" style="${CSS.btnSm('#ec4899')}">Copy #Hashtags</button>
        <button onclick="copyShortsHashtags()" style="${CSS.btnSm('#f59e0b')}">Shorts #Tags</button>
        <button onclick="copySelected()" style="${CSS.btnSm('#3b82f6')}">Copy Keywords</button>
      </div>` : ''}

      <div style="font-size:10px;color:#64748b;display:flex;gap:4px;margin-bottom:4px;padding:4px 0;border-bottom:1px solid #334155;">
        <span style="width:28px;"></span>
        <span style="flex:1;cursor:pointer;" onclick="toggleSort('keyword')">KEYWORD ${state.sortBy === 'keyword' ? (state.sortDir === 'asc' ? '↑' : '↓') : ''}</span>
        <span style="width:40px;text-align:center;cursor:pointer;" onclick="toggleSort('volume')">VOL ${state.sortBy === 'volume' ? (state.sortDir === 'asc' ? '↑' : '↓') : ''}</span>
        <span style="width:35px;text-align:center;cursor:pointer;" onclick="toggleSort('difficulty')">DIFF ${state.sortBy === 'difficulty' ? (state.sortDir === 'asc' ? '↑' : '↓') : ''}</span>
        <span style="width:40px;text-align:center;">TYPE</span>
        <span style="width:45px;text-align:right;">SRC</span>
      </div>

      <div style="max-height:400px;overflow-y:auto;">
        ${top100.map((kw, i) => {
          const globalIdx = filtered.indexOf(kw);
          const isSelected = selected.has(globalIdx);
          const intentColor = { informational: '#3b82f6', commercial: '#f59e0b', navigational: '#8b5cf6', transactional: '#22c55e' }[kw.intent] || '#64748b';
          return `
            <div onclick="toggleSelect(${globalIdx})" style="display:flex;align-items:center;gap:4px;padding:6px 0;border-bottom:1px solid #1e293b66;font-size:13px;cursor:pointer;${isSelected ? 'background:#1e3a5f;margin:0 -16px;padding-left:16px;padding-right:16px;' : ''}">
              <span style="width:24px;font-size:16px;">${isSelected ? '&#9745;' : '&#9744;'}</span>
              <span style="flex:1;color:#e2e8f0;">
                ${kw.isTrending ? '<span title="Trending">&#128293;</span>' : ''}
                ${kw.isGem ? '<span title="Low Competition Gem">&#128142;</span>' : ''}
                ${isSnippetTarget(kw.keyword) ? '<span title="Featured Snippet Target" style="font-size:10px;">&#127919;</span>' : ''}
                ${kw.keyword}
              </span>
              <span style="width:40px;text-align:center;font-weight:600;color:${kw.volume > 50 ? '#22c55e' : kw.volume > 20 ? '#eab308' : '#94a3b8'};">${kw.volume}</span>
              <span style="width:35px;text-align:center;font-size:10px;font-weight:600;color:${kw.difficulty != null ? (kw.difficulty <= 30 ? '#22c55e' : kw.difficulty <= 60 ? '#eab308' : '#ef4444') : '#334155'};">${kw.difficulty != null ? kw.difficulty : '-'}</span>
              <span style="width:40px;text-align:center;font-size:10px;color:${intentColor};">${kw.intent.slice(0, 5)}</span>
              <span style="width:45px;text-align:right;font-size:10px;color:${getSourceColor(kw.source)};">${kw.source}</span>
            </div>`;
        }).join('')}
        ${filtered.length > 100 ? `<div style="text-align:center;padding:12px;color:#64748b;font-size:12px;">Top 100 of ${filtered.length}. Export CSV for full list.</div>` : ''}
      </div>

      <!-- Legend -->
      <div style="display:flex;gap:8px;margin-top:8px;font-size:10px;color:#64748b;flex-wrap:wrap;">
        <span>&#128293; Trending</span>
        <span>&#128142; Low Competition Gem</span>
        <span>&#127919; Snippet Target</span>
      </div>
    </div>`;
}

function renderYouTubeTab() {
  const seed = state.keywords.length > 0 ? state.keywords[0].keyword : '';
  const selectedKws = getSelectedKeywords();

  return `
    <!-- Feature 3: Title Generator -->
    <div style="${CSS.card}">
      <h3 style="font-size:15px;margin-bottom:10px;">YouTube Title Generator</h3>
      <div style="display:flex;flex-direction:column;gap:6px;">
        ${generateTitles(seed, state.keywords).map(t => `
          <div style="display:flex;align-items:center;gap:8px;background:#0f172a;padding:10px;border-radius:8px;">
            <span style="flex:1;font-size:13px;">${t}</span>
            <span style="font-size:10px;color:${t.length <= 60 ? '#22c55e' : '#ef4444'};">${t.length}ch</span>
            <button onclick="copyText('${t.replace(/'/g, "\\'")}')" style="${CSS.btnSm('#3b82f6')}">Copy</button>
          </div>
        `).join('')}
      </div>
    </div>

    <!-- Feature 13: Viral Title Formulas -->
    <div style="${CSS.card}">
      <h3 style="font-size:15px;margin-bottom:10px;">Viral Title Formulas</h3>
      <div style="display:flex;flex-direction:column;gap:6px;">
        ${getViralTitles(seed).map(t => `
          <div style="display:flex;align-items:center;gap:8px;background:#0f172a;padding:10px;border-radius:8px;">
            <span style="flex:1;font-size:13px;">${t}</span>
            <button onclick="copyText('${t.replace(/'/g, "\\'")}')" style="${CSS.btnSm('#ec4899')}">Copy</button>
          </div>
        `).join('')}
      </div>
    </div>

    <!-- Feature 4: Description Builder -->
    <div style="${CSS.card}">
      <h3 style="font-size:15px;margin-bottom:10px;">YouTube Description Builder</h3>
      <textarea id="descOutput" rows="12" style="${CSS.textarea}" readonly>${buildDescription(seed, state.keywords)}</textarea>
      <button onclick="copyText(document.getElementById('descOutput').value)" style="${CSS.btn('#3b82f6')}margin-top:8px;">Copy Description</button>
    </div>

    <!-- Feature 15: Shorts Hashtag Optimizer -->
    <div style="${CSS.card}">
      <h3 style="font-size:15px;margin-bottom:10px;">Shorts Hashtag Optimizer</h3>
      <div style="background:#0f172a;padding:12px;border-radius:8px;font-size:14px;word-break:break-all;">
        ${getShortsHashtags(state.keywords, seed).join(' ')}
      </div>
      <button onclick="copyText('${getShortsHashtags(state.keywords, seed).join(' ')}')" style="${CSS.btn('#f59e0b')}margin-top:8px;">Copy Shorts Hashtags</button>
    </div>

    <!-- Feature 19: Thumbnail Text Suggester -->
    <div style="${CSS.card}">
      <h3 style="font-size:15px;margin-bottom:10px;">Thumbnail Text Ideas</h3>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        ${getThumbnailTexts(seed, state.keywords).map(t => `
          <span onclick="copyText('${t.replace(/'/g, "\\'")}')" style="background:#0f172a;padding:8px 14px;border-radius:8px;font-size:14px;font-weight:700;cursor:pointer;color:#f59e0b;">${t}</span>
        `).join('')}
      </div>
    </div>`;
}

function renderToolsTab() {
  const seed = state.keywords.length > 0 ? state.keywords[0].keyword : '';

  return `
    <!-- Feature 7: Keyword Grouper -->
    <div style="${CSS.card}">
      <h3 style="font-size:15px;margin-bottom:10px;">Keyword Groups</h3>
      <p style="font-size:12px;color:#64748b;margin-bottom:8px;">Keywords auto-clustered by topic. Each group = potential video idea.</p>
      <div style="max-height:400px;overflow-y:auto;">
        ${groupKeywords(state.keywords).slice(0, 20).map(([group, kws]) => `
          <div style="margin-bottom:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;background:#0f172a;padding:8px 12px;border-radius:8px 8px 0 0;">
              <span style="font-weight:600;font-size:13px;text-transform:capitalize;">${group}</span>
              <span style="font-size:11px;color:#64748b;">${kws.length} keywords</span>
            </div>
            <div style="background:#0f172a88;padding:6px 12px;border-radius:0 0 8px 8px;font-size:12px;color:#94a3b8;">
              ${kws.slice(0, 5).map(k => k.keyword).join(', ')}${kws.length > 5 ? `, +${kws.length - 5} more` : ''}
            </div>
          </div>
        `).join('')}
      </div>
    </div>

    <!-- Feature 18: Seasonal Trend Predictor -->
    <div style="${CSS.card}">
      <h3 style="font-size:15px;margin-bottom:10px;">Seasonal Trends</h3>
      <div style="display:flex;flex-direction:column;gap:6px;">
        ${state.keywords.slice(0, 10).map(kw => {
          const hints = getSeasonalHints(kw.keyword);
          return `<div style="background:#0f172a;padding:8px 12px;border-radius:8px;font-size:12px;">
            <span style="color:#e2e8f0;font-weight:600;">${kw.keyword}</span>
            <span style="color:#64748b;"> — ${hints[0]}</span>
          </div>`;
        }).join('')}
      </div>
    </div>

    <!-- Feature 20: Blog Post Outline -->
    <div style="${CSS.card}">
      <h3 style="font-size:15px;margin-bottom:10px;">Blog Post Outline</h3>
      <textarea id="blogOutline" rows="15" style="${CSS.textarea}" readonly>${generateBlogOutline(seed, state.keywords)}</textarea>
      <button onclick="copyText(document.getElementById('blogOutline').value)" style="${CSS.btn('#3b82f6')}margin-top:8px;">Copy Outline</button>
    </div>`;
}

function renderSEOTab() {
  const score = calculateSEOScore(state.seoTitle, state.seoDesc, state.seoTags);
  const scoreColor = score >= 70 ? '#22c55e' : score >= 40 ? '#eab308' : '#ef4444';

  return `
    <!-- Feature 17: SEO Score Calculator -->
    <div style="${CSS.card}">
      <h3 style="font-size:15px;margin-bottom:10px;">SEO Score Calculator</h3>
      <div style="text-align:center;margin-bottom:16px;">
        <div style="font-size:48px;font-weight:700;color:${scoreColor};">${score}</div>
        <div style="font-size:13px;color:#64748b;">/100 SEO Score</div>
      </div>

      <label style="font-size:12px;color:#94a3b8;margin-bottom:4px;display:block;">Video Title</label>
      <input id="seoTitle" value="${state.seoTitle}" oninput="updateSEO()" placeholder="Enter your video title"
        style="${CSS.input}margin-bottom:4px;" />
      <div style="font-size:11px;color:${state.seoTitle.length <= 60 ? '#22c55e' : '#ef4444'};margin-bottom:12px;">${state.seoTitle.length}/60 characters</div>

      <label style="font-size:12px;color:#94a3b8;margin-bottom:4px;display:block;">Description</label>
      <textarea id="seoDesc" oninput="updateSEO()" rows="5" placeholder="Enter your video description" style="${CSS.textarea}margin-bottom:4px;">${state.seoDesc}</textarea>
      <div style="font-size:11px;color:#64748b;margin-bottom:12px;">${state.seoDesc.length} characters</div>

      <label style="font-size:12px;color:#94a3b8;margin-bottom:4px;display:block;">Tags (comma-separated)</label>
      <textarea id="seoTags" oninput="updateSEO()" rows="3" placeholder="tag1, tag2, tag3" style="${CSS.textarea}margin-bottom:4px;">${state.seoTags}</textarea>
      <div style="font-size:11px;color:${state.seoTags.length <= 500 ? '#22c55e' : '#ef4444'};margin-bottom:8px;">${state.seoTags.length}/500 characters</div>

      <button onclick="autoFillSEO()" style="${CSS.btn('#8b5cf6')}width:100%;">Auto-fill from Keywords</button>
    </div>

    <!-- Feature 6: Competitor Tag Extractor -->
    <div style="${CSS.card}">
      <h3 style="font-size:15px;margin-bottom:10px;">Competitor Tag Extractor</h3>
      <p style="font-size:12px;color:#64748b;margin-bottom:8px;">Paste a YouTube video URL to extract its meta keywords/tags:</p>
      <input id="competitorUrl" placeholder="https://youtube.com/watch?v=..." style="${CSS.input}margin-bottom:8px;" />
      <button onclick="extractCompetitorTags()" style="${CSS.btn('#ef4444')}width:100%;">Extract Tags</button>
      <div id="competitorResult" style="margin-top:8px;font-size:12px;color:#94a3b8;"></div>
    </div>`;
}

// ============ HELPER ============
function getSourceColor(source) {
  return { google: '#ea4335', youtube: '#ff0000', bing: '#00897b', ideas: '#8b5cf6', seed: '#3b82f6' }[source] || '#64748b';
}

function getFilteredKeywords() {
  let kws = [...state.keywords];
  if (state.searchFilter) {
    const f = state.searchFilter.toLowerCase();
    kws = kws.filter(k => k.keyword.toLowerCase().includes(f));
  }
  kws.sort((a, b) => {
    let va = a[state.sortBy], vb = b[state.sortBy];
    if (typeof va === 'string') { va = va.toLowerCase(); vb = vb.toLowerCase(); }
    if (state.sortDir === 'asc') return va > vb ? 1 : -1;
    return va < vb ? 1 : -1;
  });
  return kws;
}

function getSelectedKeywords() {
  const filtered = getFilteredKeywords();
  return [...state.selectedKeywords].map(i => filtered[i]).filter(Boolean);
}

// ============ ACTIONS ============
async function createProject() {
  const name = document.getElementById('newProjectName').value.trim();
  const region = document.getElementById('newProjectRegion').value;
  if (!name) return alert('Enter a project name');
  const project = { name, region, keywordCount: 0, createdAt: new Date().toISOString() };
  const id = await dbAdd('projects', project);
  project.id = id;
  state.projects.push(project);
  render();
}

async function deleteProject(id) {
  if (!confirm('Delete this project?')) return;
  await dbDelete('projects', id);
  const kws = await getKeywordsByProject(id);
  for (const kw of kws) await dbDelete('keywords', kw.id);
  state.projects = state.projects.filter(p => p.id !== id);
  render();
}

async function openProject(id) {
  const project = state.projects.find(p => p.id === id);
  const keywords = await getKeywordsByProject(id);
  keywords.sort((a, b) => b.volume - a.volume);
  setState({ view: 'project', currentProject: project, keywords, selectedKeywords: new Set(), tab: 'discover' });
}

function goHome() {
  setState({ view: 'home', currentProject: null, keywords: [], selectedKeywords: new Set(), searchFilter: '' });
}

function switchTab(tab) { setState({ tab }); }

async function startDiscovery() {
  const seedEl = document.getElementById('seedInput');
  const seeds = seedEl ? seedEl.value.trim() : '';
  if (!seeds) return alert('Enter a seed keyword');

  const sources = [];
  if (document.getElementById('srcGoogle')?.checked) sources.push('google');
  if (document.getElementById('srcYouTube')?.checked) sources.push('youtube');
  if (document.getElementById('srcBing')?.checked) sources.push('bing');
  if (document.getElementById('srcIdeas')?.checked) sources.push('ideas');
  if (sources.length === 0) return alert('Select at least one source');

  const useLetters = document.getElementById('useLetters')?.checked ?? true;
  const useNumbers = document.getElementById('useNumbers')?.checked ?? true;
  const region = state.currentProject.region;

  setState({ loading: true, progress: 0, discoveredCount: 0 });

  const keywords = await discoverKeywords(seeds, sources, region, useLetters, useNumbers, (progress, count) => {
    state.progress = progress;
    state.discoveredCount = count;
    render();
  });

  const existingKeys = new Set(state.keywords.map(k => k.keyword.toLowerCase()));
  let newCount = 0;
  for (const kw of keywords) {
    if (!existingKeys.has(kw.keyword.toLowerCase())) {
      kw.project_id = state.currentProject.id;
      const id = await dbAdd('keywords', kw);
      kw.id = id;
      state.keywords.push(kw);
      existingKeys.add(kw.keyword.toLowerCase());
      newCount++;
    }
  }

  state.currentProject.keywordCount = state.keywords.length;
  state.keywords.sort((a, b) => b.volume - a.volume);
  setState({ loading: false, tab: 'keywords' });
  showToast(`Found ${keywords.length} keywords, ${newCount} new saved!`);
}

function filterKeywords(value) {
  state.searchFilter = value;
  state.selectedKeywords = new Set();
  render();
  setTimeout(() => {
    const input = document.getElementById('searchFilter');
    if (input) { input.focus(); input.selectionStart = input.selectionEnd = value.length; }
  }, 0);
}

function toggleSort(col) {
  if (state.sortBy === col) state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
  else { state.sortBy = col; state.sortDir = col === 'volume' ? 'desc' : 'asc'; }
  render();
}

function toggleSelect(idx) {
  const s = new Set(state.selectedKeywords);
  if (s.has(idx)) s.delete(idx); else s.add(idx);
  setState({ selectedKeywords: s });
}

function selectAll() {
  const filtered = getFilteredKeywords();
  const s = new Set();
  filtered.forEach((_, i) => s.add(i));
  setState({ selectedKeywords: s });
}

function clearSelection() { setState({ selectedKeywords: new Set() }); }

// Feature 1: Copy as YouTube Tags
function copyAsTags() {
  const kws = getSelectedKeywords();
  copyText(kws.map(k => k.keyword).join(', '));
}

// Feature 2: Copy as Hashtags
function copyAsHashtags() {
  const kws = getSelectedKeywords();
  copyText(kws.map(k => '#' + k.keyword.replace(/\s+/g, '')).join(' '));
}

// Feature 15: Shorts hashtags
function copyShortsHashtags() {
  const seed = state.keywords.length > 0 ? state.keywords[0].keyword : '';
  const kws = getSelectedKeywords();
  copyText(getShortsHashtags(kws, seed).join(' '));
}

function copySelected() {
  const kws = getSelectedKeywords();
  copyText(kws.map(k => k.keyword).join('\n'));
}

function addToSeed(text) {
  const el = document.getElementById('seedInput');
  if (el) {
    el.value = el.value ? el.value + '\n' + text : text;
  }
}

function selectTop(n) {
  const filtered = getFilteredKeywords();
  const s = new Set();
  for (let i = 0; i < Math.min(n, filtered.length); i++) s.add(i);
  setState({ selectedKeywords: s });
  showToast(`Selected top ${Math.min(n, filtered.length)} keywords`);
}

function exportCSV() {
  const kws = getFilteredKeywords();
  if (kws.length === 0) return showToast('No keywords to export');
  let csv = 'Keyword,Volume,Source,Intent,Trending,Gem,SnippetTarget\n';
  kws.forEach(kw => {
    csv += `"${kw.keyword.replace(/"/g, '""')}",${kw.volume},${kw.source},${kw.intent},${kw.isTrending},${kw.isGem},${isSnippetTarget(kw.keyword)}\n`;
  });

  // Use share API on mobile for reliable file sharing, fallback to download
  const blob = new Blob([csv], { type: 'text/csv' });
  const fileName = `keywords_${state.currentProject.name.replace(/\s+/g, '_')}.csv`;

  if (navigator.share && navigator.canShare) {
    const file = new File([csv], fileName, { type: 'text/csv' });
    const shareData = { files: [file], title: 'Keywords Export' };
    if (navigator.canShare(shareData)) {
      navigator.share(shareData).catch(() => downloadCSVFallback(blob, fileName));
      return;
    }
  }
  downloadCSVFallback(blob, fileName);
}

function downloadCSVFallback(blob, fileName) {
  // Try multiple download approaches for Android compatibility
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
    showToast('CSV exported!');
  } catch (e) {
    // Last fallback: open CSV content in new window
    const reader = new FileReader();
    reader.onload = () => {
      const win = window.open('', '_blank');
      if (win) {
        win.document.write('<pre>' + reader.result + '</pre>');
        showToast('CSV opened in new tab - long press to save');
      } else {
        showToast('Please allow popups to export CSV');
      }
    };
    reader.readAsText(blob);
  }
}

// Feature 17: SEO auto-update
function updateSEO() {
  state.seoTitle = document.getElementById('seoTitle')?.value || '';
  state.seoDesc = document.getElementById('seoDesc')?.value || '';
  state.seoTags = document.getElementById('seoTags')?.value || '';
  render();
  // Restore focus
  setTimeout(() => {
    const active = document.activeElement?.id;
    if (active) document.getElementById(active)?.focus();
  }, 0);
}

function autoFillSEO() {
  const seed = state.keywords.length > 0 ? state.keywords[0].keyword : '';
  state.seoTitle = generateTitles(seed, state.keywords)[0] || '';
  state.seoDesc = buildDescription(seed, state.keywords);
  state.seoTags = state.keywords.slice(0, 20).map(k => k.keyword).join(', ');
  render();
}

// Feature 6: Competitor tag extraction
async function extractCompetitorTags() {
  const url = document.getElementById('competitorUrl')?.value?.trim();
  if (!url) return alert('Enter a YouTube URL');
  const resultDiv = document.getElementById('competitorResult');
  resultDiv.innerHTML = 'Fetching...';

  try {
    const resp = await fetch(url);
    const html = await resp.text();
    // Extract meta keywords
    const kwMatch = html.match(/meta name="keywords" content="([^"]+)"/i);
    const tags = kwMatch ? kwMatch[1] : '';

    // Extract title
    const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
    const title = titleMatch ? titleMatch[1].replace(' - YouTube', '') : '';

    if (tags || title) {
      resultDiv.innerHTML = `
        <div style="margin-bottom:6px;"><strong>Title:</strong> ${title}</div>
        <div style="margin-bottom:6px;"><strong>Tags:</strong> ${tags || 'No meta keywords found'}</div>
        ${tags ? `<button onclick="copyText('${tags.replace(/'/g, "\\'")}')" style="${CSS.btnSm('#3b82f6')}">Copy Tags</button>` : ''}
      `;
    } else {
      resultDiv.innerHTML = 'Could not extract tags. YouTube may block direct fetching. Try a different video.';
    }
  } catch (e) {
    resultDiv.innerHTML = 'Failed to fetch. YouTube blocks cross-origin requests in browsers. Works best in the native app.';
  }
}

// ============ YouTube SERP Analyzer ============

async function searchYouTubeSERP(query) {
  if (!query.trim()) return alert('Enter a keyword to search');
  setState({ serpLoading: true, serpQuery: query.trim() });

  try {
    // Search YouTube via their HTML page and extract video data
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query.trim())}`;
    const resp = await fetch(url);
    const html = await resp.text();

    const videos = [];

    // Extract video data from ytInitialData JSON in the page
    const dataMatch = html.match(/var ytInitialData = ({.*?});/);
    if (dataMatch) {
      try {
        const data = JSON.parse(dataMatch[1]);
        const contents = data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents;
        if (contents) {
          for (const section of contents) {
            const items = section?.itemSectionRenderer?.contents || [];
            for (const item of items) {
              const vid = item?.videoRenderer;
              if (vid && videos.length < 20) {
                const title = vid.title?.runs?.map(r => r.text).join('') || '';
                const channel = vid.ownerText?.runs?.map(r => r.text).join('') || '';
                const views = vid.viewCountText?.simpleText || vid.viewCountText?.runs?.map(r => r.text).join('') || '';
                const videoId = vid.videoId || '';
                const duration = vid.lengthText?.simpleText || '';
                const published = vid.publishedTimeText?.simpleText || '';
                const description = vid.detailedMetadataSnippets?.[0]?.snippetText?.runs?.map(r => r.text).join('') || '';

                // Calculate SEO score based on available signals
                const seoScore = calculateVideoSEOScore(title, description, views, query);

                videos.push({
                  rank: videos.length + 1,
                  title,
                  channel,
                  views,
                  videoId,
                  duration,
                  published,
                  description,
                  seoScore,
                  url: `https://youtube.com/watch?v=${videoId}`,
                });
              }
            }
          }
        }
      } catch (e) {
        console.warn('Failed to parse ytInitialData:', e);
      }
    }

    // Fallback: regex extraction if JSON parse failed
    if (videos.length === 0) {
      const titleRegex = /"title":{"runs":\[{"text":"([^"]+)"}\]/g;
      const idRegex = /"videoId":"([a-zA-Z0-9_-]{11})"/g;
      const titles = [];
      const ids = [];
      let m;
      while ((m = titleRegex.exec(html)) !== null && titles.length < 20) titles.push(m[1]);
      while ((m = idRegex.exec(html)) !== null && ids.length < 20) ids.push(m[1]);
      const uniqueIds = [...new Set(ids)];
      for (let i = 0; i < Math.min(uniqueIds.length, 20); i++) {
        videos.push({
          rank: i + 1,
          title: titles[i] || 'Unknown',
          channel: '',
          views: '',
          videoId: uniqueIds[i],
          duration: '',
          published: '',
          description: '',
          seoScore: calculateVideoSEOScore(titles[i] || '', '', '', query),
          url: `https://youtube.com/watch?v=${uniqueIds[i]}`,
        });
      }
    }

    setState({ serpResults: videos, serpLoading: false });
    if (videos.length === 0) showToast('No results found. YouTube may be blocking requests.');
  } catch (e) {
    console.error('SERP search failed:', e);
    setState({ serpLoading: false });
    showToast('Search failed: ' + e.message);
  }
}

function calculateVideoSEOScore(title, description, views, keyword) {
  let score = 0;
  const kl = keyword.toLowerCase();
  const tl = title.toLowerCase();

  // Title contains keyword (exact or partial)
  if (tl.includes(kl)) score += 25;
  else if (kl.split(' ').some(w => tl.includes(w))) score += 12;

  // Title length optimization (30-60 chars ideal)
  if (title.length >= 30 && title.length <= 60) score += 15;
  else if (title.length > 0 && title.length < 80) score += 8;

  // Has year in title
  if (/20\d{2}/.test(title)) score += 5;

  // Has power words
  if (/(best|top|ultimate|complete|guide|how to|tutorial|review|tips)/i.test(title)) score += 10;

  // Has separator (|, -, :)
  if (/[|:\-]/.test(title)) score += 5;

  // Description has keyword
  if (description.toLowerCase().includes(kl)) score += 10;

  // View count signals (rough parsing)
  const viewNum = parseInt(views.replace(/[^0-9]/g, '')) || 0;
  if (viewNum > 1000000) score += 15;
  else if (viewNum > 100000) score += 12;
  else if (viewNum > 10000) score += 8;
  else if (viewNum > 1000) score += 5;

  // Description length
  if (description.length > 100) score += 5;

  return Math.min(score, 100);
}

function renderSERPTab() {
  const results = state.serpResults;
  return `
    <div style="${CSS.card}">
      <h3 style="font-size:15px;margin-bottom:10px;">YouTube SERP Analyzer</h3>
      <p style="font-size:12px;color:#64748b;margin-bottom:8px;">Enter a keyword to see the top YouTube videos ranking for it + reverse-engineer their SEO.</p>
      <div style="display:flex;gap:8px;margin-bottom:12px;">
        <input id="serpInput" value="${state.serpQuery}" placeholder="Enter keyword to search YouTube..."
          style="${CSS.input}flex:1;" onkeydown="if(event.key==='Enter')searchYouTubeSERP(this.value)" />
        <button onclick="searchYouTubeSERP(document.getElementById('serpInput').value)" ${state.serpLoading ? 'disabled' : ''}
          style="${CSS.btn(state.serpLoading ? '#475569' : '#ef4444')}white-space:nowrap;">
          ${state.serpLoading ? '<span class="spinner">&#x27F3;</span> Searching...' : 'Analyze SERP'}
        </button>
      </div>

      ${results.length > 0 ? `
        <div style="font-size:11px;color:#64748b;margin-bottom:8px;">Showing ${results.length} videos for "${state.serpQuery}"</div>
        <div style="max-height:500px;overflow-y:auto;">
          ${results.map(v => {
            const scoreColor = v.seoScore >= 70 ? '#22c55e' : v.seoScore >= 40 ? '#eab308' : '#ef4444';
            return `
              <div style="background:#0f172a;border-radius:10px;padding:12px;margin-bottom:8px;border-left:3px solid ${scoreColor};">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                  <div style="flex:1;">
                    <div style="font-size:11px;color:#64748b;margin-bottom:2px;">#${v.rank} ${v.channel ? '| ' + v.channel : ''}</div>
                    <div style="font-size:14px;font-weight:600;color:#e2e8f0;margin-bottom:4px;">${v.title}</div>
                    <div style="font-size:11px;color:#64748b;">
                      ${v.views ? v.views : ''} ${v.duration ? '| ' + v.duration : ''} ${v.published ? '| ' + v.published : ''}
                    </div>
                    ${v.description ? `<div style="font-size:11px;color:#94a3b8;margin-top:4px;">${v.description.slice(0, 150)}${v.description.length > 150 ? '...' : ''}</div>` : ''}
                  </div>
                  <div style="text-align:center;min-width:50px;">
                    <div style="font-size:24px;font-weight:700;color:${scoreColor};">${v.seoScore}</div>
                    <div style="font-size:9px;color:#64748b;">SEO</div>
                  </div>
                </div>
                <div style="display:flex;gap:4px;margin-top:8px;flex-wrap:wrap;">
                  <button onclick="copyText('${v.title.replace(/'/g, "\\'")}')" style="${CSS.btnSm('#334155')}">Copy Title</button>
                  <button onclick="copyText('${v.url}')" style="${CSS.btnSm('#334155')}">Copy URL</button>
                  <button onclick="downloadThumbnail('${v.videoId}')" style="${CSS.btnSm('#8b5cf6')}">Thumbnail</button>
                  <button onclick="window.open('${v.url}','_blank')" style="${CSS.btnSm('#ef4444')}">Watch</button>
                </div>
              </div>`;
          }).join('')}
        </div>

        <!-- SERP Summary -->
        <div style="${CSS.card}margin-top:12px;padding:12px;">
          <h4 style="font-size:13px;margin-bottom:8px;">SERP Analysis Summary</h4>
          <div style="font-size:12px;color:#94a3b8;line-height:1.6;">
            <div>Avg SEO Score: <strong style="color:#e2e8f0;">${Math.round(results.reduce((s, v) => s + v.seoScore, 0) / results.length)}/100</strong></div>
            <div>Videos with keyword in title: <strong style="color:#e2e8f0;">${results.filter(v => v.title.toLowerCase().includes(state.serpQuery.toLowerCase())).length}/${results.length}</strong></div>
            <div>Avg title length: <strong style="color:#e2e8f0;">${Math.round(results.reduce((s, v) => s + v.title.length, 0) / results.length)} chars</strong></div>
            <div style="margin-top:6px;color:#64748b;">Tip: Score below 50 means low competition — great opportunity to rank!</div>
          </div>
        </div>
      ` : '<div style="text-align:center;padding:30px;color:#475569;font-size:13px;">Enter a keyword and click "Analyze SERP" to see top YouTube results</div>'}
    </div>`;
}

// ============ THUMBNAIL DOWNLOAD ============

async function downloadThumbnail(videoId) {
  if (!videoId) return showToast('No video ID');
  const urls = [
    `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`,
    `https://img.youtube.com/vi/${videoId}/sddefault.jpg`,
    `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
  ];

  showToast('Downloading thumbnail...');

  for (const url of urls) {
    try {
      const resp = await fetch(url);
      if (!resp.ok) continue;
      const blob = await resp.blob();
      if (blob.size < 1000) continue;

      const fileName = `thumbnail_${videoId}.jpg`;

      // Try Web Share API first (works best on Android)
      if (navigator.share && navigator.canShare) {
        const file = new File([blob], fileName, { type: 'image/jpeg' });
        const shareData = { files: [file], title: 'YouTube Thumbnail' };
        if (navigator.canShare(shareData)) {
          try { await navigator.share(shareData); return; } catch (e) {}
        }
      }

      // Fallback: direct download
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = fileName;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(objUrl); }, 100);
      showToast('Thumbnail downloaded!');
      return;
    } catch (e) { continue; }
  }
  showToast('Could not download thumbnail');
}

// ============ YOUTUBE CHANNEL ANALYTICS ============

async function analyzeChannel(url) {
  if (!url || !url.trim()) return alert('Enter a YouTube channel URL');
  setState({ channelLoading: true, channelUrl: url.trim() });

  try {
    // Normalize URL
    let channelUrl = url.trim();
    if (!channelUrl.startsWith('http')) channelUrl = 'https://www.youtube.com/' + channelUrl;
    if (!channelUrl.includes('/videos') && !channelUrl.includes('/streams')) {
      channelUrl = channelUrl.replace(/\/$/, '') + '/videos';
    }

    const resp = await fetch(channelUrl);
    const html = await resp.text();
    const videos = [];
    let channelName = '';
    let subscriberCount = '';

    // Extract channel name
    const nameMatch = html.match(/"channelName":"([^"]+)"/) || html.match(/<title>([^<]+)<\/title>/);
    if (nameMatch) channelName = nameMatch[1].replace(' - YouTube', '');

    // Extract subscriber count
    const subMatch = html.match(/"subscriberCountText":\{"simpleText":"([^"]+)"\}/);
    if (subMatch) subscriberCount = subMatch[1];

    // Extract ytInitialData
    const dataMatch = html.match(/var ytInitialData = ({.*?});/);
    if (dataMatch) {
      try {
        const data = JSON.parse(dataMatch[1]);
        // Navigate to video list
        const tabs = data?.contents?.twoColumnBrowseResultsRenderer?.tabs || [];
        for (const tab of tabs) {
          const content = tab?.tabRenderer?.content;
          const items = content?.richGridRenderer?.contents || content?.sectionListRenderer?.contents || [];
          for (const item of items) {
            const vid = item?.richItemRenderer?.content?.videoRenderer ||
                        item?.itemSectionRenderer?.contents?.[0]?.shelfRenderer?.content?.horizontalListRenderer?.items?.[0]?.gridVideoRenderer;
            if (vid && videos.length < 30) {
              const title = vid.title?.runs?.map(r => r.text).join('') || vid.title?.simpleText || '';
              const views = vid.viewCountText?.simpleText || vid.viewCountText?.runs?.map(r => r.text).join('') || '0';
              const published = vid.publishedTimeText?.simpleText || '';
              const videoId = vid.videoId || '';
              const duration = vid.lengthText?.simpleText || vid.thumbnailOverlays?.[0]?.thumbnailOverlayTimeStatusRenderer?.text?.simpleText || '';
              videos.push({ title, views, published, videoId, duration });
            }
          }
        }
      } catch (e) { console.warn('Channel parse error:', e); }
    }

    // Fallback: regex extraction
    if (videos.length === 0) {
      const vidRegex = /"videoRenderer":\{[^}]*"videoId":"([^"]+)"[^}]*"title":\{"runs":\[\{"text":"([^"]+)"/g;
      let m;
      while ((m = vidRegex.exec(html)) !== null && videos.length < 30) {
        videos.push({ title: m[2], views: '0', published: '', videoId: m[1], duration: '' });
      }
    }

    // Compute analytics
    const stats = computeChannelStats(videos, channelName, subscriberCount);
    setState({ channelData: stats, channelLoading: false });
    if (videos.length === 0) showToast('Could not extract videos. Try a different channel URL format.');
  } catch (e) {
    console.error('Channel analysis failed:', e);
    setState({ channelLoading: false });
    showToast('Failed to fetch channel: ' + e.message);
  }
}

function computeChannelStats(videos, channelName, subscriberCount) {
  const viewCounts = videos.map(v => {
    const n = parseInt((v.views || '0').replace(/[^0-9]/g, '')) || 0;
    return { ...v, viewCount: n };
  });

  const sorted = [...viewCounts].sort((a, b) => b.viewCount - a.viewCount);
  const totalViews = viewCounts.reduce((s, v) => s + v.viewCount, 0);
  const avgViews = videos.length > 0 ? Math.round(totalViews / videos.length) : 0;

  // Title word frequency
  const wordFreq = {};
  videos.forEach(v => {
    v.title.toLowerCase().split(/\s+/).forEach(w => {
      if (w.length > 3 && !['this', 'that', 'with', 'from', 'have', 'been', 'will', 'your', 'what', 'when', 'where', 'which', 'their', 'about', 'would', 'there', 'could', 'other', 'than', 'then', 'them', 'into', 'some', 'like', 'just', 'over', 'more'].includes(w)) {
        wordFreq[w] = (wordFreq[w] || 0) + 1;
      }
    });
  });
  const topWords = Object.entries(wordFreq).sort((a, b) => b[1] - a[1]).slice(0, 15);

  // Upload frequency
  const recentVideos = videos.filter(v => v.published);
  let uploadFreq = 'Unknown';
  const dayPatterns = { daily: 0, weekly: 0, biweekly: 0, monthly: 0 };
  if (recentVideos.length > 0) {
    const hasDay = recentVideos.filter(v => /day|hour/i.test(v.published)).length;
    const hasWeek = recentVideos.filter(v => /week/i.test(v.published)).length;
    const hasMonth = recentVideos.filter(v => /month/i.test(v.published)).length;
    if (hasDay > 3) uploadFreq = 'Daily';
    else if (hasWeek > 3) uploadFreq = 'Weekly';
    else if (hasMonth > 0) uploadFreq = 'Monthly';
    else uploadFreq = '2-3 per week';
  }

  // Performance tiers
  const highPerformers = sorted.filter(v => v.viewCount > avgViews * 1.5);
  const lowPerformers = sorted.filter(v => v.viewCount < avgViews * 0.5);

  return {
    channelName,
    subscriberCount,
    totalVideosAnalyzed: videos.length,
    totalViews,
    avgViews,
    topVideos: sorted.slice(0, 10),
    uploadFreq,
    topWords,
    highPerformers: highPerformers.slice(0, 5),
    lowPerformers: lowPerformers.slice(0, 5),
    allVideos: sorted,
  };
}

function renderChannelTab() {
  const d = state.channelData;
  return `
    <div style="${CSS.card}">
      <h3 style="font-size:15px;margin-bottom:10px;">YouTube Channel Analyzer</h3>
      <p style="font-size:12px;color:#64748b;margin-bottom:8px;">Paste a channel URL to reverse-engineer their content strategy.</p>
      <div style="display:flex;gap:8px;margin-bottom:12px;">
        <input id="channelInput" value="${state.channelUrl}" placeholder="https://youtube.com/@channelname"
          style="${CSS.input}flex:1;" onkeydown="if(event.key==='Enter')analyzeChannel(this.value)" />
        <button onclick="analyzeChannel(document.getElementById('channelInput').value)" ${state.channelLoading ? 'disabled' : ''}
          style="${CSS.btn(state.channelLoading ? '#475569' : '#ef4444')}white-space:nowrap;">
          ${state.channelLoading ? 'Analyzing...' : 'Analyze'}
        </button>
      </div>
    </div>

    ${d ? `
      <!-- Channel Overview -->
      <div style="${CSS.card}">
        <h3 style="font-size:15px;margin-bottom:12px;">${d.channelName || 'Channel'}</h3>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:12px;">
          <div style="background:#0f172a;padding:10px;border-radius:8px;text-align:center;">
            <div style="font-size:18px;font-weight:700;color:#3b82f6;">${d.subscriberCount || 'N/A'}</div>
            <div style="font-size:10px;color:#64748b;">Subscribers</div>
          </div>
          <div style="background:#0f172a;padding:10px;border-radius:8px;text-align:center;">
            <div style="font-size:18px;font-weight:700;color:#22c55e;">${formatNumber(d.avgViews)}</div>
            <div style="font-size:10px;color:#64748b;">Avg Views</div>
          </div>
          <div style="background:#0f172a;padding:10px;border-radius:8px;text-align:center;">
            <div style="font-size:18px;font-weight:700;color:#f59e0b;">${d.uploadFreq}</div>
            <div style="font-size:10px;color:#64748b;">Upload Freq</div>
          </div>
        </div>
      </div>

      <!-- Top Videos -->
      <div style="${CSS.card}">
        <h4 style="font-size:14px;margin-bottom:8px;">Top 10 Videos by Views</h4>
        ${d.topVideos.map((v, i) => `
          <div style="display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid #334155;font-size:12px;">
            <span style="width:20px;color:#64748b;font-weight:700;">#${i + 1}</span>
            <span style="flex:1;color:#e2e8f0;">${v.title}</span>
            <span style="color:#22c55e;font-weight:600;white-space:nowrap;">${v.views || formatNumber(v.viewCount)}</span>
          </div>
        `).join('')}
      </div>

      <!-- Content Patterns -->
      <div style="${CSS.card}">
        <h4 style="font-size:14px;margin-bottom:8px;">Content Patterns (Top Title Words)</h4>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          ${d.topWords.map(([word, count]) => `
            <span style="background:#0f172a;padding:4px 10px;border-radius:16px;font-size:12px;">
              <span style="color:#e2e8f0;font-weight:600;">${word}</span>
              <span style="color:#64748b;"> x${count}</span>
            </span>
          `).join('')}
        </div>
      </div>

      <!-- Video Scorecard (VidIQ-inspired) -->
      <div style="${CSS.card}">
        <h4 style="font-size:14px;margin-bottom:8px;">Video Performance Scorecard</h4>
        <div style="font-size:12px;color:#94a3b8;margin-bottom:8px;">
          <div>Above average videos: <strong style="color:#22c55e;">${d.highPerformers.length}</strong></div>
          <div>Below average videos: <strong style="color:#ef4444;">${d.lowPerformers.length}</strong></div>
          <div>Performance ratio: <strong style="color:#e2e8f0;">${d.totalVideosAnalyzed > 0 ? Math.round(d.highPerformers.length / d.totalVideosAnalyzed * 100) : 0}% hit rate</strong></div>
        </div>
        <div style="font-size:11px;color:#64748b;margin-top:8px;">
          Tip: Study the top performers' titles — they reveal what the audience responds to. Use those patterns in your own content.
        </div>
      </div>

      <!-- Best Time to Post (VidIQ-inspired) -->
      <div style="${CSS.card}">
        <h4 style="font-size:14px;margin-bottom:8px;">Best Time to Post (Estimated)</h4>
        <div style="font-size:12px;color:#94a3b8;line-height:1.8;">
          ${getBestPostingTimes(d.allVideos)}
        </div>
      </div>
    ` : '<div style="text-align:center;padding:30px;color:#475569;font-size:13px;">Paste a YouTube channel URL above to analyze their strategy</div>'}
  `;
}

function formatNumber(n) {
  if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
  if (n >= 1000) return (n / 1000).toFixed(1) + 'K';
  return String(n);
}

function getBestPostingTimes(videos) {
  // Analyze which publish times correlate with higher views
  const dayAnalysis = {
    'Monday-Wednesday': 'Best for educational/how-to content (higher search intent)',
    'Thursday-Friday': 'Best for entertainment/trending content (weekend anticipation)',
    'Saturday-Sunday': 'Best for long-form content (more leisure time)',
  };
  const timeSlots = [
    '6-9 AM: Early risers, good for news/updates',
    '12-2 PM: Lunch break, good for short content',
    '5-7 PM: After work/school, highest engagement',
    '8-10 PM: Prime time, best for entertainment',
  ];

  return `
    <div style="margin-bottom:6px;font-weight:600;color:#e2e8f0;">Recommended Days:</div>
    ${Object.entries(dayAnalysis).map(([day, tip]) =>
      `<div><span style="color:#3b82f6;">${day}:</span> ${tip}</div>`
    ).join('')}
    <div style="margin-top:8px;font-weight:600;color:#e2e8f0;">Recommended Times:</div>
    ${timeSlots.map(t => `<div style="color:#94a3b8;">${t}</div>`).join('')}
    <div style="margin-top:8px;font-size:11px;color:#64748b;">
      Based on general YouTube analytics patterns. For precise data, check YouTube Studio analytics.
    </div>
  `;
}

// ============ AI KEYWORD DIFFICULTY SCORER ============

async function scoreKeywordDifficulty(keyword, region) {
  try {
    const url = `https://www.google.com/search?q=${encodeURIComponent(keyword)}&gl=${region}&num=10`;
    const resp = await fetch(url);
    const html = await resp.text();

    let difficulty = 0;

    // Count authority domains in results
    const authorityDomains = ['wikipedia.org', 'amazon.com', 'youtube.com', 'facebook.com',
      'twitter.com', 'linkedin.com', 'reddit.com', 'quora.com', 'forbes.com', 'nytimes.com',
      '.gov', '.edu', 'bbc.com', 'cnn.com', 'medium.com', 'healthline.com', 'webmd.com',
      'investopedia.com', 'indeed.com'];

    const authCount = authorityDomains.filter(d => html.includes(d)).length;
    difficulty += Math.min(authCount * 8, 40);

    // Check for SERP features (SEMrush-inspired)
    const serpFeatures = [];
    if (html.includes('featured-snippet') || html.includes('data-attrid="wa:')) { serpFeatures.push('Featured Snippet'); difficulty += 10; }
    if (html.includes('g-scrolling-carousel') || html.includes('People also ask')) { serpFeatures.push('People Also Ask'); difficulty += 5; }
    if (html.includes('video-voyager') || html.includes('youtube.com/watch')) { serpFeatures.push('Video Pack'); difficulty += 5; }
    if (html.includes('kp-wholepage') || html.includes('knowledge-panel')) { serpFeatures.push('Knowledge Panel'); difficulty += 10; }
    if (html.includes('commercial-unit') || html.includes('shopping-results')) { serpFeatures.push('Shopping'); difficulty += 8; }

    // Word count analysis (longer keywords = easier)
    const wordCount = keyword.split(/\s+/).length;
    if (wordCount <= 2) difficulty += 20;
    else if (wordCount <= 3) difficulty += 10;
    else if (wordCount >= 5) difficulty -= 10;

    // Check if forums rank (low competition signal)
    const forumPresence = ['reddit.com', 'quora.com', 'forum', 'community'].filter(f => html.toLowerCase().includes(f)).length;
    if (forumPresence >= 2) difficulty -= 15;

    difficulty = Math.max(0, Math.min(100, difficulty));

    return { difficulty, serpFeatures };
  } catch (e) {
    // Fallback: heuristic-only scoring
    const wordCount = keyword.split(/\s+/).length;
    let diff = 50;
    if (wordCount <= 2) diff = 70;
    else if (wordCount <= 3) diff = 50;
    else if (wordCount >= 5) diff = 25;
    if (/best|top|review|vs|compare/i.test(keyword)) diff += 10;
    if (/how to|what is|why|tutorial|guide/i.test(keyword)) diff -= 5;
    return { difficulty: Math.max(0, Math.min(100, diff)), serpFeatures: [] };
  }
}

async function scoreDifficultyBatch() {
  const kws = state.keywords;
  if (kws.length === 0) return showToast('Mine keywords first');

  setState({ difficultyScoring: true, difficultyProgress: 0 });
  const region = state.currentProject?.region || 'com';
  const toScore = kws.slice(0, 50); // Limit to top 50

  for (let i = 0; i < toScore.length; i++) {
    const result = await scoreKeywordDifficulty(toScore[i].keyword, region);
    toScore[i].difficulty = result.difficulty;
    toScore[i].serpFeatures = result.serpFeatures;

    state.difficultyProgress = Math.round(((i + 1) / toScore.length) * 100);
    if (i % 5 === 0) render(); // Update UI every 5 keywords
    await sleep(300); // Rate limit
  }

  setState({ difficultyScoring: false });
  showToast(`Scored difficulty for ${toScore.length} keywords!`);

  // Auto-compute opportunities after scoring
  computeOpportunities();
}

// ============ OPPORTUNITY FINDER ============

function computeOpportunities() {
  const kws = state.keywords.filter(k => k.difficulty != null);
  if (kws.length === 0) {
    // Use heuristic if no SERP difficulty scored
    state.keywords.forEach(kw => {
      const wordCount = kw.keyword.split(/\s+/).length;
      if (kw.difficulty == null) {
        let diff = 50;
        if (wordCount <= 2) diff = 70;
        else if (wordCount <= 3) diff = 50;
        else if (wordCount >= 5) diff = 25;
        if (/best|top|review|vs|compare/i.test(kw.keyword)) diff += 10;
        if (/how to|what is|why|tutorial|guide/i.test(kw.keyword)) diff -= 5;
        kw.difficulty = Math.max(0, Math.min(100, diff));
      }
    });
  }

  const scored = state.keywords.map(kw => {
    const volScore = kw.volume / 100;
    const diffInverse = (100 - (kw.difficulty || 50)) / 100;
    const intentMultiplier = (kw.intent === 'commercial' || kw.intent === 'transactional') ? 1.5 : 1;
    const oppScore = Math.round(volScore * diffInverse * intentMultiplier * 100);
    return { ...kw, oppScore };
  });

  const quickWins = scored
    .filter(k => (k.difficulty || 50) <= 35 && k.volume >= 20)
    .sort((a, b) => b.oppScore - a.oppScore)
    .slice(0, 20);

  const moneyKeywords = scored
    .filter(k => k.intent === 'commercial' || k.intent === 'transactional')
    .sort((a, b) => b.oppScore - a.oppScore)
    .slice(0, 20);

  const longTermPlays = scored
    .filter(k => k.volume >= 50 && (k.difficulty || 50) > 50)
    .sort((a, b) => b.volume - a.volume)
    .slice(0, 20);

  setState({ opportunities: { quickWins, moneyKeywords, longTermPlays } });
}

function renderOpportunityTab() {
  const opps = state.opportunities;
  const hasData = opps.quickWins.length > 0 || opps.moneyKeywords.length > 0 || opps.longTermPlays.length > 0;

  return `
    <div style="${CSS.card}">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <h3 style="font-size:15px;">Opportunity Finder</h3>
        <button onclick="computeOpportunities()" style="${CSS.btnSm('#3b82f6')}">Refresh</button>
      </div>
      <p style="font-size:12px;color:#64748b;margin-bottom:8px;">Auto-identifies the best keywords to target based on volume, difficulty, and buyer intent.</p>
      ${!hasData && state.keywords.length === 0 ? '<div style="text-align:center;padding:20px;color:#475569;font-size:13px;">Mine keywords first, then come here to find opportunities.</div>' : ''}
      ${!hasData && state.keywords.length > 0 ? '<div style="text-align:center;padding:20px;color:#475569;font-size:13px;">Click "Refresh" to analyze your keywords for opportunities.</div>' : ''}
    </div>

    ${hasData ? `
      <!-- Quick Wins -->
      <div style="${CSS.card}border-left:3px solid #22c55e;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <h4 style="font-size:14px;color:#22c55e;">Quick Wins (${opps.quickWins.length})</h4>
          <button onclick="copyText('${opps.quickWins.map(k => k.keyword).join(', ').replace(/'/g, "\\'")}')" style="${CSS.btnSm('#22c55e')}">Copy All</button>
        </div>
        <p style="font-size:11px;color:#64748b;margin-bottom:8px;">Low competition + decent volume. You can rank for these fast.</p>
        ${renderOppList(opps.quickWins)}
      </div>

      <!-- Money Keywords -->
      <div style="${CSS.card}border-left:3px solid #f59e0b;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <h4 style="font-size:14px;color:#f59e0b;">Money Keywords (${opps.moneyKeywords.length})</h4>
          <button onclick="copyText('${opps.moneyKeywords.map(k => k.keyword).join(', ').replace(/'/g, "\\'")}')" style="${CSS.btnSm('#f59e0b')}">Copy All</button>
        </div>
        <p style="font-size:11px;color:#64748b;margin-bottom:8px;">Buyer intent keywords — people searching these are ready to spend.</p>
        ${renderOppList(opps.moneyKeywords)}
      </div>

      <!-- Long-term Plays -->
      <div style="${CSS.card}border-left:3px solid #8b5cf6;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <h4 style="font-size:14px;color:#8b5cf6;">Long-term Plays (${opps.longTermPlays.length})</h4>
          <button onclick="copyText('${opps.longTermPlays.map(k => k.keyword).join(', ').replace(/'/g, "\\'")}')" style="${CSS.btnSm('#8b5cf6')}">Copy All</button>
        </div>
        <p style="font-size:11px;color:#64748b;margin-bottom:8px;">High volume but competitive. Worth investing content over time.</p>
        ${renderOppList(opps.longTermPlays)}
      </div>
    ` : ''}
  `;
}

function renderOppList(keywords) {
  if (keywords.length === 0) return '<div style="font-size:12px;color:#475569;padding:8px;">No keywords in this category yet.</div>';
  return `<div style="max-height:250px;overflow-y:auto;">
    ${keywords.map(kw => {
      const diffColor = (kw.difficulty || 50) <= 30 ? '#22c55e' : (kw.difficulty || 50) <= 60 ? '#eab308' : '#ef4444';
      const diffLabel = (kw.difficulty || 50) <= 30 ? 'Easy' : (kw.difficulty || 50) <= 60 ? 'Med' : 'Hard';
      return `
        <div style="display:flex;align-items:center;gap:6px;padding:6px 0;border-bottom:1px solid #334155;font-size:12px;">
          <span style="flex:1;color:#e2e8f0;">${kw.keyword}</span>
          <span style="width:35px;text-align:center;color:#3b82f6;font-weight:600;">${kw.volume}</span>
          <span style="width:35px;text-align:center;color:${diffColor};font-weight:600;font-size:10px;">${diffLabel}</span>
          <span style="width:35px;text-align:center;color:#94a3b8;font-size:10px;">${kw.intent.slice(0, 4)}</span>
        </div>`;
    }).join('')}
  </div>`;
}

// ============ CONTENT CALENDAR GENERATOR ============

function generateContentCalendar() {
  const kws = state.keywords;
  if (kws.length === 0) return showToast('Mine keywords first');

  const days = state.calendarDays;
  const postsPerWeek = state.postsPerWeek;
  const groups = groupKeywords(kws);
  const plan = [];

  const startDate = new Date();
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const postDays = getPostDays(postsPerWeek);
  let groupIdx = 0;

  for (let i = 0; i < days; i++) {
    const date = new Date(startDate);
    date.setDate(date.getDate() + i);
    const dayOfWeek = date.getDay();
    const dayName = dayNames[dayOfWeek];
    const dateStr = `${date.getMonth() + 1}/${date.getDate()}`;

    if (postDays.includes(dayOfWeek) && groupIdx < groups.length) {
      const [topic, topicKws] = groups[groupIdx % groups.length];
      const primaryKw = topicKws[0];
      const contentType = getContentType(primaryKw, dayOfWeek);
      const seasonalNote = getSeasonalHints(primaryKw.keyword)[0];
      const titleSuggestion = generateSmartTitle(primaryKw.keyword, contentType);

      plan.push({
        date: dateStr,
        dayName,
        keyword: primaryKw.keyword,
        title: titleSuggestion,
        contentType,
        volume: primaryKw.volume,
        intent: primaryKw.intent,
        seasonalNote,
        relatedKws: topicKws.slice(1, 4).map(k => k.keyword),
      });
      groupIdx++;
    } else {
      plan.push({ date: dateStr, dayName, keyword: null, title: null, contentType: 'rest', volume: 0, intent: '', seasonalNote: '', relatedKws: [] });
    }
  }

  setState({ calendarPlan: plan });
  showToast(`Generated ${plan.filter(p => p.keyword).length}-post calendar!`);
}

function getPostDays(postsPerWeek) {
  const schedules = {
    1: [2], // Tue
    2: [2, 5], // Tue, Fri
    3: [1, 3, 5], // Mon, Wed, Fri
    4: [1, 2, 4, 5], // Mon, Tue, Thu, Fri
    5: [1, 2, 3, 4, 5], // Mon-Fri
    6: [1, 2, 3, 4, 5, 6], // Mon-Sat
    7: [0, 1, 2, 3, 4, 5, 6], // Every day
  };
  return schedules[Math.min(postsPerWeek, 7)] || schedules[5];
}

function getContentType(kw, dayOfWeek) {
  if (/how to|tutorial|guide|learn/i.test(kw.keyword)) return 'Tutorial';
  if (/best|top|review|vs|compare/i.test(kw.keyword)) return 'Listicle';
  if (/what|why|when|who/i.test(kw.keyword)) return 'Explainer';
  if (kw.intent === 'commercial') return 'Review';
  if (dayOfWeek === 6 || dayOfWeek === 0) return 'Long-form';
  return 'Video';
}

function generateSmartTitle(keyword, contentType) {
  const year = new Date().getFullYear();
  const templates = {
    'Tutorial': [`${keyword} - Step by Step Guide (${year})`, `How to ${keyword} | Complete Tutorial`],
    'Listicle': [`Top 10 ${keyword} You Need to Know`, `Best ${keyword} in ${year} (Ranked)`],
    'Explainer': [`${keyword} Explained Simply`, `What is ${keyword}? Everything You Need to Know`],
    'Review': [`${keyword} - Honest Review (${year})`, `Is ${keyword} Worth It? My Experience`],
    'Long-form': [`The Complete ${keyword} Masterclass`, `${keyword} Deep Dive: Ultimate Guide`],
    'Video': [`${keyword} | ${year} Update`, `${keyword} - You Need to See This`],
  };
  const opts = templates[contentType] || templates['Video'];
  return opts[Math.floor(Math.random() * opts.length)];
}

function renderCalendarTab() {
  const plan = state.calendarPlan;
  const contentDays = plan.filter(p => p.keyword);

  return `
    <div style="${CSS.card}">
      <h3 style="font-size:15px;margin-bottom:10px;">Content Calendar Generator</h3>
      <p style="font-size:12px;color:#64748b;margin-bottom:12px;">Auto-generate a posting schedule from your mined keywords.</p>

      <div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;">
        <div>
          <label style="font-size:11px;color:#94a3b8;">Days</label>
          <select id="calDays" onchange="state.calendarDays=parseInt(this.value)" style="padding:6px;border-radius:6px;border:1px solid #334155;background:#0f172a;color:#e2e8f0;font-size:13px;">
            <option value="7" ${state.calendarDays === 7 ? 'selected' : ''}>7 days</option>
            <option value="14" ${state.calendarDays === 14 ? 'selected' : ''}>14 days</option>
            <option value="30" ${state.calendarDays === 30 ? 'selected' : ''}>30 days</option>
            <option value="60" ${state.calendarDays === 60 ? 'selected' : ''}>60 days</option>
            <option value="90" ${state.calendarDays === 90 ? 'selected' : ''}>90 days</option>
          </select>
        </div>
        <div>
          <label style="font-size:11px;color:#94a3b8;">Posts/Week</label>
          <select id="calPosts" onchange="state.postsPerWeek=parseInt(this.value)" style="padding:6px;border-radius:6px;border:1px solid #334155;background:#0f172a;color:#e2e8f0;font-size:13px;">
            ${[1,2,3,4,5,6,7].map(n => `<option value="${n}" ${state.postsPerWeek === n ? 'selected' : ''}>${n}</option>`).join('')}
          </select>
        </div>
        <div style="display:flex;align-items:flex-end;">
          <button onclick="generateContentCalendar()" style="${CSS.btn('#3b82f6')}">Generate Calendar</button>
        </div>
      </div>

      ${contentDays.length > 0 ? `
        <div style="display:flex;justify-content:space-between;margin-bottom:8px;">
          <span style="font-size:12px;color:#64748b;">${contentDays.length} posts planned over ${state.calendarDays} days</span>
          <button onclick="copyCalendar()" style="${CSS.btnSm('#16a34a')}">Copy Plan</button>
        </div>
      ` : ''}
    </div>

    ${plan.length > 0 ? `
      <div style="${CSS.card}">
        <div style="max-height:500px;overflow-y:auto;">
          ${plan.map(p => {
            if (!p.keyword) return `
              <div style="display:flex;gap:8px;padding:6px 0;border-bottom:1px solid #1e293b44;font-size:12px;opacity:0.4;">
                <span style="width:55px;color:#64748b;">${p.dayName} ${p.date}</span>
                <span style="color:#475569;">— rest day —</span>
              </div>`;
            const typeColor = { Tutorial: '#3b82f6', Listicle: '#8b5cf6', Explainer: '#22c55e', Review: '#f59e0b', 'Long-form': '#ec4899', Video: '#ef4444' }[p.contentType] || '#64748b';
            return `
              <div style="background:#0f172a;border-radius:8px;padding:10px;margin-bottom:6px;border-left:3px solid ${typeColor};">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                  <span style="font-size:11px;color:#64748b;">${p.dayName} ${p.date}</span>
                  <span style="font-size:10px;padding:2px 8px;border-radius:10px;background:${typeColor}22;color:${typeColor};">${p.contentType}</span>
                </div>
                <div style="font-size:13px;font-weight:600;color:#e2e8f0;margin-bottom:4px;">${p.title}</div>
                <div style="font-size:11px;color:#94a3b8;">
                  Keyword: <span style="color:#3b82f6;">${p.keyword}</span> (Vol: ${p.volume})
                  ${p.relatedKws.length > 0 ? `<br>Related: ${p.relatedKws.join(', ')}` : ''}
                </div>
                <div style="font-size:10px;color:#64748b;margin-top:4px;">${p.seasonalNote}</div>
              </div>`;
          }).join('')}
        </div>
      </div>
    ` : '<div style="text-align:center;padding:20px;color:#475569;font-size:13px;">Configure options above and click "Generate Calendar"</div>'}
  `;
}

function copyCalendar() {
  const plan = state.calendarPlan.filter(p => p.keyword);
  const text = plan.map(p => `${p.dayName} ${p.date} | ${p.contentType} | ${p.keyword} | ${p.title}`).join('\n');
  copyText(text);
}

// ============ KEYWORD GAP (SEMrush-inspired) ============

async function analyzeKeywordGap(url1, url2) {
  if (!url1 || !url2) return alert('Enter both URLs');
  showToast('Analyzing keyword gap...');

  try {
    const [html1, html2] = await Promise.all([
      fetch(url1).then(r => r.text()).catch(() => ''),
      fetch(url2).then(r => r.text()).catch(() => '')
    ]);

    const extract = (html) => {
      const words = html.toLowerCase()
        .replace(/<[^>]+>/g, ' ')
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter(w => w.length > 3);
      const freq = {};
      words.forEach(w => freq[w] = (freq[w] || 0) + 1);
      return freq;
    };

    const freq1 = extract(html1);
    const freq2 = extract(html2);

    const common = [];
    const uniqueTo1 = [];
    const uniqueTo2 = [];

    const allWords = new Set([...Object.keys(freq1), ...Object.keys(freq2)]);
    const stopWords = new Set(['this','that','with','from','have','been','will','your','what','when','where','which','their','about','would','there','could','other','than','then','them','into','some','like','just','over','more','also','been','each','make','many','most','much','only','such','take','very','after','before','between','both','come','down','even','first','give','good','great','high','last','long','made','make','must','name','part','same','still','such','tell','time','upon','well','work','year','back','call','does','find','help','here','keep','know','left','look','need','next','only','open','play','real','seem','show','side','turn','under','used','want','well','went','were','while']);

    allWords.forEach(w => {
      if (stopWords.has(w)) return;
      const in1 = freq1[w] || 0;
      const in2 = freq2[w] || 0;
      if (in1 > 2 && in2 > 2) common.push({ word: w, freq1: in1, freq2: in2 });
      else if (in1 > 3 && in2 === 0) uniqueTo1.push({ word: w, freq: in1 });
      else if (in2 > 3 && in1 === 0) uniqueTo2.push({ word: w, freq: in2 });
    });

    common.sort((a, b) => (b.freq1 + b.freq2) - (a.freq1 + a.freq2));
    uniqueTo1.sort((a, b) => b.freq - a.freq);
    uniqueTo2.sort((a, b) => b.freq - a.freq);

    return { common: common.slice(0, 20), uniqueTo1: uniqueTo1.slice(0, 20), uniqueTo2: uniqueTo2.slice(0, 20) };
  } catch (e) {
    showToast('Gap analysis failed: ' + e.message);
    return null;
  }
}

// ============ INIT ============
async function init() {
  state.projects = await dbGetAll('projects');
  render();
}

init();
