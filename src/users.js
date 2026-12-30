// Edição de jogadores: usada pelo painel (/painel-config → Usuários) e pelos comandos de admin.
const { UserSelectMenuBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, ButtonStyle } = require('discord.js');
const db = require('./store');
const { ic } = require('./icons');
const { base, btn, row, eph, mention, log } = require('./ui');
const { ensurePlayer, ranking, markNicks, applyNick } = require('./rank');
const { profileEmbed } = require('./profile');

const FIELDS = { points: 'Pontos de rank', coins: 'Points (loja)', wins: 'Vitórias', losses: 'Derrotas', matches: 'Partidas', mvps: 'MVPs', wo: 'W.O.', warns: 'Advertências' };

// op: add | remove | set
async function editStat(client, by, member, field, op, n) {
  const p = ensurePlayer(member), before = p[field] ?? 0;
  const after = Math.max(0, op === 'set' ? n : before + (op === 'add' ? n : -n));
  p[field] = after;
  // Vitória ou derrota lançada à mão também conta como partida (e coloca a pessoa no ranking).
  if (field === 'wins' || field === 'losses') p.matches = Math.max(p.wins + p.losses, p.matches + (after - before));
  await applyNick(client, p.id); markNicks();
  log(client, base().setTitle(`${ic('edit')} ${FIELDS[field]} alterado`).setDescription(`${mention(by)} alterou ${mention(p.id)}: ${before} → ${after}`));
  return { p, before, after };
}

function listView() {
  const all = [...db.players.values()], ranked = ranking();
  const others = all.filter(p => !ranked.includes(p));
  const lines = [...ranked, ...others].slice(0, 20).map(p => {
    const pos = ranked.indexOf(p) + 1;
    return `${pos ? `**#${pos}**` : '`sem rank`'} <@${p.id}> · ${p.points} pts · ${p.wins}V ${p.losses}D · ${p.warns}/${db.cfg.maxWarns} adv`;
  });
  const e = base().setTitle(`${ic('users')} Usuários (${all.length})`).setDescription(
    `Escolha qualquer membro abaixo para ver e editar.\n\n${lines.join('\n') || 'Nenhum jogador registrado ainda.'}${all.length > 20 ? `\n…e mais ${all.length - 20}.` : ''}`);
  return { embeds: [e], components: [
    row(new UserSelectMenuBuilder().setCustomId('cfg:usel').setPlaceholder('Selecione o usuário')),
    row(btn('cfg:go:home', 'Voltar', ButtonStyle.Secondary, 'home'))] };
}

function userView(member, confirmReset = false) {
  const p = ensurePlayer(member), id = member.id;
  const sel = new StringSelectMenuBuilder().setCustomId(`cfg:ufield:${id}`).setPlaceholder('Editar uma informação...')
    .addOptions(Object.entries(FIELDS).map(([value, label]) => ({ value, label, description: `Atual: ${p[value] ?? 0}` })));
  return { embeds: [profileEmbed(member.user, member)], components: [
    row(sel),
    row(btn(`cfg:uwarn:${id}:add`, 'Advertir', ButtonStyle.Danger, 'warn'), btn(`cfg:uwarn:${id}:remove`, 'Tirar advertência', ButtonStyle.Success, 'check')),
    row(btn(`cfg:unick:${id}`, p.hideRank ? 'Mostrar RANK no nome' : 'Ocultar RANK no nome', ButtonStyle.Secondary, 'refresh'),
      btn(`cfg:ureset:${id}${confirmReset ? ':yes' : ''}`, confirmReset ? 'Confirmar: zerar tudo' : 'Zerar dados', ButtonStyle.Danger, 'trash'),
      btn('cfg:ulist', 'Voltar', ButtonStyle.Secondary, 'home'))] };
}

// Recebe as interações cfg:u*  (a permissão de admin já foi checada no painel)
async function handleUsers(i) {
  const [, a, id, extra] = i.customId.split(':');
  if (a === 'ulist') return i.update(listView());
  const member = await i.guild.members.fetch(a === 'usel' ? i.values[0] : id).catch(() => null);
  if (!member || member.user.bot) return i.reply(eph('Usuário inválido ou fora do servidor.'));

  if (a === 'ufield') {
    const field = i.values[0], p = ensurePlayer(member);
    const input = new TextInputBuilder().setCustomId('v').setStyle(TextInputStyle.Short).setRequired(true)
      .setLabel('+5 adiciona, -5 remove, 5 define').setPlaceholder(`Atual: ${p[field] ?? 0}`);
    return i.showModal(new ModalBuilder().setCustomId(`cfg:umodal:${id}:${field}`).setTitle(`Editar ${FIELDS[field]}`).addComponents(new ActionRowBuilder().addComponents(input)));
  }
  let value;
  if (a === 'umodal') {
    value = i.fields.getTextInputValue('v').trim().match(/^([+-])?\s*(\d{1,9})$/);
    if (!value) return i.reply(eph('Valor inválido. Exemplos: `+5`, `-5` ou `5`.'));
  }
  await i.deferUpdate();   // trocar apelido pode demorar mais que o limite de 3s do Discord
  if (a === 'umodal') await editStat(i.client, i.user.id, member, extra, value[1] === '+' ? 'add' : value[1] === '-' ? 'remove' : 'set', Number(value[2]));
  else if (a === 'uwarn') await editStat(i.client, i.user.id, member, 'warns', extra, 1);
  else if (a === 'unick') { const p = ensurePlayer(member); p.hideRank = !p.hideRank; await applyNick(i.client, id); }
  else if (a === 'ureset') {
    if (extra !== 'yes') return i.editReply(userView(member, true));
    Object.assign(ensurePlayer(member), Object.fromEntries(Object.keys(FIELDS).map(k => [k, 0])), { seenMatches: 0 });
    await applyNick(i.client, id); markNicks();
    log(i.client, base().setTitle(`${ic('trash')} Dados zerados`).setDescription(`${mention(i.user.id)} zerou os dados de ${mention(id)}.`));
  }
  return i.editReply(userView(member));
}
module.exports = { FIELDS, editStat, listView, handleUsers };
