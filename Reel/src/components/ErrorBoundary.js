import { Component } from 'react';
import FatalErrorScreen, { getLastFatalError, subscribeFatalErrors } from './FatalErrorScreen';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.unsubscribe = null;
    this.handleRetry = this.handleRetry.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    if (__DEV__) console.error('Reel error boundary:', error);
  }

  componentDidMount() {
    this.unsubscribe = subscribeFatalErrors((error) => this.setState({ error }));
    const lastError = getLastFatalError();
    if (lastError && !this.state.error) this.setState({ error: lastError });
  }

  componentWillUnmount() {
    if (this.unsubscribe) this.unsubscribe();
  }

  handleRetry() {
    this.setState({ error: null });
  }

  render() {
    if (this.state.error) {
      return <FatalErrorScreen error={this.state.error} onRetry={this.handleRetry} />;
    }
    return this.props.children;
  }
}
