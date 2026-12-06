
const palImages = import.meta.glob(
  "../assets/pals-webp/*.webp",
  {
    eager: true,
    query: "?url",
    import: "default"
  }
) as Record<string, string>;

function normaliseSpeciesName(name: string): string {
  return name
    .trim()
    .replace(/[\s_]+/g, "_")
    .toLowerCase();
}

export function getPalImage(species: string): string | undefined {
  const wantedName = `${normaliseSpeciesName(species)}.webp`;

  const match = Object.entries(palImages).find(([path]) => {
    const fileName = path.split("/").pop();

    return fileName
      ? normaliseSpeciesName(fileName.replace(/\.webp$/i, "")) + ".webp" === wantedName
      : false;
  });

  return match?.[1];
}
