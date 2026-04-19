require('dotenv').config();
const fs = require('fs');
const path = require('path');
const {
  Client,
  GatewayIntentBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ChannelType,
  PermissionsBitField
} = require('discord.js');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers
  ]
});

// Configurações do sistema de filas
const queues = new Map();
const cooldowns = new Map();
const timeoutRemoval = new Map();
const esperandoResultado = new Map();

// Configurações dos canais
const config = {
  canais: {
    mob: {
      '1v1': '1377419970773909614',
      '2v2': '1377421055249088573',
      '3v3': '1377421080968560680',
      '4v4': '1377421115600932976'
    },
    emu: {
      '1v1': '1377421384459878480',
      '2v2': '1377421408937967637',
      '3v3': '1377421428361531455',
      '4v4': '1377421451858018404'
    },
    mix: {
      '1v1': '1377421790371905568',
      '2v2': '1377421810638782545',
      '3v3': '1377421833955180604',
      '4v4': '1377421855354392698'
    }
  },
  valores: [10, 15, 25]
};

const CANAL_ANUNCIO_FILAS = '1377743218443288696';
const CANAL_ANUNCIOS = '1377978693380603925';
const CANAL_COMANDOS = '1377412464957722665';
const CANAL_BOAS_VINDAS = '1374084324177088594';
const CARGO_NOVO_MEMBRO = '1374143981965021224';
const GIF_BOAS_VINDAS = 'https://cdn.discordapp.com/attachments/1377412464957722665/1378017096616906882/BOAS_VINDAS.gif?ex=683b11ee&is=6839c06e&hm=ff013a60146f471f680a4053fb28902215efe2430bd611d4baa719b1f29a894c&';

// Sistema de estatísticas
const STATS_FILE = path.join(__dirname, 'stats.json');
let userStats = new Map();

// Funções auxiliares
function loadStats() {
  try {
    const data = fs.readFileSync(STATS_FILE, 'utf-8');
    const obj = JSON.parse(data);
    userStats = new Map(Object.entries(obj));
  } catch (err) {
    console.error('Erro ao carregar stats:', err);
    userStats = new Map();
  }
}

function saveStats() {
  const obj = Object.fromEntries(userStats);
  fs.writeFileSync(STATS_FILE, JSON.stringify(obj, null, 2));
}

function getStats(userId) {
  if (!userStats.has(userId)) {
    userStats.set(userId, {
      wins: 0,
      losses: 0,
      streak: 0,
      maxStreak: 0,
      total: 0,
      totalMT: 0
    });
  }
  return userStats.get(userId);
}

function hasPermission(member, allowedRoles) {
  if (!member) return false;
  if (member.user.id === process.env.DONO) return true;
  
  const allowedRolesList = (process.env.ALLOWED_ROLES || '').split(',');
  const userRoles = member.roles.cache;
  
  return allowedRolesList.some(roleId => 
    roleId && userRoles.has(roleId.trim())
  );
}

function listarTodasFilas() {
  const lista = [];
  for (const [key, queue] of queues.entries()) {
    if (queue.length === 0) continue;
    const jogadores = queue.map(p => `<@${p.id}>`).join(', ');
    lista.push(`**Fila:** \`${key}\` - Jogadores: ${jogadores}`);
  }
  return lista.length > 0 ? lista.join('\n') : 'Nenhuma fila com jogadores no momento.';
}

async function anunciarEntradaFila(user, categoria, formato, valor, interaction) {
  try {
    const canalAnuncio = await client.channels.fetch(CANAL_ANUNCIO_FILAS);
    if (!canalAnuncio || canalAnuncio.type !== ChannelType.GuildText) return;

    let tipoEmoji = '';
    if (categoria === 'mob') tipoEmoji = '📱 MOBILE';
    else if (categoria === 'emu') tipoEmoji = '💻 EMULADOR';
    else if (categoria === 'mix') tipoEmoji = '📱💻 MISTO';

    const embed = new EmbedBuilder()
      .setTitle('🎮 NOVA ENTRADA NA FILA!')
      .setDescription(`<@${user.id}> entrou na fila de **${formato.toUpperCase()}**`)
      .addFields(
        { name: '💰 Valor', value: `${valor}MT`, inline: true },
        { name: '📌 Modo', value: tipoEmoji, inline: true },
        { name: '🔗 Local', value: `[Clique para entrar](${interaction.message.url})`, inline: true }
      )
      .setColor('#57F287')
      .setThumbnail(user.displayAvatarURL())
      .setFooter({ text: 'Quer apostar também? Clique no link acima para entrar na fila!' });

    await canalAnuncio.send({
      content: `📢 <@${user.id}> entrou na fila! @everyone\nVenha jogar também! ${interaction.channel}`,
      embeds: [embed]
    });
  } catch (error) {
    console.error('Erro ao anunciar entrada na fila:', error);
  }
}

async function removerJogador(userId) {
  let removido = false;
  for (const [key, queue] of queues.entries()) {
    const index = queue.findIndex(p => p.id === userId);
    if (index !== -1) {
      queue.splice(index, 1);
      removido = true;
      
      if (timeoutRemoval.has(`${key}_${userId}`)) {
        clearTimeout(timeoutRemoval.get(`${key}_${userId}`));
        timeoutRemoval.delete(`${key}_${userId}`);
      }
    }
  }
  return removido;
}

async function enviarPresetsParaCanais() {
  for (const [categoria, formatos] of Object.entries(config.canais)) {
    for (const [formato, canalId] of Object.entries(formatos)) {
      try {
        const canal = await client.channels.fetch(canalId);
        if (!canal || canal.type !== ChannelType.GuildText) continue;

        const messages = await canal.messages.fetch({ limit: 10 });
        const botMessages = messages.filter(m => m.author.id === client.user.id);
        if (botMessages.size > 0) await canal.bulkDelete(botMessages);

        for (const valor of config.valores) {
          const embed = new EmbedBuilder()
            .setTitle(`🎮 ${formato.toUpperCase()} ${categoria.toUpperCase()} | ${valor}MT`)
            .setDescription('Escolha o tipo de partida:')
            .setColor('#5865F2')
            .addFields(
              { name: 'Valor', value: `${valor}MT`, inline: true },
              { name: 'Jogadores', value: 'Nenhum jogador', inline: true }
            );

          const buttons = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setCustomId(`join_${valor}_${categoria}_${formato}_infinito`)
              .setLabel('❄️ Infinito')
              .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
              .setCustomId(`join_${valor}_${categoria}_${formato}_normal`)
              .setLabel('⛄ Normal')
              .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
              .setCustomId(`leave_${valor}_${categoria}_${formato}`)
              .setLabel('🚪 Sair')
              .setStyle(ButtonStyle.Danger)
          );

          await canal.send({ embeds: [embed], components: [buttons] });
        }
      } catch (error) {
        console.error(`Erro em ${categoria}/${formato}:`, error.message);
      }
    }
  }
}

async function criarTicket(interaction, valor, categoria, formato, gelo, jogadores) {
  // Obter configurações do MPESA
  const mpesaNumber = process.env.MPESA_NUMBER || '849535385';
  const mpesaName = process.env.MPESA_NAME || 'Nilson Samuel';
  
  // Obter cargos com permissão
  const adminRole = process.env.ADMIN_ROLE_ID;
  const staffRole = process.env.STAFF_ROLE_ID;
  
  const permissionOverwrites = [
    { id: interaction.guild.id, deny: [PermissionsBitField.Flags.ViewChannel] },
    ...jogadores.map(j => ({
      id: j.id,
      allow: [PermissionsBitField.Flags.ViewChannel]
    }))
  ];
  
  // Adicionar permissão para ADMs e Staff
  if (adminRole) {
    permissionOverwrites.push({
      id: adminRole,
      allow: [PermissionsBitField.Flags.ViewChannel]
    });
  }
  
  if (staffRole) {
    permissionOverwrites.push({
      id: staffRole,
      allow: [PermissionsBitField.Flags.ViewChannel]
    });
  }

  const canal = await interaction.guild.channels.create({
    name: `aposta-${formato}-${valor}mt`,
    type: ChannelType.GuildText,
    permissionOverwrites: permissionOverwrites
  });

  const embed = new EmbedBuilder()
    .setTitle(`🎯 ${formato.toUpperCase()} ${categoria.toUpperCase()} | ${valor}MT`)
    .setDescription(`**Tipo de Gelo:** ${gelo === 'infinito' ? '❄️ Infinito' : '⛄ Normal'}\n\n**Jogadores:**\n${jogadores.map(j => `<@${j.id}>`).join('\n')}`)
    .addFields(
      { name: 'Valor Total', value: `${valor * 2}MT (${valor}MT por jogador)` },
      {
        name: 'Pagamento',
        value: `Cada jogador deve enviar **METADE DO VALOR** para:\n\n**MPESA:** ${mpesaNumber} (${mpesaName})\n\nEnvie o comprovativo aqui!`
      },
      { name: 'Status', value: '⌛ Aguardando pagamentos' }
    )
    .setColor('#FEE75C');

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('confirm_payment')
      .setLabel('✅ Pagamento Feito')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('close_ticket')
      .setLabel('🔒 Fechar Ticket')
      .setStyle(ButtonStyle.Danger)
  );

  // Menções para jogadores e cargos com permissão
  const mentions = [
    ...jogadores.map(j => `<@${j.id}>`),
    adminRole ? `<@&${adminRole}>` : '',
    staffRole ? `<@&${staffRole}>` : ''
  ].filter(Boolean).join(' ');

  await canal.send({
    content: mentions,
    embeds: [embed],
    components: [buttons]
  });

  await interaction.followUp({
    content: `✅ Ticket criado: ${canal}`,
    ephemeral: true
  });
}

// Eventos do bot
client.on('guildMemberAdd', async member => {
  try {
    // Adiciona o cargo ao novo membro
    const cargo = await member.guild.roles.fetch(CARGO_NOVO_MEMBRO);
    if (cargo) {
      await member.roles.add(cargo);
      console.log(`Cargo ${cargo.name} adicionado para ${member.user.tag}`);
    } else {
      console.error(`Cargo com ID ${CARGO_NOVO_MEMBRO} não encontrado!`);
    }

    // Envia mensagem de boas-vindas no canal especificado
    const canalBoasVindas = await client.channels.fetch(CANAL_BOAS_VINDAS);
    if (canalBoasVindas) {
      const mensagem = `${GIF_BOAS_VINDAS}\n\n🎉 **Bem-vindo(a) ao servidor, ${member}!** 🎉\n\nFicamos felizes por você estar aqui! Divirta-se e aproveite a comunidade! 😊`;
      await canalBoasVindas.send(mensagem);
    } else {
      console.error(`Canal de boas-vindas com ID ${CANAL_BOAS_VINDAS} não encontrado!`);
    }
  } catch (error) {
    console.error('Erro ao processar novo membro:', error);
  }
});

client.on('messageCreate', async message => {
  if (message.author.bot) return;

  // Verificar se o usuário tem permissão para usar comandos
  const userHasPermission = hasPermission(message.member, process.env.ALLOWED_ROLES);

  // Sistema de filas
  if (message.content.startsWith('!remover')) {
    if (!userHasPermission) {
      return message.reply('❌ Você não tem permissão para usar este comando!');
    }

    if (message.content.trim() === '!remover') {
      const textoFilas = listarTodasFilas();
      return message.channel.send({ content: `📋 **Usuários nas filas:**\n${textoFilas}` });
    }

    const usuarioRemover = message.mentions.users.first();
    if (!usuarioRemover) {
      return message.reply('❌ Você deve mencionar o usuário para remover. Exemplo: `!remover @usuario`');
    }

    const removido = await removerJogador(usuarioRemover.id);
    if (removido) {
      await message.channel.send(`✅ Usuário <@${usuarioRemover.id}> removido de todas as filas.`);
    } else {
      return message.reply(`❌ Usuário <@${usuarioRemover.id}> não está em nenhuma fila.`);
    }
    return;
  }

  if (message.content === '!limpartudo') {
    if (message.author.id !== process.env.DONO) {
      return message.reply('❌ Apenas o dono pode usar este comando!');
    }
    
    await message.reply('🔄 Limpando todos os canais...');
    for (const [categoria, formatos] of Object.entries(config.canais)) {
      for (const [formato, canalId] of Object.entries(formatos)) {
        try {
          const canal = await client.channels.fetch(canalId);
          if (!canal || canal.type !== ChannelType.GuildText) continue;
          const messages = await canal.messages.fetch({ limit: 100 });
          await canal.bulkDelete(messages);
        } catch (error) {
          console.error(`Erro ao limpar ${formato} ${categoria}:`, error.message);
        }
      }
    }
    await message.reply('✅ Todos os canais foram resetados!');
    enviarPresetsParaCanais();
    return;
  }

  if (message.content.startsWith('!ganhou')) {
    const isAdmin = message.member.roles.cache.has(process.env.ADMIN_ROLE_ID) || 
                   message.author.id === process.env.DONO;
    
    if (!isAdmin) {
      return message.reply('❌ Apenas ADMs podem declarar o vencedor!');
    }

    if (!message.channel.name.startsWith('aposta-')) {
      return message.reply('⚠️ Este comando só pode ser usado dentro do canal do ticket de aposta!');
    }

    const vencedor = message.mentions.users.first();
    if (!vencedor) {
      return message.reply('⚠️ Você deve mencionar o usuário vencedor! Exemplo: `!ganhou @usuario`');
    }

    await message.channel.send(`🎉 Parabéns <@${vencedor.id}>! Por favor, envie seu número para efetuarmos o pagamento.`);
    await message.channel.send(`<@${process.env.DONO}>, o pagamento deve ser feito para o vencedor.`);
  }

  // Sistema de estatísticas
  if (message.mentions.has(client.user) && message.channel.name.startsWith('aposta-')) {
    esperandoResultado.set(message.channel.id, {});
    return message.reply('✅ Estou aqui! Aguardando comando `!venceu @user` e depois `!perdeu @user`.');
  }

  const estado = esperandoResultado.get(message.channel.id);

  if (estado) {
    if (message.content.startsWith('!venceu') && message.mentions.users.size >= 1) {
      estado.vencedor = message.mentions.users.first();
      return message.reply(`✅ Vencedor registrado: **${estado.vencedor.username}**. Agora envie \`!perdeu @user\`.`);
    }

    if (message.content.startsWith('!perdeu') && message.mentions.users.size >= 1) {
      estado.perdedor = message.mentions.users.first();

      if (!estado.vencedor) {
        return message.reply('⚠️ Primeiro use o comando `!venceu @user` antes de `!perdeu`.');
      }

      const channelName = message.channel.name;
      const match = channelName.match(/aposta-(\w+)-(\d+)mt/i);
      if (!match) return message.reply('❌ Formato de canal de aposta inválido!');

      const [_, modo, valor] = match;
      const valorMT = parseInt(valor);
      const tipo = channelName.includes('mob') ? 'MOBILE 📱' :
                   channelName.includes('emu') ? 'EMULADOR 💻' : 'MISTO 📱💻';

      const vencedor = estado.vencedor;
      const perdedor = estado.perdedor;

      const statsVencedor = getStats(vencedor.id);
      const statsPerdedor = getStats(perdedor.id);

      statsVencedor.wins++;
      statsVencedor.streak++;
      statsVencedor.total++;
      statsVencedor.totalMT += valorMT;
      statsVencedor.maxStreak = Math.max(statsVencedor.maxStreak, statsVencedor.streak);

      statsPerdedor.losses++;
      statsPerdedor.streak = 0;
      statsPerdedor.total++;

      saveStats();

      // Embed anúncio com menções <@id>
      const embedAnuncio = new EmbedBuilder()
        .setTitle('🏆 RESULTADO OFICIAL 🏆')
        .setDescription(`**<@${vencedor.id}>** venceu **<@${perdedor.id}>**`)
        .setColor('#57F287')
        .addFields(
          { name: '🎮 Modo', value: modo.toUpperCase(), inline: true },
          { name: '📌 Tipo', value: tipo, inline: true },
          { name: '💰 Valor', value: `${valorMT}MT`, inline: true }
        )
        .setThumbnail(vencedor.displayAvatarURL())
        .setFooter({ text: 'Parabéns ao vencedor!' });

      const canalAnuncios = await client.channels.fetch(CANAL_ANUNCIOS);
      if (canalAnuncios) {
        await canalAnuncios.send({
          content: '@everyone 📢 Resultado de aposta oficial!',
          embeds: [embedAnuncio]
        });
      }

      // Embed estatísticas com visual mais bonito e dinâmico
      const statsEmbed = new EmbedBuilder()
        .setTitle(`📊 Estatísticas de <@${vencedor.id}>`)
        .setColor('#FEE75C')
        .setThumbnail(vencedor.displayAvatarURL())
        .setDescription(`🏅 **Vitórias:** ${statsVencedor.wins}\n❌ **Derrotas:** ${statsVencedor.losses}\n🔥 **Sequência Atual:** ${statsVencedor.streak}\n🏆 **Maior Sequência:** ${statsVencedor.maxStreak}\n🎮 **Total de Partidas:** ${statsVencedor.total}\n💰 **Total Ganho:** ${statsVencedor.totalMT}MT`);

      await message.channel.send({ embeds: [statsEmbed] });

      esperandoResultado.delete(message.channel.id);
    }
  }

  if (message.content.startsWith('!pontos')) {
    let targetUser = message.mentions.users.first() || message.author;
    const stats = getStats(targetUser.id);

    const embed = new EmbedBuilder()
      .setTitle(`📊 Estatísticas de <@${targetUser.id}>`)
      .setColor('#EB459E')
      .setThumbnail(targetUser.displayAvatarURL())
      .setDescription(
        `🏅 **Vitórias:** ${stats.wins}\n` +
        `❌ **Derrotas:** ${stats.losses}\n` +
        `🔥 **Melhor Sequência:** ${stats.maxStreak}\n` +
        `🎮 **Total de Partidas:** ${stats.total}\n` +
        `💰 **Total Ganho:** ${stats.totalMT}MT`
      );

    await message.channel.send({ embeds: [embed] });
  }
});

client.on('interactionCreate', async interaction => {
  if (!interaction.isButton()) return;

  try {
    if (interaction.customId.startsWith('join_')) {
      if (cooldowns.has(interaction.user.id)) {
        const lastJoin = cooldowns.get(interaction.user.id);
        const cooldownTime = 60 * 1000;
        if (Date.now() - lastJoin < cooldownTime) {
          return interaction.reply({
            content: `⏳ Aguarde ${Math.ceil((cooldownTime - (Date.now() - lastJoin)) / 1000)} segundos antes de entrar em outra fila!`,
            ephemeral: true
          });
        }
      }
      cooldowns.set(interaction.user.id, Date.now());

      const [_, valor, categoria, formato, gelo] = interaction.customId.split('_');
      const queueKey = `${valor}_${categoria}_${formato}_${gelo}`;
      if (!queues.has(queueKey)) queues.set(queueKey, []);
      const queue = queues.get(queueKey);

      await removerJogador(interaction.user.id);

      if (queue.find(p => p.id === interaction.user.id)) {
        return interaction.reply({ content: '⚠️ Você já está nesta fila!', ephemeral: true });
      }

      queue.push({ id: interaction.user.id });

      const timeoutId = setTimeout(async () => {
        const index = queue.findIndex(p => p.id === interaction.user.id);
        if (index !== -1) {
          queue.splice(index, 1);
          
          const playerList = queue.map(p => `<@${p.id}> (${gelo === 'infinito' ? '❄️ Infinito' : '⛄ Normal'})`).join('\n');
          const embedAtual = interaction.message.embeds?.[0];
          const embed = EmbedBuilder.from(embedAtual)
            .spliceFields(1, 1, {
              name: 'Jogadores',
              value: playerList || 'Nenhum jogador',
              inline: true
            });

          await interaction.message.edit({ embeds: [embed] });
          
          try {
            await interaction.user.send(`⏰ Você foi removido automaticamente da fila \`${queueKey}\` após 10 minutos de inatividade.`);
          } catch (error) {
            console.error('Erro ao enviar DM:', error);
          }
        }
        timeoutRemoval.delete(`${queueKey}_${interaction.user.id}`);
      }, 10 * 60 * 1000);

      timeoutRemoval.set(`${queueKey}_${interaction.user.id}`, timeoutId);

      const embedAtual = interaction.message.embeds?.[0];
      const playerList = queue.map(p => `<@${p.id}> (${gelo === 'infinito' ? '❄️ Infinito' : '⛄ Normal'})`).join('\n');

      const embed = EmbedBuilder.from(embedAtual)
        .spliceFields(1, 1, {
          name: 'Jogadores',
          value: playerList || 'Nenhum jogador',
          inline: true
        });

      await interaction.update({ embeds: [embed] });

      await anunciarEntradaFila(interaction.user, categoria, formato, valor, interaction);

      if (queue.length === 2) {
        await criarTicket(interaction, valor, categoria, formato, gelo, queue);
        queues.delete(queueKey);

        const embedResetado = EmbedBuilder.from(embedAtual)
          .spliceFields(1, 1, {
            name: 'Jogadores',
            value: 'Nenhum jogador',
            inline: true
          });

        await interaction.message.edit({ embeds: [embedResetado], components: interaction.message.components });
      }

    } else if (interaction.customId.startsWith('leave_')) {
      const [_, valor, categoria, formato] = interaction.customId.split('_');
      const geloTipos = ['infinito', 'normal'];

      for (const gelo of geloTipos) {
        const queueKey = `${valor}_${categoria}_${formato}_${gelo}`;
        const queue = queues.get(queueKey) || [];
        const index = queue.findIndex(p => p.id === interaction.user.id);
        if (index !== -1) {
          queue.splice(index, 1);
          
          if (timeoutRemoval.has(`${queueKey}_${interaction.user.id}`)) {
            clearTimeout(timeoutRemoval.get(`${queueKey}_${interaction.user.id}`));
            timeoutRemoval.delete(`${queueKey}_${interaction.user.id}`);
          }
        }
      }

      const embedAtual = interaction.message.embeds?.[0];
      const allPlayers = geloTipos.flatMap(gelo => {
        const fila = queues.get(`${valor}_${categoria}_${formato}_${gelo}`) || [];
        return fila.map(p => `<@${p.id}> (${gelo === 'infinito' ? '❄️' : '⛄'})`);
      });

      const embed = EmbedBuilder.from(embedAtual)
        .spliceFields(1, 1, {
          name: 'Jogadores',
          value: allPlayers.join('\n') || 'Nenhum jogador',
          inline: true
        });

      await interaction.update({ embeds: [embed] });

    } else if (interaction.customId === 'close_ticket') {
      const isAdmin = interaction.member.roles.cache.has(process.env.ADMIN_ROLE_ID) || 
                     interaction.user.id === process.env.DONO;
      
      if (!isAdmin) {
        return interaction.reply({
          content: '❌ Apenas ADMs podem fechar tickets!',
          ephemeral: true
        });
      }

      await interaction.channel.delete();

    } else if (interaction.customId === 'confirm_payment') {
      const isStaff = interaction.member.roles.cache.has(process.env.ADMIN_ROLE_ID) ||
                      interaction.member.roles.cache.has(process.env.STAFF_ROLE_ID) ||
                      interaction.user.id === process.env.DONO;
      
      if (!isStaff) {
        return interaction.reply({
          content: '❌ Apenas ADMs ou Staff podem confirmar pagamentos!',
          ephemeral: true
        });
      }

      const embed = EmbedBuilder.from(interaction.message.embeds[0])
        .spliceFields(2, 1, { name: 'Status', value: '✅ Pagamento confirmado. Boa sorte!' });

      await interaction.update({ embeds: [embed], components: interaction.message.components });
    }

  } catch (error) {
    console.error('Erro na interação:', error);
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp({ content: '⚠️ Ocorreu um erro ao processar.', ephemeral: true });
    } else {
      await interaction.reply({ content: '⚠️ Ocorreu um erro ao processar.', ephemeral: true });
    }
  }
});

client.once('ready', async () => {
  console.log(`Bot conectado como ${client.user.tag}`);
  loadStats();

  try {
    const canalComandos = await client.channels.fetch(CANAL_COMANDOS);
    if (canalComandos && canalComandos.type === ChannelType.GuildText) {
      const textoComandos = `
**Comandos do Bot de Filas:**
- \`!remover\`: Lista usuários em todas as filas.
- \`!remover @usuario\`: Remove o usuário mencionado da fila.
- \`!limpartudo\`: (ADM) Limpa todos os canais de filas.
- \`!ganhou @usuario\`: (ADM) Declara o vencedor na aposta e envia mensagem para pagamento.

**Comandos de Estatísticas:**
- \`!pontos [@usuário]\`: Mostra as estatísticas do jogador mencionado ou de quem usar o comando.
- \`!venceu @usuário\`: Registrar vencedor da aposta (usado no canal de aposta).
- \`!perdeu @usuário\`: Registrar perdedor da aposta (depois do !venceu).

Use os comandos nos canais apropriados e boa sorte nas apostas! 🎮🔥
      `;
      await canalComandos.send(textoComandos);
    }
  } catch (error) {
    console.error('Erro ao enviar mensagem inicial de comandos:', error.message);
  }

  enviarPresetsParaCanais();
});

client.login(process.env.TOKEN);