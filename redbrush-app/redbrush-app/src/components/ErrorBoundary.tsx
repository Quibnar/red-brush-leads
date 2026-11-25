import { Component, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Kept for call-site compatibility; global listeners are not registered. */
  captureGlobalErrors?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/**
 * Root error boundary (replaces the Airo export shim with a real boundary).
 * Renders a minimal, unbranded fallback so a render crash never shows the
 * user a blank page.
 */
export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error('app.render.error', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ fontFamily: 'sans-serif', padding: '4rem 2rem', textAlign: 'center' }}>
          <h1 style={{ fontSize: '1.5rem', marginBottom: '0.5rem' }}>Something went wrong.</h1>
          <p style={{ color: '#666' }}>
            Please refresh the page, or contact us at info@redbrushpainting.com.
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}
