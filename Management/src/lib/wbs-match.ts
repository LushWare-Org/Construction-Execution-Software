import type { TreeRecord } from "./api";

const families: string[][] = [
  ["concret", "cast", "pour", "rcc", "slab"],
  ["excavat", "dig", "earthwork", "trench", "cut"],
  ["rebar", "reinforc", "steel", "bar"],
  ["formwork", "shutter", "form"],
  ["foundat", "footing", "substructur", "pile", "raft"],
  ["column", "beam", "frame", "superstructur"],
  ["blockwork", "brickwork", "masonry", "block", "brick", "wall"],
  ["plaster", "render", "skim"],
  ["paint", "coat", "finish"],
  ["til", "floor", "screed"],
  ["roof", "truss", "sheet"],
  ["plumb", "pipe", "drain", "sewer", "water"],
  ["electric", "wir", "cabl", "lighting", "power"],
  ["hvac", "duct", "aircon", "ventilat"],
  ["backfill", "compact", "fill"],
  ["waterproof", "membran", "damp"],
  ["door", "window", "glaz", "joinery"],
  ["road", "asphalt", "pav", "kerb"]
];
const stopWords = new Set(["and", "the", "for", "with", "from", "work", "works", "level", "zone", "block", "area", "phase", "package", "install", "installation"]);

const suffixes = ["ations", "ation", "ions", "ion", "ings", "ing", "ates", "ate", "ers", "er", "ed", "es", "s", "e"];

function stem(word: string) {
  const suffix = suffixes.find((ending) => word.endsWith(ending) && word.length - ending.length >= 4);
  return suffix ? word.slice(0, -suffix.length) : word;
}

function words(value: string) {
  return value.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 3 && !stopWords.has(word) && !/^\d+$/.test(word)).map(stem).filter((word) => word.length >= 3);
}

function termsOf(word: string) {
  const result = [word];
  for (const family of families) if (family.some((root) => word.startsWith(root) || root.startsWith(word))) result.push(`#${family[0]}`);
  return result;
}

function terms(value: string) {
  return new Set(words(value).flatMap(termsOf));
}

export function suggestWbs(title: string, nodes: readonly TreeRecord[], locationPath?: string | null, locations: readonly TreeRecord[] = []) {
  const titleWords = words(title);
  if (titleWords.length === 0) return null;
  const wanted = new Map<string, number>();
  titleWords.forEach((word, index) => {
    for (const term of termsOf(word)) wanted.set(term, Math.max(wanted.get(term) ?? 0, (term.startsWith("#") ? 1 : 2) * (index === 0 ? 1.5 : 1)));
  });
  let best: { node: TreeRecord; score: number } | null = null;
  for (const node of nodes) {
    if (node.status === "Cancelled" || node.type === "phase") continue;
    const named = terms(node.name);
    const described = terms(node.description ?? "");
    let score = 0;
    for (const [term, weight] of wanted) score += named.has(term) ? weight : described.has(term) ? weight * 0.3 : 0;
    if (score === 0) continue;
    score += node.path.split(".").length * 0.1;
    if (locationPath && node.location_ids?.length) {
      const covers = locations.some((place) => node.location_ids!.includes(place.id) && (locationPath === place.path || locationPath.startsWith(`${place.path}.`)));
      score += covers ? 1.5 : -1.5;
    }
    if (!best || score > best.score) best = { node, score };
  }
  return best && best.score >= 1 ? best.node : null;
}
