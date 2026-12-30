type Node = {
  id: number;
  type?: string | null;
  format?: string | null;
  isAdult?: boolean | null;
  popularity?: number | null;
  title?: { english?: string | null; romaji?: string | null; native?: string | null } | null;
  coverImage?: { large?: string | null } | null;
  startDate?: { year?: number | null } | null;
};

export type MediaRelations = {
  edges?: ({ relationType?: string | null; node?: Node | null } | null)[] | null;
};

export type Adaptation = {
  id: number;
  title: string;
  label: string;
  format: string;
  year?: number | null;
  cover?: string | null;
};

const formats = { ANIME: ["TV", "ONA", "TV_SHORT", "MOVIE", "OVA", "SPECIAL"], MANGA: ["MANGA"] };

const relationLabels = new Map([
  ["SOURCE", "Source material"], ["ADAPTATION", "Adaptation"], ["ALTERNATIVE", "Alternative version"],
  ["SEQUEL", "Sequel"], ["PREQUEL", "Prequel"], ["SPIN_OFF", "Spin-off"], ["SIDE_STORY", "Side story"],
]);

export function adaptations(relations: MediaRelations | null | undefined, target: keyof typeof formats) {
  const allowed = formats[target];
  const matches = new Map<number, Node & { label: string }>();
  for (const edge of relations?.edges ?? []) {
    const node = edge?.node;
    if (!node || node.type !== target || node.isAdult || !allowed.includes(node.format ?? "")) continue;
    // Parallel adaptations of a novel can be linked as ALTERNATIVE across formats.
    const label = relationLabels.get(edge?.relationType ?? "");
    if (label) matches.set(node.id, { ...node, label });
  }
  return [...matches.values()]
    .sort((a, b) => allowed.indexOf(a.format!) - allowed.indexOf(b.format!)
      || (b.popularity ?? 0) - (a.popularity ?? 0))
    .map((node): Adaptation => ({
      label: node.label, id: node.id, title: node.title?.english || node.title?.romaji || node.title?.native || "Untitled",
      format: node.format!, year: node.startDate?.year, cover: node.coverImage?.large,
    }));
}
