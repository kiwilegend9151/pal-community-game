
import type { Pal } from "../types";
import { getPalImage } from "../utils/palImages";

interface Props {
  pal: Pal;
  selected: boolean;
  onSelect: (pal: Pal) => void;
  isPartner: boolean;
}

export function PalCard({
  pal,
  selected,
  onSelect,
  isPartner
}: Props) {
  const initials = pal.species
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const imageUrl = getPalImage(pal.species);

  return (
    <button
      type="button"
      className={selected ? "pal-card selected" : "pal-card"}
      onClick={() => onSelect(pal)}
    >
      <span className="level-badge">
        {pal.level}
      </span>

      {isPartner && (
        <span className="partner-badge">
          ❤️ Partner
        </span>
      )}

      <span className="pal-art">
        {imageUrl ? (
          <img
            src={imageUrl}
            alt={pal.species.trim()}
          />
        ) : (
          <span className="pal-fallback">
            {initials}
          </span>
        )}
      </span>

      <span className="pal-name">
        {pal.shiny && (
          <span className="lucky-star">★ </span>
        )}

        {pal.nickname?.trim() || pal.species.trim()}
      </span>
    </button>
  );
}
