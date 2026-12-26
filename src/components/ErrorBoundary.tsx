import React from 'react';
import { StatePanel } from './StatePanel.tsx';
import { BreaklineGame } from './BreaklineGame.tsx';

interface Props {
  children: React.ReactNode;
  onHome: () => void;
}

interface State {
  failed: boolean;
}

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('Page error:', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="mx-auto flex min-h-[72vh] w-full max-w-[1160px] flex-col justify-center gap-14 px-6 py-14 sm:px-10">
        <StatePanel
          tone="error"
          title="This page broke"
          body="That was not supposed to happen. Nothing you saved is lost. Try again, or go back to the start."
          action={{ label: 'Try again', onClick: () => this.setState({ failed: false }) }}
          secondary={{
            label: 'Go to home',
            onClick: () => {
              this.setState({ failed: false });
              this.props.onHome();
            },
          }}
        />

        <div className="w-full border-t border-line/60 pt-8">
          <BreaklineGame />
        </div>
      </div>
    );
  }
}