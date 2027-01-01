import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(err: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: err instanceof Error ? err.message : 'Непредвиденный сбой интерфейса',
    };
  }

  componentDidCatch(err: unknown): void {
    console.error('RetroBox UI boundary caught:', err);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] ps5-ambient flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-3xl ps5-glass-strong shadow-2xl p-8 space-y-5 text-center">
            <div className="w-12 h-12 rounded-full bg-[#FB7185]/15 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6 text-[#FDA4AF]" />
            </div>
            <div className="space-y-1.5">
              <h1 className="font-display text-lg font-bold text-white">
                Сбой интерфейса
              </h1>
              <p className="font-mono text-xs text-white/60 leading-relaxed break-words">
                {this.state.message || 'Произошла внутренняя ошибка эмулятора.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="ps5-btn-primary h-11 px-7 mx-auto"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Перезапустить РетроБокс</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
