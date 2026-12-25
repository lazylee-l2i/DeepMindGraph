import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './ui/theme.css';
import './ui/app.css';
import { createRoot } from 'react-dom/client';
import { App, initialTheme } from './ui/App';
import { ErrorBoundary } from './ui/ErrorBoundary';

document.documentElement.dataset.theme = initialTheme();
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
