import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'An unexpected error occurred.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#08090C] text-[#F4F4F5] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#111318] border border-white/10 rounded-2xl p-6 space-y-4">
            <h2 className="text-xl font-semibold text-white">Something interrupted Star Light</h2>
            <p className="text-sm text-zinc-400 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-medium bg-[#F59E0B] text-black rounded-lg hover:bg-[#FBBF24] transition-colors"
            >
              Reload Star Light
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
