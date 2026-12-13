import React from 'react';

/**
 * Route-level boundary so an unexpected render error cannot blank the whole shell.
 * Does not clear storage, reload, or overwrite the garage — recovery is Navigate-only.
 */
export class AppRouteErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = {error: null};
  }

  static getDerivedStateFromError(error) {
    return {error};
  }

  componentDidCatch(error, info) {
    if (typeof this.props.onError === 'function') {
      this.props.onError(error, info);
    }
  }

  render() {
    const {error} = this.state;
    if (!error) return this.props.children;

    const message = error?.message ? String(error.message) : 'Unexpected rendering error';
    return (
      <section className="route-error" role="alert" data-route-error="true">
        <h2>This page could not be shown</h2>
        <p className="muted">
          Your garage working copy was not cleared or overwritten. Navigation and Backup JSON remain available.
        </p>
        <p><code>{message}</code></p>
        <div className="toolbar">
          <button
            type="button"
            className="primary"
            onClick={() => this.setState({error: null})}
          >
            Try this page again
          </button>
          {typeof this.props.onOpenHome === 'function' ? (
            <button type="button" onClick={() => {
              this.setState({error: null});
              this.props.onOpenHome();
            }}
            >
              Open Home
            </button>
          ) : null}
        </div>
      </section>
    );
  }
}
