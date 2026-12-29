const db = require('./store');
const { ic } = require('./icons');
const { base } = require('./ui');
const { position } = require('./rank');

function profileEmbed(user, member) {
  const p = db.players.get(user.id);
  const name = p?.base ?? member?.displayName ?? user.username;
  const pos = p ? position(p.id) : null;
  const wr = p && p.matches ? Math.round((p.wins / p.matches) * 100) : 0;
  const e = base().setTitle(`${ic('user')} ${name}`).setThumbnail(user.displayAvatarURL({ size: 256 })).addFields(
    { name: `${ic('medal')} Rank`, value: pos ? `**#${pos}**` : '`sem rank`', inline: true },
    { name: `${ic('star')} Pontos de rank`, value: `${p?.points ?? 0}`, inline: true },
    { name: `${ic('coins')} Points (loja)`, value: `${p?.coins ?? 0}`, inline: true },
    { name: `${ic('trophy')} Vitórias`, value: `${p?.wins ?? 0}`, inline: true },
    { name: `${ic('x')} Derrotas`, value: `${p?.losses ?? 0}`, inline: true },
    { name: `${ic('chart')} Aproveitamento`, value: `${wr}%`, inline: true },
    { name: `${ic('swords')} Partidas`, value: `${p?.matches ?? 0}`, inline: true },
    { name: `${ic('crown')} MVPs`, value: `${p?.mvps ?? 0}`, inline: true },
  );
  if (!p) e.setDescription('Este jogador ainda não jogou nenhuma fila ranked.');
  return e;
}
module.exports = { profileEmbed };
