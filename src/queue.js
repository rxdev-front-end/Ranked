const { ChannelType, StringSelectMenuBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const db = require('./store');
const { ic, ib } = require('./icons');
const { render, base, btn, row, eph, mention, isAdmin, log } = require('./ui');
const { ensurePlayer, markNicks } = require('./rank');

const typeName = t => (t === 'mob' ? 'Mobile' : 'Emulador');
const nameOf = id => db.players.get(id)?.base ?? id;

function activeOf(id) {
  for (const q of db.queues.values()) if (['open', 'started'].includes(q.status) && q.teams.flat().includes(id)) return q;
  return null;
}

// ───────── FILA ─────────
function queueEmbed(q) {
  const e = render('queue', { modo: q.mode, tipo: typeName(q.type) });
  const total = q.size * 2, cnt = q.teams.flat().length;
  q.teams.forEach((t, i) => {
    const lines = [];
    for (let s = 0; s < q.size; s++) lines.push(t[s] ? `${ic('t_dot_r')} ${mention(t[s])}${t[s] === q.ownerId ? ` ${ic('crown')}` : ''}` : `${ic('t_dot_g')} Livre`);
    e.addFields({ name: `Participantes (${t.length}/${q.size})`, value: lines.join('\n') });
  });
  e.setFooter({ text: `Aguardando ${total - cnt} jogador${total - cnt === 1 ? '' : 'es'}.` });
  return e;
}
const queueButtons = q => row(
  btn('q:join', `Entrar na fila [${q.teams.flat().length}/${q.size * 2}]`, ButtonStyle.Success, 't_check'),
  btn('q:close', 'Encerrar fila', ButtonStyle.Secondary, 't_close'),
  btn('q:leave', 'Sair da fila', ButtonStyle.Danger, 't_x'),
);

async function createQueue(message, mode, type) {
  if (activeOf(message.author.id)) return message.reply({ content: 'Você já está em uma fila ou partida ativa.', allowedMentions: { repliedUser: false } });
  ensurePlayer(message.member); markNicks();
  const q = { id: null, channelId: message.channelId, ownerId: message.author.id, mode, type, size: db.MODES[mode], teams: [[message.author.id], []], status: 'open' };
  const sent = await message.reply({ embeds: [queueEmbed(q)], components: [queueButtons(q)], allowedMentions: { repliedUser: false } });
  q.id = sent.id; db.queues.set(q.id, q);
}

async function handleQueue(i) {
  const q = db.queues.get(i.message.id);
  if (!q || q.status !== 'open') return i.reply(eph('Esta fila não está mais ativa.'));
  const uid = i.user.id, action = i.customId.split(':')[1];

  if (action === 'join') {
    if (q.teams.flat().includes(uid)) return i.reply(eph('Você já está nesta fila.'));
    if (activeOf(uid)) return i.reply(eph('Você já está em outra fila ou partida.'));
    ensurePlayer(i.member); markNicks();
    q.teams[q.teams[0].length <= q.teams[1].length ? 0 : 1].push(uid);
    await i.update({ embeds: [queueEmbed(q)], components: [queueButtons(q)] });
    if (q.teams.flat().length === q.size * 2) await startMatch(i.client, q, i.message);
  } else if (action === 'leave') {
    if (!q.teams.flat().includes(uid)) return i.reply(eph('Você não está nesta fila.'));
    if (uid === q.ownerId) return i.reply(eph('Você é o dono da fila. Use **Encerrar fila**.'));
    q.teams = q.teams.map(t => t.filter(x => x !== uid));
    await i.update({ embeds: [queueEmbed(q)], components: [queueButtons(q)] });
  } else if (action === 'close') {
    if (uid !== q.ownerId && !isAdmin(i.member)) return i.reply(eph('Somente quem criou a fila pode encerrá-la.'));
    q.status = 'closed'; db.queues.delete(q.id);
    await i.update({ embeds: [base().setTitle(`${ic('ban')} Fila encerrada`).setDescription(`Encerrada por ${mention(uid)}.`)], components: [] });
  }
}

// ───────── PARTIDA ─────────
function describe(kind, v) {
  return kind === 'win' ? `Vencedor: **Equipe ${+v + 1}**` : kind === 'creator' ? `Criador da sala: ${mention(v)}` : `MVP: ${mention(v)}`;
}
function matchEmbed(m) {
  const e = render('match', { n: m.n, modo: m.mode, tipo: typeName(m.type) });
  m.teams.forEach((t, i) => e.addFields({ name: `Equipe ${i + 1}`, value: t.map((id, k) => `${k === 0 ? ic('crown') : ic('users')} **${k === 0 ? 'Capitão' : 'Jogador'}:** ${mention(id)}`).join('\n') }));
  const st = (k, text) => (m.pending[k] ? `${ic('clock')} aguardando aprovação` : text ?? `${ic('clock')} pendente`);
  e.addFields({ name: '\u200b', value: [
    `${ic('trophy')} **Vencedor:** ${st('win', m.winner !== null ? `${ic('check')} Equipe ${m.winner + 1}` : null)}`,
    `${ic('key')} **Criador:** ${st('creator', m.creator ? `${ic('check')} ${mention(m.creator)}` : null)}`,
    `${ic('medal')} **MVP:** ${st('mvp', m.mvp ? `${ic('check')} ${mention(m.mvp)}` : null)}`,
  ].join('\n') });
  return e;
}
const matchButtons = (m, off = false) => {
  const o = (value, label, description, icon) => { const e = ib(icon); return { value, label, description, ...(e ? { emoji: e } : {}) }; };
  return [row(new StringSelectMenuBuilder().setCustomId('m:act').setPlaceholder('Clique aqui para fazer uma ação na partida...').setDisabled(off).addOptions(
    o('win', 'Definir Vencedor', 'Clique aqui para definir o vencedor da partida.', 'trophy'),
    o('creator', 'Definir Criador', 'Clique aqui para definir o criador da partida.', 'crown'),
    o('mvp', 'Definir MVP', 'Clique aqui para definir o MVP da partida.', 'podium'),
    o('close', 'Encerrar', 'Clique aqui para encerrar a partida.', 'ban'),
    o('cancel', 'Cancelar (admin)', 'Somente administradores do bot.', 'x'),
  ))];
};

async function startMatch(client, q, msg) {
  q.status = 'started';
  const n = ++db.matchCounter, players = q.teams.flat();
  try {
    const thread = await msg.channel.threads.create({ name: `partida-${n}-${q.mode}`, type: ChannelType.PrivateThread, invitable: false, autoArchiveDuration: 1440, reason: 'Partida ranked' });
    for (const id of players) await thread.members.add(id).catch(() => {});
    const m = { n, threadId: thread.id, queueId: q.id, channelId: msg.channelId, ownerId: q.ownerId, mode: q.mode, type: q.type, teams: q.teams, winner: null, creator: null, mvp: null, pending: {}, closing: false, panelId: null };
    db.matches.set(thread.id, m);
    await msg.edit({ embeds: [render('started', { thread: `<#${thread.id}>`, modo: q.mode, tipo: typeName(q.type) })], components: [] });
    const staff = db.cfg.staffRoleId;
    const panel = await thread.send({
      content: `${players.map(mention).join(' ')}${staff ? ` <@&${staff}>` : ''}`,
      embeds: [matchEmbed(m)], components: matchButtons(m),
      allowedMentions: { users: players, roles: staff ? [staff] : [] },
    });
    m.panelId = panel.id;
  } catch (err) {
    console.error('startMatch', err); q.status = 'open'; q.teams = q.teams.map(t => t.slice(0, -1));
    msg.channel.send('Não consegui criar o tópico da partida. Verifique as permissões do bot (Criar Tópicos Privados / Gerenciar Tópicos).').catch(() => {});
  }
}

async function refreshPanel(thread, m) {
  const msg = await thread.messages.fetch(m.panelId).catch(() => null);
  if (msg) await msg.edit({ embeds: [matchEmbed(m)], components: matchButtons(m) });
}
const apply = (m, kind, v) => { if (kind === 'win') m.winner = +v; else m[kind] = v; delete m.pending[kind]; };

async function handleMatch(i) {
  const m = db.matches.get(i.channelId);
  if (!m) return i.reply(eph('Partida não encontrada.'));
  let [, a, kind] = i.customId.split(':');
  if (i.customId === 'm:act') a = i.values[0];
  const admin = isAdmin(i.member), can = admin || i.user.id === m.ownerId;

  if (['win', 'creator', 'mvp'].includes(a)) {
    if (!can) return i.reply(eph('Somente o dono da fila pode fazer isso.'));
    const opts = a === 'win'
      ? [{ label: 'Equipe 1', value: '0' }, { label: 'Equipe 2', value: '1' }]
      : m.teams.flat().map(id => ({ label: nameOf(id).slice(0, 100), value: id }));
    const sel = new StringSelectMenuBuilder().setCustomId(`m:sel:${a}`).setPlaceholder('Selecione...').addOptions(opts);
    return i.reply({ ...eph('Escolha uma opção:'), components: [row(sel)] });
  }

  if (a === 'sel') {
    if (!can) return i.update({ content: 'Sem permissão.', components: [] });
    const v = i.values[0];
    if (admin) { apply(m, kind, v); await i.update({ content: `${ic('check')} Definido diretamente.`, components: [] }); return refreshPanel(i.channel, m); }
    const ownerTeam = m.teams.findIndex(t => t.includes(m.ownerId)), approverTeam = 1 - ownerTeam;
    const e = base().setTitle(`${ic('shield')} Aprovação necessária`).setDescription(`${mention(i.user.id)} propôs:\n${describe(kind, v)}\n\nUm jogador da **Equipe ${approverTeam + 1}** precisa aprovar.`);
    const sent = await i.channel.send({ content: m.teams[approverTeam].map(mention).join(' '), embeds: [e], components: [row(btn(`m:ap:${kind}`, 'Aprovar', ButtonStyle.Success, 'check'), btn(`m:rj:${kind}`, 'Recusar', ButtonStyle.Danger, 'x'))], allowedMentions: { users: m.teams[approverTeam] } });
    m.pending[kind] = { value: v, approverTeam, approved: new Set(), msgId: sent.id };
    await i.update({ content: `${ic('clock')} Enviado para aprovação.`, components: [] });
    return refreshPanel(i.channel, m);
  }

  if (a === 'ap' || a === 'rj') {
    const p = m.pending[kind];
    if (!p) return i.reply(eph('Esta solicitação não está mais ativa.'));
    if (!m.teams[p.approverTeam].includes(i.user.id) && !admin) return i.reply(eph('Somente jogadores da equipe adversária podem responder.'));
    if (a === 'rj') {
      delete m.pending[kind];
      await i.update({ embeds: [base().setTitle(`${ic('x')} Recusado`).setDescription(`${describe(kind, p.value)}\nRecusado por ${mention(i.user.id)}.`)], components: [], content: '' });
      return refreshPanel(i.channel, m);
    }
    p.approved.add(i.user.id);
    if (p.approved.size >= db.cfg.approvalsNeeded || admin) {
      apply(m, kind, p.value);
      await i.update({ embeds: [base().setTitle(`${ic('check')} Aprovado`).setDescription(`${describe(kind, p.value)}\nAprovado por ${mention(i.user.id)}.`)], components: [], content: '' });
      return refreshPanel(i.channel, m);
    }
    return i.reply(eph(`Aprovação registrada (${p.approved.size}/${db.cfg.approvalsNeeded}).`));
  }

  if (a === 'cancel') {
    if (!admin) return i.reply(eph('Apenas administradores do bot.'));
    await i.update({ components: matchButtons(m, true) });
    return closeOut(i.client, i.channel, m, base().setTitle(`${ic('ban')} Partida cancelada`).setDescription('Cancelada por um administrador. Nenhuma pontuação aplicada.'));
  }

  if (a === 'close') {
    if (!can) return i.reply(eph('Somente o dono da fila pode encerrar.'));
    const miss = [m.winner === null && 'vencedor', !m.creator && 'criador', !m.mvp && 'MVP'].filter(Boolean);
    if (miss.length) return i.reply(eph(`Antes de encerrar, defina: **${miss.join(', ')}**.`));
    if (m.closing) return i.reply(eph('Partida já está sendo encerrada.'));
    await i.update({ components: matchButtons(m, true) });
    return finish(i.client, i.channel, m);
  }
}

async function closeOut(client, thread, m, embed) {
  m.closing = true;
  const q = db.queues.get(m.queueId);
  const qm = await client.channels.fetch(m.channelId).then(c => c.messages.fetch(m.queueId)).catch(() => null);
  if (qm) qm.edit({ embeds: [embed], components: [] }).catch(() => {});
  embed.setDescription(`${embed.data.description}\n\n${ic('clock')} Este tópico será removido em ${db.cfg.deleteThreadSeconds}s.`);
  await thread.send({ embeds: [embed] }).catch(() => {});
  if (q) { q.status = 'done'; db.queues.delete(q.id); }
  db.matches.delete(thread.id);
  setTimeout(() => thread.delete().catch(() => {}), db.cfg.deleteThreadSeconds * 1000);
}

async function finish(client, thread, m) {
  const R = db.cfg.rank, lines = [[], []];
  m.teams.forEach((team, ti) => team.forEach(id => {
    const p = db.players.get(id); if (!p) return;
    const won = ti === m.winner; let dp, dc = won ? R.winCoins : R.lossCoins;
    p.matches++;
    if (won) { p.wins++; dp = R.win; p.points += dp; } else { p.losses++; dp = -Math.min(p.points, R.loss); p.points += dp; }
    if (id === m.mvp) { p.mvps++; dc += R.mvpCoins; }
    if (id === m.creator) dc += R.creatorCoins;
    p.coins += dc;
    lines[ti].push(`${mention(id)}  \`${dp >= 0 ? '+' : ''}${dp} rank\`  \`+${dc} points\``);
  }));
  markNicks();
  const e = render('closed').addFields(
    { name: `${ic('trophy')} Equipe ${m.winner + 1} (Vencedora)`, value: lines[m.winner].join('\n') },
    { name: `${ic('x')} Equipe ${2 - m.winner}`, value: lines[1 - m.winner].join('\n') },
    { name: `${ic('medal')} MVP`, value: mention(m.mvp), inline: true },
    { name: `${ic('key')} Criador`, value: mention(m.creator), inline: true },
  );
  await closeOut(client, thread, m, e);
  log(client, base().setTitle(`${ic('flag')} Partida #${m.n} finalizada`).setDescription(`${m.mode} ${typeName(m.type)} · Vencedor: Equipe ${m.winner + 1}\nMVP: ${mention(m.mvp)} · Criador: ${mention(m.creator)}\nDono da fila: ${mention(m.ownerId)}`));
}

module.exports = { createQueue, handleQueue, handleMatch, typeName };
