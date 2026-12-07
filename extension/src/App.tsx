import { useCallback, useEffect, useMemo, useState } from "react";
import { TopNav } from "./components/TopNav";
import { PalCard } from "./components/PalCard";
import { PalModal } from "./components/PalModal";
import {
  extensionApi,
  type DailyQuest,
  type ExpeditionStatusResponse
} from "./lib/api";
import {
  initialiseTwitch,
  requestIdentityShare,
  type TwitchExtensionMode
} from "./lib/twitch";

import type { Pal, PaldeckSummary, PlayerSummary, TabId } from "./types";
import "./styles.css";
import { getPalImage } from "./utils/palImages";

const inventoryImages = import.meta.glob(
  "../public/inventory/*.webp",
  {
    eager: true,
    query: "?url",
    import: "default"
  }
) as Record<string, string>;

const inventoryImage = (filename: string) =>
  inventoryImages[`../public/inventory/${filename}`];

type LoadState = "loading" | "ready" | "error" | "identity-required";
type InstallState = "installing" | "success" | "error";

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>("pals");
  const [inventorySection, setInventorySection] = useState<"items" | "shop" | "crafting">("items");
  const [profile, setProfile] = useState<PlayerSummary | null>(null);
  const [partnerPalId, setPartnerPalId] = useState<string | null>(null);
  const [pals, setPals] = useState<Pal[]>([]);
  const [paldex, setPaldex] = useState<PaldeckSummary | null>(null);
  const [quests, setQuests] = useState<DailyQuest[]>([]);
  const [questsMessage, setQuestsMessage] = useState("");
  const [questsBusy, setQuestsBusy] = useState(false);
  const [selectedPal, setSelectedPal] = useState<Pal | null>(null);
  const [query, setQuery] = useState("");
  const [luckyOnly, setLuckyOnly] = useState(false);
  const [paldexFilter, setPaldexFilter] = useState<
  "all" | "caught" | "uncaught" | "lucky"
  >("all");
  const [palSort, setPalSort] = useState<"latest" | "id" | "name" | "level">("latest");
  const [palSortDirection, setPalSortDirection] = useState<"asc" | "desc">("asc");
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState("");
  const [installState, setInstallState] =
    useState<InstallState>("installing");

const [shopQuantities, setShopQuantities] = useState({
  pal: 1,
  mega: 1,
  giga: 1,
  hyper: 1
});

const [craftQuantities, setCraftQuantities] = useState({
  pal: 1,
  mega: 1,
  giga: 1,
  hyper: 1
});

const [craftingBusy, setCraftingBusy] = useState<string | null>(null);

const [expedition, setExpedition] =
  useState<ExpeditionStatusResponse>({ active: false });

const [expeditionPalId, setExpeditionPalId] = useState("");
const [expeditionQuery, setExpeditionQuery] = useState("");
const [expeditionMessage, setExpeditionMessage] = useState("");
const [expeditionBusy, setExpeditionBusy] = useState(false);
const [showExpeditionModal, setShowExpeditionModal] = useState(false);
const [expeditionDifficulty, setExpeditionDifficulty] =
  useState<"normal" | "hard">("normal");
const [expeditionNow, setExpeditionNow] = useState(Date.now());
useEffect(() => {
  const interval = window.setInterval(() => {
    setExpeditionNow(Date.now());
  }, 1000);

  return () => window.clearInterval(interval);
}, []);
const [manualBusy, setManualBusy] = useState(false);
const [manualMessage, setManualMessage] = useState("");

const [manualQuantities, setManualQuantities] = useState({
  S: 1,
  M: 1,
  L: 1,
  XL: 1
});


const params = new URLSearchParams(window.location.search);

const [twitchMode, setTwitchMode] =
  useState<TwitchExtensionMode>(undefined);

const [twitchAuthorised, setTwitchAuthorised] = useState(false);

const isConfigPage =
  window.location.pathname.endsWith("/config.html") ||
  twitchMode === "config" ||
  params.get("mode") === "config" ||
  params.get("configure") === "true";
console.log("[APP] URL:", window.location.href);
console.log("[APP] anchor:", params.get("anchor"));
console.log("[APP] configure:", params.get("configure"));
console.log("[APP] mode:", params.get("mode"));
console.log("[APP] Twitch mode:", twitchMode);
console.log("[APP] isConfigPage:", isConfigPage);
  const loadData = useCallback(async () => {
    setState("loading");
    setError("");

    try {
const [
  profileData,
  palsData,
  paldexData,
  expeditionData,
  questsData
] = await Promise.all([
  extensionApi.getProfile(),
  extensionApi.getPals(),
  extensionApi.getPaldex(),
  extensionApi.getExpedition(),
  extensionApi.getQuests()
]);

      setProfile(profileData);
      setPals(palsData.pals);
      setPartnerPalId(palsData.partnerPalId);
      setPaldex(paldexData);
      setExpedition(expeditionData);
      setQuests(questsData.quests);
      setState("ready");
    } catch (loadError) {
      const message =
        loadError instanceof Error ? loadError.message : "Unable to load data";

      setError(message);
      setState(
        message.toLowerCase().includes("identity")
          ? "identity-required"
          : "error"
      );
    }
  }, []);

const handlePartnerChanged = useCallback(
  (palId: string, isPartner: boolean) => {
    setPartnerPalId(isPartner ? palId : null);
  },
  []
);

const handlePalReleased = useCallback(
  (palId: string) => {
    const releasedPal = pals.find((pal) => pal.id === palId);

    setPals((currentPals) =>
      currentPals.filter((pal) => pal.id !== palId)
    );

    setProfile((currentProfile) =>
      currentProfile
        ? {
            ...currentProfile,
trainingManualS: currentProfile.trainingManualS + 1,
totalPals: Math.max(0, currentProfile.totalPals - 1),
            totalLucky: Math.max(
              0,
              currentProfile.totalLucky - (releasedPal?.shiny ? 1 : 0)
            )
          }
        : currentProfile
    );

    if (partnerPalId === palId) {
      setPartnerPalId(null);
    }

    setSelectedPal(null);
  },
  [pals, partnerPalId]
);

  const installExtension = useCallback(async () => {
    setInstallState("installing");
    setError("");

    try {
      await extensionApi.install();
      setInstallState("success");
    } catch (installError) {
      const message =
        installError instanceof Error
          ? installError.message
          : "Unable to connect the bot";

      setError(message);
      setInstallState("error");
    }
  }, []);

const loadExpedition = useCallback(async () => {
  try {
    const expeditionData = await extensionApi.getExpedition();
    setExpedition(expeditionData);
  } catch (expeditionError) {
    console.error("Could not load expedition:", expeditionError);
  }
}, []);

const sendExpedition = useCallback(async (
  difficulty: "normal" | "hard"
) => {
  if (!expeditionPalId) {
    setExpeditionMessage("Select a Pal first.");
    return;
  }

  const selectedPal = pals.find((pal) => pal.id === expeditionPalId);
  if (!selectedPal) {
    setExpeditionMessage("That Pal could not be found. Please refresh.");
    return;
  }

  if (difficulty === "hard" && selectedPal.level < 40) {
    setExpeditionMessage("Your Pal must be at least level 40 for a Hard Expedition.");
    return;
  }

  setExpeditionBusy(true);
  setExpeditionMessage("");

  try {
    const result = await extensionApi.sendExpedition(
      expeditionPalId,
      difficulty
    );

    setExpeditionMessage(result.message);
    setExpeditionPalId("");
    setShowExpeditionModal(false);
    setExpeditionDifficulty("normal");

    await loadExpedition();
  } catch (sendError) {
    setExpeditionMessage(
      sendError instanceof Error
        ? sendError.message
        : "Could not start expedition"
    );
  } finally {
    setExpeditionBusy(false);
  }
}, [expeditionPalId, pals, loadExpedition]);

const claimExpedition = useCallback(async () => {
  setExpeditionBusy(true);
  setExpeditionMessage("");

  try {
    const result = await extensionApi.claimExpedition();

    setExpeditionMessage(
      `${result.species} returned with ` +
        `${result.coinReward} coins, ` +
        `${result.palSphereReward} Pal Spheres, ` +
        `${result.megaSphereReward} Mega Spheres, ` +
        `${result.paldiumReward} Paldium, ` +
        `${result.woodReward} Wood, ` +
        `${result.stoneReward} Stone, ` +
        `${result.trainingManualSReward} Training Manual S, ` +
        `${result.trainingManualMReward} Training Manual M and ` +
        `${result.palXpReward} Pal XP!`
    );

    await loadData();
  } catch (claimError) {
    setExpeditionMessage(
      claimError instanceof Error
        ? claimError.message
        : "Could not claim expedition"
    );
  } finally {
    setExpeditionBusy(false);
  }
}, [loadData]);

const claimQuestRewards = useCallback(async () => {
  setQuestsBusy(true);
  setQuestsMessage("");

  try {
    const result = await extensionApi.claimQuestRewards();

    setQuestsMessage(
      `Claimed ${result.claimedCount} quest(s)! ` +
      `Received ${result.coins} coins, ` +
      `${result.gigaSpheres} Giga Spheres and ` +
      `${result.hyperSpheres} Hyper Spheres.`
    );

    await loadData();
  } catch (claimError) {
    setQuestsMessage(
      claimError instanceof Error
        ? claimError.message
        : "Could not claim quest rewards."
    );
  } finally {
    setQuestsBusy(false);
  }
}, [loadData]);

const handleUseManual = useCallback(
  async (
    manualType: "S" | "M" | "L" | "XL",
    quantity: number
  ) => {
    setManualBusy(true);
    setManualMessage("");

    try {
      const result = await extensionApi.useTrainingManual(
        manualType,
        quantity
      );

      setManualMessage(result.message);
      await loadData();
    } catch (useError) {
      setManualMessage(
        useError instanceof Error
          ? useError.message
          : "Could not use Training Manual"
      );
    } finally {
      setManualBusy(false);
    }
  },
  [loadData]
);

useEffect(() => {
  console.log("[APP] starting Twitch initialisation");

initialiseTwitch(
  () => {
    console.log("[APP] Twitch authorised");
    setTwitchAuthorised(true);
  },
  (mode) => {
    console.log("[APP] Twitch context mode:", mode);

    setTwitchMode(mode);
  }
);
}, []);

const filteredPals = useMemo(() => {
  const value = query.trim().toLowerCase();

  const filtered = pals.filter((pal) => {
    const matchesSearch =
  !value ||
  pal.species.toLowerCase().includes(value) ||
  (pal.nickname ?? "").toLowerCase().includes(value);
    return matchesSearch && (!luckyOnly || pal.shiny);
  });

    return filtered.sort((a, b) => {
    let result = 0;

    switch (palSort) {
      case "id": {
  const getPaldeckNumber = (species: string) =>
    paldex?.entries.find(
      (entry) =>
        entry.species.trim().toLowerCase() ===
        species.trim().toLowerCase()
    )?.paldeck ?? null;

  const aNumber = getPaldeckNumber(a.species);
  const bNumber = getPaldeckNumber(b.species);

  if (aNumber === null && bNumber === null) result = 0;
  else if (aNumber === null) result = 1;
  else if (bNumber === null) result = -1;
  else {
    result = aNumber.localeCompare(bNumber, undefined, {
      numeric: true,
      sensitivity: "base"
    });
  }

  break;
}

      case "name":
        result = a.species.trim().localeCompare(
          b.species.trim(),
          undefined,
          { sensitivity: "base" }
        );
        break;

      case "level":
        result = a.level - b.level;
        break;

      case "latest":
      default:
        result =
          new Date(a.createdAt).getTime() -
          new Date(b.createdAt).getTime();
        break;
    }

    return palSortDirection === "asc" ? result : -result;
  });
}, [luckyOnly, pals, paldex, palSort, palSortDirection, query]);

const filteredExpeditionPals = useMemo(() => {
  const value = expeditionQuery.trim().toLowerCase();

  return pals.filter(
    (pal) =>
      pal.species.toLowerCase().includes(value) ||
      (pal.nickname ?? "").toLowerCase().includes(value)
  );
}, [pals, expeditionQuery]);

const filteredPaldexEntries = useMemo(() => {
  if (!paldex) return [];

  // Remove duplicate species from the Paldeck.
  const uniqueEntries = Array.from(
    new Map(
      paldex.entries.map((entry) => [
        entry.species.trim().toLowerCase(),
        entry
      ])
    ).values()
  );

  switch (paldexFilter) {
    case "caught":
      return uniqueEntries.filter((entry) => entry.discovered);

    case "uncaught":
      return uniqueEntries.filter((entry) => !entry.discovered);

    case "lucky":
      return uniqueEntries.filter((entry) => entry.hasLucky);

    case "all":
    default:
      return uniqueEntries;
  }
}, [paldex, paldexFilter]);
console.log(
  "[PAL SORT]",
  palSort,
  filteredPals.map((pal) => pal.species)
);

useEffect(() => {
  if (isConfigPage) {
    console.log("[APP] configuration page");

    if (!twitchAuthorised) {
      console.log("[APP] waiting for Twitch authorization...");
      return;
    }

    console.log("[APP] Twitch authorized, installing extension");
    void installExtension();
    return;
  }

  if (twitchMode === "viewer" || twitchMode === "dashboard") {
    console.log("[APP] calling loadData");
    void loadData();
  }
}, [
  isConfigPage,
  twitchMode,
  twitchAuthorised,
  installExtension,
  loadData
]);

const expeditionRemaining =
  expedition.active
    ? Math.max(
        0,
        new Date(
          expedition.expedition.completesAt
        ).getTime() - expeditionNow
      )
    : 0;

const expeditionHours = Math.floor(
  expeditionRemaining / (60 * 60 * 1000)
);

const expeditionMinutes = Math.floor(
  (expeditionRemaining % (60 * 60 * 1000)) /
    (60 * 1000)
);

const expeditionSeconds = Math.floor(
  (expeditionRemaining % (60 * 1000)) / 1000
);

const expeditionFinished =
  expedition.active && expeditionRemaining === 0;

    if (installState === "error") {
      return (
        <main className="status-screen">
          <h1>Could not connect the bot</h1>
          <p className="error-text">{error}</p>
          <button className="primary-button" onClick={installExtension}>
            Try again
          </button>
        </main>
      );
    }

  if (isConfigPage) {
    if (installState === "installing") {
      return (
        <main className="status-screen">
          Connecting Twitch Monsters to your channel…
        </main>
      );
    }



    return (
      <main className="status-screen">
        <h1>Twitch Monsters connected</h1>
        <p>The bot has successfully joined your channel.</p>
      </main>
    );
  }

  if (state === "loading") {
    return <main className="status-screen">Loading your Pals…</main>;
  }

  if (state === "identity-required") {
    return (
      <main className="status-screen">
        <h1>Connect your Twitch identity</h1>
        <p>Share your identity so the panel can find your player account.</p>
        <button className="primary-button" onClick={requestIdentityShare}>
          Connect Twitch account
        </button>
        {error && <p className="error-text">{error}</p>}
      </main>
    );
  }

  if (state === "error" || !profile) {
    return (
      <main className="status-screen">
        <h1>Could not load your collection</h1>
        <p className="error-text">{error}</p>
        <button className="primary-button" onClick={loadData}>
          Try again
        </button>
      </main>
    );
  }

const partnerPal = pals.find((pal) => pal.id === partnerPalId);
const selectedExpeditionPal = pals.find(
  (pal) => pal.id === expeditionPalId
);

console.log("[APP] activeTab:", activeTab);

return (
    <main className="app-shell">
      <TopNav
        activeTab={activeTab}
        onChange={setActiveTab}
        onRefresh={loadData}
      />

      <section className="content">
        {activeTab === "pals" && (
          <>
            <h1>Your Pals: {profile.totalPals}</h1>

            <div className="collection-tools">
              <input
                type="search"
                placeholder="Search your Pals"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />

              <label className="check-label">
                <input
                  type="checkbox"
                  checked={luckyOnly}
                  onChange={(event) => setLuckyOnly(event.target.checked)}
                />
                Lucky only
              </label>
            </div>

<select
  value={palSort}
  onChange={(event) =>
    setPalSort(event.target.value as "latest" | "id" | "name" | "level")
  }
>
  <option value="latest">Latest</option>
  <option value="id">ID</option>
  <option value="name">Name</option>
  <option value="level">Level</option>
</select>
<select
  value={palSortDirection}
  onChange={(event) =>
    setPalSortDirection(event.target.value as "asc" | "desc")
  }
>
  <option value="asc">Ascending</option>
  <option value="desc">Descending</option>
</select>

            <div className="pal-grid">
              {filteredPals.map((pal) => (
                <PalCard
                  key={pal.id}
                  pal={pal}
                  selected={selectedPal?.id === pal.id}
                  onSelect={setSelectedPal}
 		  isPartner={partnerPalId === pal.id}
                />
              ))}
            </div>
          </>
        )}

        {activeTab === "profile" && (
          <>
            <h1>{profile.username}</h1>
            <div className="summary-grid">
              <article><span>Level</span><strong>{profile.level}</strong></article>
              <article><span>Coins</span><strong>{profile.coins}</strong></article>
              <article><span>Total Pals</span><strong>{profile.totalPals}</strong></article>
              <article><span>Lucky Pals</span><strong>{profile.totalLucky}</strong></article>
            </div>
            <div className="xp-block">
              <div><span>XP</span><strong>{profile.xp} / {profile.xpNeeded}</strong></div>
              <progress value={profile.xp} max={profile.xpNeeded} />
            </div>


<div className="partner-pal-profile">
  <h2>Partner Pal</h2>

  {partnerPal ? (
    <>
      <div className="partner-pal-profile-info">
        <img
          src={getPalImage(partnerPal.species)}
          alt={partnerPal.species}
          className="partner-pal-profile-image"
        />

        <div>
          <h3>{partnerPal.nickname || partnerPal.species}</h3>
          <p>Level {partnerPal.level}</p>
        </div>
      </div>

      <div className="xp-block">
        <div>
          <span>Pal XP</span>
          <strong>
           {Math.min(Number(partnerPal.palXp) || 0, partnerPal.level * 100).toLocaleString()}
            {" / "}
            {(partnerPal.level * 100).toLocaleString()} XP
          </strong>
        </div>
        <progress
          value={Math.min(Number(partnerPal.palXp) || 0, partnerPal.level * 100)}
          max={partnerPal.level * 100}
        />
      </div>
    </>
  ) : (
    <p>You haven't selected a Partner Pal yet.</p>
  )}
</div>
          </>
        )}



{activeTab === "inventory" && (
  <>
    <h1>Inventory</h1>

    <div className="inventory-submenu">
      <button
        type="button"
        className={inventorySection === "items" ? "nav-button active" : "nav-button"}
        onClick={() => setInventorySection("items")}
      >
        Items
      </button>

      <button
        type="button"
        className={inventorySection === "shop" ? "nav-button active" : "nav-button"}
        onClick={() => setInventorySection("shop")}
      >
        Shop
      </button>

<button
  type="button"
  className={inventorySection === "crafting" ? "nav-button active" : "nav-button"}
  onClick={() => setInventorySection("crafting")}
>
  Crafting
</button>

    </div>

    {inventorySection === "items" && (
      <div className="inventory-list">
      <article className="inventory-item">
        <div className="inventory-item-info">
          <img
            src={inventoryImage("gold-coin.webp")}
            alt="Coins"
            className="inventory-item-image"
          />
          <span>Coins</span>
        </div>
        <strong>{profile.coins}</strong>
      </article>

      <article className="inventory-item">
        <div className="inventory-item-info">
          <img
           src={inventoryImage("pal-sphere.webp")}
            alt="Pal Spheres"
            className="inventory-item-image"
          />
          <span>Pal Spheres</span>
        </div>
        <strong>{profile.palSpheres}</strong>
      </article>

      <article className="inventory-item">
        <div className="inventory-item-info">
          <img
            src={inventoryImage("mega-sphere.webp")}
            alt="Mega Spheres"
            className="inventory-item-image"
          />
          <span>Mega Spheres</span>
        </div>
        <strong>{profile.megaSpheres}</strong>
      </article>

      <article className="inventory-item">
        <div className="inventory-item-info">
          <img
            src={inventoryImage("giga-sphere.webp")}
            alt="Giga Spheres"
            className="inventory-item-image"
          />
          <span>Giga Spheres</span>
        </div>
        <strong>{profile.gigaSpheres}</strong>
      </article>

      <article className="inventory-item">
        <div className="inventory-item-info">
          <img
            src={inventoryImage("hyper-sphere.webp")}
            alt="Hyper Spheres"
            className="inventory-item-image"
          />
          <span>Hyper Spheres</span>
        </div>
        <strong>{profile.hyperSpheres}</strong>
      </article>

      <article className="inventory-item">
        <div className="inventory-item-info">
          <img
            src={inventoryImage("paldium-fragment.webp")}
            alt="Paldium"
            className="inventory-item-image"
          />
          <span>Paldium</span>
        </div>
        <strong>{profile.paldium}</strong>
      </article>

      <article className="inventory-item">
        <div className="inventory-item-info">
          <img
            src={inventoryImage("wood.webp")}
            alt="Wood"
            className="inventory-item-image"
          />
          <span>Wood</span>
        </div>
        <strong>{profile.wood}</strong>
      </article>

      <article className="inventory-item">
        <div className="inventory-item-info">
          <img
            src={inventoryImage("stone.webp")}
            alt="Stone"
            className="inventory-item-image"
          />
          <span>Stone</span>
        </div>
        <strong>{profile.stone}</strong>
      </article>

      {[
        {
          type: "S" as const,
          name: "Training Manual S",
          amount: profile.trainingManualS,
          xp: 100,
          image: "training-manual-s.webp"
        },
        {
          type: "M" as const,
          name: "Training Manual M",
          amount: profile.trainingManualM,
          xp: 1000,
          image: "training-manual-m.webp"
        },
        {
          type: "L" as const,
          name: "Training Manual L",
          amount: profile.trainingManualL,
          xp: 5000,
          image: "training-manual-l.webp"
        },
        {
          type: "XL" as const,
          name: "Training Manual XL",
          amount: profile.trainingManualXL,
          xp: 10000,
          image: "training-manual-xl.webp"
        }
      ].map((manual) => {
        const quantity = Math.min(
          manual.amount,
          manualQuantities[manual.type]
        );

        return (
          <article key={manual.name} className="inventory-item">
            <div className="inventory-item-info">
              <img
                src={inventoryImage(manual.image)}
                alt={manual.name}
                className="inventory-item-image"
              />
              <div>
                <span>{manual.name}</span>
                <small>{manual.xp.toLocaleString()} Pal XP each</small>
                <small>
                  Total XP: {(quantity * manual.xp).toLocaleString()}
                </small>
              </div>
            </div>

            <div className="shop-controls">
              <strong>Owned: {manual.amount}</strong>
              <input
                type="number"
                min="1"
                max={manual.amount}
                value={quantity}
                disabled={manual.amount <= 0 || manualBusy}
                onChange={(event) => {
                  const value = Math.min(
                    manual.amount,
                    Math.max(1, Number(event.target.value) || 1)
                  );
                  setManualQuantities((current) => ({
                    ...current,
                    [manual.type]: value
                  }));
                }}
              />
              <button
                type="button"
                className="nav-button"
                disabled={manual.amount <= 0 || manualBusy}
                onClick={() => {
                  setManualQuantities((current) => ({
                    ...current,
                    [manual.type]: manual.amount
                  }));
                }}
              >
                Max
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={
                  quantity <= 0 ||
                  manual.amount <= 0 ||
                  !partnerPalId ||
                  manualBusy ||
                  (pals.find((pal) => pal.id === partnerPalId)?.level ?? 0) >= 80
                }
                onClick={() => void handleUseManual(manual.type, quantity)}
              >
                {manualBusy ? "Using..." : "Use"}
              </button>
            </div>
          </article>
        );
      })}

      {manualMessage && (
        <p className="error-text">{manualMessage}</p>
      )}
      </div>
    )}

    {inventorySection === "shop" && (
      <>
        <h2>Shop</h2>
        <div className="inventory-list">
          {[
            {
              id: "pal",
              name: "Pal Sphere",
              price: 20,
              image: inventoryImage("pal-sphere.webp")
            },
            {
              id: "mega",
              name: "Mega Sphere",
              price: 35,
              image: inventoryImage("mega-sphere.webp")
            },
            {
              id: "giga",
              name: "Giga Sphere",
              price: 55,
              image: inventoryImage("giga-sphere.webp")
            },
            {
              id: "hyper",
              name: "Hyper Sphere",
              price: 85,
              image: inventoryImage("hyper-sphere.webp")
            }
          ].map((item) => (
            <article key={item.id} className="shop-item">
              <div className="shop-item-info">
                <img
                  src={item.image}
                  alt={item.name}
                  className="shop-item-image"
                />
                <div>
                  <span>{item.name}</span>
                  <strong>{item.price} Coins each</strong>
                </div>
              </div>

              <div className="shop-controls">
                <input
                  type="number"
                  min="1"
                  value={shopQuantities[item.id as keyof typeof shopQuantities]}
                  onChange={(event) => {
                    const value = Math.max(
                      1,
                      Number(event.target.value) || 1
                    );
                    setShopQuantities((current) => ({
                      ...current,
                      [item.id]: value
                    }));
                  }}
                />
                <button
                  className="primary-button"
                  onClick={async () => {
                    try {
                      const quantity =
                        shopQuantities[item.id as keyof typeof shopQuantities];
                      await extensionApi.buySphere(
                        item.id as "pal" | "mega" | "giga" | "hyper",
                        quantity
                      );
                      await loadData();
                    } catch (shopError) {
                      setError(
                        shopError instanceof Error
                          ? shopError.message
                          : `Unable to buy ${item.name}`
                      );
                    }
                  }}
                >
                  Buy
                </button>
              </div>
            </article>
          ))}
        </div>
        {error && <p className="error-text">{error}</p>}
      </>
    )}

{inventorySection === "crafting" && (
  <>
    <h2>Crafting</h2>

    <h3>Your Materials</h3>
    <div className="inventory-list">
      {[
        { name: "Paldium", amount: profile.paldium, image: "paldium-fragment.webp" },
        { name: "Wood", amount: profile.wood, image: "wood.webp" },
        { name: "Stone", amount: profile.stone, image: "stone.webp" }
      ].map((material) => (
        <article key={material.name} className="inventory-item">
          <div className="inventory-item-info">
            <img
              src={inventoryImage(material.image)}
              alt={material.name}
              className="inventory-item-image"
            />
            <span>{material.name}</span>
          </div>
          <strong>{material.amount}</strong>
        </article>
      ))}
    </div>

    <h3>Sphere Recipes</h3>
    <div className="inventory-list">
      {[
        { id: "pal", name: "Pal Sphere", paldium: 1, wood: 0, stone: 0 },
        { id: "mega", name: "Mega Sphere", paldium: 1, wood: 2, stone: 2 },
        { id: "giga", name: "Giga Sphere", paldium: 2, wood: 4, stone: 4 },
        { id: "hyper", name: "Hyper Sphere", paldium: 3, wood: 5, stone: 5 }
      ].map((item) => (
        <article key={item.id} className="shop-item">
          <div className="shop-item-info">
            <img
              src={inventoryImage(`${item.id}-sphere.webp`)}
              alt={item.name}
              className="shop-item-image"
            />
            <div>
              <span>{item.name}</span>
              <strong>
                {item.paldium} Paldium · {item.wood} Wood · {item.stone} Stone
              </strong>
            </div>
          </div>

          <div className="shop-controls">
            <input
              type="number"
              min="1"
              max="100"
              value={craftQuantities[item.id as keyof typeof craftQuantities]}
              onChange={(event) => {
                const value = Math.min(
                  100,
                  Math.max(1, Number(event.target.value) || 1)
                );
                setCraftQuantities((current) => ({
                  ...current,
                  [item.id]: value
                }));
              }}
            />

            <button
              className="primary-button"
              disabled={craftingBusy !== null}
              onClick={async () => {
                const sphereType = item.id as "pal" | "mega" | "giga" | "hyper";

                try {
                  setCraftingBusy(item.id);
                  setError("");
                  await extensionApi.craftSphere(
                    sphereType,
                    craftQuantities[sphereType]
                  );
                  await loadData();
                } catch (craftError) {
                  setError(
                    craftError instanceof Error
                      ? craftError.message
                      : `Unable to craft ${item.name}`
                  );
                } finally {
                  setCraftingBusy(null);
                }
              }}
            >
              {craftingBusy === item.id ? "Crafting..." : "Craft"}
            </button>
          </div>
        </article>
      ))}
    </div>

    {error && <p className="error-text">{error}</p>}
  </>
)}

  </>
)}

{activeTab === "expedition" && (
  <>
    <h1>Expedition</h1>

    {!expedition.active && (
      <>
        <p>Choose a Pal and select an expedition difficulty.</p>

       <input
  type="search"
  className="expedition-search"
  placeholder="Search your Pals..."
  value={expeditionQuery}
  onChange={(event) => setExpeditionQuery(event.target.value)}
/>

<div className="expedition-pal-scroll">
  <div className="pal-grid expedition-pal-grid">
    {filteredExpeditionPals.length > 0 ? (
      filteredExpeditionPals.map((pal) => (
        <PalCard
          key={pal.id}
          pal={pal}
          selected={expeditionPalId === pal.id}
          onSelect={(selectedPal) =>
            setExpeditionPalId(selectedPal.id)
          }
          isPartner={partnerPalId === pal.id}
        />
      ))
    ) : (
      <p>No Pals found.</p>
    )}
  </div>
</div>

        <button
          className="primary-button"
          disabled={!expeditionPalId || expeditionBusy}
          onClick={() => {
            setExpeditionDifficulty("normal");
            setShowExpeditionModal(true);
          }}
        >
          Send on Expedition
        </button>

        <div className="summary-grid">
          <article>
            <span>Coins</span>
            <strong>25–100</strong>
          </article>

          <article>
            <span>Pal Spheres</span>
            <strong>0–3</strong>
          </article>

          <article>
            <span>Paldium</span>
            <strong>1–5</strong>
          </article>

          <article>
            <span>Wood</span>
            <strong>0–5</strong>
          </article>

          <article>
            <span>Stone</span>
            <strong>0–5</strong>
          </article>
        </div>
      </>
    )}



    {expedition.active && (
      <>
        <div className="summary-grid">
          <article>
            <span>Pal</span>
            <strong>
              {expedition.expedition.shiny ? "✨ " : ""}
              {expedition.expedition.species}
            </strong>
          </article>

          <article>
            <span>Difficulty</span>
            <strong>
              {expedition.expedition.difficulty === "hard" ? "Hard" : "Normal"}
            </strong>
          </article>

          <article>
            <span>Status</span>
            <strong>
              {expeditionFinished
                ? "Returned"
                : "Exploring"}
            </strong>
          </article>
        </div>

        {!expeditionFinished && (
          <div className="xp-block">
            <div>
              <span>Time remaining</span>

              <strong>
                {expeditionHours}h{" "}
                {expeditionMinutes}m{" "}
                {expeditionSeconds}s
              </strong>
            </div>
          </div>
        )}

        {expeditionFinished && (
          <button
            className="primary-button"
            disabled={expeditionBusy}
            onClick={() => void claimExpedition()}
          >
            {expeditionBusy
              ? "Claiming..."
              : "Claim Rewards"}
          </button>
        )}
      </>
    )}

    {expeditionMessage && (
      <p>{expeditionMessage}</p>
    )}
  </>
)}

        {activeTab === "paldex" && paldex && (
          <>
            <h1>Paldeck</h1>
            <div className="summary-grid">
              <article><span>Discovered</span><strong>{paldex.discovered}</strong></article>
              <article><span>Total</span><strong>{paldex.totalSpecies}</strong></article>
              <article><span>Complete</span><strong>{paldex.completionPercentage}%</strong></article>
              <article><span>Lucky Species</span><strong>{paldex.luckySpecies}</strong></article>
            </div>

            <div className="paldex-filters">
              {[
                { value: "all", label: "All" },
                { value: "caught", label: "Caught" },
                { value: "uncaught", label: "Uncaught" },
                { value: "lucky", label: "Lucky" }
              ].map((filter) => (
                <button
                  key={filter.value}
                  type="button"
                  className={
                    paldexFilter === filter.value
                      ? "nav-button active"
                      : "nav-button"
                  }
                  onClick={() =>
                    setPaldexFilter(filter.value as typeof paldexFilter)
                  }
                >
                  {filter.label}
                </button>
              ))}
            </div>

<div className="paldex-grid">
  {filteredPaldexEntries.map((entry) => {
    const imageUrl = getPalImage(entry.species);

    return (
      <article
        key={entry.id}
        className={
          entry.discovered
            ? "paldex-card discovered"
            : "paldex-card undiscovered"
        }
      >
        <span className="paldex-number">
          #{entry.paldeck ?? "???"}
        </span>

        <div className="paldex-art">
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={entry.species}
            />
          ) : (
            <span className="paldex-missing">?</span>
          )}
        </div>

        <strong className="paldex-name">
          {entry.hasLucky && (
            <span className="lucky-star">★ </span>
          )}
          {entry.species}
        </strong>
      </article>
    );
  })}
</div>

          </>
        )}

{activeTab === "quests" && (
  <>
    <h1 className="quests-heading">Daily Quests</h1>

    <div className="quest-list">
      {quests.map((quest) => {
        const progress = Math.min(quest.progress, quest.target);
        const reward =
          quest.rewardType === "lucky"
            ? "100 Coins + 5 Hyper Spheres"
            : `${quest.rewardAmount} ${
                quest.rewardType === "coins"
                  ? "Coins"
                  : quest.rewardType === "giga"
                    ? "Giga Spheres"
                    : quest.rewardType === "hyper"
                      ? "Hyper Spheres"
                      : quest.rewardType
              }`;

        return (
          <article key={quest.id} className="quest-card">
            <div>
              <strong>{quest.title}</strong>
              <p>
                Progress: {progress} / {quest.target}
              </p>

              <progress
                value={progress}
                max={Math.max(quest.target, 1)}
              />

              <p>Reward: {reward}</p>

              {quest.claimed && <span>Reward claimed</span>}
              {!quest.claimed && quest.completed && (
                <span>Completed — ready to claim!</span>
              )}
            </div>
          </article>
        );
      })}
    </div>

    <button
      className="primary-button"
      disabled={
        questsBusy ||
        !quests.some((quest) => quest.completed && !quest.claimed)
      }
      onClick={() => void claimQuestRewards()}
    >
      {questsBusy ? "Claiming..." : "Claim Quest Rewards"}
    </button>

    {questsMessage && <p>{questsMessage}</p>}
  </>
)}

      </section>

{showExpeditionModal && selectedExpeditionPal && (
  <div
    role="presentation"
    onClick={() => {
      if (!expeditionBusy) setShowExpeditionModal(false);
    }}
    style={{
      position: "fixed",
      inset: 0,
      zIndex: 1000,
      background: "rgba(0, 0, 0, 0.78)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      padding: "20px"
    }}
  >
    <section
      role="dialog"
      aria-modal="true"
      aria-labelledby="expedition-modal-title"
      onClick={(event) => event.stopPropagation()}
      style={{
        width: "min(100%, 440px)",
        maxHeight: "90vh",
        overflowY: "auto",
        background: "#171923",
        color: "#fff",
        border: "1px solid #45495a",
        borderRadius: "16px",
        padding: "24px",
        boxShadow: "0 18px 60px rgba(0,0,0,.55)"
      }}
    >
      <h2 id="expedition-modal-title">Choose Expedition Difficulty</h2>
      <p>
        Sending <strong>{selectedExpeditionPal.nickname || selectedExpeditionPal.species}</strong>
        {" "} (Level {selectedExpeditionPal.level})
      </p>

      <button
        type="button"
        className={expeditionDifficulty === "normal" ? "primary-button" : "nav-button"}
        style={{ width: "100%", marginBottom: "12px", textAlign: "left" }}
        onClick={() => setExpeditionDifficulty("normal")}
      >
        <strong>Normal Expedition</strong>
        <br />
        <small>1 hour · Current standard rewards</small>
      </button>

      <button
        type="button"
        disabled={selectedExpeditionPal.level < 40}
        className={expeditionDifficulty === "hard" ? "primary-button" : "nav-button"}
        style={{
          width: "100%",
          marginBottom: "12px",
          textAlign: "left",
          opacity: selectedExpeditionPal.level < 40 ? 0.5 : 1
        }}
        onClick={() => setExpeditionDifficulty("hard")}
      >
        <strong>Hard Expedition</strong>
        <br />
        <small>
          2 hours · Level 40 required · Guaranteed success
        </small>
      </button>

      {expeditionDifficulty === "hard" ? (
        <div className="summary-grid">
          <article><span>Coins</span><strong>100–250</strong></article>
          <article><span>Mega Spheres</span><strong>1–5</strong></article>
          <article><span>Paldium</span><strong>5–12</strong></article>
          <article><span>Wood</span><strong>5–12</strong></article>
          <article><span>Stone</span><strong>5–12</strong></article>
          <article><span>Training Manual S</span><strong>0–3</strong></article>
          <article><span>Training Manual M</span><strong>5% chance</strong></article>
          <article><span>Pal XP</span><strong>200</strong></article>
        </div>
      ) : (
        <p>
          Normal rewards: 25–100 Coins, 0–3 Pal Spheres, 1–5 Paldium,
          0–5 Wood and 0–5 Stone.
        </p>
      )}

      {selectedExpeditionPal.level < 40 && (
        <p className="error-text">
          This Pal needs to reach level 40 before it can enter a Hard Expedition.
        </p>
      )}

      <div style={{ display: "flex", gap: "10px", marginTop: "20px" }}>
        <button
          type="button"
          className="nav-button"
          style={{ flex: 1 }}
          disabled={expeditionBusy}
          onClick={() => setShowExpeditionModal(false)}
        >
          Cancel
        </button>
        <button
          type="button"
          className="primary-button"
          style={{ flex: 1 }}
          disabled={
            expeditionBusy ||
            (expeditionDifficulty === "hard" && selectedExpeditionPal.level < 40)
          }
          onClick={() => void sendExpedition(expeditionDifficulty)}
        >
          {expeditionBusy ? "Sending..." : "Confirm"}
        </button>
      </div>
    </section>
  </div>
)}

<PalModal
  pal={selectedPal}
  onClose={() => setSelectedPal(null)}
  onUpdated={(palId, nickname) => {
    setPals((currentPals) =>
      currentPals.map((pal) =>
        pal.id === palId
          ? { ...pal, nickname }
          : pal
      )
    );

    setSelectedPal((currentPal) =>
      currentPal?.id === palId
        ? { ...currentPal, nickname }
        : currentPal
    );
  }}
  isPartner={partnerPalId === selectedPal?.id}
  onPartnerChanged={handlePartnerChanged}
  onReleased={handlePalReleased}
/>

    </main>
  );
}




