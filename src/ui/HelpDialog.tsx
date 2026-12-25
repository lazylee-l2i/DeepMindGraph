import { COMMANDS, GROUPS, LEGACY_COMMANDS } from './keymap';
import { Modal } from './Modal';
import { Icon } from './icons';

export function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="keys">
      {keys.map((k, i) => (
        <span key={k} className="keys-alt">
          {i > 0 && <i>또는</i>}
          <kbd>{k}</kbd>
        </span>
      ))}
    </span>
  );
}

export function HelpDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal testId="help-dialog" label="단축키 도움말" onClose={onClose} className="help">
      <header className="modal-head">
        <h2>단축키</h2>
        <button type="button" className="icon-btn" data-autofocus aria-label="닫기" onClick={onClose}>
          <Icon name="x" />
        </button>
      </header>
      <div className="help-body">
        {GROUPS.map((g) => (
          <section key={g}>
            <h3>{g}</h3>
            <dl>
              {COMMANDS.filter((c) => c.group === g && c.keys.length > 0).map((c) => (
                <div key={c.id} className="help-row">
                  <dt>{c.label}</dt>
                  <dd>
                    <Keys keys={c.keys} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <section>
          <h3>이전 버전 키</h3>
          <dl>
            {LEGACY_COMMANDS.map((c) => (
              <div key={c.keys[0]} className="help-row">
                <dt>{c.label}</dt>
                <dd>
                  <Keys keys={c.keys} />
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </Modal>
  );
}
