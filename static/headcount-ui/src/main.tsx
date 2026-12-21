import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import { App } from './App';
import './styles.css';

async function boot() {
  try { await view.theme.enable(); } catch { /* the page still works with the default colours */ }
  let context: { extension?: { type?: string; issue?: { key?: string }; project?: { key?: string }; macro?: { isConfiguring?: boolean } | null; config?: Record<string, unknown> | null } } = {};
  try { context = (await view.getContext()) as typeof context; } catch { /* mock or older host */ }
  createRoot(document.getElementById('root')!).render(<StrictMode><App context={context} /></StrictMode>);
}
void boot();
