import React, { Component, type ReactNode } from 'react';

import { Button } from './components/ui/button';
import { SkeletonCard } from './components/ui/skeleton';

// Shows a failed chunk load with a button that tries again.
export class LoadBoundary extends Component<
  { onRetry: () => void; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  retry = () => {
    this.props.onRetry();
    this.setState({ failed: false });
  };
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className="m-0">This page could not be loaded. Check the connection and try again.</p>
        <Button type="button" variant="outline" onClick={this.retry}>
          Try again
        </Button>
      </div>
    );
  }
}

export function PageFallback() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading the page">
      <SkeletonCard />
    </div>
  );
}
