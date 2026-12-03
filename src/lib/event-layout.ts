import { z } from 'zod';

export const LAYOUT_COLUMNS = 20;
export const LAYOUT_ROWS = 16;
export const MAX_LAYOUT_SECTIONS = 8;

const sectionSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  name: z.string().trim().min(1).max(40),
});

const seatSchema = z.object({
  x: z
    .number()
    .int()
    .min(0)
    .max(LAYOUT_COLUMNS - 1),
  y: z
    .number()
    .int()
    .min(0)
    .max(LAYOUT_ROWS - 1),
  sectionId: z.string(),
});

const layoutSchema = z
  .object({
    sections: z.array(sectionSchema).min(1).max(MAX_LAYOUT_SECTIONS),
    seats: z
      .array(seatSchema)
      .min(1)
      .max(LAYOUT_COLUMNS * LAYOUT_ROWS),
  })
  .refine(({ sections, seats }) => {
    const sectionIds = new Set(sections.map(({ id }) => id));
    const usedSections = new Set(seats.map(({ sectionId }) => sectionId));
    const positions = new Set(seats.map(({ x, y }) => y * LAYOUT_COLUMNS + x));
    return (
      sectionIds.size === sections.length &&
      usedSections.size === sections.length &&
      sections.every(({ id }) => usedSections.has(id)) &&
      positions.size === seats.length
    );
  });

export type EventLayout = z.infer<typeof layoutSchema>;
export type LayoutSeat = EventLayout['seats'][number];

type Block = [sectionId: string, x: number, y: number, width: number, height: number];

function layout(sections: EventLayout['sections'], blocks: Block[]): EventLayout {
  const seats: LayoutSeat[] = [];
  for (const [sectionId, x, y, width, height] of blocks) {
    for (let row = y; row < y + height; row++) {
      for (let column = x; column < x + width; column++) {
        seats.push({ x: column, y: row, sectionId });
      }
    }
  }
  return { sections, seats };
}

const theatreSections = [
  { id: 'left', name: 'Stalls left' },
  { id: 'right', name: 'Stalls right' },
];

export const LAYOUT_PRESETS = {
  theatre: {
    label: 'Theatre with centre aisle',
    layout: layout(theatreSections, [
      ['left', 2, 2, 7, 12],
      ['right', 11, 2, 7, 12],
    ]),
  },
  arena: {
    label: 'Arena with side wings',
    layout: layout(
      [
        { id: 'floor', name: 'Floor' },
        { id: 'left', name: 'Left wing' },
        { id: 'right', name: 'Right wing' },
      ],
      [
        ['floor', 6, 2, 8, 10],
        ['left', 1, 5, 4, 9],
        ['right', 15, 5, 4, 9],
      ],
    ),
  },
  cabaret: {
    label: 'Cabaret with grouped seats',
    layout: layout(
      [
        { id: 'front', name: 'Front tables' },
        { id: 'rear', name: 'Rear tables' },
      ],
      [
        ['front', 2, 2, 4, 2],
        ['front', 8, 2, 4, 2],
        ['front', 14, 2, 4, 2],
        ['rear', 2, 7, 4, 2],
        ['rear', 8, 7, 4, 2],
        ['rear', 14, 7, 4, 2],
        ['rear', 2, 12, 4, 2],
        ['rear', 8, 12, 4, 2],
        ['rear', 14, 12, 4, 2],
      ],
    ),
  },
};

export type LayoutPreset = keyof typeof LAYOUT_PRESETS;
export type LayoutMode = LayoutPreset | 'venue' | 'custom';

export function isLayoutPreset(mode: string): mode is LayoutPreset {
  return Object.hasOwn(LAYOUT_PRESETS, mode);
}

export function resolveEventLayout(mode: string, payload: string): EventLayout | null {
  if (isLayoutPreset(mode)) return LAYOUT_PRESETS[mode].layout;
  if (mode !== 'custom' || payload.length > 30_000) return null;
  try {
    const result = layoutSchema.safeParse(JSON.parse(payload));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
