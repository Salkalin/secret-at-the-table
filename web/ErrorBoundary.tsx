import { Component, type ReactNode } from 'react';
import { captureError } from './monitoring';

type Props = { children: ReactNode };
type State = { error: Error | null };

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    captureError(error, { componentStack: info.componentStack });
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen grid place-items-center bg-[#120b08] text-[#f3e6cf] p-6">
          <div className="max-w-md text-center">
            <i className="fa-solid fa-triangle-exclamation text-3xl text-accent mb-4 block" />
            <h1 className="font-serif text-3xl mb-3">Что-то пошло не так</h1>
            <p className="text-sm text-[#b9a898] mb-6">
              Произошла непредвиденная ошибка. Попробуйте обновить страницу.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="px-6 py-3 rounded-xl bg-accent text-white font-bold"
            >
              Обновить
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
