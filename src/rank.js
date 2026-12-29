const db = require('./store');

const cleanName = n => n.replace(/^RANK\s*\d+\s*\|\s*/i, '');

function ensurePlayer(member) {
  let p = db.players.get(member.id);
  if (!p) {
    p = { id: member.id, base: cleanName(member.displayName), points: 0, coins: 0, wins: 0, losses: 0, mvps: 0, matches: 0,
      joined: db.players.size, hideRank: false, lastNick: null, seenMatches: 0 };
    db.players.set(member.id, p);
  }
  return p;
}

// Ranking: mais pontos = melhor posição (desempate: mais vitórias, depois quem entrou primeiro).
const ranking = () => [...db.players.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || a.joined - b.joined);
const position = id => ranking().findIndex(p => p.id === id) + 1;

function nickFor(p, pos) {
  if (p.hideRank) return p.base.slice(0, 32);
  const prefix = `RANK ${pos} | `;
  return (prefix + p.base.slice(0, 32 - prefix.length));
}

// Marca quem precisa trocar de apelido. Quem acabou de jogar vai primeiro da fila.
function markNicks() {
  const prio = [], rest = [];
  ranking().forEach((p, i) => {
    const changed = p.matches !== p.seenMatches;
    if (changed || p.lastNick !== nickFor(p, i + 1)) (changed ? prio : rest).push(p.id);
  });
  db.pendingNick = new Set([...prio, ...[...db.pendingNick].filter(id => !prio.includes(id)), ...rest.filter(id => !db.pendingNick.has(id))]);
}

async function applyNick(client, id) {
  const p = db.players.get(id), guild = client.guilds.cache.get(db.guildId);
  if (!p || !guild) return { ok: false, error: 'jogador ou servidor não encontrado' };
  const nick = nickFor(p, position(id));
  try {
    const m = await guild.members.fetch(id);
    if (m.nickname !== nick) await m.setNickname(nick, 'Fa1th Ranked');
    p.lastNick = nick; p.seenMatches = p.matches;
    return { ok: true };
  } catch (e) {
    console.warn(`[nick] não consegui renomear ${id}: ${e.message} (o bot precisa de "Gerenciar Apelidos" e de um cargo ACIMA do jogador)`);
    return { ok: false, error: e.message };
  }
}

// 1 apelido a cada 1,2s para respeitar o rate limit do Discord.
function startNickWorker(client) {
  setInterval(async () => {
    const id = db.pendingNick.values().next().value; if (!id) return;
    db.pendingNick.delete(id);
    await applyNick(client, id);
  }, 1200);
}

module.exports = { ensurePlayer, ranking, position, markNicks, applyNick, startNickWorker };
