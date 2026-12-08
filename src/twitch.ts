import tmi from "tmi.js";import { prisma } from "./database";import { monsterTemplates } from "./monsters";

type MonsterTemplate = {species: string;hp: number;attack: number;defense: number;speed: number;paldeck: string;type1: string;type2: string;rarity: string;};

type ActiveMonster = {id: string;species: string;};

import { createHash } from "node:crypto";


const connectedChannels = new Map<string, tmi.Client>();
const activeMonsters = new Map<string, ActiveMonster>();
const catchAttempts = new Map<string, Set<string>>();
const successfulCatchers = new Map<string, string[]>();
const catchLocks = new Set<string>();
const despawnTimers = new Map<string, NodeJS.Timeout>();

const DESPAWN_TIME = 90 * 1000;
const XP_REWARD = 50;
const EXPEDITION_DURATION = 60 * 60 * 1000;
const recentMessageIds = new Map<string, number>();
const leaderboardCooldowns = new Map<string, number>();
const LEADERBOARD_COOLDOWN = 30 * 1000;


const HALLOWEEN_EVENT_START_MONTH = 10; // October
const HALLOWEEN_EVENT_START_DAY = 17;
const HALLOWEEN_EVENT_END_MONTH = 11; // November
const HALLOWEEN_EVENT_END_DAY = 4;

const HALLOWEEN_CATCH_TARGET = 30;
const HALLOWEEN_SPAWN_CHANCE = 0.40;

const HALLOWEEN_PALS = [
    "Spooky Cattiva",
    "Party Night Depresso",
    "Golden Relaxaurus",
    "Crown Chillet",
    "Sailor Quivern",
    "Fortune Bringer Lyleen"
];

const CHRISTMAS_EVENT_START_MONTH = 12;
const CHRISTMAS_EVENT_START_DAY = 1;
const CHRISTMAS_EVENT_END_MONTH = 12;
const CHRISTMAS_EVENT_END_DAY = 30;

const CHRISTMAS_CATCH_TARGET = 50;
const CHRISTMAS_SPAWN_CHANCE = 0.60;

const CHRISTMAS_REWARD_SPECIES = "Festive Jetragon";

const CHRISTMAS_SPECIAL_PALS = [
    // Terraria Pals
    "Green Slime",
    "Blue Slime",
    "Red Slime",
    "Purple Slime",
    "Illuminant Slime",
    "Rainbow Slime",
    "Enchanted Sword"
];

export function getActiveMonsterForStreamer(channelName: string) {
    const normalizedChannel = normalizeChannel(channelName);
    const monster = activeMonsters.get(normalizedChannel);

    if (!monster) {
        return null;
    }

    return {
        id: monster.id,
        species: monster.species
    };
}

const HALLOWEEN_REWARD_SPECIES = "Desert King Anubis";



function isHalloweenEventActive(date = new Date()): boolean {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/London",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(date);

    const month = Number(
        parts.find(part => part.type === "month")?.value
    );
    const day = Number(
        parts.find(part => part.type === "day")?.value
    );

    const afterStart = month > 10 || (month === 10 && day >= 17);
    const beforeEnd = month < 11 || (month === 11 && day <= 4);

    return afterStart && beforeEnd;
}


function isHalloweenPal(template: MonsterTemplate): boolean {
    const species = template.species.trim().toLowerCase();

    const isDarkType =
        template.type1?.trim().toLowerCase() === "dark" ||
        template.type2?.trim().toLowerCase() === "dark";

    const isSpecialVariant = HALLOWEEN_PALS.some(
        pal => pal.toLowerCase() === species
    );

    return isDarkType || isSpecialVariant;
}


function getHalloweenMonster(): MonsterTemplate {
    const halloweenMonsters = monsterTemplates.filter(isHalloweenPal);

    if (halloweenMonsters.length === 0) {
        throw new Error("No Halloween monsters found in the monster templates.");
    }

    return halloweenMonsters[
        Math.floor(Math.random() * halloweenMonsters.length)
    ];
}



function getUKCalendarYear(date = new Date()): number {
    const year = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/London",
        year: "numeric"
    }).format(date);

    return Number(year);
}

function isChristmasEventActive() {
    const now = new Date();

    const ukDate = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/London",
        day: "numeric",
        month: "numeric"
    }).formatToParts(now);

    const day = Number(ukDate.find(part => part.type === "day")?.value);
    const month = Number(ukDate.find(part => part.type === "month")?.value);

    return (
        month === CHRISTMAS_EVENT_START_MONTH &&
        day >= CHRISTMAS_EVENT_START_DAY &&
        day <= CHRISTMAS_EVENT_END_DAY
    );
}

function isChristmasPal(template: MonsterTemplate): boolean {
    const species = template.species.trim().toLowerCase();

    const isIceType =
        template.type1?.trim().toLowerCase() === "ice" ||
        template.type2?.trim().toLowerCase() === "ice";

    const isSpecialVariant = CHRISTMAS_SPECIAL_PALS.some(
        pal => pal.trim().toLowerCase() === species
    );

    const isFestivePal = species.startsWith("festive ");

    return isIceType || isSpecialVariant || isFestivePal;
}

function getChristmasMonster(): MonsterTemplate {
    const roll = Math.random() * 100;

    let rarity: SupportedRarity;

    if (roll < 44.9) {
        rarity = "Common";
    } else if (roll < 74.9) {
        rarity = "Rare";
    } else if (roll < 94.9) {
        rarity = "Epic";
    } else if (roll < 99.9) {
        rarity = "Legendary";
    } else {
        rarity = "Mythical";
    }

    const christmasMonsters = monsterTemplates.filter(
        monster =>
            isChristmasPal(monster) &&
            getSupportedRarity(monster.rarity) === rarity
    );

    // If no Christmas Pal has this rarity, use a normal Pal
    // of the same rarity so the rarity chances stay unchanged.
    if (christmasMonsters.length === 0) {
        const normalMonsters = monsterTemplates.filter(
            monster => getSupportedRarity(monster.rarity) === rarity
        );

        return normalMonsters[
            Math.floor(Math.random() * normalMonsters.length)
        ];
    }

    return christmasMonsters[
        Math.floor(Math.random() * christmasMonsters.length)
    ];
}



type DailyTier =
    | "Common"
    | "Uncommon"
    | "Rare"
    | "Epic"
    | "Legendary";

export type DailyReward = {
    tier: DailyTier;
    coins: number;
    palSpheres: number;
    megaSpheres: number;
    gigaSpheres: number;
    hyperSpheres: number;
};

function rollDailyTier(): DailyTier {
    const roll = Math.random() * 100;

    if (roll < 1) {
        return "Legendary";
    }

    if (roll < 5) {
        return "Epic";
    }

    if (roll < 15) {
        return "Rare";
    }

    if (roll < 40) {
        return "Uncommon";
    }

    return "Common";
}

export function generateDailyReward(): DailyReward {
    const tier = rollDailyTier();
    switch (tier) {
        case "Common":
            return {
                tier,
                coins: randomInteger(25, 75),
                palSpheres: randomInteger(1, 4),
                megaSpheres: 0,
                gigaSpheres: 0,
                hyperSpheres: 0
            };

        case "Uncommon":
            return {
                tier,
                coins: randomInteger(50, 100),
                palSpheres: randomInteger(2, 5),
                megaSpheres: randomInteger(1, 2),
                gigaSpheres: 0,
                hyperSpheres: 0
            };

        case "Rare":
            return {
                tier,
                coins: randomInteger(75, 150),
                palSpheres: randomInteger(2, 5),
                megaSpheres: randomInteger(1, 3),
                gigaSpheres: 1,
                hyperSpheres: 0
            };

        case "Epic":
            return {
                tier,
                coins: randomInteger(100, 225),
                palSpheres: 0,
                megaSpheres: randomInteger(2, 4),
                gigaSpheres: randomInteger(1, 3),
                hyperSpheres: 1
            };

        case "Legendary":
            return {
                tier,
                coins: randomInteger(150, 300),
                palSpheres: 0,
                megaSpheres: 0,
                gigaSpheres: randomInteger(2, 4),
                hyperSpheres: randomInteger(1, 3)
            };
    }
}

function randomInteger(minimum: number, maximum: number): number {
    return Math.floor(Math.random() * (maximum - minimum + 1)) + minimum;
}


type DailyQuestType =
  | "catch_pals"
  | "catch_rare_plus"
  | "catch_epic_plus"
  | "use_spheres"
  | "complete_expedition"
  | "craft_spheres"
  | "claim_daily"
  | "catch_lucky"
  | "catch_neutral"
  | "catch_fire"
  | "catch_water"
  | "catch_electric"
  | "catch_grass"
  | "catch_ice"
  | "catch_ground"
  | "catch_dark"
  | "catch_dragon";


type QuestTemplate = {
  questType: DailyQuestType;
  title: string;
  target: number;
};

const DAILY_QUEST_TEMPLATES: QuestTemplate[] = [
  {
    questType: "catch_pals",
    title: "Catch 3 Pals",
    target: 3
  },
  {
    questType: "catch_rare_plus",
    title: "Catch a Rare or better Pal",
    target: 1
  },
  {
    questType: "catch_epic_plus",
    title: "Catch an Epic or better Pal",
    target: 1
  },
  {
    questType: "use_spheres",
    title: "Use 5 Spheres",
    target: 5
  },
  {
    questType: "complete_expedition",
    title: "Complete 1 Expedition",
    target: 1
  },
  {
    questType: "craft_spheres",
    title: "Craft 3 Spheres",
    target: 3
  },
  {
    questType: "claim_daily",
    title: "Claim your Daily Reward",
    target: 1
  },
  {
    questType: "catch_lucky",
    title: "Catch 1 Lucky Pal",
    target: 1
  },
  {
    questType: "catch_neutral",
    title: "Catch 2 Neutral-type Pals",
    target: 2
  },
  {
    questType: "catch_fire",
    title: "Catch 1 Fire-type Pal",
    target: 1
  },
  {
    questType: "catch_water",
    title: "Catch 1 Water-type Pal",
    target: 1
  },
  {
    questType: "catch_electric",
    title: "Catch 1 Electric-type Pal",
    target: 1
  },
  {
    questType: "catch_grass",
    title: "Catch 1 Grass-type Pal",
    target: 1
  },
  {
    questType: "catch_ice",
    title: "Catch 2 Ice-type Pals",
    target: 2
  },
  {
    questType: "catch_ground",
    title: "Catch 2 Ground-type Pals",
    target: 2
  },
  {
    questType: "catch_dark",
    title: "Catch 1 Dark-type Pal",
    target: 1
  },
  {
    questType: "catch_dragon",
    title: "Catch 2 Dragon-type Pals",
    target: 2
  }

];

function generateDailyQuestReward(): {
  rewardType: "coins" | "giga" | "hyper";
  rewardAmount: number;
} {
  const rewardTypes = ["coins", "giga", "hyper"] as const;

  const rewardType =
    rewardTypes[Math.floor(Math.random() * rewardTypes.length)];

  if (rewardType === "coins") {
    const coinRewards = [25, 50, 75];

    return {
      rewardType,
      rewardAmount:
        coinRewards[Math.floor(Math.random() * coinRewards.length)]
    };
  }

  return {
    rewardType,
    rewardAmount: randomInteger(1, 5)
  };
}

function chooseDailyQuests(): QuestTemplate[] {
  const shuffled = [...DAILY_QUEST_TEMPLATES];

  for (let index = shuffled.length - 1; index > 0; index--) {
    const randomIndex = Math.floor(Math.random() * (index + 1));

    [shuffled[index], shuffled[randomIndex]] = [
      shuffled[randomIndex],
      shuffled[index]
    ];
  }

  return shuffled.slice(0, 3);
}

function getDailyQuestDate(): Date {
  const now = new Date();

  return new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate()
    )
  );
}

export async function getOrCreateDailyQuests(playerId: string) {
  const questDate = getDailyQuestDate();

  const existingQuests = await prisma.dailyQuest.findMany({
    where: {
      playerId,
      questDate
    },
    orderBy: {
      createdAt: "asc"
    }
  });

  if (existingQuests.length > 0) {
    return existingQuests;
  }

  const selectedQuests = chooseDailyQuests();

  const questData = selectedQuests.map((quest) => {
    if (quest.questType === "catch_lucky") {
      return {
        playerId,
        questType: quest.questType,
        title: quest.title,
        target: quest.target,
        progress: 0,
        rewardType: "lucky",
        rewardAmount: 5,
        completed: false,
        claimed: false,
        questDate
      };
    }

    const reward = generateDailyQuestReward();

    return {
      playerId,
      questType: quest.questType,
      title: quest.title,
      target: quest.target,
      progress: 0,
      rewardType: reward.rewardType,
      rewardAmount: reward.rewardAmount,
      completed: false,
      claimed: false,
      questDate
    };
  });

  await prisma.dailyQuest.createMany({
    data: questData
  });

  return prisma.dailyQuest.findMany({
    where: {
      playerId,
      questDate
    },
    orderBy: {
      createdAt: "asc"
    }
  });
}

function formatQuestReward(
  rewardType: string,
  rewardAmount: number
): string {
  switch (rewardType) {
    case "coins":
      return `${rewardAmount} Coins`;

    case "giga":
      return `${rewardAmount} Giga Sphere${
        rewardAmount === 1 ? "" : "s"
      }`;

    case "hyper":
      return `${rewardAmount} Hyper Sphere${
        rewardAmount === 1 ? "" : "s"
      }`;

    case "lucky":
      return "100 Coins + 5 Hyper Spheres";

    default:
      return "Unknown Reward";
  }
}

export async function updateDailyQuestProgress(
  playerId: string,
  questType: DailyQuestType,
  amount = 1
): Promise<void> {
  await getOrCreateDailyQuests(playerId);

  const questDate = getDailyQuestDate();

  const quest = await prisma.dailyQuest.findFirst({
    where: {
      playerId,
      questDate,
      questType,
      claimed: false
    }
  });

  if (!quest || quest.completed) {
    return;
  }

  const newProgress = Math.min(
    quest.target,
    quest.progress + amount
  );

  await prisma.dailyQuest.update({
    where: {
      id: quest.id
    },
    data: {
      progress: newProgress,
      completed: newProgress >= quest.target
    }
  });
}

function formatRemainingTime(milliseconds: number): string {
  const totalSeconds = Math.max(
    0,
    Math.ceil(milliseconds / 1000)
  );

  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${minutes}m ${seconds}s`;
  }

  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }

  return `${seconds}s`;
}

type SupportedRarity =
    | "Common"
    | "Rare"
    | "Epic"
    | "Legendary"
    | "Mythical";

const NORMAL_CATCH_COINS: Record<SupportedRarity, number> = {
    Common: 10,
    Rare: 20,
    Epic: 40,
    Legendary: 100,
    Mythical: 250
};

const FIRST_PALDECK_BONUS: Record<
    Exclude<SupportedRarity, "Mythical">,
    number
> = {
    Common: 20,
    Rare: 40,
    Epic: 75,
    Legendary: 150
};

type SphereType = "pal" | "mega" | "giga" | "hyper";


const SPHERES = {
    pal: {
        displayName: "Pal Sphere",
        catchChance: 0.30,
        price: 20
    },
    mega: {
        displayName: "Mega Sphere",
        catchChance: 0.50,
        price: 35
    },
    giga: {
        displayName: "Giga Sphere",
        catchChance: 0.60,
        price: 55
    },
    hyper: {
        displayName: "Hyper Sphere",
        catchChance: 0.70,
        price: 85
    }
} as const;

type CraftableSphere = SphereType;

const CRAFTING_RECIPES: Record<
    CraftableSphere,
    {
        displayName: string;
        paldium: number;
        wood: number;
        stone: number;
        playerField:
            | "palSpheres"
            | "megaSpheres"
            | "gigaSpheres"
            | "hyperSpheres";
    }
> = {
    pal: {
        displayName: "Pal Sphere",
        paldium: 1,
        wood: 0,
        stone: 0,
        playerField: "palSpheres"
    },
    mega: {
        displayName: "Mega Sphere",
        paldium: 1,
        wood: 2,
        stone: 2,
        playerField: "megaSpheres"
    },
    giga: {
        displayName: "Giga Sphere",
        paldium: 2,
        wood: 4,
        stone: 4,
        playerField: "gigaSpheres"
    },
    hyper: {
        displayName: "Hyper Sphere",
        paldium: 3,
        wood: 5,
        stone: 5,
        playerField: "hyperSpheres"
    }
};

function normalizeChannel(channelName: string): string {return channelName.replace(/^#/, "").trim().toLowerCase();}

let twitchAppAccessToken: string | null = null;
let twitchAppAccessTokenExpiresAt = 0;

async function getTwitchAppAccessToken(): Promise<string> {
    const clientId = process.env.TWITCH_CLIENT_ID;
    const clientSecret = process.env.TWITCH_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
        throw new Error("TWITCH_CLIENT_ID or TWITCH_CLIENT_SECRET is missing");
    }

    if (
        twitchAppAccessToken &&
        Date.now() < twitchAppAccessTokenExpiresAt
    ) {
        return twitchAppAccessToken;
    }

    const tokenResponse = await fetch(
        "https://id.twitch.tv/oauth2/token",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded"
            },
            body: new URLSearchParams({
                client_id: clientId,
                client_secret: clientSecret,
                grant_type: "client_credentials"
            })
        }
    );

    if (!tokenResponse.ok) {
        const responseText = await tokenResponse.text();

        throw new Error(
            `Twitch token request failed (${tokenResponse.status}): ${responseText}`
        );
    }

    const tokenData = await tokenResponse.json() as {
        access_token: string;
        expires_in: number;
    };

    twitchAppAccessToken = tokenData.access_token;
    twitchAppAccessTokenExpiresAt =
        Date.now() + Math.max(0, tokenData.expires_in - 60) * 1000;

    return twitchAppAccessToken;
}

async function isStreamerLive(channelName: string): Promise<boolean> {
    try {
        const clientId = process.env.TWITCH_CLIENT_ID;

        if (!clientId) {
            throw new Error("TWITCH_CLIENT_ID is missing");
        }

        const appAccessToken = await getTwitchAppAccessToken();
        const streamsUrl = new URL("https://api.twitch.tv/helix/streams");

        streamsUrl.searchParams.set("user_login", channelName);

        const streamResponse = await fetch(streamsUrl, {
            headers: {
                "Client-Id": clientId,
                Authorization: `Bearer ${appAccessToken}`
            }
        });

        if (!streamResponse.ok) {
            const responseText = await streamResponse.text();

            throw new Error(
                `Twitch live check failed (${streamResponse.status}): ${responseText}`
            );
        }

        const streamData = await streamResponse.json() as {
            data: Array<{ type: string }>;
        };

        return streamData.data.some((stream) => stream.type === "live");
    } catch (error) {
        console.error(`Could not check whether ${channelName} is live:`, error);

        // Fail closed so an API problem does not create offline encounters.
        return false;
    }
}

async function clearActiveEncounter(channelName: string): Promise<void> {
    const currentTimer = despawnTimers.get(channelName);

    if (currentTimer) {
        clearTimeout(currentTimer);
        despawnTimers.delete(channelName);
    }

    const currentMonster = activeMonsters.get(channelName);

    if (currentMonster) {
        await prisma.monster.deleteMany({
            where: {
                id: currentMonster.id,
                ownerId: null
            }
        });
    }

    activeMonsters.delete(channelName);
    catchAttempts.delete(channelName);
    successfulCatchers.delete(channelName);
}

const PAL_LEVEL_CAP = 80;

const PAL_LEVEL_RANGES: Record<
    SupportedRarity,
    { min: number; max: number }
> = {
    Common: { min: 1, max: 10 },
    Rare: { min: 5, max: 20 },
    Epic: { min: 15, max: 35 },
    Legendary: { min: 30, max: 60 },
    Mythical: { min: 40, max: 70 }
};

function generatePalLevel(rarity: string): number {
    const supportedRarity = getSupportedRarity(rarity);
    const range = PAL_LEVEL_RANGES[supportedRarity];

    return randomInteger(
        range.min,
        Math.min(range.max, PAL_LEVEL_CAP)
    );
}

function getRandomMonster(): MonsterTemplate {
    const roll = Math.random() * 100;

    let rarity: SupportedRarity;

    if (roll < 44.9) {
        rarity = "Common";
    } else if (roll < 74.9) {
        rarity = "Rare";
    } else if (roll < 94.9) {
        rarity = "Epic";
    } else if (roll < 99.9) {
        rarity = "Legendary";
    } else {
        rarity = "Mythical";
    }

    const availableMonsters = monsterTemplates.filter(
        (monster) => getSupportedRarity(monster.rarity) === rarity
    );

    if (availableMonsters.length === 0) {
        return monsterTemplates[
            Math.floor(Math.random() * monsterTemplates.length)
        ];
    }

    return availableMonsters[
        Math.floor(Math.random() * availableMonsters.length)
    ];
}

async function awardPlayer(
    playerId: string,
    currentXp: number,
    currentLevel: number,
    coinReward: number,
    hyperSphereReward = 0
) {
    let xp = currentXp + XP_REWARD;
    let level = currentLevel;

    while (xp >= level * 100) {
        xp -= level * 100;
        level++;
    }

    return prisma.player.update({
        where: { id: playerId },
        data: {
            xp,
            level,
            coins: {
                increment: coinReward
            },
            hyperSpheres: {
                increment: hyperSphereReward
            }
        }
    });
}

function getSupportedRarity(rarity: string): SupportedRarity {
    switch (rarity.trim().toLowerCase()) {
        case "rare":
            return "Rare";
        case "epic":
            return "Epic";
        case "legendary":
            return "Legendary";
        case "mythical":
            return "Mythical";
        case "common":
        default:
            return "Common";
    }
}

function rollMythicalDiscoveryReward(): {
    bonusCoins: number;
    hyperSpheres: number;
    rewardText: string;
} {
    const roll = Math.random();

    if (roll < 0.60) {
        return {
            bonusCoins: 500,
            hyperSpheres: 0,
            rewardText: "+500 coins"
        };
    }

    if (roll < 0.85) {
        return {
            bonusCoins: 500,
            hyperSpheres: 1,
            rewardText: "+500 coins and +1 Hyper Sphere"
        };
    }

    if (roll < 0.95) {
        return {
            bonusCoins: 500,
            hyperSpheres: 2,
            rewardText: "+500 coins and +2 Hyper Spheres"
        };
    }

    return {
        bonusCoins: 1000,
        hyperSpheres: 0,
        rewardText: "JACKPOT: +1,000 coins"
    };
}

async function buySpheres(
    playerId: string,
    sphereType: SphereType,
    quantity: number,
    totalPrice: number
): Promise<boolean> {
    const commonWhere = {
        id: playerId,
        coins: {
            gte: totalPrice
        }
    };

    let result;

    switch (sphereType) {
        case "pal":
            result = await prisma.player.updateMany({
                where: commonWhere,
                data: {
                    coins: { decrement: totalPrice },
                    palSpheres: { increment: quantity }
                }
            });
            break;
        case "mega":
            result = await prisma.player.updateMany({
                where: commonWhere,
                data: {
                    coins: { decrement: totalPrice },
                    megaSpheres: { increment: quantity }
                }
            });
            break;
        case "giga":
            result = await prisma.player.updateMany({
                where: commonWhere,
                data: {
                    coins: { decrement: totalPrice },
                    gigaSpheres: { increment: quantity }
                }
            });
            break;
        case "hyper":
            result = await prisma.player.updateMany({
                where: commonWhere,
                data: {
                    coins: { decrement: totalPrice },
                    hyperSpheres: { increment: quantity }
                }
            });
            break;
    }

    return result.count === 1;
}

async function useSphere(
    playerId: string,
    sphereType: SphereType
): Promise<boolean> {
    let result;

    switch (sphereType) {
        case "pal":
            result = await prisma.player.updateMany({
                where: {
                    id: playerId,
                    palSpheres: { gte: 1 }
                },
                data: {
                    palSpheres: { decrement: 1 }
                }
            });
            break;
        case "mega":
            result = await prisma.player.updateMany({
                where: {
                    id: playerId,
                    megaSpheres: { gte: 1 }
                },
                data: {
                    megaSpheres: { decrement: 1 }
                }
            });
            break;
        case "giga":
            result = await prisma.player.updateMany({
                where: {
                    id: playerId,
                    gigaSpheres: { gte: 1 }
                },
                data: {
                    gigaSpheres: { decrement: 1 }
                }
            });
            break;
        case "hyper":
            result = await prisma.player.updateMany({
                where: {
                    id: playerId,
                    hyperSpheres: { gte: 1 }
                },
                data: {
                    hyperSpheres: { decrement: 1 }
                }
            });
            break;
    }

    return result.count === 1;
}

export async function connectStreamer(channelName: string) {const normalizedChannel = normalizeChannel(channelName);

if (!normalizedChannel) {
    throw new Error("Channel name cannot be empty");
}

const existingClient = connectedChannels.get(normalizedChannel);

if (existingClient) {
    console.log(`${normalizedChannel} already connected`);
    return existingClient;
}

const botUsername = process.env.TWITCH_BOT_USERNAME;
const accessToken = process.env.TWITCH_ACCESS_TOKEN;

if (!botUsername || !accessToken) {
    throw new Error("TWITCH_BOT_USERNAME or TWITCH_ACCESS_TOKEN is missing");
}

console.log(
    `Creating Twitch client for ${normalizedChannel} (pid=${process.pid})`
);

const client = new tmi.Client({
    options: { debug: true },
    identity: {
        username: botUsername,
        password: accessToken
    },
    channels: [normalizedChannel]
});

client.on("message", async (channel, tags, message, self) => {
console.log("[CHAT]", {
  channel,
  id: tags.id,
  sourceId: (tags as Record<string, string | undefined>)["source-id"],
  sourceRoomId: (tags as Record<string, string | undefined>)["source-room-id"],
  username: tags.username,
  message
});

  if (self) {
    return;
  }


const messageTags = tags as Record<string, string | undefined>;

const messageId =
    messageTags["source-id"] ??
    tags.id;

if (messageId) {
    const now = Date.now();

    if (recentMessageIds.has(messageId)) {
        console.log("[DUPLICATE MESSAGE IGNORED]", {
            id: messageId,
            channel,
            message
        });

        return;
    }

    recentMessageIds.set(messageId, now);

    for (const [id, timestamp] of recentMessageIds) {
        if (now - timestamp > 60_000) {
            recentMessageIds.delete(id);
        }
    }
}


  const command = message.trim().toLowerCase();
  const currentChannel = normalizeChannel(channel);

  // your existing command code continues below

    const viewerTwitchId = tags["user-id"];
    const viewerName =
        tags["display-name"] ??
        tags.username ??
        "A viewer";


    if (command === "!palrank") {
    try {
        const player = await prisma.player.findUnique({
            where: { twitchId: viewerTwitchId },
            select: {
                id: true,
                username: true,
                totalPalsCaught: true
            }
        });

        if (!player) {
            await client.say(
                currentChannel,
                `🏆 ${viewerName}, use !start first to create your player profile!`
            );
            return;
        }

        const playerCount = await prisma.player.count();

        const playersAhead = await prisma.player.count({
            where: {
                totalPalsCaught: {
                    gt: player.totalPalsCaught
                }
            }
        });

        const rank = playersAhead + 1;
        const catches = player.totalPalsCaught;

        await client.say(
            currentChannel,
            `🏆 ${player.username} has caught ${catches} ` +
            `Pal${catches === 1 ? "" : "s"} and is ranked ` +
            `#${rank} out of ${playerCount} players!`
        );
    } catch (error) {
        console.error("!palrank command failed:", error);

        await client.say(
            currentChannel,
            `❌ Sorry ${viewerName}, your Pal rank could not be loaded.`
        );
    }

    return;
}

if (command === "!partner") {
    try {
        const player = await prisma.player.findUnique({
            where: {
                twitchId: viewerTwitchId
            },
            select: {
                username: true,
                partnerSince: true,
                partnerPal: {
                    select: {
                        species: true,
                        nickname: true,
                        level: true
                    }
                }
            }
        });

        if (!player) {
            await client.say(
                currentChannel,
                `❤️ ${viewerName}, use !start first to create your player profile!`
            );
            return;
        }

        if (!player.partnerPal) {
            await client.say(
                currentChannel,
                `❤️ ${player.username} hasn't chosen a Partner Pal yet! Choose one in your Pal collection.`
            );
            return;
        }

        const pal = player.partnerPal;

        const palName = pal.nickname?.trim()
            ? `${pal.nickname.trim()} (${pal.species})`
            : pal.species;

        let partnerDuration = "an unknown amount of time";

        if (player.partnerSince) {
            const elapsedMinutes = Math.max(
                0,
                Math.floor(
                    (Date.now() - player.partnerSince.getTime()) / 60000
                )
            );

            const days = Math.floor(elapsedMinutes / 1440);
            const hours = Math.floor((elapsedMinutes % 1440) / 60);
            const minutes = elapsedMinutes % 60;

            if (days > 0) {
                partnerDuration = `${days} day(s), ${hours} hour(s)`;
            } else if (hours > 0) {
                partnerDuration = `${hours} hour(s), ${minutes} minute(s)`;
            } else {
                partnerDuration = `${minutes} minute(s)`;
            }
        }

        await client.say(
            currentChannel,
            `❤️ ${player.username}'s Partner Pal is ${palName} | ` +
            `Lv. ${pal.level} | ` +
            `Partner for ${partnerDuration}!`
        );

    } catch (error) {
        console.error("!partner command failed:", error);

        await client.say(
            currentChannel,
            `❌ Sorry ${viewerName}, your Partner Pal could not be loaded.`
        );
    }

    return;
}

if (command === "!pallive") {
    try {
        const registeredStreamers = await prisma.streamer.findMany({
            where: {
                botEnabled: true
            },
            select: {
                channelName: true
            },
            orderBy: {
                channelName: "asc"
            }
        });

        const connectedStreamers = registeredStreamers.filter(
            (streamer) =>
                connectedChannels.has(normalizeChannel(streamer.channelName))
        );

        const liveResults = await Promise.all(
            connectedStreamers.map(async (streamer) => ({
                channelName: normalizeChannel(streamer.channelName),
                isLive: await isStreamerLive(
                    normalizeChannel(streamer.channelName)
                )
            }))
        );

        const liveStreamers = liveResults
            .filter((streamer) => streamer.isLive)
            .map((streamer) => streamer.channelName);

        const totalLive = liveStreamers.length;

        if (totalLive === 0) {
            await client.say(
                currentChannel,
                "🐾 No Pal Community Game streamers are live right now!"
            );
            return;
        }

        const displayedStreamers = liveStreamers.slice(0, 10);
        const streamerList = displayedStreamers
            .map((name, index) => `${index + 1}. ${name}`)
            .join(" | ");

        const remainingText =
            totalLive > 10
                ? ` | Showing 10 of ${totalLive}.`
                : "";

        await client.say(
            currentChannel,
            `🟢 ${totalLive} Pal Community Game streamer${totalLive === 1 ? " is" : "s are"} live! ${streamerList}${remainingText}`
        );
    } catch (error) {
        console.error("Error handling !pallive:", error);
        await client.say(
            currentChannel,
            "⚠️ Couldn't check live streamers right now. Please try again shortly."
        );
    }

    return;
}



if (command.startsWith("!link ")) {
    const suppliedCode = message.trim().split(/\s+/)[1];

    if (!suppliedCode || !/^[a-f0-9]{32}$/i.test(suppliedCode)) {
        await client.say(
            currentChannel,
            `❌ ${viewerName}, that linking code is invalid. Generate a new one with Discord /link.`
        );
        return;
    }

    const codeHash = createHash("sha256")
        .update(suppliedCode)
        .digest("hex");

    try {
        const result = await prisma.$transaction(async (tx) => {
            const linkCode = await tx.discordLinkCode.findUnique({
                where: { code: codeHash },
            });

            if (!linkCode || linkCode.expiresAt <= new Date()) {
                if (linkCode) {
                    await tx.discordLinkCode.delete({
                        where: { id: linkCode.id },
                    });
                }

                return { status: "invalid" as const };
            }

            const player = await tx.player.findUnique({
                where: { twitchId: viewerTwitchId },
                select: { id: true, discordId: true },
            });

            if (!player) {
                return { status: "no-player" as const };
            }

            if (player.discordId) {
                return { status: "twitch-linked" as const };
            }

            const existingDiscordLink = await tx.player.findUnique({
                where: { discordId: linkCode.discordId },
                select: { id: true },
            });

            if (existingDiscordLink) {
                return { status: "discord-linked" as const };
            }

            await tx.player.update({
                where: { id: player.id },
                data: { discordId: linkCode.discordId },
            });

            await tx.discordLinkCode.delete({
                where: { id: linkCode.id },
            });

            return { status: "success" as const };
        });

        switch (result.status) {
            case "success":
                await client.say(
                    currentChannel,
                    `✅ ${viewerName}, your Twitch account has been linked to Discord!`
                );
                break;
            case "twitch-linked":
                await client.say(
                    currentChannel,
                    `ℹ️ ${viewerName}, your Twitch account is already linked to Discord.`
                );
                break;
            case "discord-linked":
                await client.say(
                    currentChannel,
                    `❌ ${viewerName}, that Discord account is already linked to a Twitch player.`
                );
                break;
            case "no-player":
                await client.say(
                    currentChannel,
                    `❌ ${viewerName}, use !start first to create your player account.`
                );
                break;
            case "invalid":
                await client.say(
                    currentChannel,
                    `❌ ${viewerName}, that code is invalid or expired. Generate a new one with Discord /link.`
                );
                break;
        }
    } catch (error) {
        console.error("Twitch account linking failed:", error);
        await client.say(
            currentChannel,
            `❌ ${viewerName}, account linking failed. Please try again.`
        );
    }

    return;
}


    if (!viewerTwitchId) {
        return;
    }

    if (command === "!help" || command === "!help 1") {
        await client.say(
            currentChannel,
            "📖 Pal Community Game Commands | " +
            " !start |!catch | !catch mega | !catch giga | !catch hyper | " +
            "!collection | !profile | !paldex | !daily | !craft | " +
            "!shop | !buy | !inventory | !expedition | !partner | !dc | !leaderboard | " +
	    "Use !help 2 or !help 3 for more."
        );
        return;
    }

    if (command === "!help 2") {
        await client.say(
    currentChannel,
    	"📖 Shop & Catching | " +
    	"Pal Sphere: 30% - 20 coins | " +
    	"Mega Sphere: 50% - 35 coins | " +
    	"Giga Sphere: 60% - 55 coins | " +
    	"Hyper Sphere: 70% - 85 coins | " +
    	"Buy with !buy <pal|mega|giga|hyper> <amount>"
        );
        return;
    }

    if (command === "!help 3") {
        await client.say(
            currentChannel,
            "📖 Tips | Claim !daily every 24 hours | " +
            "Buy spheres with !buy | " +
            "Lucky pals are very rare | " +
            "Complete your Paldeck with !paldex"
        );
        return;
    }

const streamer = await prisma.streamer.findUnique({
    where: {
        channelName: currentChannel
    },
    select: {
        twitchId: true,
        botEnabled: true
    }
});

if (command === "!stopbot") {
    if (!streamer || viewerTwitchId !== streamer.twitchId) {
        return;
    }

    try {
        await prisma.streamer.update({
            where: {
                channelName: currentChannel
            },
            data: {
                botEnabled: false
            }
        });

        await client.say(
            currentChannel,
            "🛑 Bot commands have been disabled for this channel."
        );
    } catch (error) {
        console.error("Stopbot command failed:", error);

        await client.say(
            currentChannel,
            "❌ The bot could not be disabled."
        );
    }

    return;
}

if (command === "!startbot") {
    if (!streamer || viewerTwitchId !== streamer.twitchId) {
        return;
    }

    try {
        await prisma.streamer.update({
            where: {
                channelName: currentChannel
            },
            data: {
                botEnabled: true
            }
        });

        await client.say(
            currentChannel,
            "✅ Bot commands have been enabled again!"
        );
    } catch (error) {
        console.error("Startbot command failed:", error);

        await client.say(
            currentChannel,
            "❌ The bot could not be enabled."
        );
    }

    return;
}

if (streamer && !streamer.botEnabled) {
    return;
}


if (command === "!event" || command === "!event claim") {
    try {
        const player = await prisma.player.findUnique({
            where: { twitchId: viewerTwitchId }
        });

        if (!player) {
            await client.say(
                currentChannel,
                `🎃 ${viewerName}, use !start first to create your player account.`
            );
            return;
        }

        const eventYear = getUKCalendarYear();

// CHRISTMAS EVENT COMMANDS
if (isChristmasEventActive()) {
    if (command === "!event") {
        const progress = await prisma.christmasEventProgress.findUnique({
            where: {
                playerId_eventYear: {
                    playerId: player.id,
                    eventYear
                }
            }
        });

        const catches = progress?.catches ?? 0;

        const rewardStatus = progress?.rewardClaimed
            ? "Reward claimed"
            : catches >= CHRISTMAS_CATCH_TARGET
                ? "Reward ready — use !event claim"
                : "Reward not yet earned";

        await client.say(
            currentChannel,
            `🎄 Christmas Event (${eventYear}) | ` +
            `${player.username}: ${catches}/${CHRISTMAS_CATCH_TARGET} qualifying catches | ` +
            `${rewardStatus} | ` +
            `Reward: ${CHRISTMAS_REWARD_SPECIES} | ` +
            `Event dates: 1–30 December UK time.`
        );

        return;
    }

    const rewardTemplate = monsterTemplates.find(
        template =>
            template.species.trim().toLowerCase() ===
            CHRISTMAS_REWARD_SPECIES.toLowerCase()
    );

    if (!rewardTemplate) {
        throw new Error(
            `Christmas reward template not found: ${CHRISTMAS_REWARD_SPECIES}`
        );
    }

    const result = await prisma.$transaction(async tx => {
        const claim = await tx.christmasEventProgress.updateMany({
            where: {
                playerId: player.id,
                eventYear,
                catches: { gte: CHRISTMAS_CATCH_TARGET },
                rewardClaimed: false
            },
            data: {
                rewardClaimed: true
            }
        });

        if (claim.count !== 1) {
            const progress = await tx.christmasEventProgress.findUnique({
                where: {
                    playerId_eventYear: {
                        playerId: player.id,
                        eventYear
                    }
                }
            });

            if (!progress) {
                return { status: "no-progress" as const };
            }

            if (progress.rewardClaimed) {
                return { status: "claimed" as const };
            }

            if (progress.catches < CHRISTMAS_CATCH_TARGET) {
                return {
                    status: "not-enough" as const,
                    catches: progress.catches
                };
            }

            return { status: "retry" as const };
        }

        await tx.monster.create({
            data: {
                species: rewardTemplate.species.trim(),
                paldeck: rewardTemplate.paldeck,
                type1: rewardTemplate.type1,
                type2: rewardTemplate.type2,
                level: generatePalLevel(rewardTemplate.rarity),
                hp: rewardTemplate.hp,
                attack: rewardTemplate.attack,
                defense: rewardTemplate.defense,
                speed: rewardTemplate.speed,
                rarity: rewardTemplate.rarity,
                shiny: false,
                ownerId: player.id
            }
        });

        return { status: "success" as const };
    });

    switch (result.status) {
        case "success":
            await client.say(
                currentChannel,
                `🎉 ${viewerName} claimed the Christmas reward: ` +
                `🎄 ${CHRISTMAS_REWARD_SPECIES}! Merry Christmas!`
            );
            break;

        case "no-progress":
            await client.say(
                currentChannel,
                `🎄 ${viewerName}, you have 0/${CHRISTMAS_CATCH_TARGET} qualifying Christmas catches.`
            );
            break;

        case "not-enough":
            await client.say(
                currentChannel,
                `🎄 ${viewerName}, you have ${result.catches}/${CHRISTMAS_CATCH_TARGET} qualifying catches. Keep going!`
            );
            break;

        case "claimed":
            await client.say(
                currentChannel,
                `🎄 ${viewerName}, you've already claimed this year's Christmas reward.`
            );
            break;

        case "retry":
            await client.say(
                currentChannel,
                `⏳ ${viewerName}, your Christmas reward could not be claimed. Please try again.`
            );
            break;
    }

    return;
}

// EXISTING HALLOWEEN EVENT COMMANDS CONTINUE BELOW
if (command === "!event") {
            const progress = await prisma.halloweenEventProgress.findUnique({
                where: {
                    playerId_eventYear: {
                        playerId: player.id,
                        eventYear
                    }
                }
            });

            const catches = progress?.catches ?? 0;
            const rewardStatus = progress?.rewardClaimed
                ? "Reward claimed"
                : catches >= HALLOWEEN_CATCH_TARGET
                    ? "Reward ready — use !event claim"
                    : "Reward not yet earned";

            await client.say(
                currentChannel,
                `🎃 Halloween Event (${eventYear}) | ` +
                `${player.username}: ${catches}/${HALLOWEEN_CATCH_TARGET} qualifying catches | ` +
                `${rewardStatus} | ` +
                `Event dates: 17 Oct–4 Nov UK time.`
            );

            return;
        }

        if (!isHalloweenEventActive()) {
            await client.say(
                currentChannel,
                `🎃 ${viewerName}, rewards can only be claimed during the Halloween event (17 Oct–4 Nov UK time).`
            );
            return;
        }

        const rewardTemplate = monsterTemplates.find(
            template =>
                template.species.trim().toLowerCase() ===
                HALLOWEEN_REWARD_SPECIES.toLowerCase()
        );

        if (!rewardTemplate) {
            throw new Error(
                `Reward template not found: ${HALLOWEEN_REWARD_SPECIES}`
            );
        }

        const result = await prisma.$transaction(async tx => {
            const claim = await tx.halloweenEventProgress.updateMany({
                where: {
                    playerId: player.id,
                    eventYear,
                    catches: { gte: HALLOWEEN_CATCH_TARGET },
                    rewardClaimed: false
                },
                data: {
                    rewardClaimed: true
                }
            });

            if (claim.count !== 1) {
                const progress = await tx.halloweenEventProgress.findUnique({
                    where: {
                        playerId_eventYear: {
                            playerId: player.id,
                            eventYear
                        }
                    }
                });

                if (!progress) {
                    return { status: "no-progress" as const };
                }

                if (progress.rewardClaimed) {
                    return { status: "claimed" as const };
                }

                if (progress.catches < HALLOWEEN_CATCH_TARGET) {
                    return {
                        status: "not-enough" as const,
                        catches: progress.catches
                    };
                }

                return { status: "retry" as const };
            }

            await tx.monster.create({
                data: {
                    species: rewardTemplate.species.trim(),
                    paldeck: rewardTemplate.paldeck,
                    type1: rewardTemplate.type1,
                    type2: rewardTemplate.type2,
                    level: generatePalLevel(rewardTemplate.rarity),
                    hp: rewardTemplate.hp,
                    attack: rewardTemplate.attack,
                    defense: rewardTemplate.defense,
                    speed: rewardTemplate.speed,
                    rarity: rewardTemplate.rarity,
                    shiny: false,
                    ownerId: player.id
                }
            });

            return { status: "success" as const };
        });

        switch (result.status) {
            case "success":
                await client.say(
                    currentChannel,
                    `🎉 ${viewerName} claimed the Halloween reward: ` +
                    `${HALLOWEEN_REWARD_SPECIES}! Happy Halloween!`
                );
                break;

            case "no-progress":
                await client.say(
                    currentChannel,
                    `🎃 ${viewerName}, you have 0/${HALLOWEEN_CATCH_TARGET} qualifying Halloween catches.`
                );
                break;

            case "not-enough":
                await client.say(
                    currentChannel,
                    `🎃 ${viewerName}, you have ${result.catches}/${HALLOWEEN_CATCH_TARGET} qualifying catches. Keep going!`
                );
                break;

            case "claimed":
                await client.say(
                    currentChannel,
                    `🎃 ${viewerName}, you've already claimed this year's Halloween reward.`
                );
                break;

            case "retry":
                await client.say(
                    currentChannel,
                    `⏳ ${viewerName}, your claim could not be completed. Please try again.`
                );
                break;
        }
    } catch (error) {
        console.error("Halloween event command failed:", error);

        await client.say(
            currentChannel,
            `❌ Sorry ${viewerName}, the Halloween event command failed. Please try again.`
        );
    }

    return;
}


if (command === "!dc") {
    await client.say(
        currentChannel,
        "💬 Join the pal community game Discord: https://discord.gg/KX2caqbdPf"
    );
    return;
}

    if (command === "!profile") {
        try {
            const player = await prisma.player.findUnique({
                where: {
                    twitchId: viewerTwitchId
                },
                include: {
                    monsters: true
                }
            });

            if (!player) {
                await client.say(
                    currentChannel,
                    `👤 ${viewerName}, you do not have a profile yet. Catch a pal first!`
                );
                return;
            }

            const xpNeeded = player.level * 100;

            await client.say(
                currentChannel,
                `👤 ${player.username} | ` +
                `Level ${player.level} | ` +
                `XP: ${player.xp}/${xpNeeded} | ` +
                `Coins: ${player.coins} | ` +
                `Pals: ${player.monsters.length}`
            );
        } catch (error) {
            console.error("Profile command failed:", error);

            await client.say(
                currentChannel,
                `❌ Sorry ${viewerName}, your profile could not be loaded.`
            );
        }

        return;
    }

if (command === "!start") {
    try {
        const result = await prisma.player.updateMany({
            where: {
                twitchId: viewerTwitchId,
                hasClaimedStarter: false
            },
            data: {
                palSpheres: {
                    increment: 5
                },
                hasClaimedStarter: true
            }
        });

        if (result.count === 0) {
            await client.say(
                currentChannel,
                `❌ ${viewerName}, you've already claimed your 5 starter Spheres!`
            );

            return;
        }

        await client.say(
            currentChannel,
            `🎁 Welcome ${viewerName}! You've received 5 Pal Spheres to get started!`
        );
    } catch (error) {
        console.error("Start command failed:", error);

        await client.say(
            currentChannel,
            `❌ Sorry ${viewerName}, your starter reward could not be claimed.`
        );
    }

    return;
}

if (command === "!leaderboard") {
  const topPlayers = await prisma.player.findMany({
    select: {
      username: true,
      totalPalsCaught: true
    },
    orderBy: [
      {
        totalPalsCaught: "desc"
      },
      {
        username: "asc"
      }
    ],
    take: 5
  });

  if (topPlayers.length === 0) {
    await client.say(currentChannel, "🏆 No players have caught any Pals yet!");
    return;
  }

  const medals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣"];

  const leaderboard = topPlayers
    .map(
      (player, index) =>
        `${medals[index]} ${player.username} — ${player.totalPalsCaught} Pals`
    )
    .join(" | ");

  await client.say(
    currentChannel,
    `🏆 Top 5 Pal Catchers: ${leaderboard}`
  );

  return;
}

if (
  (command === "!quests claim" || command === "!quest claim") &&
message.trim().toLowerCase().split(/\s+/)[1] === "claim"
) {
  try {
    const player = await prisma.player.findUnique({
      where: {
        twitchId: viewerTwitchId
      }
    });

    if (!player) {
      await client.say(
        currentChannel,
        `📋 ${viewerName}, you do not have a profile yet.`
      );
      return;
    }

    const quests = await getOrCreateDailyQuests(player.id);

    const claimableQuests = quests.filter(
      (quest) => quest.completed && !quest.claimed
    );

    if (claimableQuests.length === 0) {
      await client.say(
        currentChannel,
        `📋 ${viewerName}, you have no completed quest rewards to claim.`
      );
      return;
    }

    let coins = 0;
    let gigaSpheres = 0;
    let hyperSpheres = 0;

    for (const quest of claimableQuests) {
      if (quest.rewardType === "coins") {
        coins += quest.rewardAmount;
      }

      if (quest.rewardType === "giga") {
        gigaSpheres += quest.rewardAmount;
      }

      if (quest.rewardType === "hyper") {
        hyperSpheres += quest.rewardAmount;
      }

      if (quest.rewardType === "lucky") {
        coins += 100;
        hyperSpheres += 5;
      }
    }

    await prisma.$transaction([
      prisma.player.update({
        where: {
          id: player.id
        },
        data: {
          coins: {
            increment: coins
          },
          gigaSpheres: {
            increment: gigaSpheres
          },
          hyperSpheres: {
            increment: hyperSpheres
          }
        }
      }),

      prisma.dailyQuest.updateMany({
        where: {
          id: {
            in: claimableQuests.map((quest) => quest.id)
          }
        },
        data: {
          claimed: true
        }
      })
    ]);

    const rewards: string[] = [];

    if (coins > 0) {
      rewards.push(`${coins} Coins`);
    }

    if (gigaSpheres > 0) {
      rewards.push(
        `${gigaSpheres} Giga Sphere${gigaSpheres === 1 ? "" : "s"}`
      );
    }

    if (hyperSpheres > 0) {
      rewards.push(
        `${hyperSpheres} Hyper Sphere${hyperSpheres === 1 ? "" : "s"}`
      );
    }

    await client.say(
      currentChannel,
      `🎁 ${viewerName} claimed ${claimableQuests.length} daily quest ` +
      `reward${claimableQuests.length === 1 ? "" : "s"}: ` +
      `${rewards.join(", ")}!`
    );
  } catch (error) {
    console.error("Quest claim failed:", error);

    await client.say(
      currentChannel,
      `❌ Sorry ${viewerName}, your quest rewards could not be claimed.`
    );
  }

  return;
}

if (command === "!quests" || command === "!quest") {
  try {
    const player = await prisma.player.findUnique({
      where: {
        twitchId: viewerTwitchId
      }
    });

    if (!player) {
      await client.say(
        currentChannel,
        `📋 ${viewerName}, you do not have a profile yet. Catch a Pal first!`
      );

      return;
    }

    const quests = await getOrCreateDailyQuests(player.id);

    const questText = quests
      .map((quest, index) => {
        const progress = Math.min(quest.progress, quest.target);

        const status =
          quest.claimed
            ? "✅ Claimed"
            : quest.completed
              ? "🎁 Ready"
              : `${progress}/${quest.target}`;

        return (
          `${index + 1}. ${quest.title} — ${status} — ` +
          `${formatQuestReward(
            quest.rewardType,
            quest.rewardAmount
          )}`
        );
      })
      .join(" | ");

    await client.say(
      currentChannel,
      `📋 ${player.username}'s Daily Quests | ${questText} | ` +
      `Use !quests claim to collect completed rewards.`
    );
  } catch (error) {
    console.error("Quests command failed:", error);

    await client.say(
      currentChannel,
      `❌ Sorry ${viewerName}, your daily quests could not be loaded.`
    );
  }

  return;
}

if (command === "!collection") {
    try {
        const player = await prisma.player.findUnique({
            where: {
                twitchId: viewerTwitchId
            },
            include: {
                monsters: {
                    orderBy: {
                        createdAt: "desc"
                    },
                    take: 5
                }
            }
        });

        if (!player || player.monsters.length === 0) {
            await client.say(
                currentChannel,
                `📭 ${viewerName}, you haven't caught any pals yet!`
            );
            return;
        }

        const latestCatches = player.monsters
            .map((monster, index) => {
                const luckyIcon = monster.shiny ? "✨ " : "";
                return `${index + 1}. ${luckyIcon}${monster.species}`;
            })
            .join(" | ");

        await client.say(
            currentChannel,
            `📦 ${player.username}'s latest catches: ${latestCatches}`
        );
    } catch (error) {
        console.error("Collection command failed:", error);

        await client.say(
            currentChannel,
            `❌ Sorry ${viewerName}, your collection could not be loaded.`
        );
    }

    return;
}

if (command === "!dex" || command === "!paldex") {
    try {
        const player = await prisma.player.findUnique({
            where: {
                twitchId: viewerTwitchId
            },
            select: {
                username: true,
                _count: {
                    select: {
                        monsters: true
                    }
                },
                paldexEntries: {
                    select: {
                        species: true,
                        hasLucky: true
                    }
                }
            }
        });

        const totalSpecies = new Set(
            monsterTemplates.map((template) =>
                template.species.trim().toLowerCase()
            )
        ).size;

        if (!player || player.paldexEntries.length === 0) {
            await client.say(
                currentChannel,
                `📖 ${viewerName}'s Paldeck: 0/${totalSpecies} discovered (0%). ` +
                `✨ Lucky species: 0. Catch a pal with !catch to get started!`
            );

            return;
        }

        const discoveredCount = player.paldexEntries.length;
        const luckySpeciesCount = player.paldexEntries.filter(
            (entry) => entry.hasLucky
        ).length;

        const completionPercentage =
            totalSpecies === 0
                ? 0
                : Math.floor((discoveredCount / totalSpecies) * 100);

        await client.say(
            currentChannel,
            `📖 ${player.username}'s Paldeck: ` +
            `${discoveredCount}/${totalSpecies} discovered ` +
            `(${completionPercentage}%). ` +
            `✨ Lucky species: ${luckySpeciesCount}. ` +
            `Total pals owned: ${player._count.monsters}.`
        );
    } catch (error) {
        console.error("Dex command failed:", error);

        await client.say(
            currentChannel,
            `❌ Sorry ${viewerName}, your Paldeck could not be loaded.`
        );
    }

    return;
}

    if (command === "!shop") {
        await client.say(
    	currentChannel,
    	"🛒 Sphere Shop | " +
    	"Pal Sphere: 20 coins (30%) | " +
    	"Mega Sphere: 35 coins (50%) | " +
    	"Giga Sphere: 55 coins (60%) | " +
    	"Hyper Sphere: 85 coins (70%). " +
    	"Buy with !buy <pal|mega|giga|hyper> <amount>"
	);
        return;
    }

    if (command === "!inventory" || command === "!inv") {
        try {
            const player = await prisma.player.findUnique({
                where: {
                    twitchId: viewerTwitchId
                }
            });

            if (!player) {
                await client.say(
                    currentChannel,
                    `🎒 ${viewerName}, you do not have an inventory yet.`
                );
                return;
            }

            await client.say(
                currentChannel,
                `🎒 ${player.username}'s Inventory | ` +
                `Pal: ${player.palSpheres} | ` +
                `Mega: ${player.megaSpheres} | ` +
                `Giga: ${player.gigaSpheres} | ` +
		`Hyper: ${player.hyperSpheres} | ` +
		`Paldium: ${player.paldium} | ` +
		`Wood: ${player.wood} | ` +
		`Stone: ${player.stone} | ` +
		`Coins: ${player.coins}`
            );
        } catch (error) {
            console.error("Inventory command failed:", error);

            await client.say(
                currentChannel,
                `❌ Sorry ${viewerName}, your inventory could not be loaded.`
            );
        }

        return;
    }

    if (command === "!craft" || command === "!craft help") {
        await client.say(
            currentChannel,
            "🔨 Crafting Recipes | " +
            "Pal: 2 Paldium + 1 Wood | " +
            "Mega: 4 Paldium + 2 Wood + 1 Stone | " +
            "Giga: 7 Paldium + 3 Wood + 3 Stone | " +
            "Hyper: 12 Paldium + 5 Wood + 5 Stone | " +
            "Use !craft <pal|mega|giga|hyper> <amount>"
        );

        return;
    }

    if (command.startsWith("!craft ")) {
        try {
            const parts = command.split(/\s+/);
            const sphereType = parts[1] as CraftableSphere | undefined;
            const quantity = Number(parts[2] ?? "1");

            if (!sphereType || !(sphereType in CRAFTING_RECIPES)) {
                await client.say(
                    currentChannel,
                    `❌ ${viewerName}, use ` +
                    `!craft <pal|mega|giga|hyper> <amount>.`
                );

                return;
            }

            if (
                !Number.isInteger(quantity) ||
                quantity < 1 ||
                quantity > 100
            ) {
                await client.say(
                    currentChannel,
                    `❌ ${viewerName}, choose an amount from 1 to 100.`
                );

                return;
            }

            const recipe = CRAFTING_RECIPES[sphereType];

            const requiredPaldium = recipe.paldium * quantity;
            const requiredWood = recipe.wood * quantity;
            const requiredStone = recipe.stone * quantity;

            const player = await prisma.player.findUnique({
                where: {
                    twitchId: viewerTwitchId
                }
            });

            if (!player) {
                await client.say(
                    currentChannel,
                    `❌ ${viewerName}, you do not have a profile yet.`
                );

                return;
            }

            const sphereIncrement = {
                [recipe.playerField]: {
                    increment: quantity
                }
            };

            const craftResult = await prisma.player.updateMany({
                where: {
                    id: player.id,
                    paldium: {
                        gte: requiredPaldium
                    },
                    wood: {
                        gte: requiredWood
                    },
                    stone: {
                        gte: requiredStone
                    }
                },
                data: {
                    paldium: {
                        decrement: requiredPaldium
                    },
                    wood: {
                        decrement: requiredWood
                    },
                    stone: {
                        decrement: requiredStone
                    },
                    ...sphereIncrement
                }
            });

            if (craftResult.count !== 1) {
                await client.say(
                    currentChannel,
                    `❌ ${viewerName}, you need ` +
                    `${requiredPaldium} Paldium, ` +
                    `${requiredWood} Wood and ` +
                    `${requiredStone} Stone to craft ` +
                    `${quantity} ${recipe.displayName}` +
                    `${quantity === 1 ? "" : "s"}.`
                );

                return;
            }

await updateDailyQuestProgress(
  player.id,
  "craft_spheres",
  quantity
);

            await client.say(
                currentChannel,
                `🔨 ${viewerName} crafted ${quantity} ` +
                `${recipe.displayName}` +
                `${quantity === 1 ? "" : "s"} using ` +
                `${requiredPaldium} Paldium, ` +
                `${requiredWood} Wood and ` +
                `${requiredStone} Stone!`
            );
        } catch (error) {
            console.error("Craft command failed:", error);

            await client.say(
                currentChannel,
                `❌ Sorry ${viewerName}, crafting could not be completed.`
            );
        }

        return;
    }

    if (command.startsWith("!buy")) {
        try {
            const parts = command.split(/\s+/);
            const sphereType = parts[1] as SphereType | undefined;
            const quantity = Number(parts[2] ?? "1");

            if (!sphereType || !(sphereType in SPHERES)) {
                await client.say(
                    currentChannel,
                    `❌ ${viewerName}, use !buy <pal|mega|giga|hyper> <amount>.`
                );
                return;
            }

            if (
                !Number.isInteger(quantity) ||
                quantity < 1 ||
                quantity > 100
            ) {
                await client.say(
                    currentChannel,
                    `❌ ${viewerName}, choose an amount from 1 to 100.`
                );
                return;
            }

            const sphere = SPHERES[sphereType];
            const totalPrice = sphere.price * quantity;

            const player = await prisma.player.upsert({
                where: {
                    twitchId: viewerTwitchId
                },
                update: {
                    username: viewerName
                },
                create: {
                    twitchId: viewerTwitchId,
                    username: viewerName
                }
            });

            const purchased = await buySpheres(
                player.id,
                sphereType,
                quantity,
                totalPrice
            );

            if (!purchased) {
                await client.say(
                    currentChannel,
                    `❌ ${viewerName}, you need ${totalPrice} coins to buy ` +
                    `${quantity} ${sphere.displayName}${quantity === 1 ? "" : "s"}.`
                );
                return;
            }

            const updatedPlayer = await prisma.player.findUnique({
                where: {
                    id: player.id
                }
            });

            await client.say(
                currentChannel,
                `🛒 ${viewerName} bought ${quantity} ` +
                `${sphere.displayName}${quantity === 1 ? "" : "s"} for ` +
                `${totalPrice} coins. Balance: ${updatedPlayer?.coins ?? 0} coins.`
            );
        } catch (error) {
            console.error("Buy command failed:", error);

            await client.say(
                currentChannel,
                `❌ Sorry ${viewerName}, that purchase could not be completed.`
            );
        }

        return;
    }

if (command === "!daily") {
    try {
        const player = await prisma.player.upsert({
            where: {
                twitchId: viewerTwitchId
            },
            update: {
                username: viewerName
            },
            create: {
                twitchId: viewerTwitchId,
                username: viewerName
            }
        });

        const now = new Date();

        /*
         * Daily rewards reset at 12:00 PM UK time.
         * Europe/London automatically handles GMT/BST.
         */
        function getUKDailyPeriodKey(date: Date): string {
            const shiftedDate = new Date(
                date.getTime() - 12 * 60 * 60 * 1000
            );

            const parts = new Intl.DateTimeFormat("en-GB", {
                timeZone: "Europe/London",
                year: "numeric",
                month: "2-digit",
                day: "2-digit"
            }).formatToParts(shiftedDate);

            const year =
                parts.find((part) => part.type === "year")?.value ?? "";

            const month =
                parts.find((part) => part.type === "month")?.value ?? "";

            const day =
                parts.find((part) => part.type === "day")?.value ?? "";

            return `${year}-${month}-${day}`;
        }

        const currentDailyPeriod = getUKDailyPeriodKey(now);

        /*
         * Atomically claim the reward.
         *
         * This means two !daily messages at almost exactly
         * the same time cannot both receive a reward.
         */
        const reward = generateDailyReward();

        const claimResult = await prisma.player.updateMany({
            where: {
                id: player.id,
                OR: [
                    {
                        dailyPeriod: null
                    },
                    {
                        dailyPeriod: {
                            not: currentDailyPeriod
                        }
                    }
                ]
            },
            data: {
                coins: {
                    increment: reward.coins
                },
                palSpheres: {
                    increment: reward.palSpheres
                },
                megaSpheres: {
                    increment: reward.megaSpheres
                },
                gigaSpheres: {
                    increment: reward.gigaSpheres
                },
                hyperSpheres: {
                    increment: reward.hyperSpheres
                },
                lastDailyAt: now,
                dailyPeriod: currentDailyPeriod
            }
        });

        if (claimResult.count === 0) {
            const ukParts = new Intl.DateTimeFormat("en-GB", {
                timeZone: "Europe/London",
                hour: "numeric",
                minute: "2-digit",
                hour12: false
            }).formatToParts(now);

            const currentHour = Number(
                ukParts.find((part) => part.type === "hour")?.value ?? 0
            );

            const currentMinute = Number(
                ukParts.find((part) => part.type === "minute")?.value ?? 0
            );

            let hoursUntilReset: number;
            let minutesUntilReset: number;

            if (currentHour < 12) {
                hoursUntilReset = 11 - currentHour;
                minutesUntilReset = 60 - currentMinute;

                if (minutesUntilReset === 60) {
                    minutesUntilReset = 0;
                    hoursUntilReset++;
                }
            } else {
                hoursUntilReset = 23 - currentHour;
                minutesUntilReset = 60 - currentMinute;

                if (minutesUntilReset === 60) {
                    minutesUntilReset = 0;
                    hoursUntilReset++;
                }

                hoursUntilReset += 12;
            }

            await client.say(
                currentChannel,
                `⏳ ${viewerName}, you have already claimed today's daily reward. ` +
                `Your next reward is available at 12:00 PM UK time ` +
                `(${hoursUntilReset}h ${minutesUntilReset}m).`
            );

            return;
        }

        await updateDailyQuestProgress(
            player.id,
            "claim_daily",
            1
        );

        const rewardedPlayer = await prisma.player.findUnique({
            where: {
                id: player.id
            }
        });

        const rewardParts: string[] = [];

        if (reward.coins > 0) {
            rewardParts.push(`${reward.coins} coins`);
        }

        if (reward.palSpheres > 0) {
            rewardParts.push(`${reward.palSpheres} Pal Spheres`);
        }

        if (reward.megaSpheres > 0) {
            rewardParts.push(`${reward.megaSpheres} Mega Spheres`);
        }

        if (reward.gigaSpheres > 0) {
            rewardParts.push(`${reward.gigaSpheres} Giga Spheres`);
        }

        if (reward.hyperSpheres > 0) {
            rewardParts.push(`${reward.hyperSpheres} Hyper Spheres`);
        }

        await client.say(
            currentChannel,
            `🎁 ${viewerName} received a ${reward.tier} daily reward! ` +
            `🎉 ${rewardParts.join(" • ")}. ` +
            `💰 Balance: ${rewardedPlayer?.coins ?? 0} coins.`
        );
    } catch (error) {
        console.error("Daily command failed:", error);

        await client.say(
            currentChannel,
            `❌ Sorry ${viewerName}, your daily reward could not be claimed.`
        );
    }

    return;
}

    if (
        command === "!expedition" ||
        command === "!expedition help"
    ) {
        await client.say(
            currentChannel,
            `🗺️ ${viewerName}, expedition commands: ` +
            `!expedition send <pal name> | ` +
            `!expedition status | ` +
            `!expedition claim`
        );

        return;
    }

    if (command.startsWith("!expedition send ")) {
        try {
            const requestedSpecies = message
                .trim()
                .slice("!expedition send ".length)
                .trim();

            if (!requestedSpecies) {
                await client.say(
                    currentChannel,
                    `❌ ${viewerName}, use !expedition send <pal name>.`
                );

                return;
            }

            const player = await prisma.player.findUnique({
                where: {
                    twitchId: viewerTwitchId
                },
                include: {
                    expedition: {
                        include: {
                            monster: true
                        }
                    },
                    monsters: {
                        include: {
                            expedition: true
                        }
                    }
                }
            });

            if (!player) {
                await client.say(
                    currentChannel,
                    `❌ ${viewerName}, you do not have a profile yet. ` +
                    `Catch a pal first!`
                );

                return;
            }

            if (player.expedition) {
                const remainingMilliseconds =
                    player.expedition.completesAt.getTime() - Date.now();

                if (remainingMilliseconds > 0) {
                    await client.say(
                        currentChannel,
                        `⏳ ${viewerName}, ${player.expedition.monster.species} ` +
                        `is already on an expedition. ` +
                        `Time remaining: ${formatRemainingTime(remainingMilliseconds)}.`
                    );
                } else {
                    await client.say(
                        currentChannel,
                        `🎒 ${viewerName}, ${player.expedition.monster.species} ` +
                        `has returned. Use !expedition claim before starting another.`
                    );
                }

                return;
            }

            const normalizedRequestedSpecies =
                requestedSpecies.toLowerCase();

            const selectedMonster = player.monsters.find(
    (monster) =>
        (
            monster.species.trim().toLowerCase() ===
                normalizedRequestedSpecies ||
            (monster.nickname ?? "").trim().toLowerCase() ===
                normalizedRequestedSpecies
        ) &&
        monster.expedition === null
);

            if (!selectedMonster) {
                await client.say(
                    currentChannel,
                    `❌ ${viewerName}, you do not own an available pal named ` +
                    `${requestedSpecies}.`
                );

                return;
            }

            const startedAt = new Date();
            const completesAt = new Date(
                startedAt.getTime() + EXPEDITION_DURATION
            );

            const rewards = {
                coinReward: randomInteger(25, 100),
                palSphereReward: randomInteger(0, 3),
                paldiumReward: randomInteger(1, 5),
                woodReward: randomInteger(0, 5),
                stoneReward: randomInteger(0, 5)
            };

            await prisma.expedition.create({
                data: {
                    playerId: player.id,
                    monsterId: selectedMonster.id,
                    startedAt,
                    completesAt,
                    ...rewards
                }
            });

            await client.say(
                currentChannel,
                `🗺️ ${viewerName} sent ${selectedMonster.species} on a ` +
                `1-hour expedition! Use !expedition status to check its progress.`
            );
        } catch (error) {
            console.error(
    "Expedition send command failed:",
    error instanceof Error
        ? { message: error.message, stack: error.stack }
        : error
);

            await client.say(
                currentChannel,
                `❌ Sorry ${viewerName}, the expedition could not be started.`
            );
        }

        return;
    }

    if (command === "!expedition status") {
        try {
            const player = await prisma.player.findUnique({
                where: {
                    twitchId: viewerTwitchId
                },
                include: {
                    expedition: {
                        include: {
                            monster: true
                        }
                    }
                }
            });

            if (!player?.expedition) {
                await client.say(
                    currentChannel,
                    `🗺️ ${viewerName}, you do not have an active expedition. ` +
                    `Use !expedition send <pal name> to start one.`
                );

                return;
            }

            const remainingMilliseconds =
                player.expedition.completesAt.getTime() - Date.now();

            if (remainingMilliseconds > 0) {
                await client.say(
                    currentChannel,
                    `⏳ ${player.expedition.monster.species} is exploring. ` +
                    `Time remaining: ${formatRemainingTime(remainingMilliseconds)}.`
                );
            } else {
                await client.say(
                    currentChannel,
                    `🎒 ${player.expedition.monster.species} has returned! ` +
                    `Use !expedition claim to collect the rewards.`
                );
            }
        } catch (error) {
            console.error("Expedition status command failed:", error);

            await client.say(
                currentChannel,
                `❌ Sorry ${viewerName}, the expedition status could not be loaded.`
            );
        }

        return;
    }

    if (command === "!expedition claim") {
        try {
            const result = await prisma.$transaction(async (transaction) => {
                const player = await transaction.player.findUnique({
                    where: {
                        twitchId: viewerTwitchId
                    },
                    include: {
                        expedition: {
                            include: {
                                monster: true
                            }
                        }
                    }
                });

                if (!player?.expedition) {
                    return {
                        status: "none" as const
                    };
                }

                const expedition = player.expedition;
                const remainingMilliseconds =
                    expedition.completesAt.getTime() - Date.now();

                if (remainingMilliseconds > 0) {
                    return {
                        status: "running" as const,
                        monsterSpecies: expedition.monster.species,
                        remainingMilliseconds
                    };
                }

                /*
                 * Only one request can delete this expedition.
                 * This prevents two nearly simultaneous claim messages
                 * from awarding the same rewards twice.
                 */
                const deletedExpedition =
                    await transaction.expedition.deleteMany({
                        where: {
                            id: expedition.id,
                            playerId: player.id,
                            completesAt: {
                                lte: new Date()
                            }
                        }
                    });

                if (deletedExpedition.count !== 1) {
                    return {
                        status: "already-claimed" as const
                    };
                }


                const monster = expedition.monster;
                const megaSphereReward = expedition.megaSphereReward ?? 0;
                const trainingManualSReward = expedition.trainingManualSReward ?? 0;
                const trainingManualMReward = expedition.trainingManualMReward ?? 0;

                // Preserve 100 XP for Normal expeditions; Hard awards 200.
                const palXpReward =
                    expedition.palXpReward ||
                    (expedition.difficulty === "hard" ? 200 : 100);

                let palXp = monster.palXp;
                let palLevel = monster.level;
                let levelUps = 0;

                if (palLevel < PAL_LEVEL_CAP) {
                    palXp += palXpReward;

                    while (
                        palLevel < PAL_LEVEL_CAP &&
                        palXp >= palLevel * 100
                    ) {
                        palXp -= palLevel * 100;
                        palLevel++;
                        levelUps++;
                    }

                    await transaction.monster.update({
                        where: { id: monster.id },
                        data: { palXp, level: palLevel }
                    });
                }

                await transaction.player.update({
                    where: { id: player.id },
                    data: {
                        coins: { increment: expedition.coinReward },
                        palSpheres: { increment: expedition.palSphereReward },
                        megaSpheres: { increment: megaSphereReward },
                        paldium: { increment: expedition.paldiumReward },
                        wood: { increment: expedition.woodReward },
                        stone: { increment: expedition.stoneReward },
                        trainingManualS: { increment: trainingManualSReward },
                        trainingManualM: { increment: trainingManualMReward }
                    }
                });

                return {
                    status: "claimed" as const,
                    monsterSpecies: monster.species,
                    difficulty: expedition.difficulty,
                    coinReward: expedition.coinReward,
                    palSphereReward: expedition.palSphereReward,
                    megaSphereReward,
                    paldiumReward: expedition.paldiumReward,
                    woodReward: expedition.woodReward,
                    stoneReward: expedition.stoneReward,
                    trainingManualSReward,
                    trainingManualMReward,
                    palXpReward,
                    palXp,
                    palLevel,
                    levelUps
                };
            });

            if (result.status === "none") {
                await client.say(
                    currentChannel,
                    `❌ ${viewerName}, you do not have an expedition to claim.`
                );

                return;
            }

            if (result.status === "running") {
                await client.say(
                    currentChannel,
                    `⏳ ${viewerName}, ${result.monsterSpecies} is still exploring. ` +
                    `Time remaining: ` +
                    `${formatRemainingTime(result.remainingMilliseconds)}.`
                );

                return;
            }

            if (result.status === "already-claimed") {
                await client.say(
                    currentChannel,
                    `❌ ${viewerName}, that expedition has already been claimed.`
                );

                return;
            }

const expeditionPlayer =
  await prisma.player.findUnique({
    where: {
      twitchId: viewerTwitchId
    }
  });

if (expeditionPlayer) {
  await updateDailyQuestProgress(
    expeditionPlayer.id,
    "complete_expedition",
    1
  );
}

            const levelUpText = result.levelUps > 0
    ? ` 🎉 Levelled up to ${result.palLevel}!`
    : result.palLevel >= PAL_LEVEL_CAP
        ? " 🏆 Maximum level reached!"
        : "";

const expeditionRewards = [
    `${result.coinReward} coins`,
    ...(result.palSphereReward > 0
        ? [`${result.palSphereReward} Pal Sphere${result.palSphereReward === 1 ? "" : "s"}`]
        : []),
    ...(result.megaSphereReward > 0
        ? [`${result.megaSphereReward} Mega Sphere${result.megaSphereReward === 1 ? "" : "s"}`]
        : []),
    `${result.paldiumReward} Paldium`,
    `${result.woodReward} Wood`,
    `${result.stoneReward} Stone`,
    ...(result.trainingManualSReward > 0
        ? [`${result.trainingManualSReward} Training Manual S${result.trainingManualSReward === 1 ? "" : "s"}`]
        : []),
    ...(result.trainingManualMReward > 0
        ? [`${result.trainingManualMReward} Training Manual M${result.trainingManualMReward === 1 ? "" : "s"}`]
        : [])
];

await client.say(
    currentChannel,
    `🎉 ${result.monsterSpecies} returned from its ${result.difficulty} expedition with ` +
    `${expeditionRewards.join(", ")}! ` +
    `🐾 +${result.palXpReward} Pal XP. ` +
    `Pal Level ${result.palLevel} ` +
    `(${result.palXp}/${result.palLevel * 100} XP).` +
    levelUpText
);
        } catch (error) {
            console.error("Expedition claim command failed:", error);

            await client.say(
                currentChannel,
                `❌ Sorry ${viewerName}, the expedition rewards could not be claimed.`
            );
        }

        return;
    }


    if (command === "!palcheck") {
        try {
            const monster = activeMonsters.get(currentChannel);

            if (!monster) {
                await client.say(
                    currentChannel,
                    "❌ There is no Pal spawned right now!"
                );
                return;
            }

            const player = await prisma.player.findUnique({
                where: {
                    twitchId: viewerTwitchId
                },
                select: {
                    username: true,
                    paldexEntries: {
                        select: {
                            species: true
                        }
                    }
                }
            });

            if (!player) {
                await client.say(
                    currentChannel,
                    `👤 ${viewerName}, you don't have a profile yet. Use !start first!`
                );
                return;
            }

            const hasDiscoveredPal = player.paldexEntries.some(
                (entry) =>
                    entry.species.trim().toLowerCase() ===
                    monster.species.trim().toLowerCase()
            );

            if (hasDiscoveredPal) {
                await client.say(
                    currentChannel,
                    `✅ ${viewerName}, you've already discovered ${monster.species} in your Paldeck!`
                );
            } else {
                await client.say(
                    currentChannel,
                    `📖 ${viewerName}, you haven't discovered ${monster.species} in your Paldeck yet!`
                );
            }
        } catch (error) {
            console.error("!palcheck command failed:", error);

            await client.say(
                currentChannel,
                `❌ Sorry ${viewerName}, I couldn't check your Paldeck right now.`
            );
        }

        return;
    }



    const catchParts = command.split(/\s+/);

    if (catchParts[0] !== "!catch") {
        return;
    }

    let sphereType: SphereType;

    if (catchParts.length === 1) {
        sphereType = "pal";
    } else if (
        catchParts.length === 2 &&
        catchParts[1] in SPHERES
    ) {
        sphereType = catchParts[1] as SphereType;
    } else {
        await client.say(
            currentChannel,
            `❌ ${viewerName}, use !catch, !catch mega, !catch giga, or !catch hyper.`
        );
        return;
    }

    const monster = activeMonsters.get(currentChannel);

    if (!monster) {
        await client.say(
            currentChannel,
            "❌ There is no pal to catch right now!"
        );
        return;
    }

    const viewerLock = `${currentChannel}:${viewerTwitchId}`;

    if (catchLocks.has(viewerLock)) {
        return;
    }

    let attemptedViewers = catchAttempts.get(currentChannel);

    if (!attemptedViewers) {
        attemptedViewers = new Set<string>();
        catchAttempts.set(currentChannel, attemptedViewers);
    }

    if (attemptedViewers.has(viewerTwitchId)) {
        await client.say(
            currentChannel,
            `❌ ${viewerName}, you have already tried to catch this pal!`
        );
        return;
    }

    catchLocks.add(viewerLock);

    try {
        const sphere = SPHERES[sphereType];

        const player = await prisma.player.upsert({
            where: {
                twitchId: viewerTwitchId
            },
            update: {
                username: viewerName
            },
            create: {
                twitchId: viewerTwitchId,
                username: viewerName
            }
        });

        const sphereUsed = await useSphere(player.id, sphereType);

        if (!sphereUsed) {
            await client.say(
                currentChannel,
                `❌ ${viewerName}, you do not have a ${sphere.displayName}. ` +
                `Buy one with !buy ${sphereType} 1.`
            );
            return;
        }

await updateDailyQuestProgress(
  player.id,
  "use_spheres",
  1
);

        attemptedViewers.add(viewerTwitchId);

        const catchRoll = Math.random();

        console.log(
            `${viewerName} used ${sphere.displayName}: ` +
            `${catchRoll.toFixed(2)} / ${sphere.catchChance}`
        );

        if (catchRoll >= sphere.catchChance) {
            return;
        }

        const wildMonster = await prisma.monster.findUnique({
            where: {
                id: monster.id
            }
        });

        if (!wildMonster || wildMonster.ownerId) {
            activeMonsters.delete(currentChannel);
            catchAttempts.delete(currentChannel);

            await client.say(
                currentChannel,
                "❌ That pal is no longer available!"
            );
            return;
        }

        const rarity = getSupportedRarity(wildMonster.rarity);
        const normalizedSpecies = wildMonster.species.trim();

        const catchResult = await prisma.$transaction(async (tx) => {
            const paldexInsert = await tx.paldexEntry.createMany({
                data: [
                    {
                        playerId: player.id,
                        species: normalizedSpecies,
                        paldeck: wildMonster.paldeck,
                        rarity: wildMonster.rarity,
                        hasLucky: wildMonster.shiny
                    }
                ],
                skipDuplicates: true
            });

            if (paldexInsert.count === 0 && wildMonster.shiny) {
                await tx.paldexEntry.updateMany({
                    where: {
                        playerId: player.id,
                        species: normalizedSpecies,
                        hasLucky: false
                    },
                    data: {
                        hasLucky: true
                    }
                });
            }

            const caughtMonster = await tx.monster.create({
                data: {
                    species: wildMonster.species,
                    paldeck: wildMonster.paldeck,
                    type1: wildMonster.type1,
                    type2: wildMonster.type2,
                    level: wildMonster.level,
                    hp: wildMonster.hp,
                    attack: wildMonster.attack,
                    defense: wildMonster.defense,
                    speed: wildMonster.speed,
                    rarity: wildMonster.rarity,
                    shiny: wildMonster.shiny,
                    ownerId: player.id,
                    streamerId: wildMonster.streamerId
                }
            });

            await tx.player.update({
                where: { id: player.id },
                data: {
                    totalPalsCaught: { increment: 1 }
                }
            });

// Award 10 XP to the player's Partner Pal for a successful catch.
if (player.partnerPalId) {
    const partnerPal = await tx.monster.findFirst({
        where: {
            id: player.partnerPalId,
            ownerId: player.id
        },
        select: {
            id: true,
            palXp: true,
            level: true
        }
    });

    if (partnerPal && partnerPal.level < PAL_LEVEL_CAP) {
        let partnerXp = partnerPal.palXp + 10;
        let partnerLevel = partnerPal.level;

        while (
            partnerLevel < PAL_LEVEL_CAP &&
            partnerXp >= partnerLevel * 100
        ) {
            partnerXp -= partnerLevel * 100;
            partnerLevel++;
        }

        await tx.monster.update({
            where: {
                id: partnerPal.id
            },
            data: {
                palXp: partnerXp,
                level: partnerLevel
            }
        });
    }
}


const eventYear = getUKCalendarYear();

if (
    isHalloweenEventActive() &&
    isHalloweenPal({
        species: wildMonster.species,
        hp: wildMonster.hp,
        attack: wildMonster.attack,
        defense: wildMonster.defense,
        speed: wildMonster.speed,
        paldeck: wildMonster.paldeck ?? "",
        type1: wildMonster.type1 ?? "",
        type2: wildMonster.type2 ?? "",
        rarity: wildMonster.rarity
    })
) {
    await tx.halloweenEventProgress.upsert({
        where: {
            playerId_eventYear: {
                playerId: player.id,
                eventYear
            }
        },
        create: {
            playerId: player.id,
            eventYear,
            catches: 1
        },
        update: {
            catches: {
                increment: 1
            }
        }
    });
}

if (
    isChristmasEventActive() &&
    isChristmasPal({
        species: wildMonster.species,
        hp: wildMonster.hp,
        attack: wildMonster.attack,
        defense: wildMonster.defense,
        speed: wildMonster.speed,
        paldeck: wildMonster.paldeck ?? "",
        type1: wildMonster.type1 ?? "",
        type2: wildMonster.type2 ?? "",
        rarity: wildMonster.rarity
    })
) {
    await tx.christmasEventProgress.upsert({
        where: {
            playerId_eventYear: {
                playerId: player.id,
                eventYear
            }
        },
        create: {
            playerId: player.id,
            eventYear,
            catches: 1
        },
        update: {
            catches: {
                increment: 1
            }
        }
    });
}


            const refreshedPlayer = await tx.player.findUnique({
                where: {
                    id: player.id
                }
            });

            if (!refreshedPlayer) {
                throw new Error(
                    "Player disappeared before rewards were awarded"
                );
            }

            return {
                caughtMonster,
                refreshedPlayer,
                isNewPaldexEntry: paldexInsert.count === 1
            };
        });

        const {
            caughtMonster,
            refreshedPlayer,
            isNewPaldexEntry
        } = catchResult;

        if (!refreshedPlayer) {
            throw new Error("Player disappeared before rewards were awarded");
        }

        let coinReward = NORMAL_CATCH_COINS[rarity];
        let hyperSphereReward = 0;
        let mythicalRewardText: string | null = null;

        if (isNewPaldexEntry) {
            if (rarity === "Mythical") {
                const mythicalReward = rollMythicalDiscoveryReward();

                coinReward += mythicalReward.bonusCoins;
                hyperSphereReward = mythicalReward.hyperSpheres;
                mythicalRewardText = mythicalReward.rewardText;
            } else {
                coinReward += FIRST_PALDECK_BONUS[rarity];
            }
        }

        const updatedPlayer = await awardPlayer(
            player.id,
            refreshedPlayer.xp,
            refreshedPlayer.level,
            coinReward,
            hyperSphereReward
        );

await updateDailyQuestProgress(
  player.id,
  "catch_pals",
  1
);

if (
  rarity === "Rare" ||
  rarity === "Epic" ||
  rarity === "Legendary" ||
  rarity === "Mythical"
) {
  await updateDailyQuestProgress(
    player.id,
    "catch_rare_plus",
    1
  );
}

if (
  rarity === "Epic" ||
  rarity === "Legendary" ||
  rarity === "Mythical"
) {
  await updateDailyQuestProgress(
    player.id,
    "catch_epic_plus",
    1
  );
}

if (caughtMonster.shiny) {
  await updateDailyQuestProgress(
    player.id,
    "catch_lucky",
    1
  );
}


const caughtTypes = new Set(
  [caughtMonster.type1, caughtMonster.type2]
    .filter((type): type is string => Boolean(type))
    .map(type => type.trim().toLowerCase())
);

const typeQuestMap: Record<string, DailyQuestType> = {
  neutral: "catch_neutral",
  fire: "catch_fire",
  water: "catch_water",
  electric: "catch_electric",
  grass: "catch_grass",
  ice: "catch_ice",
  ground: "catch_ground",
  dark: "catch_dark",
  dragon: "catch_dragon"
};

for (const type of caughtTypes) {
  const questType = typeQuestMap[type];

  if (questType) {
    await updateDailyQuestProgress(
      player.id,
      questType,
      1
    );
  }
}



        const catchers = successfulCatchers.get(currentChannel) ?? [];
        catchers.push(viewerName);
        successfulCatchers.set(currentChannel, catchers);

        const levelMessage =
            updatedPlayer.level > refreshedPlayer.level
                ? ` and reached level ${updatedPlayer.level}`
                : "";

        if (
            rarity === "Mythical" &&
            isNewPaldexEntry &&
            mythicalRewardText
        ) {
            await client.say(
                currentChannel,
                `🚨 MYTHICAL DISCOVERY! ${viewerName} added ` +
                `${wildMonster.species.trim()} to their Paldeck! ` +
                `${mythicalRewardText}.`
            );
        }

        console.log(
            `${viewerName} caught ${monster.species.trim()} (${caughtMonster.id}) ` +
            `with ${sphere.displayName} in ${currentChannel}; ` +
            `rarity=${rarity}; newEntry=${isNewPaldexEntry}; ` +
            `coins=${coinReward}; hyperSpheres=${hyperSphereReward}` +
            `${levelMessage}`
        );
    } catch (error) {
        console.error("Catch failed:", error);

        if (!attemptedViewers.has(viewerTwitchId)) {
            attemptedViewers.delete(viewerTwitchId);
        }

        await client.say(
            currentChannel,
            `❌ Sorry ${viewerName}, the catch could not be saved. Try again.`
        );
    } finally {
        catchLocks.delete(viewerLock);
    }
});

client.on("disconnected", (reason) => {
    connectedChannels.delete(normalizedChannel);
    console.warn(`Disconnected from ${normalizedChannel}: ${reason}`);
});

await client.connect();

console.log(
    `Connected to ${normalizedChannel} (pid=${process.pid})`
);

connectedChannels.set(normalizedChannel, client);

console.log(`Joined Twitch channel: ${normalizedChannel}`);

return client;

}

export async function spawnMonsterForStreamer(channelName: string) {const normalizedChannel = normalizeChannel(channelName);

try {
    const streamer = await prisma.streamer.findUnique({
        where: { channelName: normalizedChannel }
    });

    if (!streamer) {
        throw new Error(`Streamer record not found for ${normalizedChannel}`);
    }

    const streamerIsLive = await isStreamerLive(normalizedChannel);

    if (!streamerIsLive) {
        await clearActiveEncounter(normalizedChannel);
        console.log(`Skipped spawn because ${normalizedChannel} is offline`);
        return null;
    }

    if (!connectedChannels.has(normalizedChannel)) {
        await connectStreamer(normalizedChannel);
    }

    const previousTimer = despawnTimers.get(normalizedChannel);

    if (previousTimer) {
        clearTimeout(previousTimer);
        despawnTimers.delete(normalizedChannel);
    }

    const previousMonster = activeMonsters.get(normalizedChannel);

    if (previousMonster) {
        await prisma.monster.deleteMany({
            where: {
                id: previousMonster.id,
                ownerId: null
            }
        });
    }

    activeMonsters.delete(normalizedChannel);
    catchAttempts.delete(normalizedChannel);
    successfulCatchers.delete(normalizedChannel);


const template = isChristmasEventActive()
    ? Math.random() < CHRISTMAS_SPAWN_CHANCE
        ? getChristmasMonster()
        : getRandomMonster()
    : isHalloweenEventActive() &&
      Math.random() < HALLOWEEN_SPAWN_CHANCE
        ? getHalloweenMonster()
        : getRandomMonster();

const spawnLevel = generatePalLevel(template.rarity);

const monster = await prisma.monster.create({
    data: {
        ...template,
        level: spawnLevel,
        shiny: Math.random() < 0.005,
        streamerId: streamer.id
    }
});

    activeMonsters.set(normalizedChannel, {
        id: monster.id,
        species: monster.species
    });

    catchAttempts.set(normalizedChannel, new Set<string>());
    successfulCatchers.set(normalizedChannel, []);

    const client = connectedChannels.get(normalizedChannel);


if (client) {
    const luckyText = monster.shiny ? " ✨LUCKY✨" : "";

    const monsterTemplate: MonsterTemplate = {
        ...monster,
        paldeck: monster.paldeck ?? "",
        type1: monster.type1 ?? "",
        type2: monster.type2 ?? ""
    };

    const isChristmasSpawn =
        isChristmasEventActive() && isChristmasPal(monsterTemplate);

    const isHalloweenSpawn =
        isHalloweenEventActive() && isHalloweenPal(monsterTemplate);

    const palTypes = [monsterTemplate.type1, monsterTemplate.type2]
        .map(type => type?.trim())
        .filter((type): type is string => Boolean(type));

    const typeText = palTypes.length > 0
        ? ` | Type: ${palTypes.join(" / ")}`
        : " | Type: Unknown";

    const spawnMessage = isChristmasSpawn
        ? `🎄 CHRISTMAS EVENT! A jolly ${monster.species.trim()} has appeared! 🎅${typeText} ` +
          `Use !catch, !catch mega, !catch giga, or !catch hyper within 90 seconds!`
        : isHalloweenSpawn
            ? `🎃 HALLOWEEN EVENT! A spooky ${monster.species.trim()} has appeared! 👻${typeText} ` +
              `Use !catch, !catch mega, !catch giga, or !catch hyper within 90 seconds!`
            : `🐾 A wild${luckyText} ${monster.species.trim()} appeared!${typeText} ` +
              `Use !catch, !catch mega, !catch giga, or !catch hyper within 90 seconds!`;

    await client.say(normalizedChannel, spawnMessage);
}

    const despawnTimer = setTimeout(async () => {
        try {
            const currentMonster = activeMonsters.get(normalizedChannel);

            if (!currentMonster || currentMonster.id !== monster.id) {
                return;
            }

            const attempts = catchAttempts.get(normalizedChannel)?.size ?? 0;
            const catchers = successfulCatchers.get(normalizedChannel) ?? [];

            activeMonsters.delete(normalizedChannel);
            catchAttempts.delete(normalizedChannel);
            successfulCatchers.delete(normalizedChannel);
            despawnTimers.delete(normalizedChannel);

            await prisma.monster.deleteMany({
                where: {
                    id: monster.id,
                    ownerId: null
                }
            });

            const currentClient = connectedChannels.get(normalizedChannel);

            if (currentClient) {
                const shinyText = monster.shiny ? "✨ LUCKY " : "";

                if (catchers.length > 0) {
                    const catcherNames = catchers.join(", ");

                    await currentClient.say(
                        normalizedChannel,
                        `🎉 The wild ${shinyText}${monster.species} fled! ` +
                        `Caught by: ${catcherNames}. ` +
                        `${catchers.length}/${attempts} attempts succeeded. ` +
                        `Each catcher earned +${XP_REWARD} XP and their catch reward.`
                    );
                } else {
                    await currentClient.say(
                        normalizedChannel,
                        `💨 The wild ${shinyText}${monster.species} fled! ` +
                        `Nobody caught it (${attempts} attempt${attempts === 1 ? "" : "s"}).`
                    );
                }
            }

            console.log(
                `${monster.species} encounter ended in ${normalizedChannel}: ` +
                `${catchers.length}/${attempts} successful catches`
            );
        } catch (error) {
            console.error("Despawn failed:", error);
        }
    }, DESPAWN_TIME);

    despawnTimers.set(normalizedChannel, despawnTimer);

    console.log(
        `Spawned ${monster.species} (${monster.id}) for ${normalizedChannel}`
    );

    return monster;
} catch (error) {
    console.error(`Spawn failed for ${normalizedChannel}:`, error);
    throw error;
}

}
