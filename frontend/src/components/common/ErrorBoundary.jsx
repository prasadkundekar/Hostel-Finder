import { Component } from 'react';
import { Button } from './Button';

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-surface-50 dark:bg-surface-950 px-4">
          <div className="max-w-md w-full rounded-2xl bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 p-8 text-center space-y-4 shadow-sm">
            <h1 className="font-display text-xl font-bold text-surface-900 dark:text-white">
              Something went wrong
            </h1>
            <p className="text-sm text-surface-500 dark:text-surface-400">
              {this.state.message}
            </p>
            <div className="flex justify-center gap-3 pt-2">
              <Button variant="outline" onClick={this.handleReset}>
                Try Again
              </Button>
              <Button onClick={() => window.location.assign('/')}>Go Home</Button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

