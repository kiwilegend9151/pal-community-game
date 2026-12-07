
const palImages = import.meta.glob(
  "../assets/pals-webp/*.webp",
  {
    eager: true,
    query: "?url",
    import: "default"
  }
) as Record<string, string>;

function normaliseName(name: string): string {
  return name
    .replace(/\.webp$/i, "")
    .replace(/[-_ ]+/g, "")
    .toLowerCase();
}

export function getPalImage(species: string): string | undefined {
  const wantedName = species.trim().toLowerCase();

  const entries = Object.entries(palImages);

  // First, prefer an exact filename match.
  const exactMatch = entries.find(([path]) => {
    const fileName = path.split("/").pop() ?? "";
    return fileName.replace(/\.webp$/i, "").toLowerCase() === wantedName;
  });

  if (exactMatch) {
    return exactMatch[1];
  }

  // Otherwise, allow spaces, underscores and hyphens to match.
  const normalisedWanted = normaliseName(wantedName);

  const fallbackMatch = entries.find(([path]) => {
    const fileName = path.split("/").pop() ?? "";
    return normaliseName(fileName) === normalisedWanted;
  });

  return fallbackMatch?.[1];
}
