require('dotenv').config();
// Servidor mínimo para o Render (Web Service) detectar a porta e para serviços de ping manterem o bot acordado.
require('http').createServer((req, res) => res.end('Fa1th Ranked online')).listen(process.env.PORT || 3000);
const { Client, GatewayIntentBits, SlashCommandBuilder, MessageFlags, ButtonStyle } = require('discord.js');
const db = require('./src/store');
const { loadIcons, ic } = require('./src/icons');
const { render, btn, row, eph, isAdmin } = require('./src/ui');
const { ensurePlayer, startNickWorker, markNicks, applyNick } = require('./src/rank');
const { profileEmbed } = require('./src/profile');
const { createQueue, handleQueue, handleMatch } = require('./src/queue');
const { handleShop } = require('./src/shop');
const panel = require('./src/panel');

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent] });

client.once('ready', async () => {
  console.log(`Online como ${client.user.tag}`);
  await loadIcons(client);
  const cmds = [
    new SlashCommandBuilder().setName('painel-config').setDescription('Painel de controle do bot (administradores)'),
    new SlashCommandBuilder().setName('perfil').setDescription('Veja seu rank, points e estatísticas'),
  ].map(c => c.toJSON());
  if (process.env.GUILD_ID) await client.guilds.cache.get(process.env.GUILD_ID)?.commands.set(cmds); else await client.application.commands.set(cmds);
  db.guildId = process.env.GUILD_ID || client.guilds.cache.first()?.id;
  startNickWorker(client);
});

client.on('interactionCreate', async i => {
  try {
    if (i.guildId) db.guildId = i.guildId;
    if (i.isChatInputCommand()) {
      if (i.commandName === 'painel-config') return isAdmin(i.member) ? i.reply({ ...panel.open(), flags: MessageFlags.Ephemeral }) : i.reply(eph('Sem permissão.'));
      if (i.commandName === 'perfil') return i.reply({ embeds: [profileEmbed(i.user, i.member)], flags: MessageFlags.Ephemeral });
    }
    const id = i.customId; if (!id) return;
    if (id.startsWith('room:')) return i.reply(eph(id.split(':')[2]));   // só o valor, para copiar com "Copiar texto"
    if (id.startsWith('cfg:')) return panel.handlePanel(i);
    if (id.startsWith('q:')) return handleQueue(i);
    if (id.startsWith('m:')) return handleMatch(i);
    if (id.startsWith('shop:')) return handleShop(i);
  } catch (err) {
    console.error(err);
    const p = { content: 'Ocorreu um erro. Tente novamente.', flags: MessageFlags.Ephemeral };
    (i.replied || i.deferred ? i.followUp(p) : i.reply(p)).catch(() => {});
  }
});

const ROOM = /^\s*(\d{3,})\s*\r?\n\s*(\d{1,})\s*$/;
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isRoomChannel = c => { const x = db.cfg.channels, ids = [x.mob, x.emu, ...x.roomExtra].filter(Boolean); return ids.includes(c.id) || db.matches.has(c.id) || (c.isThread() && ids.includes(c.parentId)); };

async function findTarget(m, arg) {
  const mention = m.mentions.members.first(); if (mention) return mention;
  const idm = arg.match(/\d{17,20}/); if (idm) return m.guild.members.fetch(idm[0]).catch(() => null);
  const q = arg.toLowerCase().replace(/^@/, '');
  const hit = [...db.players.values()].find(p => p.base.toLowerCase() === q) || [...db.players.values()].find(p => p.base.toLowerCase().includes(q));
  if (hit) return m.guild.members.fetch(hit.id).catch(() => null);
  const found = await m.guild.members.search({ query: q, limit: 1 }).catch(() => null);
  return found?.first() ?? null;
}

async function handleMessage(m) {
  if (m.author.bot || !m.guild) return;
  db.guildId = m.guildId;
  const { prefix, filaCmd, channels } = db.cfg, P = esc(prefix), txt = m.content.trim();
  const quiet = { allowedMentions: { repliedUser: false } };

  // !fila 2v2
  const cmd = txt.match(new RegExp(`^${P}${esc(filaCmd)}\\s+([1-4]v[1-4])$`, 'i'));
  if (cmd && !channels.mob && !channels.emu) return m.reply({ content: 'Os canais de fila ainda não foram configurados. Um administrador precisa usar `/painel-config` → Canais.', ...quiet });
  if (cmd && [channels.mob, channels.emu].includes(m.channelId)) {
    await m.guild.members.fetch(m.author.id).catch(() => null);   // garante que o membro está em cache
    const mode = cmd[1].toLowerCase();
    if (!db.MODES[mode] || mode[0] !== mode[2]) return m.reply('Modo inválido. Use 1v1, 2v2, 3v3 ou 4v4.');
    return createQueue(m, mode, m.channelId === channels.mob ? 'mob' : 'emu');
  }

  // !p  |  !p @usuario  |  !p id  |  !p nome   (perfil público)
  const pm = txt.match(new RegExp(`^${P}(?:p|perfil)(?:\\s+(.+))?$`, 'i'));
  if (pm) {
    let user = m.author, member = m.member;
    if (pm[1]) {
      const t = await findTarget(m, pm[1].trim());
      if (!t) return m.reply({ content: 'Não encontrei esse usuário.', ...quiet });
      user = t.user; member = t;
    }
    return m.reply({ embeds: [profileEmbed(user, member)], ...quiet });
  }

  // !nick  (liga/desliga o "RANK N |" no apelido)
  if (new RegExp(`^${P}nick$`, 'i').test(txt)) {
    const p = db.players.get(m.author.id);
    if (!p) return m.reply({ content: 'Você ainda não tem rank. Entre em uma fila primeiro.', ...quiet });
    p.hideRank = !p.hideRank;
    const r = await applyNick(client, m.author.id);
    if (!r.ok) { p.hideRank = !p.hideRank; return m.reply({ content: 'Não consegui alterar seu apelido. O cargo do bot precisa estar acima do seu e ter a permissão **Gerenciar Apelidos**.', ...quiet }); }
    return m.reply({ content: p.hideRank ? 'Rank removido do seu apelido. Use o comando de novo para voltar a exibir.' : 'Rank de volta no seu apelido.', ...quiet });
  }

  // ID e senha -> embed Sala Criada!
  const room = m.content.match(ROOM);
  if (room && isRoomChannel(m.channel)) {
    const e = render('room').addFields(
      { name: `${ic('key')} ID`, value: `\`\`\`${room[1]}\`\`\`` }, { name: `${ic('lock')} SENHA`, value: `\`\`\`${room[2]}\`\`\`` });
    e.setFooter({ text: `Criada por ${m.member?.displayName ?? m.author.username}  ·  ${db.cfg.footer}` });
    await m.channel.send({ embeds: [e], components: [row(
      btn(`room:id:${room[1]}`, 'Copiar ID', ButtonStyle.Secondary, 'copy'),
      btn(`room:pw:${room[2]}`, 'Copiar senha', ButtonStyle.Secondary, 'lock'))] });
    if (db.cfg.roomDeleteOriginal) m.delete().catch(() => {});
  }
}

client.on('messageCreate', m => handleMessage(m).catch(err => {
  console.error('[messageCreate]', err);
  m.reply({ content: `Ocorreu um erro ao executar o comando: \`${String(err.message).slice(0, 150)}\``, allowedMentions: { repliedUser: false } }).catch(() => {});
}));
process.on('unhandledRejection', e => console.error('[unhandledRejection]', e));

client.login(process.env.TOKEN);
