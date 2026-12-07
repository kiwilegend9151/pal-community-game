
import {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} from "discord.js";

import { randomBytes } from "node:crypto";
import { prisma } from "./database";

import {
  generateDailyReward,
  updateDailyQuestProgress,
} from "./twitch";

const LINK_EXPIRY_MS = 10 * 60 * 1000;
const DAILY_CHANNEL_ID = "1559232551481245898";

async function getLinkedPlayer(discordId: string) {
  return prisma.player.findUnique({
    where: { discordId },
  });
}

const PANEL_PAGE_COUNT = 4;

function getDailyPeriod(now = new Date()): string {
  // Shifting by 12 hours makes the date boundary occur at 12 PM UK time.
  const shiftedDate = new Date(now.getTime() - 12 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(shiftedDate);

  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${year}-${month}-${day}`;
}

function createPanelButtons(ownerId: string, page: number) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`palpanel:${ownerId}:prev:${page}`)
      .setLabel("◀")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page === 0),
    new ButtonBuilder()
      .setCustomId(`palpanel:${ownerId}:next:${page}`)
      .setLabel("▶")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(page === PANEL_PAGE_COUNT - 1)
  );
}

async function createPanelView(discordId: string, page: number) {
  const player = await getLinkedPlayer(discordId);
  if (!player) return null;

  const embed = new EmbedBuilder()
    .setColor(0x35b6ff)
    .setFooter({ text: `Page ${page + 1}/${PANEL_PAGE_COUNT} • Pal Community Game` });

  if (page === 0) {
    const [palCount, expedition] = await Promise.all([
      prisma.monster.count({ where: { ownerId: player.id } }),
      prisma.expedition.findUnique({ where: { playerId: player.id } }),
    ]);

    embed
      .setTitle("🎮 Pal Community Game — Overview")
      .setDescription(`Welcome back, **${player.username}**!\n\nUse the buttons below to browse your game information.`)
      .addFields(
        { name: "Level", value: `${player.level}`, inline: true },
        { name: "XP", value: `${player.xp}`, inline: true },
        { name: "Coins", value: `${player.coins.toLocaleString()}`, inline: true },
        { name: "Pals Owned", value: `${palCount}`, inline: true },
        { name: "Total Caught", value: `${player.totalPalsCaught}`, inline: true },
        { name: "Expedition", value: expedition ? "Active" : "Not active", inline: true }
      );
  } else if (page === 1) {
    const [pals, total] = await Promise.all([
      prisma.monster.findMany({
        where: { ownerId: player.id },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: { species: true, nickname: true, level: true, rarity: true, shiny: true },
      }),
      prisma.monster.count({ where: { ownerId: player.id } }),
    ]);

    embed
      .setTitle(`🐾 ${player.username}'s Pals`)
      .setDescription(
        total === 0
          ? "You haven't caught any Pals yet."
          : pals.map((pal, index) =>
              `**${index + 1}.** ${pal.shiny ? "✨ " : ""}${pal.nickname || pal.species} — Lv. ${pal.level} (${pal.rarity})`
            ).join("\n")
      )
      .setFooter({ text: `Showing ${pals.length} of ${total} Pals • Page 2/${PANEL_PAGE_COUNT}` });
  } else if (page === 2) {
    embed
      .setTitle(`🎒 ${player.username}'s Inventory`)
      .addFields(
        { name: "💰 Coins", value: player.coins.toLocaleString(), inline: true },
        { name: "Pal Spheres", value: `${player.palSpheres}`, inline: true },
        { name: "Mega Spheres", value: `${player.megaSpheres}`, inline: true },
        { name: "Giga Spheres", value: `${player.gigaSpheres}`, inline: true },
        { name: "Hyper Spheres", value: `${player.hyperSpheres}`, inline: true },
        { name: "Paldium", value: `${player.paldium}`, inline: true },
        { name: "Wood", value: `${player.wood}`, inline: true },
        { name: "Stone", value: `${player.stone}`, inline: true },
        { name: "Training Manual S", value: `${player.trainingManualS}`, inline: true },
        { name: "Training Manual M", value: `${player.trainingManualM}`, inline: true },
        { name: "Training Manual L", value: `${player.trainingManualL}`, inline: true },
        { name: "Training Manual XL", value: `${player.trainingManualXL}`, inline: true }
      )
      .setDescription("Your currently stored items and materials.");
  } else {
    const expedition = await prisma.expedition.findUnique({
      where: { playerId: player.id },
      include: { monster: true },
    });

    embed.setTitle("🚀 Expeditions & Profile");
    if (expedition) {
      const remaining = Math.max(0, expedition.completesAt.getTime() - Date.now());
      const hours = Math.floor(remaining / 3600000);
      const minutes = Math.floor((remaining % 3600000) / 60000);
      const seconds = Math.floor((remaining % 60000) / 1000);
      embed.addFields(
        { name: "Expedition Pal", value: `${expedition.monster.shiny ? "✨ " : ""}${expedition.monster.nickname || expedition.monster.species}`, inline: true },
        { name: "Difficulty", value: expedition.difficulty, inline: true },
        { name: "Status", value: remaining === 0 ? "Ready to claim!" : "Exploring", inline: true },
        { name: "Time Remaining", value: remaining === 0 ? "Complete!" : `${hours}h ${minutes}m ${seconds}s`, inline: false }
      );
    } else {
      embed.setDescription("You don't currently have an active expedition.");
    }

    embed.addFields(
      { name: "Player Level", value: `${player.level}`, inline: true },
      { name: "Player XP", value: `${player.xp}`, inline: true },
      { name: "Total Pals Caught", value: `${player.totalPalsCaught}`, inline: true }
    );
  }

  return {
    embeds: [embed],
    components: [createPanelButtons(discordId, page)],
  };
}

export async function startDiscordBot(): Promise<void> {
  const token = process.env.DISCORD_BOT_TOKEN;
  const clientId = process.env.DISCORD_CLIENT_ID;

  if (!token || !clientId) {
    console.error("Discord bot not started: missing environment variables.");
    return;
  }

  const client = new Client({
    intents: [GatewayIntentBits.Guilds],
  });

  const commands = [
    new SlashCommandBuilder()
      .setName("ping")
      .setDescription("Check whether the bot is online."),

    new SlashCommandBuilder()
      .setName("link")
      .setDescription("Link your Discord account to your Twitch player."),

    new SlashCommandBuilder()
      .setName("daily")
      .setDescription("Claim your daily Pal Community Game reward."),

    new SlashCommandBuilder()
      .setName("help")
      .setDescription("Show Pal Community Game Discord commands."),

    new SlashCommandBuilder()
      .setName("panel")
      .setDescription("Open the Pal Community Game panel."),

    new SlashCommandBuilder()
      .setName("pals")
      .setDescription("View your owned Pals."),

    new SlashCommandBuilder()
      .setName("inventory")
      .setDescription("View your items and materials."),

    new SlashCommandBuilder()
      .setName("expedition")
      .setDescription("Check your current expedition."),

    new SlashCommandBuilder()
      .setName("profile")
      .setDescription("View your Pal Community Game profile."),

    new SlashCommandBuilder()
      .setName("bonus")
      .setDescription("Claim your daily bonus rewards. Resets at 12 PM UK time."),
  ].map((command) => command.toJSON());

  const rest = new REST({ version: "10" }).setToken(token);

  await rest.put(Routes.applicationCommands(clientId), {
    body: commands,
  });

  console.log("Discord slash commands registered.");

  client.on("interactionCreate", async (interaction) => {
    try {
      // Private, owner-checked panel pagination buttons.
      if (interaction.isButton() && interaction.customId.startsWith("palpanel:")) {
        const [, ownerId, direction, currentPageText] = interaction.customId.split(":");
        if (interaction.user.id !== ownerId) {
          await interaction.reply({
            content: "This game panel belongs to another player.",
            ephemeral: true,
          });
          return;
        }

        const currentPage = Number(currentPageText);
        const nextPage = Math.max(
          0,
          Math.min(PANEL_PAGE_COUNT - 1, currentPage + (direction === "next" ? 1 : -1))
        );
        const view = await createPanelView(ownerId, nextPage);

        if (!view) {
          await interaction.update({
            content: "Your linked player could not be found. Use `/link` to connect your account.",
            embeds: [],
            components: [],
          });
          return;
        }

        await interaction.update({ content: "", ...view });
        return;
      }

      if (!interaction.isChatInputCommand()) return;
      // HELP
      if (interaction.commandName === "help") {
        await interaction.reply({
          content:
            "🎮 **Pal Community Game — Commands**\n\n" +
            "**Game**\n" +
            "🎮 `/panel` — Open the game panel.\n" +
            "🐾 `/pals` — View your Pals.\n" +
            "🎒 `/inventory` — View your inventory.\n" +
            "🚀 `/expedition` — Check your expedition.\n" +
            "👤 `/profile` — View your profile.\n\n" +
            "**Rewards**\n" +
            "🎁 `/daily` — Claim your daily reward.\n" +
            "🎉 `/bonus` — Claim your daily bonus (resets at 12 PM UK time).\n\n" +
            "**Account**\n" +
            "🔗 `/link` — Link your Twitch account.\n" +
            "🏓 `/ping` — Check bot status.\n\n" +
            "Link your Twitch account before using game commands.",
          ephemeral: true,
        });
        return;
      }

      // PING
      if (interaction.commandName === "ping") {
        await interaction.reply({
          content: "🏓 The Pal Community Game bot is online!",
          ephemeral: true,
        });
        return;
      }

      // PANEL
      if (interaction.commandName === "panel") {
        await interaction.deferReply({ ephemeral: true });

        const view = await createPanelView(interaction.user.id, 0);
        if (!view) {
          await interaction.editReply("🔗 Link your Twitch account first using `/link`.");
          return;
        }

        await interaction.editReply({ content: "", ...view });
        return;
      }

      // LINK
      if (interaction.commandName === "link") {
        await interaction.deferReply({ ephemeral: true });

        const discordId = interaction.user.id;

        const existingLink = await prisma.player.findUnique({
          where: { discordId },
          select: { username: true },
        });

        if (existingLink) {
          await interaction.editReply(
            `Your Discord account is already linked to Twitch player **${existingLink.username}**.`
          );
          return;
        }

        const twitchClientId = process.env.TWITCH_CLIENT_ID;
        const redirectUri = process.env.TWITCH_REDIRECT_URI;

        if (!twitchClientId || !redirectUri) {
          await interaction.editReply(
            "Account linking is temporarily unavailable."
          );
          return;
        }

        const state = randomBytes(32).toString("hex");
        const expiresAt = new Date(Date.now() + LINK_EXPIRY_MS);

        await prisma.twitchLinkSession.deleteMany({
          where: {
            OR: [
              { discordId },
              { expiresAt: { lt: new Date() } },
            ],
          },
        });

        await prisma.twitchLinkSession.create({
          data: {
            state,
            discordId,
            expiresAt,
          },
        });

        const authorizeUrl = new URL(
          "https://id.twitch.tv/oauth2/authorize"
        );

        authorizeUrl.searchParams.set("client_id", twitchClientId);
        authorizeUrl.searchParams.set("redirect_uri", redirectUri);
        authorizeUrl.searchParams.set("response_type", "code");
        authorizeUrl.searchParams.set("state", state);

        await interaction.editReply(
          [
            "🔗 **Connect your Twitch account**",
            "",
            `[Click here to authorise Twitch](${authorizeUrl.toString()})`,
            "",
            "This link expires in 10 minutes and can only be used once.",
          ].join("\n")
        );
        return;
      }

      // DAILY
      if (interaction.commandName === "daily") {
        if (interaction.channelId !== DAILY_CHANNEL_ID) {
          await interaction.reply({
            content: `Please use \`/daily\` in <#${DAILY_CHANNEL_ID}>.`,
            ephemeral: true,
          });
          return;
        }

        await interaction.deferReply();

        const player = await getLinkedPlayer(interaction.user.id);

        if (!player) {
          await interaction.editReply(
            "🔗 Link your Twitch account first using `/link`."
          );
          return;
        }

        const now = new Date();

        const shiftedDate = new Date(
          now.getTime() - 12 * 60 * 60 * 1000
        );

        const parts = new Intl.DateTimeFormat("en-GB", {
          timeZone: "Europe/London",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).formatToParts(shiftedDate);

        const year = parts.find(p => p.type === "year")?.value ?? "";
        const month = parts.find(p => p.type === "month")?.value ?? "";
        const day = parts.find(p => p.type === "day")?.value ?? "";

        const currentDailyPeriod = `${year}-${month}-${day}`;

        const reward = generateDailyReward();

        const claimed = await prisma.player.updateMany({
          where: {
            id: player.id,
            OR: [
              { dailyPeriod: null },
              { dailyPeriod: { not: currentDailyPeriod } },
            ],
          },
          data: {
            coins: { increment: reward.coins },
            palSpheres: { increment: reward.palSpheres },
            megaSpheres: { increment: reward.megaSpheres },
            gigaSpheres: { increment: reward.gigaSpheres },
            hyperSpheres: { increment: reward.hyperSpheres },
            lastDailyAt: now,
            dailyPeriod: currentDailyPeriod,
          },
        });

        if (claimed.count === 0) {
          await interaction.editReply(
            "⏳ You've already claimed today's reward. Your next reward is available at 12:00 PM UK time."
          );
          return;
        }

        await updateDailyQuestProgress(
          player.id,
          "claim_daily",
          1
        );

        const updatedPlayer = await prisma.player.findUnique({
          where: { id: player.id },
          select: { coins: true },
        });

        const rewards: string[] = [];

        if (reward.coins > 0) rewards.push(`${reward.coins} coins`);
        if (reward.palSpheres > 0) rewards.push(`${reward.palSpheres} Pal Spheres`);
        if (reward.megaSpheres > 0) rewards.push(`${reward.megaSpheres} Mega Spheres`);
        if (reward.gigaSpheres > 0) rewards.push(`${reward.gigaSpheres} Giga Spheres`);
        if (reward.hyperSpheres > 0) rewards.push(`${reward.hyperSpheres} Hyper Spheres`);

        await interaction.editReply(
          `🎁 You received a **${reward.tier}** daily reward!\n` +
          `🎉 ${rewards.join(" • ")}\n` +
          `💰 Balance: ${updatedPlayer?.coins ?? 0} coins.`
        );
        return;
      }

      // ALL REMAINING COMMANDS REQUIRE A LINKED PLAYER
      const player = await getLinkedPlayer(interaction.user.id);

      if (!player) {
        await interaction.reply({
          content: "🔗 Link your Twitch account first using `/link`.",
          ephemeral: true,
        });
        return;
      }

      // PROFILE
      if (interaction.commandName === "profile") {
        await interaction.deferReply({ ephemeral: true });

        const profile = await prisma.player.findUnique({
          where: { id: player.id },
          include: {
            partnerPal: true,
            _count: {
              select: { monsters: true },
            },
          },
        });

        if (!profile) {
          await interaction.editReply("Player profile not found.");
          return;
        }

        const embed = new EmbedBuilder()
          .setColor(0x35b6ff)
          .setTitle(`👤 ${profile.username}`)
          .addFields(
            { name: "Level", value: `${profile.level}`, inline: true },
            { name: "XP", value: `${profile.xp}`, inline: true },
            { name: "Coins", value: `${profile.coins.toLocaleString()}`, inline: true },
            { name: "Pals Owned", value: `${profile._count.monsters}`, inline: true },
            { name: "Total Caught", value: `${profile.totalPalsCaught}`, inline: true },
            {
              name: "Partner Pal",
              value: profile.partnerPal
                ? `${profile.partnerPal.shiny ? "✨ " : ""}${profile.partnerPal.nickname || profile.partnerPal.species} (Level ${profile.partnerPal.level})`
                : "None selected",
              inline: false,
            }
          );

        await interaction.editReply({ embeds: [embed] });
        return;
      }

      // PALS
      if (interaction.commandName === "pals") {
        await interaction.deferReply({ ephemeral: true });

        const [pals, total] = await Promise.all([
          prisma.monster.findMany({
            where: { ownerId: player.id },
            orderBy: { createdAt: "desc" },
            take: 15,
            select: {
              species: true,
              nickname: true,
              level: true,
              rarity: true,
              shiny: true,
            },
          }),
          prisma.monster.count({
            where: { ownerId: player.id },
          }),
        ]);

        if (total === 0) {
          await interaction.editReply("🐾 You haven't caught any Pals yet.");
          return;
        }

        const description = pals.map((pal, index) => {
          const name = pal.nickname || pal.species;
          const shiny = pal.shiny ? "✨ " : "";

          return `**${index + 1}.** ${shiny}${name} — Level ${pal.level} (${pal.rarity})`;
        }).join("\n");

        const embed = new EmbedBuilder()
          .setColor(0x35b6ff)
          .setTitle(`🐾 ${player.username}'s Pals`)
          .setDescription(description)
          .setFooter({
            text: `Showing ${pals.length} of ${total} Pals`,
          });

        await interaction.editReply({ embeds: [embed] });
        return;
      }

      // INVENTORY
      if (interaction.commandName === "inventory") {
        await interaction.deferReply({ ephemeral: true });

        const inventory = await prisma.player.findUnique({
          where: { id: player.id },
        });

        if (!inventory) {
          await interaction.editReply("Inventory not found.");
          return;
        }

        const embed = new EmbedBuilder()
          .setColor(0x35b6ff)
          .setTitle(`🎒 ${player.username}'s Inventory`)
          .addFields(
            { name: "💰 Coins", value: `${inventory.coins.toLocaleString()}`, inline: true },
            { name: "Pal Spheres", value: `${inventory.palSpheres}`, inline: true },
            { name: "Mega Spheres", value: `${inventory.megaSpheres}`, inline: true },
            { name: "Giga Spheres", value: `${inventory.gigaSpheres}`, inline: true },
            { name: "Hyper Spheres", value: `${inventory.hyperSpheres}`, inline: true },
            { name: "Paldium", value: `${inventory.paldium}`, inline: true },
            { name: "Wood", value: `${inventory.wood}`, inline: true },
            { name: "Stone", value: `${inventory.stone}`, inline: true },
            { name: "Training Manual S", value: `${inventory.trainingManualS}`, inline: true },
            { name: "Training Manual M", value: `${inventory.trainingManualM}`, inline: true },
            { name: "Training Manual L", value: `${inventory.trainingManualL}`, inline: true },
            { name: "Training Manual XL", value: `${inventory.trainingManualXL}`, inline: true }
          );

        await interaction.editReply({ embeds: [embed] });
        return;
      }

      // EXPEDITION
      if (interaction.commandName === "expedition") {
        await interaction.deferReply({ ephemeral: true });

        const expedition = await prisma.expedition.findUnique({
          where: { playerId: player.id },
          include: { monster: true },
        });

        if (!expedition) {
          await interaction.editReply(
            "🚀 You don't currently have an active expedition."
          );
          return;
        }

        const remaining = Math.max(
          0,
          expedition.completesAt.getTime() - Date.now()
        );

        const hours = Math.floor(remaining / 3600000);
        const minutes = Math.floor((remaining % 3600000) / 60000);
        const seconds = Math.floor((remaining % 60000) / 1000);

        const finished = remaining === 0;

        const embed = new EmbedBuilder()
          .setColor(finished ? 0x35cc75 : 0x35b6ff)
          .setTitle("🚀 Expedition Status")
          .addFields(
            {
              name: "Pal",
              value: `${expedition.monster.shiny ? "✨ " : ""}${expedition.monster.nickname || expedition.monster.species}`,
              inline: true,
            },
            {
              name: "Difficulty",
              value: expedition.difficulty,
              inline: true,
            },
            {
              name: "Status",
              value: finished ? "Ready to claim!" : "Exploring",
              inline: true,
            },
            {
              name: "Time Remaining",
              value: finished ? "Complete!" : `${hours}h ${minutes}m ${seconds}s`,
              inline: false,
            }
          );

        await interaction.editReply({
          content: finished
            ? "🎉 Your Pal has returned! Claim the rewards in the game panel."
            : "",
          embeds: [embed],
        });
        return;
      }

      // BONUS
      if (interaction.commandName === "bonus") {
        await interaction.deferReply({ ephemeral: true });

        const currentBonusPeriod = getDailyPeriod();

        const claimed = await prisma.player.updateMany({
          where: {
            id: player.id,
            OR: [
              { bonusPeriod: null },
              { bonusPeriod: { not: currentBonusPeriod } },
            ],
          },
          data: {
            hyperSpheres: { increment: 3 },
            trainingManualS: { increment: 5 },
            bonusPeriod: currentBonusPeriod,
          },
        });

        if (claimed.count === 0) {
          await interaction.editReply(
            "🎁 You've already claimed today's bonus. Your next bonus is available at 12:00 PM UK time."
          );
          return;
        }

        await interaction.editReply(
  "🎉 **Bonus successfully claimed!**\n\n" +
  "<:hypersphere:1539688739130056714> 3 Hyper Spheres\n" +
  "<:TrainingManualS:1568670241226100827> 5 Training Manual S\n\n" +
  "Your rewards have been added to your inventory!"
);
        return;
      }

    } catch (error) {
      const interactionLabel = interaction.isChatInputCommand()
        ? interaction.commandName
        : interaction.isButton()
          ? "panel-button"
          : "non-command interaction";

      console.error(
        `Discord interaction failed (${interactionLabel}):`,
        error
      );

      const message =
        "❌ Something went wrong while processing your command. Please try again later.";

      // Not every Discord interaction can send or edit a reply.
      if (interaction.isRepliable()) {
        if (interaction.deferred || interaction.replied) {
          await interaction.editReply({ content: message, embeds: [] }).catch(() => {});
        } else {
          await interaction.reply({
            content: message,
            ephemeral: true,
          }).catch(() => {});
        }
      }
    }
  });

  client.once("clientReady", (readyClient) => {
    console.log(`Discord bot logged in as ${readyClient.user.tag}`);
  });

  await client.login(token);
}
