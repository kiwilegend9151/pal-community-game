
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
  getOrCreateDailyQuests,
} from "./twitch";

const LINK_EXPIRY_MS = 10 * 60 * 1000;
const DAILY_CHANNEL_ID = "1559232551481245898";
const PAL_LEVEL_CAP = 80;

type SphereType = "pal" | "mega" | "giga" | "hyper";
type Difficulty = "normal" | "hard";

const SPHERES: Record<SphereType, {
  name: string;
  price: number;
  field: "palSpheres" | "megaSpheres" | "gigaSpheres" | "hyperSpheres";
}> = {
  pal: { name: "Pal Sphere", price: 20, field: "palSpheres" },
  mega: { name: "Mega Sphere", price: 35, field: "megaSpheres" },
  giga: { name: "Giga Sphere", price: 55, field: "gigaSpheres" },
  hyper: { name: "Hyper Sphere", price: 85, field: "hyperSpheres" },
};

const RECIPES: Record<SphereType, {
  name: string;
  paldium: number;
  wood: number;
  stone: number;
  field: "palSpheres" | "megaSpheres" | "gigaSpheres" | "hyperSpheres";
}> = {
  pal: {
    name: "Pal Sphere",
    paldium: 1,
    wood: 0,
    stone: 0,
    field: "palSpheres",
  },
  mega: {
    name: "Mega Sphere",
    paldium: 1,
    wood: 2,
    stone: 2,
    field: "megaSpheres",
  },
  giga: {
    name: "Giga Sphere",
    paldium: 2,
    wood: 4,
    stone: 4,
    field: "gigaSpheres",
  },
  hyper: {
    name: "Hyper Sphere",
    paldium: 3,
    wood: 5,
    stone: 5,
    field: "hyperSpheres",
  },
};

async function getLinkedPlayer(discordId: string) {
  return prisma.player.findUnique({
    where: { discordId },
  });
}

function getUKBonusPeriod(date = new Date()): string {
  const shiftedDate = new Date(date.getTime() - 12 * 60 * 60 * 1000);

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(shiftedDate);

  const year = parts.find(p => p.type === "year")?.value ?? "";
  const month = parts.find(p => p.type === "month")?.value ?? "";
  const day = parts.find(p => p.type === "day")?.value ?? "";

  return `${year}-${month}-${day}`;
}

function formatRemainingTime(milliseconds: number): string {
  const remaining = Math.max(0, milliseconds);
  const hours = Math.floor(remaining / 3600000);
  const minutes = Math.floor((remaining % 3600000) / 60000);
  const seconds = Math.floor((remaining % 60000) / 1000);

  return `${hours}h ${minutes}m ${seconds}s`;
}

function getQuestRewardText(quest: {
  rewardType: string;
  rewardAmount: number;
}): string {
  switch (quest.rewardType) {
    case "coins":
      return `${quest.rewardAmount} Coins`;
    case "giga":
      return `${quest.rewardAmount} Giga Spheres`;
    case "hyper":
      return `${quest.rewardAmount} Hyper Spheres`;
    case "lucky":
      return "100 Coins + 5 Hyper Spheres";
    default:
      return `${quest.rewardAmount} ${quest.rewardType}`;
  }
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
      .setName("help")
      .setDescription("Show Pal Community Game commands."),

    new SlashCommandBuilder()
      .setName("link")
      .setDescription("Link your Discord account to your Twitch player."),

    new SlashCommandBuilder()
      .setName("panel")
      .setDescription("Open the Pal Community Game panel."),

    new SlashCommandBuilder()
      .setName("profile")
      .setDescription("View your player profile."),

    new SlashCommandBuilder()
      .setName("pals")
      .setDescription("View your owned Pals."),

    new SlashCommandBuilder()
      .setName("inventory")
      .setDescription("View your inventory."),

    new SlashCommandBuilder()
      .setName("shop")
      .setDescription("Buy Pal Spheres.")
      .addStringOption(option =>
        option.setName("sphere")
          .setDescription("Sphere type")
          .setRequired(true)
          .addChoices(
            { name: "Pal Sphere — 20 coins", value: "pal" },
            { name: "Mega Sphere — 35 coins", value: "mega" },
            { name: "Giga Sphere — 55 coins", value: "giga" },
            { name: "Hyper Sphere — 85 coins", value: "hyper" },
          ))
      .addIntegerOption(option =>
        option.setName("amount")
          .setDescription("Amount to purchase")
          .setMinValue(1)
          .setMaxValue(100)
          .setRequired(true)),

    new SlashCommandBuilder()
      .setName("craft")
      .setDescription("Craft Pal Spheres using materials.")
      .addStringOption(option =>
        option.setName("sphere")
          .setDescription("Sphere type")
          .setRequired(true)
          .addChoices(
            { name: "Pal Sphere", value: "pal" },
            { name: "Mega Sphere", value: "mega" },
            { name: "Giga Sphere", value: "giga" },
            { name: "Hyper Sphere", value: "hyper" },
          ))
      .addIntegerOption(option =>
        option.setName("amount")
          .setDescription("Amount to craft")
          .setMinValue(1)
          .setMaxValue(100)
          .setRequired(true)),

    new SlashCommandBuilder()
      .setName("quests")
      .setDescription("View your daily quests.")
      .addSubcommand(sub =>
        sub.setName("view").setDescription("View your daily quests."))
      .addSubcommand(sub =>
        sub.setName("claim").setDescription("Claim completed quest rewards.")),

    new SlashCommandBuilder()
      .setName("expedition")
      .setDescription("Manage your Pal expeditions.")
      .addSubcommand(sub =>
        sub.setName("status").setDescription("Check your expedition."))
      .addSubcommand(sub =>
        sub.setName("send")
          .setDescription("Send a Pal on an expedition.")
          .addStringOption(option =>
            option.setName("pal")
              .setDescription("Name or nickname of your Pal")
              .setRequired(true))
          .addStringOption(option =>
            option.setName("difficulty")
              .setDescription("Expedition difficulty")
              .setRequired(true)
              .addChoices(
                { name: "Normal — 1 hour", value: "normal" },
                { name: "Hard — 2 hours", value: "hard" },
              )))
      .addSubcommand(sub =>
        sub.setName("claim").setDescription("Claim completed expedition rewards.")),

    new SlashCommandBuilder()
      .setName("daily")
      .setDescription("Claim your daily reward."),

    new SlashCommandBuilder()
      .setName("bonus")
      .setDescription("Claim your daily bonus. Resets at 12 PM UK time."),
  ].map(command => command.toJSON());

  const rest = new REST({ version: "10" }).setToken(token);

  await rest.put(Routes.applicationCommands(clientId), {
    body: commands,
  });

  console.log("Discord slash commands registered.");

  client.on("interactionCreate", async interaction => {
    if (!interaction.isChatInputCommand()) return;

    try {
      const command = interaction.commandName;

      // HELP
      if (command === "help") {
        await interaction.reply({
          ephemeral: true,
          content:
            "**🎮 Pal Community Game Commands**\n\n" +
            "**Account**\n" +
            "`/link` — Link your Twitch account\n" +
            "`/panel` — Open the game panel\n\n" +
            "**Game**\n" +
            "`/profile` — View your profile\n" +
            "`/pals` — View your Pals\n" +
            "`/inventory` — View your inventory\n" +
            "`/shop` — Buy spheres\n" +
            "`/craft` — Craft spheres\n" +
            "`/quests` — View or claim quests\n" +
            "`/expedition` — Send Pals and claim rewards\n\n" +
            "**Rewards**\n" +
            "`/daily` — Daily reward\n" +
            "`/bonus` — Daily bonus\n\n" +
            "`/ping` — Check bot status",
        });
        return;
      }

      // PING
      if (command === "ping") {
        await interaction.reply({
          content: "🏓 The Pal Community Game bot is online!",
          ephemeral: true,
        });
        return;
      }

      // PANEL
      if (command === "panel") {
        const panelUrl = process.env.GAME_PANEL_URL;

        if (!panelUrl) {
          await interaction.reply({
            content: "❌ The game panel URL hasn't been configured.",
            ephemeral: true,
          });
          return;
        }

        let validUrl: URL;

        try {
          validUrl = new URL(panelUrl);
          if (validUrl.protocol !== "https:") throw new Error("HTTPS required");
        } catch {
          await interaction.reply({
            content: "❌ The configured game panel URL is invalid.",
            ephemeral: true,
          });
          return;
        }

        await interaction.reply({
          content: "🎮 **Pal Community Game**\nOpen your game panel below.",
          ephemeral: true,
          components: [
            new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder()
                .setLabel("Open Pal Community Game")
                .setStyle(ButtonStyle.Link)
                .setURL(validUrl.toString())
            ),
          ],
        });
        return;
      }

      // LINK TWITCH ACCOUNT
      if (command === "link") {
        await interaction.deferReply({ ephemeral: true });

        const discordId = interaction.user.id;

        const existingLink = await prisma.player.findUnique({
          where: { discordId },
          select: { username: true },
        });

        if (existingLink) {
          await interaction.editReply(
            `Your Discord account is already linked to **${existingLink.username}**.`
          );
          return;
        }

        const twitchClientId = process.env.TWITCH_CLIENT_ID;
        const redirectUri = process.env.TWITCH_REDIRECT_URI;

        if (!twitchClientId || !redirectUri) {
          await interaction.editReply("Account linking is temporarily unavailable.");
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
          data: { state, discordId, expiresAt },
        });

        const authorizeUrl = new URL("https://id.twitch.tv/oauth2/authorize");
        authorizeUrl.searchParams.set("client_id", twitchClientId);
        authorizeUrl.searchParams.set("redirect_uri", redirectUri);
        authorizeUrl.searchParams.set("response_type", "code");
        authorizeUrl.searchParams.set("state", state);

        await interaction.editReply(
          "🔗 **Connect your Twitch account**\n\n" +
          `[Click here to authorise Twitch](${authorizeUrl.toString()})\n\n` +
          "This link expires in 10 minutes and can only be used once."
        );
        return;
      }

      // DAILY
      if (command === "daily") {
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
          await interaction.editReply("🔗 Link your Twitch account first using `/link`.");
          return;
        }

        const now = new Date();
        const currentPeriod = getUKBonusPeriod(now);
        const reward = generateDailyReward();

        const claimed = await prisma.player.updateMany({
          where: {
            id: player.id,
            OR: [
              { dailyPeriod: null },
              { dailyPeriod: { not: currentPeriod } },
            ],
          },
          data: {
            coins: { increment: reward.coins },
            palSpheres: { increment: reward.palSpheres },
            megaSpheres: { increment: reward.megaSpheres },
            gigaSpheres: { increment: reward.gigaSpheres },
            hyperSpheres: { increment: reward.hyperSpheres },
            lastDailyAt: now,
            dailyPeriod: currentPeriod,
          },
        });

        if (claimed.count === 0) {
          await interaction.editReply(
            "⏳ You've already claimed today's reward. Your next reward is available at 12:00 PM UK time."
          );
          return;
        }

        await updateDailyQuestProgress(player.id, "claim_daily", 1);

        const rewards: string[] = [];

        if (reward.coins > 0) rewards.push(`${reward.coins} coins`);
        if (reward.palSpheres > 0) rewards.push(`${reward.palSpheres} Pal Spheres`);
        if (reward.megaSpheres > 0) rewards.push(`${reward.megaSpheres} Mega Spheres`);
        if (reward.gigaSpheres > 0) rewards.push(`${reward.gigaSpheres} Giga Spheres`);
        if (reward.hyperSpheres > 0) rewards.push(`${reward.hyperSpheres} Hyper Spheres`);

        await interaction.editReply(
          `🎁 You received a **${reward.tier}** daily reward!\n\n` +
          `🎉 ${rewards.join(" • ")}`
        );
        return;
      }

      // ALL OTHER GAME COMMANDS REQUIRE A LINKED PLAYER
      const player = await getLinkedPlayer(interaction.user.id);

      if (!player) {
        await interaction.reply({
          content: "🔗 Link your Twitch account first using `/link`.",
          ephemeral: true,
        });
        return;
      }

      // BONUS — DAILY AT 12 PM UK
      if (command === "bonus") {
        await interaction.deferReply({ ephemeral: true });

        const currentPeriod = getUKBonusPeriod();

        const claimed = await prisma.player.updateMany({
          where: {
            id: player.id,
            OR: [
              { bonusPeriod: null },
              { bonusPeriod: { not: currentPeriod } },
            ],
          },
          data: {
            hyperSpheres: { increment: 3 },
            trainingManualS: { increment: 5 },
            bonusPeriod: currentPeriod,
          },
        });

        if (claimed.count === 0) {
          await interaction.editReply(
            "🎁 You've already claimed today's bonus! Your next bonus is available at 12:00 PM UK time."
          );
          return;
        }

        await interaction.editReply(
          "🎉 **Daily bonus successfully claimed!**\n\n" +
          "<:hypersphere:1539688739130056714> 3 Hyper Spheres\n" +
          "<:TrainingManualS:1568670241226100827> 5 Training Manual S\n\n" +
          "Your rewards have been added to your inventory!"
        );
        return;
      }

      // PROFILE
      if (command === "profile") {
        await interaction.deferReply({ ephemeral: true });

        const profile = await prisma.player.findUnique({
          where: { id: player.id },
          include: {
            partnerPal: true,
            _count: { select: { monsters: true } },
          },
        });

        if (!profile) {
          await interaction.editReply("Player profile not found.");
          return;
        }

        const nextLevelXP = profile.level * 100;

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
                ? `${profile.partnerPal.shiny ? "✨ " : ""}${profile.partnerPal.nickname || profile.partnerPal.species} — Level ${profile.partnerPal.level}`
                : "None selected",
              inline: false,
            },
            {
              name: "Partner Pal XP",
              value: profile.partnerPal
                ? `${profile.partnerPal.palXp} / ${profile.partnerPal.level * 100}`
                : "No Partner Pal selected",
              inline: false,
            }
          );

        await interaction.editReply({ embeds: [embed] });
        return;
      }

      // PALS
      if (command === "pals") {
        await interaction.deferReply({ ephemeral: true });

        const [pals, total] = await Promise.all([
          prisma.monster.findMany({
            where: { ownerId: player.id },
            orderBy: { createdAt: "desc" },
            take: 20,
            select: {
              id: true,
              species: true,
              nickname: true,
              level: true,
              rarity: true,
              shiny: true,
            },
          }),
          prisma.monster.count({ where: { ownerId: player.id } }),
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
          .setFooter({ text: `Showing ${pals.length} of ${total} Pals` });

        await interaction.editReply({ embeds: [embed] });
        return;
      }

      // INVENTORY
      if (command === "inventory") {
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
            { name: "Training Manual XL", value: `${inventory.trainingManualXL}`, inline: true },
          );

        await interaction.editReply({ embeds: [embed] });
        return;
      }

      // SHOP
      if (command === "shop") {
        await interaction.deferReply({ ephemeral: true });

        const sphereType = interaction.options.getString("sphere", true) as SphereType;
        const quantity = interaction.options.getInteger("amount", true);
        const sphere = SPHERES[sphereType];
        const totalPrice = sphere.price * quantity;

        const result = await prisma.player.updateMany({
          where: {
            id: player.id,
            coins: { gte: totalPrice },
          },
          data: {
            coins: { decrement: totalPrice },
            [sphere.field]: { increment: quantity },
          },
        });

        if (result.count !== 1) {
          await interaction.editReply(
            `❌ You need ${totalPrice.toLocaleString()} coins to buy ${quantity} ${sphere.name}${quantity === 1 ? "" : "s"}.`
          );
          return;
        }

        await interaction.editReply(
          `🛒 Successfully purchased **${quantity} ${sphere.name}${quantity === 1 ? "" : "s"}** for **${totalPrice.toLocaleString()} coins**.`
        );
        return;
      }

      // CRAFTING
      if (command === "craft") {
        await interaction.deferReply({ ephemeral: true });

        const sphereType = interaction.options.getString("sphere", true) as SphereType;
        const quantity = interaction.options.getInteger("amount", true);
        const recipe = RECIPES[sphereType];

        const requiredPaldium = recipe.paldium * quantity;
        const requiredWood = recipe.wood * quantity;
        const requiredStone = recipe.stone * quantity;

        const result = await prisma.player.updateMany({
          where: {
            id: player.id,
            paldium: { gte: requiredPaldium },
            wood: { gte: requiredWood },
            stone: { gte: requiredStone },
          },
          data: {
            paldium: { decrement: requiredPaldium },
            wood: { decrement: requiredWood },
            stone: { decrement: requiredStone },
            [recipe.field]: { increment: quantity },
          },
        });

        if (result.count !== 1) {
          await interaction.editReply(
            `❌ You need ${requiredPaldium} Paldium, ${requiredWood} Wood and ${requiredStone} Stone to craft ${quantity} ${recipe.name}${quantity === 1 ? "" : "s"}.`
          );
          return;
        }

        await updateDailyQuestProgress(player.id, "craft_spheres", quantity);

        await interaction.editReply(
          `🔨 Successfully crafted **${quantity} ${recipe.name}${quantity === 1 ? "" : "s"}**!\n\n` +
          `Materials used: ${requiredPaldium} Paldium, ${requiredWood} Wood and ${requiredStone} Stone.`
        );
        return;
      }

      // QUESTS
      if (command === "quests") {
        await interaction.deferReply({ ephemeral: true });

        const subcommand = interaction.options.getSubcommand();

        const quests = await getOrCreateDailyQuests(player.id);

        if (subcommand === "view") {
          if (quests.length === 0) {
            await interaction.editReply("You don't have any daily quests.");
            return;
          }

          const description = quests.map((quest, index) => {
            const progress = Math.min(quest.progress, quest.target);
            const status = quest.claimed
              ? "✅ Claimed"
              : quest.completed
                ? "🎁 Ready to claim"
                : `${progress}/${quest.target}`;

            return `**${index + 1}. ${quest.title}**\n${status} • ${getQuestRewardText(quest)}`;
          }).join("\n\n");

          const embed = new EmbedBuilder()
            .setColor(0x35b6ff)
            .setTitle("📋 Daily Quests")
            .setDescription(description)
            .setFooter({ text: "Use /quests claim to collect completed rewards." });

          await interaction.editReply({ embeds: [embed] });
          return;
        }

        if (subcommand === "claim") {
          const claimable = quests.filter(quest => quest.completed && !quest.claimed);

          if (claimable.length === 0) {
            await interaction.editReply("📋 You have no completed quest rewards to claim.");
            return;
          }

          let coins = 0;
          let gigaSpheres = 0;
          let hyperSpheres = 0;

          for (const quest of claimable) {
            if (quest.rewardType === "coins") coins += quest.rewardAmount;
            if (quest.rewardType === "giga") gigaSpheres += quest.rewardAmount;
            if (quest.rewardType === "hyper") hyperSpheres += quest.rewardAmount;

            if (quest.rewardType === "lucky") {
              coins += 100;
              hyperSpheres += 5;
            }
          }

          await prisma.$transaction(async tx => {
            const claimed = await tx.dailyQuest.updateMany({
              where: {
                id: { in: claimable.map(quest => quest.id) },
                playerId: player.id,
                completed: true,
                claimed: false,
              },
              data: { claimed: true },
            });

            if (claimed.count !== claimable.length) {
              throw new Error("Some quest rewards have already been claimed.");
            }

            await tx.player.update({
              where: { id: player.id },
              data: {
                coins: { increment: coins },
                gigaSpheres: { increment: gigaSpheres },
                hyperSpheres: { increment: hyperSpheres },
              },
            });
          });

          const rewards: string[] = [];
          if (coins > 0) rewards.push(`${coins} Coins`);
          if (gigaSpheres > 0) rewards.push(`${gigaSpheres} Giga Spheres`);
          if (hyperSpheres > 0) rewards.push(`${hyperSpheres} Hyper Spheres`);

          await interaction.editReply(
            `🎁 Claimed **${claimable.length} quest rewards**!\n${rewards.join(" • ")}`
          );
          return;
        }
      }

      // EXPEDITION
      if (command === "expedition") {
        await interaction.deferReply({ ephemeral: true });

        const subcommand = interaction.options.getSubcommand();

        if (subcommand === "status") {
          const expedition = await prisma.expedition.findUnique({
            where: { playerId: player.id },
            include: { monster: true },
          });

          if (!expedition) {
            await interaction.editReply("🚀 You don't currently have an active expedition.");
            return;
          }

          const remaining = expedition.completesAt.getTime() - Date.now();
          const finished = remaining <= 0;

          const embed = new EmbedBuilder()
            .setColor(finished ? 0x35cc75 : 0x35b6ff)
            .setTitle("🚀 Expedition Status")
            .addFields(
              {
                name: "Pal",
                value: `${expedition.monster.shiny ? "✨ " : ""}${expedition.monster.nickname || expedition.monster.species}`,
                inline: true,
              },
              { name: "Difficulty", value: expedition.difficulty, inline: true },
              { name: "Status", value: finished ? "Ready to claim!" : "Exploring", inline: true },
              {
                name: "Time Remaining",
                value: finished ? "Complete!" : formatRemainingTime(remaining),
                inline: false,
              },
            );

          await interaction.editReply({
            content: finished ? "🎉 Your Pal has returned! Use `/expedition claim` to collect the rewards." : "",
            embeds: [embed],
          });
          return;
        }

        if (subcommand === "send") {
          const requestedName = interaction.options.getString("pal", true).trim();
          const difficulty = interaction.options.getString("difficulty", true) as Difficulty;

          const playerWithPals = await prisma.player.findUnique({
            where: { id: player.id },
            include: {
              expedition: true,
              monsters: { include: { expedition: true } },
            },
          });

          if (!playerWithPals) {
            await interaction.editReply("Player not found.");
            return;
          }

          if (playerWithPals.expedition) {
            await interaction.editReply("⏳ You already have an active expedition. Claim it before starting another.");
            return;
          }

          const selectedPal = playerWithPals.monsters.find(monster =>
            (
              monster.species.toLowerCase() === requestedName.toLowerCase() ||
              (monster.nickname ?? "").toLowerCase() === requestedName.toLowerCase()
            ) && monster.expedition === null
          );

          if (!selectedPal) {
            await interaction.editReply(`❌ You don't own an available Pal named **${requestedName}**.`);
            return;
          }

          if (difficulty === "hard" && selectedPal.level < 40) {
            await interaction.editReply("❌ Your Pal must be at least level 40 for a Hard Expedition.");
            return;
          }

          const isHard = difficulty === "hard";
          const startedAt = new Date();
          const completesAt = new Date(
            startedAt.getTime() + (isHard ? 2 : 1) * 60 * 60 * 1000
          );

          await prisma.expedition.create({
            data: {
              playerId: player.id,
              monsterId: selectedPal.id,
              difficulty,
              startedAt,
              completesAt,

              coinReward: isHard
                ? Math.floor(Math.random() * 151) + 100
                : Math.floor(Math.random() * 76) + 25,

              palSphereReward: isHard
                ? 0
                : Math.floor(Math.random() * 4),

              megaSphereReward: isHard
                ? Math.floor(Math.random() * 5) + 1
                : 0,

              paldiumReward: isHard
                ? Math.floor(Math.random() * 8) + 5
                : Math.floor(Math.random() * 5) + 1,

              woodReward: isHard
                ? Math.floor(Math.random() * 8) + 5
                : Math.floor(Math.random() * 6),

              stoneReward: isHard
                ? Math.floor(Math.random() * 8) + 5
                : Math.floor(Math.random() * 6),

              trainingManualSReward: isHard
                ? Math.floor(Math.random() * 4)
                : 0,

              trainingManualMReward: isHard
                ? (Math.random() < 0.05 ? 1 : 0)
                : 0,

              palXpReward: isHard ? 200 : 0,
            },
          });

          await interaction.editReply(
            `🚀 **${selectedPal.nickname || selectedPal.species}** has been sent on a **${difficulty}** expedition!\n` +
            `Duration: ${isHard ? "2 hours" : "1 hour"}.\n` +
            "Use `/expedition status` to check progress."
          );
          return;
        }

        if (subcommand === "claim") {
          const result = await prisma.$transaction(async tx => {
            const currentPlayer = await tx.player.findUnique({
              where: { id: player.id },
              include: {
                expedition: { include: { monster: true } },
              },
            });

            if (!currentPlayer?.expedition) {
              throw new Error("You don't have an expedition to claim.");
            }

            const expedition = currentPlayer.expedition;

            if (expedition.completesAt.getTime() > Date.now()) {
              throw new Error("Your expedition hasn't finished yet.");
            }

            const deleted = await tx.expedition.deleteMany({
              where: {
                id: expedition.id,
                playerId: player.id,
                completesAt: { lte: new Date() },
              },
            });

            if (deleted.count !== 1) {
              throw new Error("This expedition has already been claimed.");
            }

            const monster = expedition.monster;
            const megaSphereReward = expedition.megaSphereReward ?? 0;
            const manualSReward = expedition.trainingManualSReward ?? 0;
            const manualMReward = expedition.trainingManualMReward ?? 0;
            const palXpReward = expedition.palXpReward ||
              (expedition.difficulty === "hard" ? 200 : 100);

            let palXp = monster.palXp;
            let palLevel = monster.level;
            let levelUps = 0;

            if (palLevel < PAL_LEVEL_CAP) {
              palXp += palXpReward;

              while (palLevel < PAL_LEVEL_CAP && palXp >= palLevel * 100) {
                palXp -= palLevel * 100;
                palLevel++;
                levelUps++;
              }

              await tx.monster.update({
                where: { id: monster.id },
                data: { palXp, level: palLevel },
              });
            }

            await tx.player.update({
              where: { id: player.id },
              data: {
                coins: { increment: expedition.coinReward },
                palSpheres: { increment: expedition.palSphereReward },
                megaSpheres: { increment: megaSphereReward },
                paldium: { increment: expedition.paldiumReward },
                wood: { increment: expedition.woodReward },
                stone: { increment: expedition.stoneReward },
                trainingManualS: { increment: manualSReward },
                trainingManualM: { increment: manualMReward },
              },
            });

            return {
              species: monster.nickname || monster.species,
              difficulty: expedition.difficulty,
              coinReward: expedition.coinReward,
              palSphereReward: expedition.palSphereReward,
              megaSphereReward,
              paldiumReward: expedition.paldiumReward,
              woodReward: expedition.woodReward,
              stoneReward: expedition.stoneReward,
              manualSReward,
              manualMReward,
              palXpReward,
              palXp,
              palLevel,
              levelUps,
            };
          });

          await updateDailyQuestProgress(player.id, "complete_expedition", 1);

          const rewards = [
            `${result.coinReward} coins`,
            ...(result.palSphereReward > 0 ? [`${result.palSphereReward} Pal Spheres`] : []),
            ...(result.megaSphereReward > 0 ? [`${result.megaSphereReward} Mega Spheres`] : []),
            `${result.paldiumReward} Paldium`,
            `${result.woodReward} Wood`,
            `${result.stoneReward} Stone`,
            ...(result.manualSReward > 0 ? [`${result.manualSReward} Training Manual S`] : []),
            ...(result.manualMReward > 0 ? [`${result.manualMReward} Training Manual M`] : []),
          ];

          await interaction.editReply(
            `🎉 **${result.species}** returned from its ${result.difficulty} expedition!\n\n` +
            `${rewards.join("\n")}\n\n` +
            `🐾 +${result.palXpReward} Pal XP\n` +
            `Pal Level: ${result.palLevel} (${result.palXp}/${result.palLevel * 100} XP)` +
            (result.levelUps > 0 ? `\n🎉 Levelled up ${result.levelUps} time(s)!` : "")
          );
          return;
        }
      }

    } catch (error) {
      console.error(
        `Discord command failed (${interaction.commandName}):`,
        error
      );

      const message = error instanceof Error
        ? `❌ ${error.message}`
        : "❌ Something went wrong while processing your command.";

      if (interaction.deferred || interaction.replied) {
        await interaction.editReply({
          content: message,
          embeds: [],
          components: [],
        }).catch(() => {});
      } else {
        await interaction.reply({
          content: message,
          ephemeral: true,
        }).catch(() => {});
      }
    }
  });

  client.once("clientReady", readyClient => {
    console.log(`Discord bot logged in as ${readyClient.user.tag}`);
  });

  await client.login(token);
}
