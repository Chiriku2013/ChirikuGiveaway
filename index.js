require('dotenv').config();
const {
  Client, GatewayIntentBits, SlashCommandBuilder, Routes, REST,
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, InteractionType
} = require('discord.js');
const ms = require('ms');

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent]
});

const commands = [
  new SlashCommandBuilder()
    .setName('giveaway')
    .setDescription('Start a giveaway')
    .addStringOption(option =>
      option.setName('duration').setDescription('Time (e.g. 30s, 10m, 1h, 2d)').setRequired(true))
    .addStringOption(option =>
      option.setName('prize').setDescription('What is the reward?').setRequired(true))
    .addIntegerOption(option =>
      option.setName('winners').setDescription('Number of winners').setRequired(true))
    .toJSON()
];

client.once('ready', async () => {
  const rest = new REST({ version: '10' }).setToken(process.env.TOKEN);
  await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), { body: commands });
  console.log(`✅ Logged in as ${client.user.tag}`);
});

const activeGiveaways = new Map();
const archivedGiveaways = new Map();

client.on('interactionCreate', async (interaction) => {
  if (interaction.type === InteractionType.ApplicationCommand && interaction.commandName === 'giveaway') {
    const duration = interaction.options.getString('duration');
    const prize = interaction.options.getString('prize');
    const winnersCount = interaction.options.getInteger('winners');
    const time = ms(duration);

    if (!time || time < 5000) {
      return interaction.reply({ content: '❌ Invalid or too short time (min 5s).', ephemeral: true });
    }

    const endTime = Date.now() + time;
    const participants = new Set();

    const embed = new EmbedBuilder()
      .setTitle('🎉 Giveaway Started!')
      .setDescription(`**🎁 Prize:** ${prize}\n**👥 Winners:** ${winnersCount}\n**👤 Hosted by:** <@${interaction.user.id}>\n**⏰ Ends:** <t:${Math.floor(endTime / 1000)}:R>\n**🎫 Entries:** 0\n\nClick 🎉 button below to enter!`)
      .setColor('Random')
      .setThumbnail('https://media.tenor.com/dQ314mfUZmQAAAAM/give-way-time.gif')
      .setFooter({ text: 'Giveaway Created By Chiriku Giveaway' })
      .setTimestamp();

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('join').setEmoji('🎉').setStyle(ButtonStyle.Primary)
    );

    const msg = await interaction.reply({ embeds: [embed], components: [row], fetchReply: true });

    activeGiveaways.set(msg.id, {
      participants,
      prize,
      winnersCount,
      hostId: interaction.user.id,
      message: msg,
      endTime
    });

    setTimeout(async () => {
      const data = activeGiveaways.get(msg.id);
      if (!data) return;

      const users = Array.from(data.participants);
      if (users.length === 0) {
        await interaction.followUp('😢 No one joined the giveaway.');
        activeGiveaways.delete(msg.id);
        return;
      }

      const winners = [];
      for (let i = 0; i < Math.min(data.winnersCount, users.length); i++) {
        const winnerId = users.splice(Math.floor(Math.random() * users.length), 1)[0];
        winners.push(`<@${winnerId}>`);
      }

      const resultEmbed = new EmbedBuilder()
        .setTitle('🏆 Giveaway Ended!')
        .setDescription(`**🎁 Prize:** ${data.prize}\n**🎉 Winners:** ${winners.join(', ')}\n**👤 Hosted by:** <@${data.hostId}>`)
        .setColor('Green')
        .setThumbnail('https://media.tenor.com/E6lFjorkDRAAAAAM/winner.gif')
        .setFooter({ text: 'Giveaway Created By Chiriku Giveaway' })
        .setTimestamp();

      const rerollBtn = new ButtonBuilder()
        .setCustomId(`reroll_${msg.id}`)
        .setLabel('Reroll')
        .setStyle(ButtonStyle.Secondary);

      const row = new ActionRowBuilder().addComponents(rerollBtn);
      await interaction.followUp({ embeds: [resultEmbed], components: [row] });

      // Move to archive
      archivedGiveaways.set(msg.id, {
        participants: data.participants,
        prize: data.prize,
        winnersCount: data.winnersCount,
        hostId: data.hostId
      });

      activeGiveaways.delete(msg.id);
    }, time);
  }

  // Join button
  if (interaction.isButton() && interaction.customId === 'join') {
    const data = activeGiveaways.get(interaction.message.id);
    if (!data) return interaction.reply({ content: '❌ Giveaway has ended.', ephemeral: true });

    if (data.participants.has(interaction.user.id)) {
      return interaction.reply({ content: '❌ You already joined.', ephemeral: true });
    }

    data.participants.add(interaction.user.id);
    await interaction.reply({ content: '✅ You joined the giveaway!', ephemeral: true });

    const updatedEmbed = EmbedBuilder.from(interaction.message.embeds[0]);
    updatedEmbed.setDescription(
      `**🎁 Prize:** ${data.prize}\n**👥 Winners:** ${data.winnersCount}\n**👤 Hosted by:** <@${data.hostId}>\n**⏰ Ends:** <t:${Math.floor(data.endTime / 1000)}:R>\n**🎫 Entries:** ${data.participants.size}\n\nClick 🎉 button below to enter!`
    );

    await data.message.edit({ embeds: [updatedEmbed] });
  }

  // Reroll button
  if (interaction.isButton() && interaction.customId.startsWith('reroll_')) {
    const messageId = interaction.customId.split('_')[1];
    const data = activeGiveaways.get(messageId) || archivedGiveaways.get(messageId);
    if (!data) return interaction.reply({ content: '❌ Giveaway not found.', ephemeral: true });

    if (interaction.user.id !== data.hostId) {
      return interaction.reply({ content: '❌ Only the giveaway host can reroll.', ephemeral: true });
    }

    const users = Array.from(data.participants);
    if (users.length === 0) {
      return interaction.reply({ content: '❌ No participants to reroll.', ephemeral: true });
    }

    const winners = [];
    for (let i = 0; i < Math.min(data.winnersCount, users.length); i++) {
      const winnerId = users.splice(Math.floor(Math.random() * users.length), 1)[0];
      winners.push(`<@${winnerId}>`);
    }

    const resultEmbed = new EmbedBuilder()
      .setTitle('🔁 Giveaway Rerolled!')
      .setDescription(`**🎁 Prize:** ${data.prize}\n**🎉 New Winners:** ${winners.join(', ')}\n**👤 Hosted by:** <@${data.hostId}>`)
      .setColor('Orange')
      .setThumbnail('https://i.imgflip.com/tl734.gif')
      .setFooter({ text: 'Giveaway Created By Chiriku Giveaway' })
      .setTimestamp();

    const rerollBtn = new ButtonBuilder()
      .setCustomId(`reroll_${messageId}`)
      .setLabel('Reroll Again')
      .setStyle(ButtonStyle.Secondary);

    const row = new ActionRowBuilder().addComponents(rerollBtn);
    await interaction.reply({ embeds: [resultEmbed], components: [row] });
  }
});

// Ping command
client.on('messageCreate', async message => {
  if (message.content === '!ping') {
    const msg = await message.reply('Pinging...');
    const latency = msg.createdTimestamp - message.createdTimestamp;
    msg.edit(`🏓 Pong! ${latency}ms`);
  }
});

client.login(process.env.TOKEN);
