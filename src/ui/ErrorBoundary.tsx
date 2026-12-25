import { Component, type ReactNode } from 'react';
import { serializeDoc } from '../core';
import { downloadText, safeName } from './files';
import { getLastGood } from './storage';

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error(error);
  }
  exportJson = () => {
    const doc = getLastGood();
    if (doc) {
      downloadText(serializeDoc(doc), `${safeName(doc.title)}.dmg.json`, 'application/json');
      return;
    }
    try {
      const raw = window.localStorage.getItem('deepmindgraph:v2');
      if (raw) downloadText(raw, '마인드맵.dmg.json', 'application/json');
    } catch {
      /* nothing to export */
    }
  };
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="crash" role="alert">
        <div className="crash-card">
          <h1>화면을 그리다 문제가 생겼어요</h1>
          <p>작업 내용은 그대로예요. 먼저 JSON으로 내보내 두고, 새로 고침해 주세요.</p>
          <div className="crash-actions">
            <button type="button" className="crash-btn primary" onClick={this.exportJson}>
              JSON으로 내보내기
            </button>
            <button type="button" className="crash-btn" onClick={() => location.reload()}>
              새로 고침
            </button>
          </div>
        </div>
      </div>
    );
  }
}
