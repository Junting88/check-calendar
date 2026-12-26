import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || '頁面發生非預期錯誤' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('AppErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#f6f7f9] p-6">
          <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-sm space-y-3">
            <h1 className="text-base font-bold text-slate-900">票曆暫時遇到畫面異常</h1>
            <p className="text-xs leading-relaxed text-slate-500">
              你的支票資料與照片均安全保存在本機，不會遺失。請點下方按鈕安全重新載入。
            </p>
            {this.state.message && (
              <div className="rounded-xl bg-slate-50 p-2 font-mono text-[11px] text-slate-500 break-all">
                {this.state.message}
              </div>
            )}
            <button
              type="button"
              onClick={() => window.location.replace('/check-calendar/')}
              className="w-full rounded-xl bg-[#1e3a5f] px-4 py-2.5 text-sm font-semibold text-white"
            >
              重新載入票曆
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>
);
