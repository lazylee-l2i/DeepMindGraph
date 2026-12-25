import { useMemo, useState } from 'react';
import { COMMANDS, type Command, type CommandId } from './keymap';
import { Modal } from './Modal';
import { Keys } from './HelpDialog';
import { Icon } from './icons';

function score(q: string, text: string): number {
  if (!q) return 1;
  const t = text.toLowerCase();
  const i = t.indexOf(q);
  if (i >= 0) return 100 - i;
  let ti = 0;
  let s = 0;
  for (const ch of q) {
    const j = t.indexOf(ch, ti);
    if (j < 0) return 0;
    s += j === ti ? 3 : 1;
    ti = j + 1;
  }
  return s;
}

export function CommandPalette({
  onClose,
  onRun,
  hidden,
}: {
  onClose: () => void;
  onRun: (id: CommandId) => void;
  /** Commands that make no sense in the current state. */
  hidden?: ReadonlySet<CommandId>;
}) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const items = useMemo(() => {
    const query = q.trim().toLowerCase().replace(/\s+/g, '');
    return COMMANDS.filter((c) => c.palette && !hidden?.has(c.id as CommandId))
      .map((c) => ({ c, s: score(query, `${c.label} ${c.keys.join(' ')} ${c.group}`.toLowerCase().replace(/\s+/g, '')) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.c);
  }, [q, hidden]);
  const active = Math.min(idx, Math.max(0, items.length - 1));
  const run = (c: Command | undefined) => c && onRun(c.id as CommandId);
  return (
    <Modal testId="command-palette" label="명령 팔레트" onClose={onClose} className="palette">
      <div className="palette-input">
        <Icon name="search" size={18} />
        <input
          value={q}
          placeholder="명령 검색"
          aria-label="명령 검색"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={items[active] ? `cmd-${items[active]!.id}` : undefined}
          onChange={(e) => {
            setQ(e.target.value);
            setIdx(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setIdx((active + 1) % Math.max(1, items.length));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setIdx((active - 1 + items.length) % Math.max(1, items.length));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              run(items[active]);
            }
          }}
        />
      </div>
      <ul id="palette-list" className="palette-list" role="listbox">
        {items.map((c, i) => (
          <li
            key={c.id}
            id={`cmd-${c.id}`}
            role="option"
            aria-selected={i === active}
            data-active={i === active || undefined}
            ref={(el) => {
              if (el && i === active) el.scrollIntoView({ block: 'nearest' });
            }}
            onMouseMove={() => setIdx(i)}
            onClick={() => run(c)}
          >
            <span className="palette-group">{c.group}</span>
            <span className="palette-label">{c.label}</span>
            {c.keys.length > 0 && <Keys keys={c.keys.slice(0, 1)} />}
          </li>
        ))}
        {items.length === 0 && <li className="palette-empty">일치하는 명령이 없어요</li>}
      </ul>
    </Modal>
  );
}
