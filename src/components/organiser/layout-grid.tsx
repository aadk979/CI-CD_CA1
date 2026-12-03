'use client';

import { useState } from 'react';
import { button, input } from '@/components/ui/styles';
import {
  LAYOUT_COLUMNS,
  LAYOUT_ROWS,
  MAX_LAYOUT_SECTIONS,
  type EventLayout,
} from '@/lib/event-layout';

const SECTION_COLORS = [
  'border-violet-soft bg-violet-soft/35',
  'border-pink-soft bg-pink-soft/35',
  'border-amber-soft bg-amber-soft/35',
  'border-success bg-success/35',
  'border-live bg-live/35',
  'border-violet-soft bg-violet-soft/65',
  'border-pink-soft bg-pink-soft/65',
  'border-amber-soft bg-amber-soft/65',
];

export function LayoutGrid({
  layout,
  onChange,
}: {
  layout: EventLayout;
  onChange?: (layout: EventLayout) => void;
}) {
  const [sectionId, setSectionId] = useState(layout.sections[0]?.id ?? '');
  const activeSection =
    layout.sections.find((section) => section.id === sectionId) ?? layout.sections[0];
  const sections = new Map(
    layout.sections.map((section, index) => [section.id, { ...section, index }]),
  );
  const positions = new Map(layout.seats.map((seat) => [seat.y * LAYOUT_COLUMNS + seat.x, seat]));

  function toggleSeat(x: number, y: number) {
    if (!activeSection) return;
    const seat = positions.get(y * LAYOUT_COLUMNS + x);
    const otherSeats = layout.seats.filter((placed) => placed !== seat);
    onChange?.({
      ...layout,
      seats:
        seat?.sectionId === activeSection.id
          ? otherSeats
          : [...otherSeats, { x, y, sectionId: activeSection.id }],
    });
  }

  function addSection() {
    const id = 'section-' + crypto.randomUUID().slice(0, 8);
    onChange?.({
      ...layout,
      sections: [...layout.sections, { id, name: `Section ${layout.sections.length + 1}` }],
    });
    setSectionId(id);
  }

  return (
    <div className="flex flex-col gap-3">
      {onChange && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-ink flex min-w-36 flex-1 flex-col gap-1 text-sm">
            Active section
            <select
              className={input}
              value={activeSection?.id ?? ''}
              onChange={(event) => setSectionId(event.target.value)}
            >
              {layout.sections.map((section) => (
                <option key={section.id} value={section.id}>
                  {section.name}
                </option>
              ))}
            </select>
          </label>
          {activeSection && (
            <label className="text-ink flex min-w-36 flex-1 flex-col gap-1 text-sm">
              Section name
              <input
                className={input}
                value={activeSection.name}
                maxLength={40}
                onChange={(event) =>
                  onChange({
                    ...layout,
                    sections: layout.sections.map((section) =>
                      section.id === activeSection.id
                        ? { ...section, name: event.target.value }
                        : section,
                    ),
                  })
                }
              />
            </label>
          )}
          <button
            type="button"
            className={button.secondary}
            disabled={layout.sections.length >= MAX_LAYOUT_SECTIONS}
            onClick={addSection}
          >
            Add section
          </button>
          {activeSection && layout.sections.length > 1 && (
            <button
              type="button"
              className={button.link}
              onClick={() =>
                onChange({
                  sections: layout.sections.filter((section) => section.id !== activeSection.id),
                  seats: layout.seats.filter((seat) => seat.sectionId !== activeSection.id),
                })
              }
            >
              Remove section and seats
            </button>
          )}
        </div>
      )}
      {onChange && (
        <p className="text-muted text-sm">
          Choose a section, then select grid cells to place, move between sections, or remove seats.
        </p>
      )}
      <p className="text-muted text-center text-xs font-semibold tracking-wide uppercase">Stage</p>
      <div className="border-hairline bg-surface overflow-x-auto rounded-md border p-2">
        <div
          className="grid min-w-max gap-1"
          style={{ gridTemplateColumns: `repeat(${LAYOUT_COLUMNS}, minmax(1.35rem, 1fr))` }}
          aria-label="Seating layout"
        >
          {Array.from({ length: LAYOUT_ROWS * LAYOUT_COLUMNS }, (_, index) => {
            const x = index % LAYOUT_COLUMNS;
            const y = Math.floor(index / LAYOUT_COLUMNS);
            const placed = positions.get(index);
            const section = placed && sections.get(placed.sectionId);
            const label = `${String.fromCharCode(65 + y)}${x + 1}${section ? `, ${section.name}` : ', empty'}`;
            const style = `aspect-square min-h-5 rounded-xs border ${section ? SECTION_COLORS[section.index] : 'border-hairline border-dashed'}`;
            return onChange ? (
              <button
                key={index}
                type="button"
                className={`${style} hover:border-ink focus-visible:outline-violet-soft focus-visible:outline-2`}
                aria-label={label}
                aria-pressed={!!section}
                title={label}
                onClick={() => toggleSeat(x, y)}
              />
            ) : (
              <span key={index} className={style} title={label} aria-hidden />
            );
          })}
        </div>
      </div>
      <ul className="text-muted flex flex-wrap gap-3 text-xs" aria-label="Seating sections">
        {layout.sections.map((section, index) => (
          <li key={section.id} className="flex items-center gap-1.5">
            <span className={`h-3 w-3 rounded-xs border ${SECTION_COLORS[index]}`} aria-hidden />
            {section.name || 'Unnamed section'} ·{' '}
            {layout.seats.filter((seat) => seat.sectionId === section.id).length}
          </li>
        ))}
      </ul>
    </div>
  );
}
