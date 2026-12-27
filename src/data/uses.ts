export type UsesItem = {
  /** Primary display text for the list item. */
  text: string;
  /** Optional short inline label shown before the text (e.g. "Personal", "Office"). */
  label?: string;
};

export type UsesCard = {
  /** Subgroup heading. */
  title: string;
  /** List of items inside the subgroup. */
  items: UsesItem[];
  /** When true the item list renders in two columns on tablet/desktop. */
  columns?: boolean;
};

export type UsesSection = {
  /** Stable anchor id for aria-labelledby. */
  id: string;
  /** Section heading rendered in the left rail. */
  label: string;
  /** Subgroups within this section. */
  cards: UsesCard[];
};

const HARDWARE: UsesSection = {
  id: "uses-hardware",
  label: "Hardware",
  cards: [
    {
      title: "MacBooks",
      items: [
        { label: "Personal", text: "MacBook Pro (2021), M1 Pro, 32 GB" },
        { label: "Office", text: "MacBook Pro (2025), M4 Pro, 24 GB" },
      ],
    },
    {
      title: "Desk setup",
      items: [
        { text: "Tofu65 keyboard" },
        { text: 'Stack Overflow "The Key" keyboard' },
        { text: "Maja keyboard" },
        { text: "Logitech MX Master 3S (white)" },
      ],
    },
  ],
};

const SOFTWARE: UsesSection = {
  id: "uses-software",
  label: "Software",
  cards: [
    {
      title: "Daily drivers",
      columns: true,
      items: [
        { text: "Adobe Lightroom Classic" },
        { text: "Visual Studio Code" },
        { text: "Cursor" },
        { text: "Hermes Agent" },
        { text: "Hyper" },
      ],
    },
    {
      title: "Font",
      items: [{ text: "MonoLisa" }],
    },
  ],
};

const PHOTOGRAPHY: UsesSection = {
  id: "uses-photography",
  label: "Photography",
  cards: [
    {
      title: "Camera bodies",
      items: [{ text: "Sony A6700" }, { text: "Fujifilm X-T200" }],
    },
    {
      title: "Lenses",
      items: [
        { text: "Sony FE 200–600mm F5.6–6.3 G OSS" },
        { text: "Tamron 90mm F2.8 Di III MACRO VXD" },
        { text: "Sigma 30mm F1.4 DC DN Contemporary" },
        { text: "Fujinon XF 70–300mm F4–5.6 R LM OIS WR" },
        { text: "Viltrox AF 56mm F1.4 XF" },
      ],
    },
    {
      title: "Bags",
      items: [{ text: "Peak Design Travel Backpack 30L" }],
    },
  ],
};

export const USES_SECTIONS: UsesSection[] = [HARDWARE, SOFTWARE, PHOTOGRAPHY];
