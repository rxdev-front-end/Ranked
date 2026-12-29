require('dotenv').config();
const { Client, GatewayIntentBits, SlashCommandBuilder, MessageFlags } = require('discord.js');
const db = require('./src/store');
const { loadIcons, ic } = require('./src/icons');
const { render, base, eph, isAdmin } = require('./src/ui');
const { ensurePlayer, position, startNickWorker } = require('./src/rank');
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
      if (i.commandName === 'perfil') {
        const p = ensurePlayer(i.member), pos = position(p.id), wr = p.matches ? Math.round((p.wins / p.matches) * 100) : 0;
        return i.reply({ flags: MessageFlags.Ephemeral, embeds: [base().setTitle(`${ic('user')} ${p.base}`).addFields(
          { name: `${ic('medal')} Rank`, value: `**#${pos}**`, inline: true }, { name: `${ic('star')} Pontos de rank`, value: `${p.points}`, inline: true }, { name: `${ic('coins')} Points (loja)`, value: `${p.coins}`, inline: true },
          { name: `${ic('trophy')} Vitórias`, value: `${p.wins}`, inline: true }, { name: `${ic('x')} Derrotas`, value: `${p.losses}`, inline: true }, { name: `${ic('chart')} Aproveitamento`, value: `${wr}%`, inline: true },
          { name: `${ic('crown')} MVPs`, value: `${p.mvps}`, inline: true })] });
      }
    }
    const id = i.customId; if (!id) return;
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
const isRoomChannel = c => { const x = db.cfg.channels, ids = [x.mob, x.emu, ...x.roomExtra].filter(Boolean); return ids.includes(c.id) || db.matches.has(c.id) || (c.isThread() && ids.includes(c.parentId)); };

client.on('messageCreate', async m => {
  if (m.author.bot || !m.guild) return;
  db.guildId = m.guildId;
  const { prefix, filaCmd, channels } = db.cfg;

  const cmd = m.content.trim().match(new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${filaCmd}\\s+([1-4]v[1-4])$`, 'i'));
  if (cmd && [channels.mob, channels.emu].includes(m.channelId)) {
    const mode = cmd[1].toLowerCase();
    if (!db.MODES[mode] || mode[0] !== mode[2]) return m.reply('Modo inválido. Use 1v1, 2v2, 3v3 ou 4v4.');
    return createQueue(m, mode, m.channelId === channels.mob ? 'mob' : 'emu');
  }

  const room = m.content.match(ROOM);
  if (room && isRoomChannel(m.channel)) {
    const e = render('room').addFields(
      { name: `${ic('key')} ID`, value: `\`\`\`${room[1]}\`\`\`` }, { name: `${ic('lock')} SENHA`, value: `\`\`\`${room[2]}\`\`\`` });
    e.setFooter({ text: `Criada por ${m.member?.displayName ?? m.author.username}  ·  ${db.cfg.footer}` });
    await m.channel.send({ embeds: [e] });
    if (db.cfg.roomDeleteOriginal) m.delete().catch(() => {});
  }
});

client.login(process.env.TOKEN);
