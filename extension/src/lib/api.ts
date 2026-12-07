import type { Pal, PaldeckSummary, PlayerSummary } from "../types";
import { getExtensionToken } from "./twitch";

const configuredApiUrl = import.meta.env.VITE_API_BASE_URL;

if (!configuredApiUrl) {
  throw new Error("VITE_API_BASE_URL is not configured");
}

const API_BASE_URL = configuredApiUrl.replace(/\/$/, "");

type ErrorPayload = {
  error?: string;
};

type InstallResponse = {
  message: string;
};

type ShopPurchaseResponse = {
  message: string;
  coins: number;
  palSpheres: number;
  megaSpheres: number;
  gigaSpheres: number;
  hyperSpheres: number;
};

type CraftResponse = {
  message: string;
  paldium: number;
  wood: number;
  stone: number;
  palSpheres: number;
  megaSpheres: number;
  gigaSpheres: number;
  hyperSpheres: number;
};

export type DailyQuest = {
  id: string;
  title: string;
  progress: number;
  target: number;
  rewardType: string;
  rewardAmount: number;
  completed: boolean;
  claimed: boolean;
  questDate: string;
};

export type DailyQuestsResponse = {
  quests: DailyQuest[];
};

export type ClaimQuestsResponse = {
  claimedCount: number;
  coins: number;
  gigaSpheres: number;
  hyperSpheres: number;
  player: {
    coins: number;
    gigaSpheres: number;
    hyperSpheres: number;
  };
};

async function readError(response: Response): Promise<string> {
  const payload = (await response.json().catch(() => null)) as
    | ErrorPayload
    | null;

  return payload?.error ?? `Request failed (${response.status})`;
}

async function request<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      Authorization: `Bearer ${getExtensionToken()}`
    }
  });

  if (!response.ok) {
    throw new Error(await readError(response));
  }

  return response.json() as Promise<T>;
}

async function post<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getExtensionToken()}`,
      "Content-Type": "application/json"
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });

  if (!response.ok) {
    throw new Error(await readError(response));
  }

  return response.json() as Promise<T>;
}

async function patch<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${getExtensionToken()}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    throw new Error(await readError(response));
  }

  return response.json() as Promise<T>;
}

async function put<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${getExtensionToken()}`
    }
  });

  if (!response.ok) {
    throw new Error(await readError(response));
  }

  return response.json() as Promise<T>;
}

async function del<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${getExtensionToken()}`
    }
  });

  if (!response.ok) {
    throw new Error(await readError(response));
  }

  return response.json() as Promise<T>;
}

export const extensionApi = {
  install: () =>
    post<InstallResponse>("/extension/install"),

  getProfile: () =>
    request<PlayerSummary>("/extension/me"),

getPals: () =>
  request<{
    total: number;
    partnerPalId: string | null;
    pals: Pal[];
  }>("/extension/pals"),

  setPartnerPal: (palId: string) =>
    put<{ message: string }>(
      `/extension/pals/${encodeURIComponent(palId)}/partner`
    ),

  removePartnerPal: () =>
    del<{ message: string }>("/extension/pals/partner"),

  releasePal: (palId: string) =>
    del<{
      message: string;
      trainingManualS: number;
    }>(
      `/extension/pals/${encodeURIComponent(palId)}/release`
    ),

renamePal: (palId: string, nickname: string) =>
  patch<{ message: string; nickname: string | null }>(
    `/extension/pals/${encodeURIComponent(palId)}/nickname`,
    { nickname }
  ),

  getPaldex: () =>
    request<PaldeckSummary>("/extension/paldex"),

  buySphere: (
    sphereType: "pal" | "mega" | "giga" | "hyper",
    quantity: number
  ) =>
    post<ShopPurchaseResponse>("/extension/shop/buy", {
      sphereType,
      quantity
    }),

  craftSphere: (
    sphereType: "pal" | "mega" | "giga" | "hyper",
    quantity: number
  ) =>
    post<CraftResponse>("/extension/craft", {
      sphereType,
      quantity
    }),

useTrainingManual: (
  manualType: "S" | "M" | "L" | "XL",
  quantity: number
) =>
  post<{
    message: string;
    quantityUsed: number;
    xpAwarded: number;
    level: number;
    palXp: number;
    manuals: {
      trainingManualS: number;
      trainingManualM: number;
      trainingManualL: number;
      trainingManualXL: number;
    } | null;
  }>("/extension/manuals/use", { manualType, quantity }),

  getExpedition: () =>
    request<ExpeditionStatusResponse>(
      "/extension/expedition"
    ),

sendExpedition: (
  monsterId: string,
  difficulty: "normal" | "hard"
) =>
  post<{ message: string; completesAt: string }>(
    "/extension/expedition/send",
    {
      monsterId,
      difficulty
    }
  ),

  claimExpedition: () =>
    post<ExpeditionClaimResponse>(
      "/extension/expedition/claim"
    ),

  getQuests: () =>
    request<DailyQuestsResponse>("/extension/quests"),

  claimQuestRewards: () =>
    post<ClaimQuestsResponse>("/extension/quests/claim")
};

export type ExpeditionStatusResponse =
  | {
      active: false;
    }
  | {
      active: true;
      completed: boolean;
      expedition: {
        id: string;
        monsterId: string;
        species: string;
        shiny: boolean;
        difficulty: "normal" | "hard";
        startedAt: string;
        completesAt: string;
      };
    };

export type ExpeditionClaimResponse = {
  species: string;
  difficulty: "normal" | "hard";
  coinReward: number;
  palSphereReward: number;
  megaSphereReward: number;
  paldiumReward: number;
  woodReward: number;
  stoneReward: number;
  trainingManualSReward: number;
  trainingManualMReward: number;
  palXpReward: number;
  player: PlayerSummary;
};