const db = require('./store');

const cleanName = n => n.replace(/^RANK\s*\d+\s*\|\s*/i, '');
function ensurePlayer(member) {
  let p = db.players.get(member.id);
  if (!p) {
    p = { id: member.id, base: cleanName(member.displayName), points: 0, coins: 0, wins: 0, losses: 0, mvps: 0, matches: 0, nickPos: null, joined: db.players.size };
    db.players.set(member.id, p);
  }
  return p;
}
const ranking = () => [...db.players.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || a.joined - b.joined);
const position = id => ranking().findIndex(p => p.id === id) + 1;
function markNicks() { ranking().forEach((p, i) => { if (p.nickPos !== i + 1) db.pendingNick.add(p.id); }); }

// Atualiza 1 apelido a cada 1,5s para respeitar o rate limit do Discord.
function startNickWorker(client) {
  setInterval(async () => {
    const id = db.pendingNick.values().next().value; if (!id) return;
    db.pendingNick.delete(id);
    const p = db.players.get(id), guild = client.guilds.cache.get(db.guildId); if (!p || !guild) return;
    const pos = position(id);
    try {
      const m = await guild.members.fetch(id);
      const nick = `RANK ${pos} | ${p.base}`.slice(0, 32);
      if (m.nickname !== nick) await m.setNickname(nick, 'Fa1th Ranked');
    } catch {}
    p.nickPos = pos;
  }, 1500);
}
module.exports = { ensurePlayer, ranking, position, markNicks, startNickWorker };
