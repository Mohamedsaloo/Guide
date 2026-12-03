globalThis.File = globalThis.File || require('buffer').File;

require('dotenv').config();

const { Client } = require('discord.js-selfbot-v13');
const axios = require('axios');
const cheerio = require('cheerio');

const TOKEN = process.env.DISCORD_TOKEN;
const COOKIE = process.env.WT_COOKIE;
const BASE = 'https://wolfteam.softnyx-is.com/Profile/';
const RANK_BASE = (process.env.RANK_BASE || 'https://wolfrank.softnyx-is.com/').replace(/\/?$/, '/');
const RANK_SV = Number(process.env.RANK_SV) || 8;
const PREFIX = process.env.PREFIX || '!';
const RETURN_DAYS = Number(process.env.RETURN_DAYS) || 22;
const CLEAR_USER_ID = process.env.CLEAR_USER_ID || '927888542187814963';
const DAY_MS = 86400000;
const MAX_SCAN = 3000;

if (!TOKEN || !COOKIE) {
  console.error('Missing DISCORD_TOKEN or WT_COOKIE in .env');
  process.exit(1);
}

const client = new Client();

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const MARK_BY_CODE = {
  1001: 'SF 0', 1002: 'SF 1', 1003: 'SF 2',
  1004: 'Assassin 0', 1005: 'Assassin 1', 1006: 'Assassin 2',
  2001: 'Bomb 0', 2002: 'Bomb 1', 2003: 'Bomb 2',
  2004: 'King 0', 2005: 'King 1', 2006: 'King 2',
  3001: 'Trash 0', 3002: 'Trash 1', 3003: 'Trash 2',
  3004: 'Santa 0', 3005: 'Santa 1', 3006: 'Santa 2',
  3007: 'Jackpot 0', 3008: 'Jackpot 1', 3009: 'Jackpot 2'
};

const CATS = {
  gp: { id: 0, label: 'GP' },
  win: { id: 1, label: 'Wins' },
  kill: { id: 2, label: 'Kills' },
  hs: { id: 3, label: 'Headshots' },
  wolf: { id: 4, label: 'Wolf kills' },
  w5: { id: 20, label: '5 waves' },
  w10: { id: 21, label: '10 waves' },
  w15: { id: 22, label: '15 waves' },
  boss: { id: 23, label: 'Boss mode' },
};

const RANK_CATS = ['gp', 'win', 'kill', 'hs', 'wolf'];

const PERIODS = {
  t: { id: 0, label: 'all time' },
  total: { id: 0, label: 'all time' },
  all: { id: 0, label: 'all time' },
  d: { id: 1, label: 'daily' },
  daily: { id: 1, label: 'daily' },
  w: { id: 2, label: 'weekly' },
  weekly: { id: 2, label: 'weekly' },
  m: { id: 3, label: 'monthly' },
  monthly: { id: 3, label: 'monthly' },
};

const PERIOD_HELP = 'd = daily, w = weekly, m = monthly, t = all time (default)';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function toList(x) {
  if (!x) return [];
  if (Array.isArray(x)) return x;
  if (typeof x === 'object') return Object.values(x);
  return [];
}

function fmt(n) {
  const v = Number(String(n).replace(/,/g, ''));
  return Number.isNaN(v) ? String(n) : v.toLocaleString('en-US');
}

function rankText(r) {
  const s = String(r ?? '').trim();
  if (!s || s === '0' || s === '-') return 'Unranked';
  return '#' + fmt(s);
}

function parseJson(data) {
  if (typeof data === 'object' && data !== null) return data;
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}

async function call(endpoint, nickname) {
  const { data } = await axios.post(
    BASE + 'Ajax/' + endpoint,
    new URLSearchParams({ nickname }).toString(),
    {
      headers: {
        'User-Agent': UA,
        'Cookie': COOKIE,
        'Referer': BASE + 'ProfileCard.aspx?nickname=' + encodeURIComponent(nickname),
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      },
      validateStatus: () => true,
    }
  );
  return parseJson(data);
}

async function rankJson(method, body) {
  const { data } = await axios.post(
    RANK_BASE + 'RankAPI.asmx/' + method,
    JSON.stringify(body),
    {
      headers: {
        'User-Agent': UA,
        'Accept': 'application/json, text/javascript, */*; q=0.01',
        'Origin': RANK_BASE.replace(/\/$/, ''),
        'Referer': RANK_BASE,
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': 'application/json; charset=UTF-8',
      },
      validateStatus: () => true,
    }
  );
  return parseJson(data);
}

async function rankHtml(category, ranktype) {
  const { data } = await axios.post(
    RANK_BASE + 'RankListAjax.aspx',
    new URLSearchParams({
      category: String(category),
      ranktype: String(ranktype),
      sv: String(RANK_SV),
    }).toString(),
    {
      headers: {
        'User-Agent': UA,
        'Accept': 'text/html, */*; q=0.01',
        'Origin': RANK_BASE.replace(/\/$/, ''),
        'Referer': RANK_BASE,
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      },
      validateStatus: () => true,
    }
  );
  return typeof data === 'string' ? data : '';
}

function nameVariants(nick) {
  const list = [
    nick,
    nick.toLowerCase(),
    nick.toUpperCase(),
    nick.charAt(0).toUpperCase() + nick.slice(1).toLowerCase(),
  ];
  return [...new Set(list)];
}

async function findUser(nick) {
  for (const name of nameVariants(nick)) {
    const info = await call('G_UserInfo.aspx', name);
    if (!info || !info.returninfo) return { error: 'login' };

    const code = info.returninfo.code;
    if (code === 'NBBay_MEMBER_NotFoundUser') return { error: 'login' };
    if (code === 'S000' && info.datainfo && info.datainfo[2]) {
      return { info };
    }
  }
  return { error: 'notfound' };
}

async function fetchProfile(nickname) {
  const found = await findUser(nickname);
  if (found.error) return found;

  const d = toList(found.info.datainfo);
  const realNick = d[2];

  const [marks, weapons] = await Promise.all([
    call('G_UseMarkInfo.aspx', realNick),
    call('G_WeaponInfo.aspx', realNick),
  ]);

  const typeTotal = (+d[12]) + (+d[13]) + (+d[14]);
  const pct = (n) => typeTotal ? ((n / typeTotal) * 100).toFixed(1) : '0';

  const markList = [];
  if (marks && marks.returninfo && marks.returninfo.code === 'S000') {
    for (const m of toList(marks.datainfo)) {
      markList.push(MARK_BY_CODE[m.d0] || 'None');
    }
  }

  const weaponList = [];
  if (weapons && weapons.returninfo && weapons.returninfo.code === 'S000') {
    for (const w of toList(weapons.datainfo)) {
      weaponList.push([w.d7, w.d8, w.d9, w.d10, w.d11, w.d12].filter(Boolean).join(' / '));
    }
  }

  return {
    nick: realNick,
    grade: d[24],
    gp: d[10],
    gpToNext: d[22],
    totRank: d[20],
    monthRank: d[21],
    win: +d[6],
    lose: +d[7],
    winRat: (+d[8]).toFixed(1),
    kill: +d[3],
    death: +d[4],
    headshot: pct(+d[12]),
    grenade: pct(+d[13]),
    wolf: pct(+d[14]),
    lastLogin: d[15],
    prideName: d[17],
    prideMembers: d[16],
    prideRank: d[19],
    marks: markList,
    weapons: weaponList,
  };
}

function parseLastLogin(s) {
  const m = /^(\d{2})-(\d{2})-(\d{4})\s+(\d{2}):(\d{2}):(\d{2})$/.exec(String(s).trim());
  if (!m) return null;
  return new Date(+m[3], +m[1] - 1, +m[2], +m[4], +m[5], +m[6]);
}

function fmtDate(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${p(date.getMonth() + 1)}-${p(date.getDate())}-${date.getFullYear()}`;
}

function returnEventInfo(lastLogin) {
  const last = parseLastLogin(lastLogin);
  if (!last) return null;

  const idleDays = Math.max(0, Math.floor((Date.now() - last.getTime()) / DAY_MS));
  const eligibleAt = new Date(last.getTime() + RETURN_DAYS * DAY_MS);

  if (idleDays >= RETURN_DAYS) {
    return {
      idleDays,
      text: `Eligible. Offline for ${fmt(idleDays)} days (needs ${RETURN_DAYS}+)`,
    };
  }

  const left = RETURN_DAYS - idleDays;
  return {
    idleDays,
    text: `Not yet. ${left} more day${left === 1 ? '' : 's'} offline needed (from ${fmtDate(eligibleAt)})`,
  };
}

function formatProfile(p) {
  const kd = p.death ? (p.kill / p.death).toFixed(2) : String(p.kill);
  const slots = ['Standard', 'Weapon 1', 'Weapon 2', 'Weapon 3'];
  const out = [];

  out.push(`**${p.nick}**  -  ${p.grade}`);
  out.push(`GP: ${p.gp}  (${p.gpToNext} GP left for the next grade)`);
  out.push('');

  out.push('**Ranking**');
  out.push(`All time: ${rankText(p.totRank)}   |   This month: ${rankText(p.monthRank)}`);
  out.push('');

  out.push('**Battles**');
  out.push(`Wins: ${fmt(p.win)}   |   Losses: ${fmt(p.lose)}   |   Win rate: ${p.winRat}%`);
  out.push(`Kills: ${fmt(p.kill)}   |   Deaths: ${fmt(p.death)}   |   K/D: ${kd}`);
  out.push(`Kill types: Headshot ${p.headshot}%   |   Grenade ${p.grenade}%   |   Wolf ${p.wolf}%`);
  out.push('');

  out.push('**Pride**');
  out.push(
    p.prideName
      ? `${p.prideName}   |   ${p.prideMembers} members   |   Rank ${rankText(p.prideRank)}`
      : 'Not in a pride'
  );
  out.push('');

  out.push('**Marks**');
  out.push(p.marks.length ? p.marks.join(', ') : 'None equipped');

  if (p.weapons.length) {
    out.push('');
    out.push('**Equipment**');
    p.weapons.forEach((w, i) => out.push(`${slots[i] || 'Weapon ' + i}: ${w || '-'}`));
  }

  out.push('');
  out.push('**Activity**');

  const ev = returnEventInfo(p.lastLogin);
  if (ev) {
    out.push(`Last login: ${p.lastLogin}  (${fmt(ev.idleDays)} days ago)`);
    out.push(`Comeback event: ${ev.text}`);
  } else {
    out.push(`Last login: ${p.lastLogin}`);
  }

  return out.join('\n');
}

async function searchRank(nick, catId, rankType) {
  for (const name of nameVariants(nick)) {
    const res = await rankJson('GetRankingSearch', {
      sv: RANK_SV,
      category: catId,
      ranktype: String(rankType),
      searchType: 'callsign',
      searchValue: name,
    });

    if (!res || !res.d) return { error: true };

    const d = res.d;
    const count = d.row ? Number(d.row.rowCnt) : 0;
    if (!count) continue;

    const list = toList(d.data);
    const exact = list.find((x) => String(x.nm).toLowerCase() === nick.toLowerCase());
    return { item: exact || null };
  }
  return { item: null };
}

async function fetchRanks(nick, rankType) {
  return Promise.all(
    RANK_CATS.map(async (key) => ({ key, res: await searchRank(nick, CATS[key].id, rankType) }))
  );
}

function formatRanks(nick, periodLabel, results) {
  const out = [`**${nick}**  -  leaderboard position (${periodLabel})`, ''];

  for (const { key, res } of results) {
    const label = CATS[key].label;

    if (res.error) {
      out.push(`${label}: could not load`);
    } else if (!res.item) {
      out.push(`${label}: not ranked`);
    } else if (key === 'win') {
      out.push(`${label}: ${rankText(res.item.rank)}  -  ${fmt(res.item.pt)} W / ${fmt(res.item.ls)} L`);
    } else if (key === 'gp') {
      out.push(`${label}: ${rankText(res.item.rank)}  -  ${fmt(res.item.pt)} points`);
    } else {
      out.push(`${label}: ${rankText(res.item.rank)}  -  ${fmt(res.item.pt)}`);
    }
  }

  return out.join('\n');
}

function parseTop(html) {
  const $ = cheerio.load(html);
  const rows = [];

  $('table tr').each((_, tr) => {
    const tds = $(tr).find('td');
    if (tds.length < 3) return;

    const rank = $(tds[0]).text().trim();
    const name = $(tds[1]).text().trim();
    const points = tds
      .slice(2)
      .map((__, td) => $(td).text().trim())
      .get()
      .join(' / ');

    rows.push({ rank, name, points });
  });

  return rows;
}

async function clearBotMessages(channel, limit) {
  let before;
  let deleted = 0;
  let scanned = 0;

  while (deleted < limit && scanned < MAX_SCAN) {
    const options = { limit: 100 };
    if (before) options.before = before;

    const batch = await channel.messages.fetch(options);
    if (!batch.size) break;

    before = batch.last().id;
    scanned += batch.size;

    const mine = batch.filter((m) => m.author.id === client.user.id && m.deletable);

    for (const m of mine.values()) {
      if (deleted >= limit) break;
      try {
        await m.delete();
        deleted++;
      } catch {}
      await sleep(1200);
    }
  }

  return deleted;
}

function helpText() {
  return [
    '**Commands**',
    '',
    `${PREFIX}game NICK`,
    'Profile card: grade, GP, kills, weapons, last login and comeback event.',
    '',
    `${PREFIX}rank NICK [d|w|m|t]`,
    'Leaderboard position of a player.',
    '',
    `${PREFIX}top CATEGORY [d|w|m|t]`,
    'Top 10 players in a category.',
    `Categories: ${Object.keys(CATS).join(', ')}`,
    '',
    `Period: ${PERIOD_HELP}`,
    '',
    `${PREFIX}clear [count]`,
    'Deletes the bot messages in this channel to keep it clean (restricted to one user).',
    '',
    'Examples:',
    `${PREFIX}game mahmoud26000`,
    `${PREFIX}rank mahmoud26000 w`,
    `${PREFIX}top kill m`,
  ].join('\n');
}

const ERR_COOKIE = [
  '**Could not read game data**',
  'The login cookie is missing or expired.',
  'Log in to the game site again, copy the new `Softnyx%5FArabIS` cookie into `WT_COOKIE` in the .env file, then restart the bot.',
].join('\n');

async function handleGame(msg, args) {
  const nick = args.join(' ').trim();
  if (!nick) {
    return msg.reply(`**Missing nickname**\nUsage: ${PREFIX}game NICK\nExample: ${PREFIX}game mahmoud26000`);
  }

  const p = await fetchProfile(nick);
  if (p.error === 'login') return msg.reply(ERR_COOKIE);
  if (p.error === 'notfound') {
    return msg.reply(`**Player not found**\nNo player named **${nick}**. Check the spelling (capital or small letters do not matter).`);
  }

  return msg.reply(formatProfile(p));
}

async function handleRank(msg, args) {
  const parts = [...args];
  let period = PERIODS.t;

  if (parts.length > 1 && PERIODS[parts[parts.length - 1].toLowerCase()]) {
    period = PERIODS[parts.pop().toLowerCase()];
  }

  const nick = parts.join(' ').trim();
  if (!nick) {
    return msg.reply(`**Missing nickname**\nUsage: ${PREFIX}rank NICK [d|w|m|t]\n${PERIOD_HELP}\nExample: ${PREFIX}rank mahmoud26000 w`);
  }

  const results = await fetchRanks(nick, period.id);

  if (results.every((r) => r.res.error)) {
    return msg.reply(
      '**Ranking service did not answer**\nThe ranking site returned an unexpected reply. Check that `RANK_BASE` and `RANK_SV` in the .env file match (softnyx-is.com uses 8, softnyx-mena.com uses 4).'
    );
  }

  if (results.every((r) => !r.res.error && !r.res.item)) {
    return msg.reply(`**No ranking found**\n**${nick}** is not on any leaderboard for ${period.label}. The name may be misspelled, or the player is outside the listed ranks.`);
  }

  return msg.reply(formatRanks(nick, period.label, results));
}

async function handleTop(msg, args) {
  const catKey = (args[0] || '').toLowerCase();
  const cat = CATS[catKey];

  if (!cat) {
    return msg.reply(
      `**Missing or unknown category**\nUsage: ${PREFIX}top CATEGORY [d|w|m|t]\nCategories: ${Object.keys(CATS).join(', ')}\n${PERIOD_HELP}\nExample: ${PREFIX}top gp d`
    );
  }

  const periodKey = (args[1] || 't').toLowerCase();
  const period = PERIODS[periodKey];

  if (!period) {
    return msg.reply(`**Unknown period "${args[1]}"**\n${PERIOD_HELP}\nExample: ${PREFIX}top ${catKey} w`);
  }

  const html = await rankHtml(cat.id, period.id);
  const rows = parseTop(html);

  if (!rows.length) {
    return msg.reply('**No ranking data**\nThe ranking site did not return a table. Check `RANK_SV` in the .env file (8 for softnyx-is.com).');
  }

  const out = [`**Top 10  -  ${cat.label}  (${period.label})**`, ''];
  rows.slice(0, 10).forEach((r) => {
    out.push(`${r.rank}.  ${r.name}  -  ${fmt(r.points)}`);
  });

  return msg.reply(out.join('\n'));
}

async function handleClear(msg, args) {
  if (msg.author.id !== CLEAR_USER_ID) return;

  const n = parseInt(args[0], 10);
  const limit = n > 0 ? n : Infinity;

  const count = await clearBotMessages(msg.channel, limit);
  const note = await msg.channel.send(`Cleaned ${count} bot message${count === 1 ? '' : 's'}.`);
  setTimeout(() => note.delete().catch(() => {}), 4000);
}

client.on('messageCreate', async (msg) => {
  const content = msg.content.trim();
  if (!content.startsWith(PREFIX)) return;

  const [cmdRaw, ...args] = content.slice(PREFIX.length).trim().split(/\s+/);
  const cmd = (cmdRaw || '').toLowerCase();

  if (!['game', 'rank', 'top', 'clear', 'help'].includes(cmd)) return;

  try {
    if (cmd === 'clear') return await handleClear(msg, args);

    msg.channel.sendTyping().catch(() => {});

    if (cmd === 'help') return await msg.reply(helpText());
    if (cmd === 'game') return await handleGame(msg, args);
    if (cmd === 'rank') return await handleRank(msg, args);
    if (cmd === 'top') return await handleTop(msg, args);
  } catch (e) {
    msg.reply(`**Something went wrong**\n${e.message}\nTry again, and if it keeps happening check the console of the bot.`).catch(() => {});
  }
});

client.on('ready', () => {
  console.log(`${client.user.username} is ready (prefix: ${PREFIX})`);
});

client.login(TOKEN);